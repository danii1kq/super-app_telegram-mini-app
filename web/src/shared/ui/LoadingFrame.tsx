import type { ReactNode } from 'react';

export function LoadingFrame({ path, label, children }: {
  path: string;
  label: string;
  children?: ReactNode;
}) {
  const pathname = path.split('?')[0];
  const feed = pathname === '/' || pathname === '/feed';
  const calendar = pathname === '/calendar' || pathname === '/apps/day';
  return <div className="load-frame" role={children ? undefined : 'status'} aria-label={children ? undefined : label}>
    <div className="load-head" aria-hidden="true"><i /></div>
    <div className="load-body">
      {children ?? (calendar
        ? <div className="load-month" aria-hidden="true">{Array.from({ length: 35 }, (_, i) => <i key={i} />)}</div>
        : <div className="load-list" aria-hidden="true">
          {feed && <div className="load-feed-controls"><i /><i /></div>}
          <div className={feed ? 'load-post' : 'load-row'} />
          <div className={feed ? 'load-post' : 'load-row'} />
        </div>)}
    </div>
  </div>;
}
