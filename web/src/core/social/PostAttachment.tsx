import { useAttachment, type AttachmentMeta } from './useAttachment';
import { attachmentUnavailable, type Retention } from './attachmentCache';
import { ApiError } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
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
  const { url, holder, error, retry } = useAttachment(attachment, mediaPath, retention);
  const t = useT();
  // A phone-width card: the height follows the real aspect ratio.
  const ratio = attachment.height / Math.max(attachment.width, 1);
  const height = Math.min(Math.round(320 * ratio), 480);

  return (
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
      ) : error ? (
        <AttachmentNotice error={error} retry={retry} />
      ) : (
        <Skeleton className="size-full" />
      )}
      {url && attachment.kind === 'gif' ? (
        <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">GIF</span>
      ) : null}
      {url && onOpen ? <button type="button" onClick={onOpen} aria-label={t('photoOpen')}
        className="absolute inset-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent" /> : null}
    </div>
  );

}

export function AttachmentNotice({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  const unavailable = attachmentUnavailable(error);
  return <div className="flex size-full flex-wrap content-center items-center justify-center gap-x-3 px-2 text-center text-caption">
    <span role="status">{error instanceof ApiError && error.retryAt ? error.message : t(unavailable ? 'photoUnavailable' : 'photoLoadFailed')}</span>
    {unavailable ? null : <button type="button" onClick={event => { event.stopPropagation(); retry(); }}
      className="min-h-11 shrink-0 font-semibold underline">{t('retry')}</button>}
  </div>;
}
