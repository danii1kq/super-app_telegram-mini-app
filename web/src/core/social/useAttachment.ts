import { useEffect, useRef, useState } from 'react';
import { observeFeedIntersection } from './feedObservers';
import { watchAttachment, type AttachmentState, type Retention } from './attachmentCache';

export interface AttachmentMeta {
  id: string;
  kind: 'image' | 'gif';
  mime: string;
  width: number;
  height: number;
  size: number;
}

/** Share downloads and hold a reference only while the image is near the screen. */
export function useAttachment(attachment?: Pick<AttachmentMeta, 'id'>, mediaPath?: string, retention: Retention = 'none') {
  const path = attachment ? mediaPath ?? `/attachments/${attachment.id}` : undefined;
  const [image, setImage] = useState<{ path: string; state: AttachmentState }>();
  const holder = useRef<HTMLDivElement>(null);
  const subscription = useRef<ReturnType<typeof watchAttachment>>(undefined);

  useEffect(() => {
    if (!path || !holder.current) return;
    const setNear = (near: boolean) => {
      if (near) {
        subscription.current ??= watchAttachment(path, retention, state => setImage({ path, state }));
      } else if (subscription.current) {
        subscription.current.release();
        subscription.current = undefined;
        setImage(undefined);
      }
    };
    const stop = typeof IntersectionObserver !== 'undefined'
      ? observeFeedIntersection(holder.current, entry => setNear(entry.isIntersecting), { rootMargin: '300px' })
      : undefined;
    if (!stop) setNear(true);
    return () => {
      stop?.();
      subscription.current?.release();
      subscription.current = undefined;
    };
  }, [path, retention]);

  const state = image?.path === path ? image?.state : undefined;
  return { ...state, holder, retry: () => subscription.current?.retry() };
}
