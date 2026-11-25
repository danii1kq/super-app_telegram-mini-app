import { onAppActivityChange } from '../../../shared/miniapp';

const loaders = [
  () => import('@/core/today/TodayPage'),
  () => import('@/apps/CataloguePage'),
  () => import('@/core/profile/ProfilePage'),
];
let next = 0;

type Connection = EventTarget & { effectiveType?: string; saveData?: boolean };

/** Downloads the next main tab only when the current screen can spare the bandwidth. */
export function startWarmUp(): () => void {
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  let active = false;
  let stopped = false;
  let running = false;
  let cancelPending: (() => void) | undefined;

  const canRun = () => !stopped && active && document.readyState === 'complete' && navigator.onLine &&
    !connection?.saveData && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '');

  async function run() {
    cancelPending = undefined;
    if (!canRun()) return;
    const load = loaders[next++];
    if (!load) return;
    running = true;
    try {
      await load();
    } catch {
      // Navigation can retry the import when the user actually opens the tab.
    } finally {
      running = false;
      schedule();
    }
  }

  function schedule() {
    if (!canRun() || running || cancelPending || next >= loaders.length) return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => void run());
      cancelPending = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(() => void run(), 1200);
      cancelPending = () => window.clearTimeout(id);
    }
  }

  const unsubscribe = onAppActivityChange(value => { active = value; schedule(); });
  window.addEventListener('load', schedule, { once: true });
  window.addEventListener('online', schedule);
  connection?.addEventListener('change', schedule);
  return () => {
    stopped = true;
    cancelPending?.();
    unsubscribe();
    window.removeEventListener('load', schedule);
    window.removeEventListener('online', schedule);
    connection?.removeEventListener('change', schedule);
  };
}
