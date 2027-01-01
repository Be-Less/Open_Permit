import { Link } from 'react-router';
import type { Permit } from '../api/types';
import { formatDate, WORK_TYPE } from '../lib/labels';
import { Empty, StatusBadge } from './ui';

export function PermitList({ permits, empty }: { permits: Permit[]; empty: string }) {
  if (permits.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="list">
      {permits.map((p) => (
        <li key={p.id}>
          <Link to={`/permits/${p.id}`} className="list-item">
            <div>
              <strong>{p.projectName}</strong>
              <div className="muted small">
                {p.permitNumber} · {WORK_TYPE[p.workType]} · {p.roadName}
              </div>
              <div className="muted small">
                {formatDate(p.startDate)} – {formatDate(p.endDate)} · {p.applicantOrganization.name}
              </div>
            </div>
            <StatusBadge status={p.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
