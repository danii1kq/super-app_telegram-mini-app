import { useEffect, useRef, useState } from 'react';
import { apiBlob } from '@/shared/api/client';

export interface AttachmentMeta {
  id: string;
  kind: 'image' | 'gif';
  mime: string;
  width: number;
  height: number;
  size: number;
}

/**
 * Loads an attachment only when its card nears the viewport.
 *
 * A feed page must not download every image at once: the observer starts the
 * request when the card is close, and the object URL is released on unmount so a
 * long scroll does not hold every blob in memory.
 */
export function useAttachment(attachment?: Pick<AttachmentMeta, 'id'>, mediaPath?: string) {
  const path = attachment ? mediaPath ?? `/attachments/${attachment.id}` : undefined;
  const [image, setImage] = useState<{ path: string; url: string }>();
  const [visible, setVisible] = useState(false);
  const holder = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!path) return;
    const node = holder.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [path]);

  useEffect(() => {
    if (!path || !visible) return;
    const request = new AbortController();
    let objectURL: string | undefined;

    apiBlob(path, request.signal)
      .then((blob) => {
        if (request.signal.aborted) return;
        objectURL = URL.createObjectURL(blob);
        setImage({ path, url: objectURL });
      })
      .catch(() => {
        if (!request.signal.aborted) setImage(undefined);
      });

    return () => {
      request.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [path, visible]);

  return { url: image?.path === path ? image?.url : undefined, holder };
}
