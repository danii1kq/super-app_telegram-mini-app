interface NativeBackButton {
  show(): void;
  hide(): void;
  onClick(callback: () => void): void;
  offClick(callback: () => void): void;
}

/** Telegram can minimize a WebView without changing document visibility. */
export function onAppActivityChange(callback: (active: boolean) => void): () => void {
  const tg = window.Telegram?.WebApp;
  let previous: boolean | undefined;
  const update = () => {
    const active = document.visibilityState !== 'hidden' && tg?.isActive !== false;
    if (active !== previous) { previous = active; callback(active); }
  };
  document.addEventListener('visibilitychange', update);
  tg?.onEvent('activated', update);
  tg?.onEvent('deactivated', update);
  update();
  return () => {
    document.removeEventListener('visibilitychange', update);
    tg?.offEvent('activated', update);
    tg?.offEvent('deactivated', update);
  };
}

/** A client kept open across deployments can still refer to removed chunks. */
export function installPreloadRecovery(): () => void {
  const recover = (event: Event) => {
    if (!navigator.onLine) return;
    try {
      const key = 'srunal.chunk-reload';
      const previous = Number(sessionStorage.getItem(key));
      if (Date.now() - previous < 60_000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch { return; }
    event.preventDefault();
    window.location.reload();
  };
  window.addEventListener('vite:preloadError', recover);
  return () => window.removeEventListener('vite:preloadError', recover);
}

const backActions: (() => void)[] = [];
const handleBack = () => backActions[backActions.length - 1]?.();

/** A dialog owns Back until it closes, then the underlying screen takes over. */
export function bindBackButton(button: NativeBackButton, action: () => void): () => void {
  if (backActions.length === 0) button.onClick(handleBack);
  backActions.push(action);
  button.show();
  return () => {
    const index = backActions.indexOf(action);
    if (index < 0) return;
    backActions.splice(index, 1);
    if (backActions.length === 0) {
      button.offClick(handleBack);
      button.hide();
    }
  };
}

export function installPullToRefresh(refresh: () => Promise<unknown>, labels: { pull: string; release: string; loading: string; failed: string }): () => void {
  const indicator = document.createElement('div');
  indicator.dataset.pullRefresh = '';
  indicator.setAttribute('role', 'status');
  indicator.setAttribute('aria-live', 'polite');
  Object.assign(indicator.style, {
    position: 'fixed', top: 'calc(3.5rem + var(--safe-top, 0px) + 8px)', left: '50%',
    transform: 'translateX(-50%)', zIndex: '65', borderRadius: '24px', padding: '10px 16px',
    background: 'var(--app-surface, #fff)', color: 'var(--app-accent, #2481cc)',
    boxShadow: '0 2px 16px #0002', fontSize: '14px', pointerEvents: 'none', display: 'none',
  });
  document.body.append(indicator);
  let start: { x: number; y: number } | undefined;
  let distance = 0;
  let busy = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => { start = undefined; distance = 0; busy = false; indicator.style.display = 'none'; };
  const onStart = (event: TouchEvent) => {
    if (busy) return;
    reset();
    if (event.touches.length !== 1 || window.scrollY > 0 || !(event.target instanceof Element)) return;
    if (event.target.closest('input, textarea, select, [contenteditable="true"], canvas, [data-no-pull-refresh]')) return;
    for (let el: Element | null = event.target; el; el = el.parentElement) {
      if (el.scrollTop > 0 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return;
    }
    const touch = event.touches[0]!;
    start = { x: touch.clientX, y: touch.clientY };
  };
  const onMove = (event: TouchEvent) => {
    if (!start || busy) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !touch) { reset(); return; }
    const x = Math.abs(touch.clientX - start.x);
    const y = touch.clientY - start.y;
    if (y < 0 || (x > 12 && x > y) || window.scrollY > 0) { reset(); return; }
    if (y <= 8) return;
    if (event.cancelable) event.preventDefault();
    distance = Math.min(y / 2, 100);
    indicator.style.display = 'block';
    indicator.style.opacity = String(Math.min(distance / 35, 1));
    indicator.textContent = distance >= 70 ? labels.release : labels.pull;
  };
  const onEnd = (event: TouchEvent) => {
    if (busy || !start) return;
    if (event.touches.length !== 0) { reset(); return; }
    start = undefined;
    if (distance < 70) { reset(); return; }
    busy = true;
    indicator.textContent = labels.loading;
    void Promise.resolve().then(refresh).then(() => { if (!disposed) reset(); }).catch(() => {
      if (disposed) return;
      indicator.textContent = labels.failed;
      timer = setTimeout(reset, 2000);
    });
  };
  const onCancel = () => { if (!busy) reset(); };
  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('touchend', onEnd);
  document.addEventListener('touchcancel', onCancel);
  return () => {
    disposed = true;
    clearTimeout(timer);
    document.removeEventListener('touchstart', onStart);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('touchend', onEnd);
    document.removeEventListener('touchcancel', onCancel);
    indicator.remove();
  };
}
