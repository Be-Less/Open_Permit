import { useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api/client';
import type { Paginated, Permit, PermitStatus } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { PermitList } from '../components/PermitList';
import { ErrorBox, Loading } from '../components/ui';
import { STATUS } from '../lib/labels';
import { useLoad } from '../lib/useLoad';

const FILTERS: { label: string; status?: PermitStatus }[] = [
  { label: 'All' },
  { label: STATUS.DRAFT.label, status: 'DRAFT' },
  { label: STATUS.SUBMITTED.label, status: 'SUBMITTED' },
  { label: STATUS.UNDER_REVIEW.label, status: 'UNDER_REVIEW' },
  { label: STATUS.REQUESTED_MODIFICATION.label, status: 'REQUESTED_MODIFICATION' },
  { label: STATUS.APPROVED.label, status: 'APPROVED' },
  { label: STATUS.IN_PROGRESS.label, status: 'IN_PROGRESS' },
  { label: STATUS.COMPLETED.label, status: 'COMPLETED' },
];

export function PermitsPage() {
  const { has } = useAuth();
  const [status, setStatus] = useState<PermitStatus | undefined>();
  const [search, setSearch] = useState('');
  const { data, error, loading } = useLoad(
    () =>
      get<Paginated<Permit>>(
        `/permits?limit=100${status ? `&status=${status}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`,
      ),
    [status, search],
  );

  return (
    <>
      <div className="page-head">
        <h1>{has('UTILITY_PROVIDER') ? 'My applications' : has('AUTHORITY') ? 'Applications for our area' : 'Applications'}</h1>
        {has('UTILITY_PROVIDER') && (
          <Link to="/permits/new" className="btn btn-primary">
            ➕ New application
          </Link>
        )}
      </div>
      <div className="filters">
        {FILTERS.filter((f) => f.status !== 'DRAFT' || has('UTILITY_PROVIDER')).map((f) => (
          <button
            key={f.label}
            className={`chip ${status === f.status ? 'chip-on' : ''}`}
            onClick={() => setStatus(f.status)}
          >
            {f.label}
          </button>
        ))}
        <input
          className="search"
          placeholder="Search by name, road or number…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : (
        <section className="card">
          <p className="muted small">{data?.meta.total ?? 0} found</p>
          <PermitList permits={data?.data ?? []} empty="No permits match." />
        </section>
      )}
    </>
  );
}
