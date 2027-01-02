import { useNavigate } from 'react-router';
import { get, post } from '../api/client';
import type { AppNotification, Paginated } from '../api/types';
import { Empty, ErrorBox, Loading } from '../components/ui';
import { formatDateTime } from '../lib/labels';
import { linkFor } from '../lib/notices';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';

export function NotificationsPage() {
  const navigate = useNavigate();
  usePageTitle('Notices');
  const { data, error, loading, reload } = useLoad(() =>
    get<Paginated<AppNotification> & { unreadCount: number }>('/notifications?limit=100'),
  );

  async function open(n: AppNotification) {
    if (!n.readAt) await post(`/notifications/${n.id}/read`).catch(() => undefined);
    const link = linkFor(n);
    if (link) navigate(link);
    else void reload();
  }

  return (
    <>
      <div className="page-head">
        <h1>Notices</h1>
        {data && data.unreadCount > 0 && (
          <button className="btn btn-ghost" onClick={() => post('/notifications/read-all').then(reload)}>
            Mark all as read
          </button>
        )}
      </div>
      <ErrorBox message={error} />
      {loading && !data ? (
        <Loading />
      ) : data && data.data.length > 0 ? (
        <section className="card">
          <ul className="list">
            {data.data.map((n) => (
              <li key={n.id}>
                <button className={`list-item notification ${n.readAt ? '' : 'unread'}`} onClick={() => open(n)}>
                  <div>
                    <strong>{n.title}</strong>
                    <div className="small">{n.body}</div>
                    <div className="muted small">{formatDateTime(n.createdAt)}</div>
                  </div>
                  {!n.readAt && <span className="dot" aria-label="unread" />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Empty>No notices yet. You will be told here when something needs your attention.</Empty>
      )}
    </>
  );
}
