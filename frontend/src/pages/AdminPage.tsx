import { useEffect, useState } from 'react';
import { get, openProtectedFile, patch, post, put } from '../api/client';
import type {
  JurisdictionArea,
  JurisdictionLevel,
  MemberRequest,
  Organization,
  OrganizationRequest,
  OrganizationRequestStatus,
  Paginated,
} from '../api/types';
import { Icon } from '../components/Icon';
import { ShapesMap } from '../components/Maps';
import { extractArea } from '../lib/geojson';
import { useToast } from '../components/Toasts';
import { ActionForm, Badge, Empty, ErrorBox, Field, Loading, Notice } from '../components/ui';
import { formatBytes } from '../lib/format';
import { formatDateTime, LEVEL, ORG_TYPE } from '../lib/labels';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';

interface PendingRequest extends MemberRequest {
  organizationName: string;
}

/** Join requests waiting for an administrator, across all organizations. */
export async function loadPending(): Promise<PendingRequest[]> {
  const orgs = await get<Paginated<Organization>>('/organizations?limit=100');
  const perOrg = await Promise.all(
    orgs.data.map(async (org) => {
      const members = await get<Paginated<MemberRequest>>(`/organizations/${org.id}/members?status=PENDING&limit=100`);
      return members.data.map((m) => ({ ...m, organizationName: org.name }));
    }),
  );
  return perOrg.flat();
}

export function PendingRequests({ compact = false }: { compact?: boolean }) {
  const { data, error, loading, reload } = useLoad(loadPending);
  const [actionError, setActionError] = useState<string | null>(null);

  async function decide(id: string, status: 'ACTIVE' | 'REVOKED') {
    setActionError(null);
    try {
      await patch(`/memberships/${id}`, { status });
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  if (loading && !data) return <Loading />;
  return (
    <>
      <ErrorBox message={error ?? actionError} />
      {data && data.length > 0 ? (
        <ul className="list">
          {data.map((request) => (
            <li key={request.id} className="list-item static">
              <div>
                <strong>{request.user.name}</strong> ({request.user.email})
                <div className="muted small">
                  wants to join <strong>{request.organizationName}</strong>
                  {!compact && ` · asked ${formatDateTime(request.createdAt)}`}
                </div>
              </div>
              <div className="row">
                <button className="btn btn-primary btn-small" onClick={() => decide(request.id, 'ACTIVE')}>
                  ✓ Approve
                </button>
                <button className="btn btn-danger-outline btn-small" onClick={() => decide(request.id, 'REVOKED')}>
                  ✗ Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nobody is waiting.</p>
      )}
    </>
  );
}

export function AdminPage() {
  const organizations = useLoad(() => get<Paginated<Organization>>('/organizations?limit=100&sortBy=name&sortOrder=asc'));
  usePageTitle('Offices & users');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', type: 'UTILITY_PROVIDER' });
  const [message, setMessage] = useState<string | null>(null);

  return (
    <>
      <h1>Offices & users</h1>
      {message && <Notice tone="success">{message}</Notice>}

      <OrganizationRequests onChanged={() => organizations.reload()} />

      <section className="card">
        <h2>People waiting for approval</h2>
        <p className="muted small">They registered themselves. Approve only people you recognise.</p>
        <PendingRequests />
      </section>

      <OfficesAndBoundaries onChanged={setMessage} />

      <section className="card">
        <div className="page-head">
          <h2>Organizations</h2>
          {!creating && (
            <button className="btn btn-secondary" onClick={() => setCreating(true)}>
              <Icon name="plus" /> Add an organization
            </button>
          )}
        </div>
        {creating && (
          <ActionForm
            title="Add an organization"
            submitLabel="Add"
            onCancel={() => setCreating(false)}
            onSubmit={async () => {
              await post('/organizations', form);
              setCreating(false);
              setMessage(`${form.name} added. Its staff can now register.`);
              setForm({ name: '', code: '', type: 'UTILITY_PROVIDER' });
              await organizations.reload();
            }}
          >
            <Field label="Name">
              <input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Short code" hint="Letters and numbers, e.g. KUKL">
              <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
            </Field>
            <Field label="What kind of organization?" hint="This decides what its people can do, and cannot be changed later.">
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="UTILITY_PROVIDER">Utility company (applies for permits)</option>
                <option value="AUTHORITY">Government office: municipality, ward or road authority</option>
                <option value="CONTRACTOR">Contractor (does the work)</option>
              </select>
            </Field>
          </ActionForm>
        )}
        <ErrorBox message={organizations.error} />
        {organizations.data ? (
          organizations.data.data.length > 0 ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Code</th>
                  <th>Kind</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {organizations.data.data.map((org) => (
                  <tr key={org.id}>
                    <td>{org.name}</td>
                    <td>{org.code}</td>
                    <td>{ORG_TYPE[org.type]}</td>
                    <td>{org.isActive ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No organizations yet.</Empty>
          )
        ) : (
          <Loading />
        )}
      </section>
    </>
  );
}

/** Government offices, their level and their boundary on the map. */
function OfficesAndBoundaries({ onChanged }: { onChanged: (message: string) => void }) {
  const offices = useLoad(() =>
    get<Paginated<Organization>>('/organizations?type=AUTHORITY&limit=100&sortBy=name&sortOrder=asc'),
  );
  const areas = useLoad(() => get<JurisdictionArea[]>('/jurisdictions'));
  const [editing, setEditing] = useState<Organization | null>(null);
  const [level, setLevel] = useState<JurisdictionLevel>('MUNICIPALITY');
  const [parentId, setParentId] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [area, setArea] = useState<unknown>(null);

  const withArea = new Set((areas.data ?? []).map((a) => a.organizationId));
  const municipalities = (offices.data?.data ?? []).filter((o) => o.jurisdictionLevel === 'MUNICIPALITY');

  async function readFile(file: File | undefined) {
    setFileError(null);
    setArea(null);
    if (!file) return;
    try {
      setArea(extractArea(JSON.parse(await file.text())));
    } catch (e) {
      setFileError(e instanceof SyntaxError ? 'That file is not valid GeoJSON.' : (e as Error).message);
    }
  }

  return (
    <section className="card">
      <h2>Government offices and their areas</h2>
      <p className="muted small">
        Applications go automatically to the municipality (or road authority) whose area the work is
        in; ward offices in that area are informed. Upload each office’s official boundary (GeoJSON
        from the Survey Department, OpenStreetMap or a GIS tool).
      </p>
      {areas.data && areas.data.length > 0 && (
        <ShapesMap
          height={320}
          shapes={areas.data.map((a) => ({
            geometry: a.area,
            color: a.level === 'WARD' ? '#003893' : '#c8102e',
            label: `${a.name} (${LEVEL[a.level]})`,
          }))}
        />
      )}
      <ErrorBox message={offices.error ?? areas.error} />
      {offices.data ? (
        <table className="table">
          <thead>
            <tr>
              <th>Office</th>
              <th>Kind</th>
              <th>Area on map</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {offices.data.data.map((o) => (
              <tr key={o.id}>
                <td>{o.name}</td>
                <td>{o.jurisdictionLevel ? LEVEL[o.jurisdictionLevel] : '—'}</td>
                <td>{withArea.has(o.id) ? '✓ Set' : '⚠ Not set (receives no applications)'}</td>
                <td>
                  <button
                    className="btn btn-ghost btn-small"
                    onClick={() => {
                      setEditing(o);
                      setLevel(o.jurisdictionLevel ?? 'MUNICIPALITY');
                      setParentId(o.parentOrganizationId ?? '');
                      setArea(null);
                      setFileError(null);
                    }}
                  >
                    Set area
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Loading />
      )}

      {editing && (
        <ActionForm
          title={`Area of ${editing.name}`}
          submitLabel="Save area"
          onCancel={() => setEditing(null)}
          onSubmit={async () => {
            if (!area) throw new Error(fileError ?? 'Choose a boundary file first.');
            await put(`/organizations/${editing.id}/jurisdiction`, {
              level,
              area,
              ...(level === 'WARD' && { parentOrganizationId: parentId }),
            });
            setEditing(null);
            onChanged(`Area saved for ${editing.name}.`);
            await Promise.all([offices.reload(), areas.reload()]);
          }}
        >
          <Field label="What kind of office is it?">
            <select value={level} onChange={(e) => setLevel(e.target.value as JurisdictionLevel)}>
              <option value="MUNICIPALITY">Municipality: approves work in its area</option>
              <option value="ROAD_AGENCY">Road authority: approves work on its roads</option>
              <option value="WARD">Ward office: informed, can respond</option>
            </select>
          </Field>
          {level === 'WARD' && (
            <Field label="Which municipality is the ward in?">
              <select required value={parentId} onChange={(e) => setParentId(e.target.value)}>
                <option value="">Choose…</option>
                {municipalities
                  .filter((m) => m.id !== editing.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <Field label="Boundary file (GeoJSON)">
            <input type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={(e) => readFile(e.target.files?.[0])} />
          </Field>
          <ErrorBox message={fileError} />
          {area !== null && <Notice tone="success">Boundary read from the file. Press “Save area”.</Notice>}
        </ActionForm>
      )}
    </section>
  );
}

const REQUEST_TABS: { status: OrganizationRequestStatus; label: string }[] = [
  { status: 'PENDING', label: 'Waiting for review' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'DECLINED', label: 'Declined' },
];

const TYPE_NAME: Record<OrganizationRequest['type'], string> = {
  UTILITY_PROVIDER: 'Utility / service provider',
  CONTRACTOR: 'Contractor',
  AUTHORITY: 'Government office',
};

/** New organizations asking to join, with their documents, for the administrator to decide. */
function OrganizationRequests({ onChanged }: { onChanged: () => void }) {
  const [tab, setTab] = useState<OrganizationRequestStatus>('PENDING');
  const requests = useLoad(
    () => get<Paginated<OrganizationRequest>>(`/organization-requests?status=${tab}&limit=50&sortOrder=asc`),
    [tab],
  );
  const [deciding, setDeciding] = useState<{ id: string; action: 'approve' | 'decline' } | null>(null);
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');
  const [openError, setOpenError] = useState<string | null>(null);
  const toast = useToast();

  // Arriving from a notice (/admin#requests): bring this section into view once it has loaded.
  useEffect(() => {
    if (requests.data && window.location.hash === '#requests') {
      document.getElementById('requests')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [requests.data]);

  async function open(request: OrganizationRequest, documentId: string) {
    setOpenError(null);
    try {
      await openProtectedFile(`/organization-requests/${request.id}/documents/${documentId}`);
    } catch (e) {
      setOpenError((e as Error).message);
    }
  }

  return (
    <section className="card" id="requests">
      <h2>New organizations asking to join</h2>
      <p className="muted small">
        Check each document against the details given, and contact the organization if anything is
        unclear. Approving adds the organization and gives its contact person an account straight away.
      </p>
      <div className="filters" role="tablist">
        {REQUEST_TABS.map((t) => (
          <button
            key={t.status}
            role="tab"
            aria-selected={tab === t.status}
            className={`chip ${tab === t.status ? 'chip-on' : ''}`}
            onClick={() => {
              setTab(t.status);
              setDeciding(null);
            }}
          >
            {t.label}
            {tab === t.status && requests.data ? <span className="chip-count">{requests.data.meta.total}</span> : null}
          </button>
        ))}
      </div>
      <ErrorBox message={requests.error ?? openError} />
      {requests.loading && !requests.data ? (
        <Loading />
      ) : requests.data && requests.data.data.length > 0 ? (
        <ul className="request-list">
          {requests.data.data.map((r) => (
            <li key={r.id} className="request">
              <div className="request-head">
                <div>
                  <strong className="request-name">{r.name}</strong>
                  <div className="meta">
                    <span>{TYPE_NAME[r.type]}</span>
                    <span>Code {r.code}</span>
                    <span>Ref. {r.reference}</span>
                    <span>Sent {formatDateTime(r.createdAt)}</span>
                  </div>
                </div>
                {r.status === 'APPROVED' && <Badge tone="green">Approved</Badge>}
                {r.status === 'DECLINED' && <Badge tone="red">Declined</Badge>}
              </div>
              <dl className="facts request-facts">
                {r.panNumber && (
                  <>
                    <dt>PAN</dt>
                    <dd>{r.panNumber}</dd>
                  </>
                )}
                {r.registrationNumber && (
                  <>
                    <dt>Registration no.</dt>
                    <dd>{r.registrationNumber}</dd>
                  </>
                )}
                <dt>Office</dt>
                <dd>
                  {r.address} · {r.phone} · <a href={`mailto:${r.officialEmail}`}>{r.officialEmail}</a>
                </dd>
                <dt>Contact person</dt>
                <dd>
                  {r.contactName}, {r.contactPosition} · {r.contactEmail}
                </dd>
                {r.reviewedBy && (
                  <>
                    <dt>Decided</dt>
                    <dd>
                      {r.reviewedBy.name}, {formatDateTime(r.reviewedAt!)}
                    </dd>
                  </>
                )}
                {r.reviewNote && (
                  <>
                    <dt>Reason</dt>
                    <dd>{r.reviewNote}</dd>
                  </>
                )}
              </dl>
              <ul className="doc-chips">
                {r.documents.map((d) => (
                  <li key={d.id}>
                    <button type="button" className="doc-chip" onClick={() => open(r, d.id)} title={d.originalName}>
                      <Icon name="file" size={18} />
                      <span>
                        <strong>{d.label}</strong>
                        <small>
                          {d.mimeType === 'application/pdf' ? 'PDF' : d.mimeType === 'image/png' ? 'PNG' : 'JPG'} ·{' '}
                          {formatBytes(d.sizeBytes)}
                        </small>
                      </span>
                      <Icon name="arrowRight" size={16} />
                    </button>
                  </li>
                ))}
              </ul>

              {r.status === 'PENDING' && deciding?.id !== r.id && (
                <div className="row wrap">
                  <button
                    className="btn btn-primary btn-small"
                    onClick={() => {
                      setDeciding({ id: r.id, action: 'approve' });
                      setCode(r.code);
                    }}
                  >
                    <Icon name="check" size={18} /> Approve
                  </button>
                  <button
                    className="btn btn-danger-outline btn-small"
                    onClick={() => {
                      setDeciding({ id: r.id, action: 'decline' });
                      setReason('');
                    }}
                  >
                    <Icon name="x" size={18} /> Decline
                  </button>
                </div>
              )}
              {deciding?.id === r.id && deciding.action === 'approve' && (
                <ActionForm
                  title={`Approve ${r.name}?`}
                  explanation={`This adds the organization and creates an account for ${r.contactName} (${r.contactEmail}), who can sign in straight away.${r.type === 'AUTHORITY' ? ' For a government office, set its area afterwards in “Government offices and their areas” below.' : ''}`}
                  submitLabel="Approve and add"
                  onCancel={() => setDeciding(null)}
                  onSubmit={async () => {
                    await post(`/organization-requests/${r.id}/approve`, code.trim() && code.trim() !== r.code ? { code: code.trim() } : {});
                    setDeciding(null);
                    toast({ title: `✓ ${r.name} added`, body: `${r.contactName} can sign in now.` });
                    await requests.reload();
                    onChanged();
                  }}
                >
                  <Field label="Short code" hint="Change it only if the proposed code is already taken.">
                    <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                  </Field>
                </ActionForm>
              )}
              {deciding?.id === r.id && deciding.action === 'decline' && (
                <ActionForm
                  title={`Decline ${r.name}?`}
                  explanation="The applicant sees your reason when they check their request and can send a new one."
                  submitLabel="Decline"
                  danger
                  onCancel={() => setDeciding(null)}
                  onSubmit={async () => {
                    await post(`/organization-requests/${r.id}/decline`, { reason: reason.trim() });
                    setDeciding(null);
                    toast({ title: 'Request declined', body: 'The applicant can see why.', tone: 'info' });
                    await requests.reload();
                  }}
                >
                  <Field label="Why is it declined?" hint="Be specific, e.g. “The authorization letter is not signed.”">
                    <textarea rows={3} required minLength={10} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{tab === 'PENDING' ? 'No organizations are waiting.' : 'Nothing here yet.'}</Empty>
      )}
    </section>
  );
}
