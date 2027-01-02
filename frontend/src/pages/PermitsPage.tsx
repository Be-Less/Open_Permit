import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { get } from '../api/client';
import type { Paginated, Permit, PermitStatus } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Icon } from '../components/Icon';
import { PermitList } from '../components/PermitList';
import { ErrorBox, Loading } from '../components/ui';
import { STATUS } from '../lib/labels';
import { useDebounced } from '../lib/useDebounced';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';

/** The API's page size limit: the newest this many are filtered here. */
const LOADED = 100;

/** `key` is what links use: /permits?show=waiting. */
const FILTERS: { key: string; label: string; statuses: PermitStatus[] | null; draftsOnly?: boolean }[] = [
  { key: 'all', label: 'All', statuses: null },
  { key: 'draft', label: STATUS.DRAFT.label, statuses: ['DRAFT'], draftsOnly: true },
  { key: 'waiting', label: 'Waiting for approval', statuses: ['SUBMITTED', 'UNDER_REVIEW', 'REQUESTED_MODIFICATION'] },
  { key: 'approved', label: STATUS.APPROVED.label, statuses: ['APPROVED'] },
  { key: 'progress', label: STATUS.IN_PROGRESS.label, statuses: ['IN_PROGRESS'] },
  { key: 'finished', label: STATUS.COMPLETED.label, statuses: ['COMPLETED'] },
  { key: 'closed', label: 'Rejected or withdrawn', statuses: ['REJECTED', 'CANCELLED'] },
];

/** Whether a permit matches every word typed, in any of the fields people search by. */
function matches(permit: Permit, words: string[]): boolean {
  const text = [permit.projectName, permit.roadName, permit.permitNumber, permit.applicantOrganization.name]
    .join(' ')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

export function PermitsPage() {
  const { has } = useAuth();
  const [params, setParams] = useSearchParams();
  const filter = Math.max(0, FILTERS.findIndex((f) => f.key === params.get('show')));
  const setFilter = (i: number) => setParams(i === 0 ? {} : { show: FILTERS[i].key }, { replace: true });
  const title = has('UTILITY_PROVIDER') ? 'My applications' : has('AUTHORITY') ? 'Applications for our area' : 'Applications';
  usePageTitle(title);
  const [query, setQuery] = useState('');
  const search = useDebounced(query, 200);
  const { data, error, loading } = useLoad(() =>
    get<Paginated<Permit>>(`/permits?limit=${LOADED}&sortBy=createdAt&sortOrder=desc`),
  );

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (data?.data ?? []).filter((p) => matches(p, words));
  const inFilter = (i: number) => {
    const statuses = FILTERS[i].statuses;
    return statuses ? found.filter((p) => statuses.includes(p.status)) : found;
  };
  const shown = inFilter(filter);

  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
        {has('UTILITY_PROVIDER') && (
          <Link to="/permits/new" className="btn btn-primary">
            <Icon name="plus" /> New application
          </Link>
        )}
      </div>
      <div className="search-box">
        <Icon name="search" />
        <input
          type="search"
          placeholder="Search by name, road, permit number or organization…"
          aria-label="Search applications"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="filters" role="tablist">
        {FILTERS.map((f, i) =>
          f.draftsOnly && !has('UTILITY_PROVIDER') ? null : (
            <button
              key={f.label}
              role="tab"
              aria-selected={filter === i}
              className={`chip ${filter === i ? 'chip-on' : ''} ${inFilter(i).length === 0 ? 'chip-empty' : ''}`}
              onClick={() => setFilter(i)}
            >
              {f.label} <span className="chip-count">{inFilter(i).length}</span>
            </button>
          ),
        )}
      </div>
      <ErrorBox message={error} />
      {loading && !data ? (
        <section className="card">
          <Loading what="Loading applications" />
        </section>
      ) : (
        <section className="card">
          <p className="muted small">
            {shown.length} {shown.length === 1 ? 'application' : 'applications'}
            {words.length > 0 && ` matching “${search}”`}
            {data && data.meta.total > LOADED && ` · searching the newest ${LOADED} of ${data.meta.total}`}
          </p>
          <PermitList
            permits={shown}
            empty={words.length > 0 ? 'Nothing matches your search. Try fewer words.' : 'No applications here yet.'}
          />
        </section>
      )}
    </>
  );
}
