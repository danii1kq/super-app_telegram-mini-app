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
  // A small disc that grows with the pull and turns into a spinner on release.
  // Everything is transform and opacity: the ring is drawn once and only its
  // dash offset and the disc's scale change, so the gesture never touches layout.
  const host = document.createElement('div');
  host.dataset.pullRefresh = '';
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  Object.assign(host.style, {
    position: 'fixed', top: 'calc(3.5rem + var(--safe-top, 0px) + 4px)', left: '50%',
    zIndex: '65', width: '32px', height: '32px', borderRadius: '999px',
    background: 'var(--app-surface, #fff)', boxShadow: '0 2px 10px rgba(0,0,0,0.14)',
    pointerEvents: 'none', display: 'none', alignItems: 'center', justifyContent: 'center',
    transformOrigin: 'center',
    // The disc follows the finger with a spring, never a linear ramp.
    transition: 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease-out',
    opacity: '0',
  });

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '32');
  svg.style.transform = 'rotate(-90deg)';

  const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: '16', cy: '16', r: '12', fill: 'none', 'stroke-width': '2.5' })) track.setAttribute(key, value);
  track.setAttribute('stroke', 'var(--app-outline-variant, #c0c7d3)');
  track.setAttribute('opacity', '0.35');

  const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: '16', cy: '16', r: '12', fill: 'none', 'stroke-width': '2.5', 'stroke-linecap': 'round' })) arc.setAttribute(key, value);
  arc.setAttribute('stroke', 'var(--app-accent, #2481cc)');
  const length = 2 * Math.PI * 12;
  arc.setAttribute('stroke-dasharray', String(length));
  arc.setAttribute('stroke-dashoffset', String(length));

  const tick = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  tick.setAttribute('d', 'M10 16.5 L14.5 21 L22 12');
  tick.setAttribute('fill', 'none');
  tick.setAttribute('stroke', 'var(--app-success, #15803d)');
  tick.setAttribute('stroke-width', '2.5');
  tick.setAttribute('stroke-linecap', 'round');
  tick.setAttribute('stroke-linejoin', 'round');
  tick.style.opacity = '0';
  tick.style.transition = 'opacity 140ms ease-out';

  svg.append(track, arc, tick);
  host.append(svg);
  document.body.append(host);

  let start: { x: number; y: number } | undefined;
  let distance = 0;
  let busy = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const THRESHOLD = 70;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const paint = (progress: number) => {
    const p = Math.min(progress, 1);
    host.style.display = 'flex';
    host.style.opacity = String(Math.min(0.25 + p * 0.75, 1));
    // The disc grows from 0.9, never from nothing, and lifts a little as it fills.
    host.style.transform = `translate(-50%, ${(p * 6).toFixed(1)}px) scale(${(0.9 + p * 0.1).toFixed(3)})`;
    arc.setAttribute('stroke-dashoffset', String(length * (1 - p)));
  };

  const settle = () => {
    start = undefined;
    distance = 0;
    busy = false;
    host.style.opacity = '0';
    host.style.transform = 'translate(-50%, 0) scale(0.9)';
    timer = setTimeout(() => { if (!disposed) { host.style.display = 'none'; } }, 220);
  };

  const spin = () => {
    if (reduced()) return;
    // One continuous turn while the request is in flight, eased at the start.
    host.style.transition = 'opacity 160ms ease-out';
    svg.style.animation = 'pull-spin 900ms cubic-bezier(0.4, 0, 0.2, 1) infinite';
  };

  const succeed = () => {
    svg.style.animation = 'none';
    arc.setAttribute('stroke-dashoffset', '0');
    tick.style.opacity = '1';
    setTimeout(() => {
      if (disposed) return;
      tick.style.opacity = '0';
      arc.setAttribute('stroke-dashoffset', String(length));
      settle();
    }, 320);
  };

  const fail = () => {
    svg.style.animation = 'none';
    arc.setAttribute('stroke', 'var(--app-danger, #b91c1c)');
    host.setAttribute('aria-label', labels.failed);
    // One short push, not a shake: the message is already in the label.
    host.style.transform = 'translate(-50%, 0) scale(0.94)';
    timer = setTimeout(() => {
      if (disposed) return;
      arc.setAttribute('stroke', 'var(--app-accent, #2481cc)');
      arc.setAttribute('stroke-dashoffset', String(length));
      settle();
    }, 900);
  };

  const onStart = (event: TouchEvent) => {
    if (busy) return;
    clearTimeout(timer);
    host.style.display = 'none';
    host.style.opacity = '0';
    start = undefined;
    distance = 0;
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
    if (event.touches.length !== 1 || !touch) { settle(); return; }
    const x = Math.abs(touch.clientX - start.x);
    const y = touch.clientY - start.y;
    if (y < 0 || (x > 12 && x > y) || window.scrollY > 0) { settle(); return; }
    if (y <= 8) return;
    if (event.cancelable) event.preventDefault();
    distance = Math.min(y / 2, 100);
    paint(distance / THRESHOLD);
    host.setAttribute('aria-label', distance >= THRESHOLD ? labels.release : labels.pull);
  };

  const onEnd = (event: TouchEvent) => {
    if (busy || !start) return;
    if (event.touches.length !== 0) { settle(); return; }
    start = undefined;
    if (distance < THRESHOLD) { settle(); return; }
    busy = true;
    paint(1);
    spin();
    host.setAttribute('aria-label', labels.loading);
    void Promise.resolve().then(refresh).then(() => { if (!disposed) succeed(); }).catch(() => { if (!disposed) fail(); });
  };

  const onCancel = () => { if (!busy) settle(); };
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
