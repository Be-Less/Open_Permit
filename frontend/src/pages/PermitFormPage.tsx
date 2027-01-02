import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { get, patch, post } from '../api/client';
import type {
  ConflictFinding,
  Geometry,
  JurisdictionArea,
  RoutedAuthority,
  LineGeometry,
  Paginated,
  Permit,
  WorkType,
} from '../api/types';
import { Icon } from '../components/Icon';
import { DrawRouteMap, type MapShape } from '../components/Maps';
import { ErrorBox, Field, Loading, Notice, SeverityBadge, Steps } from '../components/ui';
import { explainConflict, formatDate, formatMeters, WORK_TYPE } from '../lib/labels';
import { lineFromPoints, routeLengthMeters, type LatLng } from '../lib/geo';
import { useDebounced } from '../lib/useDebounced';
import { usePageTitle } from '../lib/usePageTitle';

interface Details {
  projectName: string;
  workType: WorkType | '';
  roadName: string;
  description: string;
  startDate: string;
  endDate: string;
}

const EMPTY: Details = {
  projectName: '',
  workType: '',
  roadName: '',
  description: '',
  startDate: '',
  endDate: '',
};

const todayIso = () => new Date().toLocaleDateString('en-CA');

/** Step indicator: 1 What -> 2 Where -> 3 Check & send */
interface LiveCheck {
  approvers: string[];
  serious: number;
  nearby: number;
}


/**
 * Apply for a permit (or edit one that is a draft / has changes requested).
 * Kept to three short steps so anyone can fill it in.
 */
export function PermitFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [details, setDetails] = useState<Details>(EMPTY);
  const [points, setPoints] = useState<LatLng[]>([]);
  const [version, setVersion] = useState(1);
  // Permits with several work sites (or areas) cannot be redrawn in this
  // beta: their sites are kept exactly as they are.
  const [keptGeometries, setKeptGeometries] = useState<Geometry[] | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [nearby, setNearby] = useState<MapShape[]>([]);
  const [findings, setFindings] = useState<ConflictFinding[] | null>(null);
  const [routing, setRouting] = useState<{ approvers: RoutedAuthority[]; informed: RoutedAuthority[] } | null>(null);
  const [areas, setAreas] = useState<JurisdictionArea[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<LiveCheck | 'checking' | null>(null);
  const settledPoints = useDebounced(points, 600);

  // Editing: load the existing permit.
  useEffect(() => {
    if (!id) return;
    get<Permit>(`/permits/${id}`)
      .then((permit) => {
        setDetails({
          projectName: permit.projectName,
          workType: permit.workType,
          roadName: permit.roadName,
          description: permit.description ?? '',
          startDate: permit.startDate,
          endDate: permit.endDate,
        });
        const sites = permit.geometries ?? [];
        if (sites.length === 1 && sites[0].geometry.type === 'LineString') {
          setPoints((sites[0].geometry as LineGeometry).coordinates.map(([lon, lat]) => [lat, lon]));
        } else {
          setKeptGeometries(sites.map((g) => g.geometry));
        }
        setVersion(permit.version);
        setLoaded(true);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  // Municipal and ward boundaries, so people see whose area they draw in.
  useEffect(() => {
    get<JurisdictionArea[]>('/jurisdictions').then(setAreas).catch(() => setAreas([]));
  }, []);

  // Show other planned work on the map while drawing (dashed grey lines).
  useEffect(() => {
    if (step !== 2) return;
    get<Paginated<Permit>>('/permits?limit=100&includeGeometry=true')
      .then((r) =>
        setNearby(
          r.data
            .filter((p) => p.id !== id)
            .flatMap((p) =>
              (p.geometries ?? []).map((g) => ({
                geometry: g.geometry,
                color: '#64748b',
                label: `${p.permitNumber}: ${p.projectName}`,
              })),
            ),
        ),
      )
      .catch(() => setNearby([]));
  }, [step, id]);

  // Check the route as it is drawn: who would decide, and any clashes.
  useEffect(() => {
    if (step !== 2 || keptGeometries || settledPoints.length < 2) {
      setLive(null);
      return;
    }
    let active = true;
    setLive('checking');
    const geometries = [{ geometry: lineFromPoints(settledPoints) }];
    Promise.all([
      post<{ conflicts: ConflictFinding[] }>('/conflicts/check', {
        startDate: details.startDate,
        endDate: details.endDate,
        geometries,
        ...(id && { excludePermitId: id }),
      }),
      post<{ approvers: RoutedAuthority[] }>('/jurisdictions/lookup', { geometries }),
    ])
      .then(([check, route]) => {
        if (!active) return;
        setLive({
          approvers: route.approvers.map((a) => a.name),
          serious: check.conflicts.filter((c) => c.severity === 'CRITICAL').length,
          nearby: check.conflicts.filter((c) => c.severity !== 'CRITICAL').length,
        });
      })
      .catch(() => active && setLive(null));
    return () => {
      active = false;
    };
  }, [settledPoints, step, keptGeometries, details.startDate, details.endDate, id]);

  const set = (key: keyof Details) => (e: { target: { value: string } }) =>
    setDetails({ ...details, [key]: e.target.value });

  const detailsProblem =
    !details.projectName.trim() || !details.workType || !details.roadName.trim() || !details.startDate || !details.endDate
      ? 'Please fill in every field marked with *.'
      : details.endDate < details.startDate
        ? 'The end date must be on or after the start date.'
        : null;

  /** The work sites to check: the drawn route, or the kept original sites. */
  const sites = () =>
    keptGeometries
      ? keptGeometries.map((geometry) => ({ geometry }))
      : [{ geometry: lineFromPoints(points) }];

  function body() {
    return {
      projectName: details.projectName.trim(),
      workType: details.workType,
      roadName: details.roadName.trim(),
      ...(details.description.trim() && { description: details.description.trim() }),
      startDate: details.startDate,
      endDate: details.endDate,
      // Omitted when editing a multi-site permit, so its sites stay unchanged.
      ...(!keptGeometries && { geometries: sites() }),
    };
  }

  async function goToCheck() {
    setBusy(true);
    setError(null);
    try {
      const [result, route] = await Promise.all([
        post<{ conflicts: ConflictFinding[] }>('/conflicts/check', {
          startDate: details.startDate,
          endDate: details.endDate,
          geometries: sites(),
          ...(id && { excludePermitId: id }),
        }),
        post<{ approvers: RoutedAuthority[]; informed: RoutedAuthority[] }>('/jurisdictions/lookup', {
          geometries: sites(),
        }),
      ]);
      setFindings(result.conflicts);
      setRouting(route);
      setStep(3);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save(send: boolean) {
    setBusy(true);
    setError(null);
    try {
      const saved = editing
        ? await patch<Permit>(`/permits/${id}`, { ...body(), version })
        : await post<Permit>('/permits', body());
      if (send) {
        await post(`/permits/${saved.id}/submit`);
      }
      navigate(`/permits/${saved.id}`, {
        state: { message: send ? 'Your application has been sent for review.' : 'Saved. You can send it whenever you are ready.' },
      });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  usePageTitle(editing ? 'Edit application' : 'Apply for a permit');

  if (!loaded) return error ? <ErrorBox message={error} /> : <Loading />;

  return (
    <>
      <h1>{editing ? 'Edit application' : 'Apply for a permit'}</h1>
      <Steps names={['What work?', 'Where?', 'Check & send']} step={step} />

      {step === 1 && (
        <section className="card">
          <h2>What work will you do?</h2>
          <Field label="Name of the work *" hint="For example: “Water pipe replacement on Ring Road”">
            <input value={details.projectName} onChange={set('projectName')} maxLength={200} />
          </Field>
          <Field label="Type of work *">
            <select value={details.workType} onChange={set('workType')}>
              <option value="">Choose…</option>
              {Object.entries(WORK_TYPE).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Which road? *" hint="The road or street name people know it by">
            <input value={details.roadName} onChange={set('roadName')} maxLength={200} />
          </Field>
          <div className="grid-2">
            <Field label="First day of work *">
              <input type="date" min={editing ? undefined : todayIso()} value={details.startDate} onChange={set('startDate')} />
            </Field>
            <Field label="Last day of work *">
              <input type="date" min={details.startDate || todayIso()} value={details.endDate} onChange={set('endDate')} />
            </Field>
          </div>
          <Field label="Anything else the reviewer should know? (optional)">
            <textarea rows={3} value={details.description} onChange={set('description')} maxLength={5000} />
          </Field>
          <ErrorBox message={error} />
          <div className="row">
            <button className="btn btn-primary" disabled={Boolean(detailsProblem)} onClick={() => setStep(2)}>
              Next: show where →
            </button>
            <Link to={editing ? `/permits/${id}` : '/'} className="btn btn-ghost">
              Cancel
            </Link>
          </div>
          {detailsProblem && <p className="muted small">{detailsProblem}</p>}
        </section>
      )}

      {step === 2 && keptGeometries && (
        <section className="card">
          <h2>Where will you dig?</h2>
          <Notice>
            This application has {keptGeometries.length} separate work site
            {keptGeometries.length === 1 ? '' : 's'}. Changing them on the map is not available in
            this beta, so they will be kept exactly as they are.
          </Notice>
          <ErrorBox message={error} />
          <div className="row">
            <button className="btn btn-ghost" onClick={() => setStep(1)}>
              ← Back
            </button>
            <button className="btn btn-primary" disabled={busy} onClick={goToCheck}>
              {busy ? 'Checking…' : 'Next: check for clashes →'}
            </button>
          </div>
        </section>
      )}

      {step === 2 && !keptGeometries && (
        <section className="card">
          <h2>Where will you dig?</h2>
          <Notice>
            <Icon name="pointer" /> <strong>Click on the map along the road</strong> where the digging will happen. Each
            click adds a point; you need at least two. Drag the map to move around, scroll to zoom.
            Grey dashed lines are other planned work.
          </Notice>
          <DrawRouteMap
            points={points}
            onChange={setPoints}
            others={nearby}
            areas={areas.map((a) => ({ geometry: a.area, label: a.name, ward: a.level === 'WARD' }))}
          />
          <p className="muted small">
            Red dashed outlines: municipal boundaries. Blue dotted: ward boundaries. Hover to see the name.
          </p>
          <div className="row map-tools">
            <span className="muted">
              {points.length} point{points.length === 1 ? '' : 's'}
              {points.length > 1 && ` · about ${formatMeters(routeLengthMeters(points))} long`}
            </span>
            <button className="btn btn-ghost btn-small" disabled={points.length === 0} onClick={() => setPoints(points.slice(0, -1))}>
              <Icon name="undo" size={18} /> Undo last point
            </button>
            <button className="btn btn-ghost btn-small" disabled={points.length === 0} onClick={() => setPoints([])}>
              Start over
            </button>
          </div>
          {points.length >= 2 && (
            <div className="live-check" aria-live="polite">
              {live === 'checking' || live === null ? (
                <span className="live-item muted">
                  <Icon name="clock" size={18} /> Checking this route…
                </span>
              ) : (
                <>
                  <span className={`live-item ${live.approvers.length ? 'live-ok' : 'live-bad'}`}>
                    <Icon name="building" size={18} />{' '}
                    {live.approvers.length
                      ? `Will be decided by ${live.approvers.join(' and ')}`
                      : 'No municipality in this system covers this route'}
                  </span>
                  <span className={`live-item ${live.serious ? 'live-bad' : live.nearby ? 'live-warn' : 'live-ok'}`}>
                    <Icon name={live.serious ? 'stop' : live.nearby ? 'alert' : 'checkCircle'} size={18} />{' '}
                    {live.serious
                      ? `${live.serious} serious clash${live.serious === 1 ? '' : 'es'} with other work`
                      : live.nearby
                        ? `Other work nearby (${live.nearby})`
                        : 'No clashes with other work'}
                  </span>
                </>
              )}
            </div>
          )}
          <ErrorBox message={error} />
          <div className="row">
            <button className="btn btn-ghost" onClick={() => setStep(1)}>
              ← Back
            </button>
            <button className="btn btn-primary" disabled={points.length < 2 || busy} onClick={goToCheck}>
              {busy ? 'Checking…' : 'Next: check for clashes →'}
            </button>
          </div>
        </section>
      )}

      {step === 3 && findings && (
        <section className="card">
          <h2>Check before sending</h2>
          <dl className="facts">
            <dt>Work</dt>
            <dd>
              {details.projectName} ({WORK_TYPE[details.workType as WorkType]})
            </dd>
            <dt>Road</dt>
            <dd>{details.roadName}</dd>
            <dt>Dates</dt>
            <dd>
              {formatDate(details.startDate)} – {formatDate(details.endDate)}
            </dd>
            {!keptGeometries && (
              <>
                <dt>Length</dt>
                <dd>about {formatMeters(routeLengthMeters(points))}</dd>
              </>
            )}
          </dl>

          {routing && (
            <div className="routing">
              <h3>Who will decide on this application</h3>
              {routing.approvers.length > 0 ? (
                <>
                  <p>
                    It will be sent to{' '}
                    <strong>{routing.approvers.map((a) => a.name).join(' and ')}</strong>{' '}
                    {routing.approvers.length > 1
                      ? '(the route crosses their boundary, so both must approve)'
                      : 'for approval'}
                    .
                  </p>
                  {routing.informed.length > 0 && (
                    <p className="muted">
                      {routing.informed.map((a) => a.name).join(' and ')} will be informed and can respond.
                    </p>
                  )}
                </>
              ) : (
                <ErrorBox message="No municipality registered in this system covers this location, so nobody could approve it. Check the route on the map, or contact the administrator." />
              )}
            </div>
          )}

          {findings.length === 0 ? (
            <Notice tone="success">Good news: no other work is planned here at the same time.</Notice>
          ) : (
            <>
              <Notice tone="warning">
                We found <strong>{findings.length}</strong> other job{findings.length === 1 ? '' : 's'} at or
                near this place. You can still send the application; the reviewer will help coordinate.
                Sharing one trench saves digging the road twice.
              </Notice>
              <ul className="list">
                {findings.map((f) => (
                  <li key={f.otherPermit.id} className="list-item static">
                    <div>
                      <SeverityBadge severity={f.severity} />
                      <div>{explainConflict(f)}</div>
                      <div className="muted small">
                        Permit {f.otherPermit.permitNumber} by {f.otherPermit.applicantOrganization.name},{' '}
                        {WORK_TYPE[f.otherPermit.workType]}, {formatDate(f.otherPermit.startDate)} –{' '}
                        {formatDate(f.otherPermit.endDate)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <ErrorBox message={error} />
          <div className="row">
            <button className="btn btn-ghost" onClick={() => setStep(2)} disabled={busy}>
              ← Back
            </button>
            <button className="btn btn-secondary" onClick={() => save(false)} disabled={busy}>
              Save without sending
            </button>
            <button
              className="btn btn-primary"
              onClick={() => save(true)}
              disabled={busy || routing?.approvers.length === 0}
            >
              {busy ? 'Sending…' : '📨 Save and send for review'}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
