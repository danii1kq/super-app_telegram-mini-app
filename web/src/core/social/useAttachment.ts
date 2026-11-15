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
  const [url, setUrl] = useState<string | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const holder = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!attachment) return;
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
  }, [attachment]);

  useEffect(() => {
    if (!attachment || !visible) return;
    let active = true;
    let objectURL: string | undefined;

    apiBlob(`/attachments/${attachment.id}`)
      .then((blob) => {
        if (!active) return;
        objectURL = URL.createObjectURL(blob);
        setUrl(objectURL);
      })
      .catch(() => {
        if (active) setUrl(undefined);
      });

    return () => {
      active = false;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [attachment, visible]);

  return { url, holder };
}
