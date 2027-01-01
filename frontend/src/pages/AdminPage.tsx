import { useState } from 'react';
import { get, patch, post, put } from '../api/client';
import type { JurisdictionArea, JurisdictionLevel, MemberRequest, Organization, Paginated } from '../api/types';
import { ShapesMap } from '../components/Maps';
import { extractArea } from '../lib/geojson';
import { ActionForm, Empty, ErrorBox, Field, Loading, Notice } from '../components/ui';
import { formatDateTime, LEVEL, ORG_TYPE } from '../lib/labels';
import { useLoad } from '../lib/useLoad';

interface PendingRequest extends MemberRequest {
  organizationName: string;
}

/** Join requests waiting for an administrator, across all organizations. */
async function loadPending(): Promise<PendingRequest[]> {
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
        <p className="muted">Nobody is waiting. 👍</p>
      )}
    </>
  );
}

export function AdminPage() {
  const organizations = useLoad(() => get<Paginated<Organization>>('/organizations?limit=100&sortBy=name&sortOrder=asc'));
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', type: 'UTILITY_PROVIDER' });
  const [message, setMessage] = useState<string | null>(null);

  return (
    <>
      <h1>Offices & users</h1>
      {message && <Notice tone="success">{message}</Notice>}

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
              ➕ Add an organization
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
