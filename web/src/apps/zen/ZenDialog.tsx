import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BackButton } from '@/shared/telegram/hooks';
import { Icon } from '@/shared/ui';

export function ZenDialog({ title, closeLabel, onClose, children }: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} className="report-sheet motion-dialog" data-no-pull-refresh aria-labelledby={id}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <BackButton onClick={onClose} />
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2">
          <h2 id={id} className="text-headline-md text-ink">{title}</h2>
          <button type="button" className="zen-icon-button" aria-label={closeLabel} onClick={onClose}><Icon name="close" /></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,var(--safe-bottom))] pt-3">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}
