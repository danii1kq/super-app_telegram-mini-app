import { useEffect, useRef, useState } from 'react';
import { useAttachment, type AttachmentMeta } from './useAttachment';
import type { Retention } from './attachmentCache';
import { AttachmentNotice } from './PostAttachment';
import { Icon } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import { BackButton } from '@/shared/telegram/hooks';

/**
 * Full-screen photo.
 *
 * A tap anywhere closes it, Escape closes it, and a horizontal swipe moves
 * between photos. The image is fetched through the same attachment hook as the
 * card, so the viewer never asks the server for bytes the feed already holds.
 */
type ViewerProps = {
  onClose: () => void;
  retention?: Retention;
} & ({ photos: AttachmentMeta[]; index: number; src?: never; label?: never } |
     { src: string; label: string; photos?: never; index?: never });

export function PhotoViewer({ photos = [], index = 0, src, label, onClose, retention }: ViewerProps) {
  const t = useT();
  const [current, setCurrent] = useState(index);
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const photo = photos[current];

  useEffect(() => {
    const viewer = dialog.current;
    if (!viewer) return;
    viewer.showModal();
    return () => viewer.close();
  }, []);

  useEffect(() => {
    if (!dialog.current) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') setCurrent((value) => Math.min(value + 1, photos.length - 1));
      if (event.key === 'ArrowLeft') setCurrent((value) => Math.max(value - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    // The page behind must not scroll while a photo fills the screen.
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [photos.length]);

  if (!photo && !src) return null;

  return (
    <dialog
      ref={dialog}
      data-no-pull-refresh
      aria-modal="true"
      aria-label={label ?? t('postPhoto')}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none flex-col border-0 bg-black/95 p-0 open:flex"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={onClose}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        if (touch) start.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(event) => {
        const from = start.current;
        const touch = event.changedTouches[0];
        start.current = undefined;
        if (!from || !touch || photos.length <= 1) return;
        const dx = touch.clientX - from.x;
        const dy = touch.clientY - from.y;
        if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
        event.stopPropagation();
        setCurrent((value) => dx < 0 ? Math.min(value + 1, photos.length - 1) : Math.max(value - 1, 0));
      }}
    >
      <BackButton onClick={onClose} />
      <div className="flex items-center justify-between px-2 pt-[calc(var(--safe-top)+0.5rem)] text-white">
        <button type="button" autoFocus onClick={(event) => { event.stopPropagation(); onClose(); }} aria-label={t('close')} className="flex size-11 items-center justify-center">
          <Icon name="close" size={24} />
        </button>
        {photos.length > 1 ? (
          <span className="text-body-secondary tabular-nums text-white/80">{current + 1} / {photos.length}</span>
        ) : <span />}
        <span className="size-11" />
      </div>
      <div className="motion-dialog-content flex min-h-0 flex-1 items-center justify-center p-2">
        {src ? <img src={src} alt={label} className="max-h-full max-w-full object-contain" decoding="async" />
          : photo ? <ViewerImage photo={photo} retention={retention} /> : null}
      </div>
      {photos.length > 1 ? (
        <div className="flex items-center justify-center gap-2 pb-[calc(var(--safe-bottom)+0.5rem)]">
          {photos.map((item, position) => (
            <button
              key={item.id}
              type="button"
              aria-label={`${position + 1}`}
              aria-current={position === current}
              onClick={(event) => { event.stopPropagation(); setCurrent(position); }}
              className={`size-2.5 rounded-full ${position === current ? 'bg-white' : 'bg-white/40'}`}
            />
          ))}
        </div>
      ) : null}
    </dialog>
  );
}

function ViewerImage({ photo, retention }: { photo: AttachmentMeta; retention?: Retention }) {
  const { url, holder, error, retry } = useAttachment(photo, undefined, retention);
  return (
    <div ref={holder} className="flex size-full items-center justify-center">
      {url ? (
        <img src={url} alt="" className="max-h-full max-w-full object-contain" decoding="async" />
      ) : error ? (
        <AttachmentNotice error={error} retry={retry} />
      ) : (
        <span className="size-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
      )}
    </div>
  );
}
