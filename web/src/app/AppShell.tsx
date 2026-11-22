import { matchPath, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Suspense, useEffect, type CSSProperties } from 'react';
import { Icon, ScreenSkeleton } from '@/shared/ui';
import { useT, type DictKey } from '@/shared/i18n';
import { useViewport } from '@/shared/useViewport';

const TABS: readonly { to: string; label: DictKey; icon: string }[] = [
  { to: '/feed', label: 'feed', icon: 'dynamic_feed' },
  { to: '/calendar', label: 'calendar', icon: 'calendar_month' },
  { to: '/apps', label: 'apps', icon: 'apps' },
  { to: '/profile', label: 'settings', icon: 'settings' },
];

function TabLinks({ layout }: { layout: 'dock' | 'compact' | 'wide' }) {
  const t = useT();
  const dock = layout === 'dock';
  const wide = layout === 'wide';
  const arrangement = dock
    ? 'flex-col justify-center gap-0.5 px-0.5 text-[11px] leading-[14px]'
    : wide ? 'justify-start gap-3 px-2.5 text-body-secondary' : 'justify-center';

  return TABS.map((tab) => (
    <NavLink
      key={tab.to}
      to={tab.to}
      aria-label={t(tab.label)}
      className={`motion-tap group flex min-h-11 min-w-0 items-center rounded-[15px] font-medium text-ink-2 hover:bg-neutral-soft hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ${arrangement}`}
    >
      <span className={`flex shrink-0 items-center justify-center group-aria-[current=page]:bg-accent group-aria-[current=page]:text-accent-ink motion-safe:transition-colors ${dock ? 'h-7 w-8 rounded-[9px]' : 'size-8 rounded-[10px]'}`}>
        <Icon name={tab.icon} size={19} />
      </span>
      {layout === 'compact' ? null : <span className="max-w-full truncate">{t(tab.label)}</span>}
    </NavLink>
  ));
}

/**
 * Core sections keep the tabs; catalogue applications own their screen.
 *
 * A phone gets the bottom bar. A tablet and a desktop get a left rail instead:
 * the same four destinations, but the bottom of a wide window is the worst place
 * to put navigation, and a rail leaves the full height to the content.
 */
export function AppShell() {
  const t = useT();
  const location = useLocation();
  const viewport = useViewport();
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  const hideTabs = Boolean(matchPath('/apps/*', location.pathname)?.params['*']);
  const rail = !hideTabs && viewport !== 'mobile';
  const wide = viewport === 'desktop';

  return (
    <div
      className="app-shell flex min-h-screen flex-col bg-page"
      style={{
        '--tabbar-space': hideTabs || rail ? '0px' : 'calc(var(--app-dock-height) + var(--app-dock-bottom))',
        '--rail-space': rail ? (wide ? '15rem' : '5.5rem') : '0px',
      } as CSSProperties}
    >
      {rail ? (
        <nav
          aria-label={t('apps')}
          className="fixed inset-y-0 start-0 z-40 flex flex-col gap-1 overflow-y-auto border-e border-line bg-surface px-2 pb-3"
          style={{ width: 'var(--rail-space)', paddingTop: 'calc(var(--safe-top) + .75rem)' }}
        >
          <span className={`mb-3 flex min-h-11 items-center gap-3 border-b border-line px-2.5 pb-3 text-headline-md font-bold tracking-[-0.045em] text-ink ${wide ? '' : 'justify-center'}`}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink shadow-sm shadow-accent/30">
              <Icon name="apps" size={21} />
            </span>
            {wide ? <span className="truncate">SruNal</span> : null}
          </span>
          <TabLinks layout={wide ? 'wide' : 'compact'} />
        </nav>
      ) : null}

      <div className="flex min-h-screen min-w-0 flex-1 flex-col" style={{ paddingInlineStart: 'var(--rail-space)' }}>
        {/* The chrome stays mounted while a screen loads: only the content area
            swaps, so the navigation never blinks out from under the finger. */}
        <Suspense fallback={<ScreenSkeleton />}>
          <Outlet />
        </Suspense>
      </div>

      {hideTabs || rail ? null : (
        <nav aria-label="SruNal" className="app-dock">
          <TabLinks layout="dock" />
        </nav>
      )}
    </div>
  );
}
