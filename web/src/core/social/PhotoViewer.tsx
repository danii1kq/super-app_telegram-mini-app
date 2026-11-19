import { useEffect, useRef, useState } from 'react';
import { useAttachment, type AttachmentMeta } from './useAttachment';
import { Icon } from '@/shared/ui';
import { useT } from '@/shared/i18n';

/**
 * Full-screen photo.
 *
 * A tap anywhere closes it, Escape closes it, and a horizontal swipe moves
 * between photos. The image is fetched through the same attachment hook as the
 * card, so the viewer never asks the server for bytes the feed already holds.
 */
export function PhotoViewer({ photos, index, onClose }: {
  photos: AttachmentMeta[];
  index: number;
  onClose: () => void;
}) {
  const t = useT();
  const [current, setCurrent] = useState(index);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const photo = photos[current];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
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
  }, [onClose, photos.length]);

  if (!photo) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('postPhoto')}
      className="fixed inset-0 z-[70] flex flex-col bg-black/95"
      onClick={onClose}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        if (touch) start.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(event) => {
        const from = start.current;
        const touch = event.changedTouches[0];
        start.current = undefined;
        if (!from || !touch) return;
        const dx = touch.clientX - from.x;
        const dy = touch.clientY - from.y;
        if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
        event.stopPropagation();
        setCurrent((value) => dx < 0 ? Math.min(value + 1, photos.length - 1) : Math.max(value - 1, 0));
      }}
    >
      <div className="flex items-center justify-between px-2 pt-[calc(var(--safe-top)+0.5rem)] text-white">
        <button type="button" onClick={onClose} aria-label={t('close')} className="flex size-11 items-center justify-center">
          <Icon name="close" size={24} />
        </button>
        {photos.length > 1 ? (
          <span className="text-body-secondary tabular-nums text-white/80">{current + 1} / {photos.length}</span>
        ) : <span />}
        <span className="size-11" />
      </div>
      <div className="motion-dialog-content flex min-h-0 flex-1 items-center justify-center p-2">
        <ViewerImage photo={photo} />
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
    </div>
  );
}

function ViewerImage({ photo }: { photo: AttachmentMeta }) {
  const { url, holder } = useAttachment(photo);
  return (
    <div ref={holder} className="flex size-full items-center justify-center">
      {url ? (
        <img src={url} alt="" className="max-h-full max-w-full object-contain" decoding="async" />
      ) : (
        <span className="size-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
      )}
    </div>
  );
}
