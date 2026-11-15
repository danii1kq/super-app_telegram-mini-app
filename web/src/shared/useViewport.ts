import { useEffect, useState } from 'react';

export type Viewport = 'mobile' | 'tablet' | 'desktop';

const QUERIES: readonly [Viewport, string][] = [
  ['desktop', '(min-width: 1200px)'],
  ['tablet', '(min-width: 768px)'],
];

function read(): Viewport {
  if (typeof window === 'undefined') return 'mobile';
  for (const [name, query] of QUERIES) {
    if (window.matchMedia(query).matches) return name;
  }
  return 'mobile';
}

/** The current breakpoint. Mobile is the default, so a phone never waits. */
export function useViewport(): Viewport {
  const [viewport, setViewport] = useState<Viewport>(read);
  useEffect(() => {
    const lists = QUERIES.map(([, query]) => window.matchMedia(query));
    const onChange = () => setViewport(read());
    for (const list of lists) list.addEventListener('change', onChange);
    return () => {
      for (const list of lists) list.removeEventListener('change', onChange);
    };
  }, []);
  return viewport;
}
