import { useEffect, useState } from 'react';
import { apiBlob } from '@/shared/api/client';

/**
 * A Telegram avatar for one account.
 *
 * The bytes come from the server cache through the session, so no Bot API URL
 * reaches the browser. A missing or blocked photo is not an error: the caller
 * shows initials instead, and the object URL is released when it is replaced.
 */
export function useAvatar(userId?: string, enabled = true): string | undefined {
  const [url, setUrl] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!userId || !enabled) {
      setUrl(undefined);
      return;
    }
    let active = true;
    let objectURL: string | undefined;

    apiBlob(`/people/${userId}/avatar`)
      .then((blob) => {
        if (!active) return;
        objectURL = URL.createObjectURL(blob);
        setUrl(objectURL);
      })
      .catch(() => {
        // No photo, or the account is not visible: initials are the fallback.
        if (active) setUrl(undefined);
      });

    return () => {
      active = false;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [userId, enabled]);

  return url;
}
