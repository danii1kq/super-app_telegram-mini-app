import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Suspense, useCallback, useRef, useState, type CSSProperties } from 'react';
import { Icon, ScreenSkeleton } from '@/shared/ui';
import { useT, type DictKey } from '@/shared/i18n';
import { warmTab } from './warmup';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import { useViewport } from '@/shared/useViewport';
import { feedTabLocation, newTabMemory, TabMemoryContext, useTabScroll } from './tabMemory';
import { useTabSwipe } from './tabSwipe';

const TABS: readonly { to: string; label: DictKey; icon: string }[] = [
  { to: '/feed', label: 'feed', icon: 'dynamic_feed' },
  { to: '/today', label: 'todayNav', icon: 'schedule' },
  { to: '/calendar', label: 'calendar', icon: 'calendar_month' },
  { to: '/apps', label: 'apps', icon: 'apps' },
  { to: '/profile', label: 'settings', icon: 'settings' },
];

/**
 * Core sections keep the tabs; catalogue applications own their screen.
 *
 * A phone gets the bottom bar. A tablet and a desktop get a left rail instead:
 * the same destinations, but the bottom of a wide window is the worst place
 * to put navigation, and a rail leaves the full height to the content.
 */
export function AppShell() {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const viewport = useViewport();
  const [memory] = useState(newTabMemory);
  const content = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const path = location.pathname;
  const tabIndex = TABS.findIndex(item => item.to === path);
  let tab = path === '/feed' ? feedTabLocation(location.search) : TABS[tabIndex]?.to;
  if (location.hash || path === '/calendar' && (location.search || location.state?.workDeadline || location.state?.createDayEvent)) tab = undefined;
  const capture = useTabScroll(memory, tab, path, content);
  const feedTo = path === '/feed' ? tab ?? path : memory.feedTo;
  const insideApp = location.pathname.startsWith('/apps/');
  const hideTabs = insideApp;
  const rail = !hideTabs && viewport !== 'mobile';
  const wide = viewport === 'desktop';
  const swipeTo = useCallback((step: number) => {
    const target = TABS[tabIndex + step]?.to;
    if (!target) return;
    capture.current?.();
    navigate(target === '/feed' ? feedTo : target);
  }, [capture, feedTo, navigate, tabIndex]);
  useTabSwipe(shell, viewport === 'mobile' && Boolean(tab) && tabIndex >= 0, swipeTo);

  return (
    <TabMemoryContext.Provider value={memory}><div
      ref={shell}
      className="flex min-h-screen flex-col bg-page"
      onClickCapture={() => capture.current?.()}
      style={{
        '--tabbar-space': hideTabs || rail ? '0px' : 'calc(3.5rem + var(--safe-bottom))',
        '--rail-space': rail ? (wide ? '15rem' : '5.5rem') : '0px',
      } as CSSProperties}
    >
      {rail ? (
        <nav
          aria-label={t('apps')}
          className="fixed inset-y-0 start-0 z-40 flex flex-col gap-1 overflow-y-auto border-e border-line bg-surface px-2 pb-3"
          style={{ width: 'var(--rail-space)', paddingTop: 'calc(var(--safe-top) + .75rem)' }}
        >
          <span className={`flex items-center gap-2 px-2 pb-2 text-headline-md font-bold tracking-[-0.03em] text-ink ${wide ? '' : 'justify-center'}`}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-surface">
              <Icon name="apps" size={22} />
            </span>
            {wide ? <span className="truncate">SruNal</span> : null}
          </span>
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to === '/feed' ? feedTo : tab.to}
              onPointerEnter={event => { if (event.pointerType === 'mouse') warmTab(tab.to); }}
              onFocus={() => warmTab(tab.to)}
              onPointerDown={() => warmTab(tab.to)}
              aria-label={t(tab.label)}
              className={({ isActive }) =>
                `group flex min-h-11 items-center gap-2.5 rounded-[13px] px-2.5 text-body-secondary-strong transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
                  isActive ? 'bg-accent-soft text-accent ring-1 ring-accent/12 ring-inset' : 'text-ink/65 hover:bg-neutral-soft/70'
                } ${wide ? '' : 'justify-center'}`
              }
            >
              <span className="motion-tab flex size-7 shrink-0 items-center justify-center rounded-[9px] group-aria-[current=page]:bg-accent group-aria-[current=page]:text-surface">
                <Icon name={tab.icon} size={19} />
              </span>
              {wide ? <span className="truncate">{t(tab.label)}</span> : null}
            </NavLink>
          ))}
        </nav>
      ) : null}

      <div ref={content} className={`flex min-h-screen min-w-0 flex-1 flex-col ${/^\/(posts|people)\/|^\/apps\/(art\/post|work\/task|pulse\/meetings)\//.test(path) ? 'route-detail' : ''}`} style={{ paddingInlineStart: 'var(--rail-space)' }}>
        {/* The chrome stays mounted while a screen loads: only the content area
            swaps, so the navigation never blinks out from under the finger. */}
        <RouteErrorBoundary>
          <Suspense fallback={<ScreenSkeleton path={location.pathname} />}>
            <Outlet />
          </Suspense>
        </RouteErrorBoundary>
      </div>

      {hideTabs || rail ? null : (
        <nav data-bottom-navigation
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/90 shadow-[0_-6px_18px_#1725540d] backdrop-blur-xl"
          style={{ paddingBottom: 'var(--safe-bottom)' }}
        >
          <div className="mx-auto flex w-full max-w-[480px] items-stretch">
            {TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to === '/feed' ? feedTo : tab.to}
                onPointerEnter={event => { if (event.pointerType === 'mouse') warmTab(tab.to); }}
                onFocus={() => warmTab(tab.to)}
                onPointerDown={() => warmTab(tab.to)}
                className={({ isActive }) =>
                  `group flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[14px] py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ${
                    isActive ? 'text-accent' : 'text-ink/65 hover:text-ink'
                  }`
                }
              >
                <span className="motion-tab flex h-6 w-12 items-center justify-center rounded-full group-aria-[current=page]:bg-accent group-aria-[current=page]:text-surface group-aria-[current=page]:shadow-[0_2px_8px_#17255426]">
                  <Icon name={tab.icon} size={19} />
                </span>
                <span className="max-w-full truncate px-0.5 text-[11px] leading-4 font-medium group-aria-[current=page]:font-semibold">{t(tab.label)}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div></TabMemoryContext.Provider>
  );
}
