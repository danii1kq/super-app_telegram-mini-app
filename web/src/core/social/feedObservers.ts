type IntersectionCallback = (entry: IntersectionObserverEntry) => void;
type Registration = { callback: IntersectionCallback; threshold: number };
type IntersectionGroup = {
  observer: IntersectionObserver;
  registrations: Map<Element, Registration>;
  thresholds: number[];
};

const intersectionGroups = new Map<string, IntersectionGroup>();
const resizeCallbacks = new Map<Element, Set<() => void>>();
let sharedResize: ResizeObserver | undefined;

function syncIntersections(rootMargin: string, group: IntersectionGroup) {
  const thresholds = [...new Set([0, ...[...group.registrations.values()].map(item => item.threshold)])].sort((a, b) => a - b);
  if (thresholds.length === group.thresholds.length && thresholds.every((value, index) => value === group.thresholds[index])) {
    // A second card can have the same threshold as the first. It still needs to
    // be attached to the existing native observer.
    for (const target of group.registrations.keys()) group.observer.observe(target);
    return;
  }
  const previous = group.observer;
  group.observer = new IntersectionObserver((entries) => {
    for (const entry of entries) group.registrations.get(entry.target)?.callback(entry);
  }, { rootMargin, threshold: thresholds });
  group.thresholds = thresholds;
  for (const target of group.registrations.keys()) group.observer.observe(target);
  previous.disconnect();
}

/**
 * One native observer covers every card with the same viewport margins. Its
 * threshold list is the union of the card thresholds; each callback still
 * applies only its own card's exact threshold.
 */
export function observeFeedIntersection(
  target: Element,
  callback: IntersectionCallback,
  { rootMargin = '0px', threshold = 0 }: { rootMargin?: string; threshold?: number } = {},
): () => void {
  let group = intersectionGroups.get(rootMargin);
  if (!group) {
    group = {
      observer: new IntersectionObserver(() => {}, { rootMargin }),
      registrations: new Map(),
      thresholds: [],
    };
    intersectionGroups.set(rootMargin, group);
  }
  group.registrations.set(target, { callback, threshold });
  syncIntersections(rootMargin, group);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (group.registrations.get(target)?.callback !== callback) return;
    group.observer.unobserve(target);
    group.registrations.delete(target);
    syncIntersections(rootMargin, group);
    if (group.registrations.size === 0) {
      group.observer.disconnect();
      if (intersectionGroups.get(rootMargin) === group) intersectionGroups.delete(rootMargin);
    }
  };
}

/** All cards, headers and navigation bars use the same native ResizeObserver. */
export function observeFeedResize(target: Element, callback: () => void): () => void {
  if (!sharedResize) {
    sharedResize = new ResizeObserver((entries) => {
      for (const entry of entries) {
        for (const callback of resizeCallbacks.get(entry.target) ?? []) callback();
      }
    });
  }
  let callbacks = resizeCallbacks.get(target);
  if (!callbacks) {
    callbacks = new Set();
    resizeCallbacks.set(target, callbacks);
    sharedResize.observe(target);
  }
  callbacks.add(callback);
  return () => {
    const callbacks = resizeCallbacks.get(target);
    if (!callbacks) return;
    callbacks.delete(callback);
    if (callbacks.size === 0) {
      sharedResize?.unobserve(target);
      resizeCallbacks.delete(target);
    }
    if (resizeCallbacks.size === 0) {
      sharedResize?.disconnect();
      sharedResize = undefined;
    }
  };
}

export function postViewOptions(target: HTMLElement): { rootMargin: string; threshold: number } {
  const header = Math.max(0, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0);
  const footer = Math.max(0, document.querySelector('[data-bottom-navigation]')?.getBoundingClientRect().height ?? 0);
  const visibleHeight = Math.max(1, window.innerHeight - header - footer);
  // Fixed navigation hides content; very tall posts need half the remaining viewport.
  const threshold = Math.min(0.5, visibleHeight / Math.max(1, target.getBoundingClientRect().height) / 2);
  return { threshold, rootMargin: `-${header}px 0px -${footer}px 0px` };
}

/** Keeps the view rules independent from React so their boundary cases are testable. */
export function observePostView(target: HTMLElement, record: (onError: () => void) => void): () => void {
  let timer: number | undefined;
  let attempted = false;
  let qualified = false;
  let stopIntersection = () => {};
  const clear = () => { window.clearTimeout(timer); timer = undefined; };
  const observe = () => {
    clear();
    qualified = false;
    stopIntersection();
    const options = postViewOptions(target);
    stopIntersection = observeFeedIntersection(target, (entry) => {
      const visible = entry.isIntersecting && entry.intersectionRatio >= options.threshold && !document.hidden && !attempted;
      if (!visible) {
        qualified = false;
        clear();
        return;
      }
      // Another card's threshold may produce an extra entry. Continuous stable
      // visibility must not restart its one-second timer at that boundary.
      if (qualified) return;
      qualified = true;
      clear();
      timer = window.setTimeout(() => {
        if (document.hidden || attempted) return;
        attempted = true;
        record(() => { attempted = false; qualified = false; });
      }, 1000);
    }, options);
  };
  const visibility = () => { if (document.hidden) { qualified = false; clear(); } else observe(); };
  const stopResize = observeFeedResize(target, observe);
  const stopOverlays = [...document.querySelectorAll('header, [data-bottom-navigation]')].map(overlay => observeFeedResize(overlay, observe));
  observe();
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('resize', observe);
  window.addEventListener('online', observe);
  return () => {
    clear();
    stopIntersection();
    stopResize();
    for (const stop of stopOverlays) stop();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('resize', observe);
    window.removeEventListener('online', observe);
  };
}
