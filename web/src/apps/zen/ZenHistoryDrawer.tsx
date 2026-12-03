import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BackButton } from '@/shared/telegram/hooks';
import { Icon } from '@/shared/ui';

export function ZenHistoryDrawer({ id, title, closeLabel, onClose, children }: {
  id: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; offset: number; horizontal: boolean } | null>(null);
  const skipClick = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const finish = useRef(onClose);
  finish.current = onClose;

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => {
      window.clearTimeout(closeTimer.current);
      node?.close();
    };
  }, []);

  const close = () => {
    const node = dialog.current;
    if (!node || node.dataset.closing) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish.current();
      return;
    }
    node.style.setProperty('--zen-close-from', getComputedStyle(node).transform);
    delete node.dataset.opening;
    delete node.dataset.dragging;
    node.dataset.closing = 'true';
    closeTimer.current = window.setTimeout(() => finish.current(), 250);
  };

  const clearDrag = (node: HTMLDialogElement) => {
    delete node.dataset.dragging;
    node.style.removeProperty('--zen-drag-x');
    drag.current = null;
  };

  const move = (event: PointerEvent<HTMLDialogElement>) => {
    const gesture = drag.current;
    const node = event.currentTarget;
    if (!gesture || gesture.id !== event.pointerId || node.dataset.closing) return;
    const x = event.clientX - gesture.x;
    const y = event.clientY - gesture.y;
    if (!gesture.horizontal) {
      if (Math.abs(y) > 12 && Math.abs(y) >= Math.abs(x)) {
        drag.current = null;
        return;
      }
      if (x > -12 || Math.abs(x) < Math.abs(y) * 1.4) return;
      gesture.horizontal = true;
      skipClick.current = true;
      node.setPointerCapture(event.pointerId);
      const transform = getComputedStyle(node).transform;
      gesture.offset = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
      node.style.setProperty('--zen-drag-x', gesture.offset + 'px');
      delete node.dataset.opening;
      node.dataset.dragging = 'true';
    }
    node.style.setProperty('--zen-drag-x', Math.min(0, x + gesture.offset) + 'px');
  };

  return createPortal(
    <dialog ref={dialog} id={id} className="zen-drawer" aria-labelledby={heading} data-opening data-no-pull-refresh
      onCancel={event => { event.preventDefault(); close(); }}
      onClickCapture={event => {
        if (!(skipClick.current && event.detail > 0) && !event.currentTarget.dataset.closing) return;
        skipClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      onAnimationEnd={event => {
        if (event.target !== event.currentTarget) return;
        if (event.animationName === 'zen-drawer-in') {
          delete event.currentTarget.dataset.opening;
          return;
        }
        if (event.animationName !== 'zen-drawer-out') return;
        window.clearTimeout(closeTimer.current);
        finish.current();
      }}
      onPointerDown={event => {
        skipClick.current = false;
        if (event.pointerType === 'mouse' || !event.isPrimary || event.target === event.currentTarget) return;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: 0, horizontal: false };
      }}
      onPointerMove={move}
      onPointerUp={event => {
        const gesture = drag.current;
        if (!gesture || gesture.id !== event.pointerId) return;
        if (gesture.horizontal && gesture.x - event.clientX >= 56) close();
        if (!event.currentTarget.dataset.closing) clearDrag(event.currentTarget);
      }}
      onPointerCancel={event => {
        if (!event.currentTarget.dataset.closing) clearDrag(event.currentTarget);
      }}
      onLostPointerCapture={event => {
        // A child loses its implicit touch capture when the dialog takes over.
        if (event.target === event.currentTarget && drag.current?.id === event.pointerId && !event.currentTarget.dataset.closing) {
          clearDrag(event.currentTarget);
        }
      }}>
      <BackButton onClick={close} />
      <div className="zen-drawer-body">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line pb-2">
          <h2 id={heading} className="text-headline-md text-ink">{title}</h2>
          <button type="button" className="zen-icon-button" aria-label={closeLabel} onClick={close}><Icon name="close" /></button>
        </header>
        <div className="zen-drawer-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain py-3">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}
