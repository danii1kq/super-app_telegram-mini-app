import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Suspense, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Icon, ScreenSkeleton } from '@/shared/ui';
import { useT, type DictKey } from '@/shared/i18n';
import { warmTab } from './warmup';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import { useViewport } from '@/shared/useViewport';
import { feedTabLocation, newTabMemory, TabMemoryContext, useTabScroll } from './tabMemory';
import { useTabSwipe } from './tabSwipe';
import { WinterContext, useWinterTheme } from './winterTheme';

const TABS: readonly { to: string; label: DictKey; icon: string }[] = [
  { to: '/feed', label: 'feed', icon: 'dynamic_feed' },
  { to: '/today', label: 'todayNav', icon: 'schedule' },
  { to: '/calendar', label: 'calendar', icon: 'calendar_month' },
  { to: '/apps', label: 'apps', icon: 'apps' },
  { to: '/profile', label: 'settings', icon: 'settings' },
];
const tabAt = (path: string) => TABS.findIndex(tab => tab.to === path);
const tabPosition = (index: number) => `translateX(${index * 100}%)`;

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
  const winter = useWinterTheme();
  const [memory] = useState(newTabMemory);
  const content = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const slide = useRef<Animation>(undefined);
  const incoming = useRef<{ target: string; step: number }>(undefined);
  const path = location.pathname;
  const tabIndex = tabAt(path);
  let tab = path === '/feed' ? feedTabLocation(location.search) : TABS[tabIndex]?.to;
  if (location.hash || path === '/calendar' && (location.search || location.state?.workDeadline || location.state?.createDayEvent)) tab = undefined;
  const capture = useTabScroll(memory, tab, path, content);
  const feedTo = path === '/feed' ? tab ?? path : memory.feedTo;
  const insideApp = location.pathname.startsWith('/apps/');
  const hideTabs = insideApp;
  const rail = !hideTabs && viewport !== 'mobile';
  const wide = viewport === 'desktop';
  useLayoutEffect(() => {
    const release = () => {
      if (memory.postDraft) memory.postDraft.set({ text: '', file: null });
      memory.postDraft = undefined;
    };
    window.addEventListener('pagehide', release);
    return () => window.removeEventListener('pagehide', release);
  }, [memory]);
  const mobile = viewport === 'mobile';
  const gesture = useMemo(() => {
    const warmed = new Set<string>();
    let origin: number | undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    return {
      onStart() {
        slide.current?.cancel();
        origin = undefined;
        warmed.clear();
      },
      onDrag(dx: number, width: number) {
        const index = tabAt(window.location.pathname);
        if (index < 0) return;
        const neighbor = index + (dx < 0 ? 1 : -1);
        const target = TABS[neighbor]?.to;
        if (target && !warmed.has(target)) {
          warmed.add(target);
          warmTab(target);
        }
        const indicator = marker.current;
        if (!indicator || reduced.matches) return;
        if (origin === undefined) {
          const transform = getComputedStyle(indicator).transform;
          origin = transform === 'none' ? index : new DOMMatrixReadOnly(transform).m41 / (indicator.offsetWidth || 1);
          indicator.style.transition = 'none';
        }
        const progress = Math.min(1, Math.abs(dx) / (width * .2));
        indicator.style.transform = tabPosition(origin + ((target ? neighbor : index) - origin) * (target ? progress : 0));
      },
      onFinish(step: number) {
        const index = tabAt(window.location.pathname);
        const target = step && index >= 0 ? TABS[index + step]?.to : undefined;
        const indicator = marker.current;
        if (indicator) {
          indicator.style.removeProperty('transition');
          indicator.style.transform = tabPosition(target ? index + step : Math.max(index, 0));
        }
        if (!target) return;
        capture.current?.();
        incoming.current = { target, step };
        navigate(target === '/feed' ? feedTo : target);
      },
    };
  }, [capture, feedTo, navigate]);
  useTabSwipe(shell, mobile && Boolean(tab) && tabIndex >= 0, gesture);

  useLayoutEffect(() => {
    const indicator = marker.current;
    if (indicator) {
      indicator.style.removeProperty('transition');
      indicator.style.transform = tabPosition(tabIndex);
    }
    const transition = incoming.current;
    incoming.current = undefined;
    if (!mobile || transition?.target !== path || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const body = content.current?.querySelector(':scope > main, :scope > .load-frame > .load-body');
    slide.current = body?.animate?.([
      { transform: `translateX(${transition.step * 12}px)`, opacity: .92 },
      { transform: 'translateX(0)', opacity: 1 },
    ], { duration: 150, easing: 'cubic-bezier(.23, 1, .32, 1)' });
    return () => slide.current?.cancel();
  }, [location.key, mobile, path, tabIndex]);

  return (
    <WinterContext.Provider value={winter}>
    <TabMemoryContext.Provider value={memory}><div
      ref={shell}
      data-winter={winter.year && winter.enabled && tabIndex >= 0 ? path.slice(1) : undefined}
      className="flex min-h-screen flex-col bg-page"
      onClickCapture={event => {
        capture.current?.();
        if (event.target instanceof Element && event.target.closest('[data-bottom-navigation] a')) {
          incoming.current = undefined;
          slide.current?.cancel();
        }
      }}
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

      <div ref={content} className={`flex min-h-screen min-w-0 flex-1 flex-col ${mobile && tabIndex >= 0 ? 'overflow-x-clip' : ''} ${/^\/(posts|people)\/|^\/apps\/(art\/post|work\/task|pulse\/meetings)\//.test(path) ? 'route-detail' : ''}`} style={{ paddingInlineStart: 'var(--rail-space)' }}>
        {/* The chrome stays mounted while a screen loads: only the content area
            swaps, so the navigation never blinks out from under the finger. */}
        <RouteErrorBoundary>
          <Suspense key={TABS[tabIndex]?.to} fallback={<ScreenSkeleton path={location.pathname} />}>
            <Outlet />
          </Suspense>
        </RouteErrorBoundary>
      </div>

      {hideTabs || rail ? null : (
        <nav data-bottom-navigation
          className="fixed inset-x-0 bottom-0 z-40 touch-pan-y border-t border-line bg-surface/90 shadow-[0_-6px_18px_#1725540d] backdrop-blur-xl"
          style={{ paddingBottom: 'var(--safe-bottom)' }}
        >
          <div className="relative mx-auto flex w-full max-w-[480px] items-stretch">
            {tabIndex >= 0 && <span ref={marker} aria-hidden="true" className="tab-swipe-marker pointer-events-none absolute start-0 top-1.5 flex w-1/5 justify-center">
              <span className="h-6 w-12 rounded-full bg-accent-soft" />
            </span>}
            {TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to === '/feed' ? feedTo : tab.to}
                onPointerEnter={event => { if (event.pointerType === 'mouse') warmTab(tab.to); }}
                onFocus={() => warmTab(tab.to)}
                onPointerDown={() => warmTab(tab.to)}
                className={({ isActive }) =>
                  `group relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[14px] py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ${
                    isActive ? 'text-accent' : 'text-ink/65 hover:text-ink'
                  }`
                }
              >
                <span className={`motion-tab flex h-6 w-12 items-center justify-center rounded-full ${tabIndex < 0 ? 'group-aria-[current=page]:bg-accent-soft' : ''}`}>
                  <Icon name={tab.icon} size={19} />
                </span>
                <span className="max-w-full truncate px-0.5 text-[11px] leading-4 font-medium group-aria-[current=page]:font-semibold">{t(tab.label)}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div></TabMemoryContext.Provider>
    </WinterContext.Provider>
  );
}
