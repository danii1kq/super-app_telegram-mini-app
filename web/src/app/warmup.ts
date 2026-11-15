/**
 * Background warm-up for the lazy routes.
 *
 * A first visit to a section is slow only because its module has not been
 * downloaded yet. Warming the module after the first useful paint makes the
 * second visit instant without changing what the current screen renders.
 *
 * Rules:
 *   - one warm-up at a time, so a phone on a slow network is not flooded;
 *   - nothing runs while the app is hidden;
 *   - a failed warm-up is ignored: it must never reload or disturb the screen;
 *   - Docgen is a separate SPA and is warmed by its own entry, never imported
 *     into this bundle.
 */

type Loader = () => Promise<unknown>;

const queue: Loader[] = [];
let running = false;

/** Adds a loader to the warm-up queue. A duplicate is ignored. */
export function warmUp(loader: Loader) {
  if (queue.includes(loader)) return;
  queue.push(loader);
  void drain();
}

async function drain() {
  if (running) return;
  running = true;
  try {
    while (queue.length > 0) {
      if (document.visibilityState === 'hidden') return;
      const next = queue.shift();
      if (!next) continue;
      try {
        await next();
      } catch {
        // A warm-up is an optimisation: a failure changes nothing.
      }
    }
  } finally {
    running = false;
  }
}

/** Starts the warm-up once the first screen has painted. */
export function startWarmUp(loaders: Loader[]) {
  if (typeof window === 'undefined') return;
  const run = () => {
    // requestIdleCallback is not everywhere; a timeout is a fine fallback.
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback;
    if (idle) idle(() => loaders.forEach(warmUp));
    else setTimeout(() => loaders.forEach(warmUp), 1200);
  };
  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
}

/** The loaders for the main tabs, in the order a person is likely to visit them. */
export const tabLoaders: Loader[] = [
  () => import('@/apps/CataloguePage'),
  () => import('@/core/profile/ProfilePage'),
  () => import('@/apps/split/routes'),
  () => import('@/apps/work/routes'),
];
