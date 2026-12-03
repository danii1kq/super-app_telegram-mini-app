import { useAttachment, type AttachmentMeta } from './useAttachment';
import type { Retention } from './attachmentCache';
import { Skeleton } from '@/shared/ui';

/**
 * One feed image.
 *
 * The box is reserved from the stored width and height, so the feed does not
 * jump when the bytes arrive. A GIF keeps its animation; a still image is a
 * plain img.
 */
export type DisplayAttachment = Pick<AttachmentMeta, 'id' | 'width' | 'height'> & Partial<Pick<AttachmentMeta, 'kind'>>;

export function PostAttachment({ attachment, onOpen, mediaPath, alt = '', retention }: {
  attachment: DisplayAttachment;
  onOpen?: () => void;
  mediaPath?: string;
  alt?: string;
  retention?: Retention;
}) {
  const { url, holder } = useAttachment(attachment, mediaPath, retention);
  // A phone-width card: the height follows the real aspect ratio.
  const ratio = attachment.height / Math.max(attachment.width, 1);
  const height = Math.min(Math.round(320 * ratio), 480);

  const box = (
    <div ref={holder} className="relative mt-3 overflow-hidden rounded-xl bg-neutral-soft/60" style={{ height }}>
      {url ? (
        <img
          src={url}
          alt={alt}
          width={attachment.width}
          height={attachment.height}
          className="size-full object-cover"
          loading="lazy"
          decoding="async"
        />
      ) : (
        <Skeleton className="size-full" />
      )}
      {attachment.kind === 'gif' ? (
        <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">GIF</span>
      ) : null}
    </div>
  );

  // In the feed the photo is the way into the post; inside the post it opens the
  // full-screen viewer. A plain div when neither applies.
  if (!onOpen) return box;
  return (
    <button type="button" onClick={onOpen} className="block w-full text-left" aria-label="open">
      {box}
    </button>
  );
}
