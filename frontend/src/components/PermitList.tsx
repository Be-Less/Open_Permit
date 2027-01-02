import { Link } from 'react-router';
import type { Permit } from '../api/types';
import { formatDate, STATUS, WORK_TYPE } from '../lib/labels';
import { scheduleNote } from '../lib/when';
import { WORK_ICON } from '../lib/workTypes';
import { Icon } from './Icon';
import { Tracker } from './Tracker';
import { Empty, StatusBadge } from './ui';

/** Whether the dates still matter enough to count them down (or up). */
const SCHEDULED = new Set(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'REQUESTED_MODIFICATION', 'APPROVED', 'IN_PROGRESS']);

export function PermitList({ permits, empty, showApplicant = true }: { permits: Permit[]; empty: string; showApplicant?: boolean }) {
  if (permits.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="list permit-list">
      {permits.map((p) => (
        <li key={p.id}>
          <Link to={`/permits/${p.id}`} className={`list-item permit-row tone-${STATUS[p.status].tone}`}>
            <span className="work-avatar" title={WORK_TYPE[p.workType]}>
              <Icon name={WORK_ICON[p.workType]} size={22} />
            </span>
            <div className="permit-main">
              <strong>{p.projectName}</strong>
              <div className="meta">
                <span>{p.permitNumber}</span>
                <span>{WORK_TYPE[p.workType]}</span>
                <span>
                  <Icon name="mapPin" size={15} /> {p.roadName}
                </span>
              </div>
              <div className="meta">
                <span>
                  <Icon name="calendar" size={15} /> {formatDate(p.startDate)} – {formatDate(p.endDate)}
                </span>
                {SCHEDULED.has(p.status) && <span className="when">{scheduleNote(p.startDate, p.endDate)}</span>}
                {showApplicant && (
                  <span>
                    <Icon name="building" size={15} /> {p.applicantOrganization.name}
                  </span>
                )}
              </div>
            </div>
            <div className="list-side">
              <StatusBadge status={p.status} />
              <Tracker status={p.status} compact />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
