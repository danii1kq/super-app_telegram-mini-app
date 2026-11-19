import { NavLink, Outlet, useLocation } from 'react-router-dom';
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
  const insideApp = location.pathname.startsWith('/apps/');
  const hideTabs = insideApp;
  const rail = !hideTabs && viewport !== 'mobile';
  const wide = viewport === 'desktop';

  return (
    <div
      className="flex min-h-screen flex-col bg-page"
      style={{
        '--tabbar-space': hideTabs || rail ? '0px' : 'calc(3.5rem + var(--safe-bottom))',
        '--rail-space': rail ? (wide ? '15rem' : '5.5rem') : '0px',
      } as CSSProperties}
    >
      {rail ? (
        <nav
          aria-label={t('apps')}
          className="fixed inset-y-0 left-0 z-40 flex flex-col gap-1 border-r border-line bg-surface/95 px-2 py-3 backdrop-blur-xl"
          style={{ width: wide ? '15rem' : '5.5rem' }}
        >
          <span className={`flex items-center gap-2 px-2 pb-2 text-headline-md text-ink ${wide ? '' : 'justify-center'}`}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Icon name="apps" size={22} />
            </span>
            {wide ? <span className="truncate">SruNal</span> : null}
          </span>
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-xl px-3 text-body-secondary-strong transition-colors ${
                  isActive ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-neutral-soft/60'
                } ${wide ? '' : 'justify-center'}`
              }
            >
              <Icon name={tab.icon} size={22} />
              {wide ? <span className="truncate">{t(tab.label)}</span> : null}
            </NavLink>
          ))}
        </nav>
      ) : null}

      <div className="flex min-h-screen flex-1 flex-col" style={{ paddingLeft: 'var(--rail-space)' }}>
        {/* The chrome stays mounted while a screen loads: only the content area
            swaps, so the navigation never blinks out from under the finger. */}
        <Suspense fallback={<ScreenSkeleton />}>
          <Outlet />
        </Suspense>
      </div>

      {hideTabs || rail ? null : (
        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-xl"
          style={{ paddingBottom: 'var(--safe-bottom)' }}
        >
          <div className="mx-auto flex w-full max-w-[480px] items-stretch">
            {TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                className={({ isActive }) =>
                  `group flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 transition-colors ${
                    isActive ? 'text-accent' : 'text-ink-2'
                  }`
                }
              >
                <span className="flex h-6 w-12 items-center justify-center rounded-full transition-colors group-aria-[current=page]:bg-accent-soft">
                  <Icon name={tab.icon} size={22} />
                </span>
                <span className="text-[11px] font-medium">{t(tab.label)}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
