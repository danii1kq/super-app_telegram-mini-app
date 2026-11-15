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
  // A ring that fills with the pull, not a text pill: the gesture already says
  // what is happening, and a label under the finger only adds noise.
  const host = document.createElement('div');
  host.dataset.pullRefresh = '';
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  Object.assign(host.style, {
    position: 'fixed', top: 'calc(3.5rem + var(--safe-top, 0px) + 6px)', left: '50%',
    transform: 'translate(-50%, -8px)', zIndex: '65', width: '36px', height: '36px',
    borderRadius: '999px', background: 'var(--app-surface, #fff)',
    boxShadow: '0 2px 12px #0002', pointerEvents: 'none', display: 'none',
    alignItems: 'center', justifyContent: 'center',
    transition: 'opacity 160ms cubic-bezier(0.23, 1, 0.32, 1), transform 160ms cubic-bezier(0.23, 1, 0.32, 1)',
  });
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', '0 0 36 36');
  ring.setAttribute('width', '36');
  ring.setAttribute('height', '36');
  ring.style.transform = 'rotate(-90deg)';
  const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: '18', cy: '18', r: '14', fill: 'none', 'stroke-width': '2.5' })) track.setAttribute(key, value);
  track.setAttribute('stroke', 'var(--app-outline-variant, #c0c7d3)');
  track.setAttribute('opacity', '0.45');
  const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: '18', cy: '18', r: '14', fill: 'none', 'stroke-width': '2.5', 'stroke-linecap': 'round' })) arc.setAttribute(key, value);
  arc.setAttribute('stroke', 'var(--app-accent, #2481cc)');
  const length = 2 * Math.PI * 14;
  arc.setAttribute('stroke-dasharray', String(length));
  arc.setAttribute('stroke-dashoffset', String(length));
  ring.append(track, arc);
  host.append(ring);
  document.body.append(host);

  let start: { x: number; y: number } | undefined;
  let distance = 0;
  let busy = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const THRESHOLD = 70;

  const paint = (progress: number, spinning: boolean) => {
    host.style.display = 'flex';
    host.style.opacity = String(Math.min(0.35 + progress, 1));
    host.style.transform = `translate(-50%, ${Math.min(progress * 6, 8)}px)`;
    arc.setAttribute('stroke-dashoffset', String(length * (1 - Math.min(progress, 1))));
    ring.style.animation = spinning ? 'pull-spin 0.9s linear infinite' : 'none';
  };
  const reset = () => {
    start = undefined; distance = 0; busy = false;
    host.style.display = 'none';
    ring.style.animation = 'none';
    arc.setAttribute('stroke-dashoffset', String(length));
    host.setAttribute('aria-label', '');
  };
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
    paint(distance / THRESHOLD, false);
    host.setAttribute('aria-label', distance >= THRESHOLD ? labels.release : labels.pull);
  };
  const onEnd = (event: TouchEvent) => {
    if (busy || !start) return;
    if (event.touches.length !== 0) { reset(); return; }
    start = undefined;
    if (distance < THRESHOLD) { reset(); return; }
    busy = true;
    paint(1, true);
    host.setAttribute('aria-label', labels.loading);
    void Promise.resolve().then(refresh).then(() => { if (!disposed) reset(); }).catch(() => {
      if (disposed) return;
      host.setAttribute('aria-label', labels.failed);
      arc.setAttribute('stroke', 'var(--app-danger, #b91c1c)');
      timer = setTimeout(() => { arc.setAttribute('stroke', 'var(--app-accent, #2481cc)'); reset(); }, 2000);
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
    host.remove();
  };
}
