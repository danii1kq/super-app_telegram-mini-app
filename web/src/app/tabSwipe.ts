import { useLayoutEffect, type RefObject } from 'react';

const excluded = 'input, textarea, select, [contenteditable], [role="slider"], [data-no-tab-swipe], dialog, [role="dialog"], canvas';

export function swipeAxis(dx: number, dy: number) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return;
  return Math.abs(dx) >= Math.abs(dy) * 1.5 ? 'horizontal' : 'vertical';
}

export function swipeStep(dx: number, elapsed: number, width: number) {
  const distance = Math.abs(dx);
  if (distance >= width * .2 || (distance >= 36 && distance / Math.max(1, elapsed) >= .45)) {
    return dx < 0 ? 1 : -1;
  }
  return 0;
}

function canStart(target: EventTarget | null, x: number, width: number) {
  if (x < 24 || x > width - 24 || !(target instanceof Element) || target.closest(excluded)) return false;
  if (document.activeElement?.matches('input, textarea, [contenteditable]') ||
      document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([hidden])') ||
      !window.getSelection()?.isCollapsed) return false;
  const surface = target.closest('main, [data-bottom-navigation]');
  if (!surface) return false;
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)) return false;
    if (node === surface) break;
  }
  return true;
}

export function useTabSwipe(root: RefObject<HTMLDivElement | null>, enabled: boolean, onStep: (step: number) => void) {
  useLayoutEffect(() => {
    const surface = root.current;
    if (!enabled || !surface) return;

    let start: { id: number; x: number; y: number; width: number; time: number; horizontal: boolean } | undefined;
    const cancel = () => { start = undefined; };
    const onStart = (event: TouchEvent) => {
      cancel();
      const touch = event.touches[0];
      const width = document.documentElement.clientWidth;
      if (event.touches.length !== 1 || !touch || !canStart(event.target, touch.clientX, width) ||
          surface.querySelector('[data-tab-scroll-transient]')) return;
      start = { id: touch.identifier, x: touch.clientX, y: touch.clientY, width, time: event.timeStamp, horizontal: false };
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch?.identifier !== start.id || !event.cancelable) return cancel();
      if (!start.horizontal) {
        const axis = swipeAxis(touch.clientX - start.x, touch.clientY - start.y);
        if (!axis) return;
        if (axis === 'vertical') return cancel();
        start.horizontal = true;
      }
      event.preventDefault();
    };
    const onEnd = (event: TouchEvent) => {
      const previous = start;
      cancel();
      const touch = event.changedTouches[0];
      if (!previous?.horizontal || event.touches.length || touch?.identifier !== previous.id) return;
      if (event.cancelable) event.preventDefault();
      const step = swipeStep(touch.clientX - previous.x, event.timeStamp - previous.time, previous.width);
      if (step) onStep(step);
    };
    surface.addEventListener('touchstart', onStart, { passive: true });
    surface.addEventListener('touchmove', onMove, { passive: false });
    surface.addEventListener('touchend', onEnd, { passive: false });
    surface.addEventListener('touchcancel', cancel);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      surface.removeEventListener('touchstart', onStart);
      surface.removeEventListener('touchmove', onMove);
      surface.removeEventListener('touchend', onEnd);
      surface.removeEventListener('touchcancel', cancel);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [root, enabled, onStep]);
}
