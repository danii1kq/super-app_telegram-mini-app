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
export function useAttachment(attachment?: AttachmentMeta) {
  const id = attachment?.id;
  const [image, setImage] = useState<{ id: string; url: string }>();
  const [visible, setVisible] = useState(false);
  const holder = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!id) return;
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
  }, [id]);

  useEffect(() => {
    if (!id || !visible) return;
    const request = new AbortController();
    let objectURL: string | undefined;

    apiBlob(`/attachments/${id}`, request.signal)
      .then((blob) => {
        if (request.signal.aborted) return;
        objectURL = URL.createObjectURL(blob);
        setImage({ id, url: objectURL });
      })
      .catch(() => {
        if (!request.signal.aborted) setImage(undefined);
      });

    return () => {
      request.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [id, visible]);

  return { url: image?.id === id ? image?.url : undefined, holder };
}
