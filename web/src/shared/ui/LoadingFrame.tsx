export function LoadingFrame({ path, label, children }: {
  path: string;
  label: string;
  children?: import('react').ReactNode;
}) {
  const feed = path === '/' || path === '/feed';
  return <div className="load-frame" role="status" aria-label={label}>
    <div className="load-head" aria-hidden="true"><i /></div>
    <div className="load-body">
      {children ?? (path.split('?')[0] === '/calendar'
        ? <div className="load-month" aria-hidden="true">{Array.from({ length: 35 }, (_, i) => <i key={i} />)}</div>
        : <div aria-hidden="true" className="grid gap-3"><div className={feed ? 'load-post' : 'load-row'} /><div className={feed ? 'load-post' : 'load-row'} /></div>)}
    </div>
  </div>;
}
