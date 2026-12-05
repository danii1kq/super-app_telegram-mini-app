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

/**
 * Pull-to-refresh as a small capsule under the header.
 *
 * The ring tracks the finger and the arrow flips up at the threshold. While the
 * request runs the ring becomes an indeterminate spinner; success shows a check
 * and failure a cross. The arrow and check live in their own SVG that is never
 * rotated, so the check cannot come out looking like a sideways chevron.
 * Everything animates with transform and opacity only, so the gesture never
 * touches layout, and reduced-motion users get the states without the movement.
 */
export function installPullToRefresh(refresh: () => Promise<unknown>, labels: { pull: string; release: string; loading: string; failed: string }): () => void {
  const host = document.createElement('div');
  host.dataset.pullRefresh = '';
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  Object.assign(host.style, {
    position: 'fixed',
    top: 'calc(3.5rem + var(--safe-top, 0px) + 6px)',
    left: '50%',
    zIndex: '65',
    display: 'none',
    alignItems: 'center',
    gap: '9px',
    height: '40px',
    padding: '0 14px 0 8px',
    borderRadius: '999px',
    background: 'var(--app-surface, #fff)',
    border: '1px solid var(--app-line, rgba(60,60,67,0.12))',
    boxShadow: '0 6px 22px rgba(0,0,0,0.16)',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    opacity: '0',
    transform: 'translate(-50%, -14px) scale(0.92)',
    transformOrigin: 'top center',
    transition: 'transform 300ms cubic-bezier(0.22, 1.2, 0.36, 1), opacity 180ms ease-out',
  });

  // Ring: the base -90deg makes the arc start at the top. On load the whole svg
  // spins one full turn from that same -90deg (see the pull-spin keyframe).
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', '0 0 28 28');
  ring.setAttribute('width', '24');
  ring.setAttribute('height', '24');
  Object.assign(ring.style, { position: 'absolute', inset: '0', transform: 'rotate(-90deg)' });

  const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: '14', cy: '14', r: '11', fill: 'none', 'stroke-width': '2.5' })) track.setAttribute(key, value);
  track.setAttribute('stroke', 'var(--app-outline-variant, #c0c7d3)');
  track.setAttribute('opacity', '0.3');

  const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: '14', cy: '14', r: '11', fill: 'none', 'stroke-width': '2.5', 'stroke-linecap': 'round' })) arc.setAttribute(key, value);
  arc.setAttribute('stroke', 'var(--app-accent, #2481cc)');
  const length = 2 * Math.PI * 11;
  arc.setAttribute('stroke-dasharray', String(length));
  arc.setAttribute('stroke-dashoffset', String(length));
  arc.style.transition = 'stroke-dashoffset 90ms linear, stroke 160ms ease-out';
  ring.append(track, arc);

  // Glyph: never rotated. One path each for arrow, check and cross; only the
  // active one is visible. The arrow flips 180deg when the threshold is met.
  const glyph = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  glyph.setAttribute('viewBox', '0 0 24 24');
  glyph.setAttribute('width', '15');
  glyph.setAttribute('height', '15');
  Object.assign(glyph.style, { position: 'absolute', inset: '0', margin: 'auto', overflow: 'visible' });

  const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  arrow.setAttribute('d', 'M6 9 L12 15 L18 9');
  arrow.setAttribute('fill', 'none');
  arrow.setAttribute('stroke', 'var(--app-accent, #2481cc)');
  arrow.setAttribute('stroke-width', '2.4');
  arrow.setAttribute('stroke-linecap', 'round');
  arrow.setAttribute('stroke-linejoin', 'round');
  arrow.style.transition = 'transform 200ms cubic-bezier(0.22, 1.2, 0.36, 1)';

  const check = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  check.setAttribute('d', 'M5 12.5 L10 17 L19 7.5');
  check.setAttribute('fill', 'none');
  check.setAttribute('stroke', 'var(--app-success, #15803d)');
  check.setAttribute('stroke-width', '2.6');
  check.setAttribute('stroke-linecap', 'round');
  check.setAttribute('stroke-linejoin', 'round');
  check.style.opacity = '0';
  check.style.transition = 'opacity 140ms ease-out';

  const cross = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  cross.setAttribute('d', 'M7 7 L17 17 M17 7 L7 17');
  cross.setAttribute('fill', 'none');
  cross.setAttribute('stroke', 'var(--app-danger, #b91c1c)');
  cross.setAttribute('stroke-width', '2.6');
  cross.setAttribute('stroke-linecap', 'round');
  cross.style.opacity = '0';
  cross.style.transition = 'opacity 140ms ease-out';

  glyph.append(arrow, check, cross);

  const iconWrap = document.createElement('span');
  Object.assign(iconWrap.style, { position: 'relative', width: '24px', height: '24px', flex: '0 0 24px' });
  iconWrap.append(ring, glyph);

  const label = document.createElement('span');
  Object.assign(label.style, {
    fontSize: '13px',
    fontWeight: '600',
    color: 'var(--app-ink, #000)',
    letterSpacing: '0.01em',
  });

  host.append(iconWrap, label);
  document.body.append(host);

  let start: { x: number; y: number } | undefined;
  let distance = 0;
  let busy = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const THRESHOLD = 72;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const showGlyph = (which: 'arrow' | 'check' | 'cross' | 'none') => {
    arrow.style.opacity = which === 'arrow' ? '1' : '0';
    check.style.opacity = which === 'check' ? '1' : '0';
    cross.style.opacity = which === 'cross' ? '1' : '0';
  };

  const paint = (progress: number) => {
    const p = Math.min(progress, 1);
    host.style.display = 'flex';
    host.style.opacity = String(Math.min(0.35 + p * 0.65, 1));
    // The capsule follows the finger with a damped offset and a slight lift.
    host.style.transform = `translate(-50%, ${(p * 12 - 14).toFixed(1)}px) scale(${(0.92 + p * 0.08).toFixed(3)})`;
    arc.setAttribute('stroke-dashoffset', String(length * (1 - p)));
    showGlyph('arrow');
    arrow.style.transform = p >= 1 ? 'rotate(180deg)' : 'rotate(0deg)';
    label.textContent = p >= 1 ? labels.release : labels.pull;
  };

  const settle = () => {
    start = undefined;
    distance = 0;
    busy = false;
    host.style.opacity = '0';
    host.style.transform = 'translate(-50%, -14px) scale(0.92)';
    timer = setTimeout(() => { if (!disposed) host.style.display = 'none'; }, 300);
  };

  const spin = () => {
    arc.setAttribute('stroke-dasharray', '30 40');
    arc.setAttribute('stroke-dashoffset', '0');
    showGlyph('none');
    label.textContent = labels.loading;
    if (!reduced()) {
      host.style.transition = 'opacity 180ms ease-out';
      ring.style.animation = 'pull-spin 820ms linear infinite';
    }
  };

  const succeed = () => {
    ring.style.animation = 'none';
    arc.setAttribute('stroke-dasharray', String(length));
    arc.setAttribute('stroke-dashoffset', '0');
    arc.setAttribute('stroke', 'var(--app-success, #15803d)');
    showGlyph('check');
    label.textContent = labels.loading;
    timer = setTimeout(() => {
      if (disposed) return;
      arc.setAttribute('stroke', 'var(--app-accent, #2481cc)');
      arc.setAttribute('stroke-dashoffset', String(length));
      settle();
    }, 620);
  };

  const fail = () => {
    ring.style.animation = 'none';
    arc.setAttribute('stroke-dasharray', String(length));
    arc.setAttribute('stroke-dashoffset', '0');
    arc.setAttribute('stroke', 'var(--app-danger, #b91c1c)');
    showGlyph('cross');
    label.textContent = labels.failed;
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
    ring.style.animation = 'none';
    host.style.display = 'none';
    host.style.opacity = '0';
    host.style.transition = 'transform 300ms cubic-bezier(0.22, 1.2, 0.36, 1), opacity 180ms ease-out';
    arc.setAttribute('stroke', 'var(--app-accent, #2481cc)');
    arc.setAttribute('stroke-dasharray', String(length));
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
    if (event.defaultPrevented || event.touches.length !== 1 || !touch) { settle(); return; }
    const x = Math.abs(touch.clientX - start.x);
    const y = touch.clientY - start.y;
    if (y < 0 || (x > 12 && x > y) || window.scrollY > 0) { settle(); return; }
    if (y <= 8) return;
    if (event.cancelable) event.preventDefault();
    distance = Math.min(y / 2, 110);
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
