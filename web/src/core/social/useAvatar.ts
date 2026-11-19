import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { apiBlob } from '@/shared/api/client';

/**
 * A Telegram avatar for one account.
 *
 * The bytes come from the server cache through the session, so no Bot API URL
 * reaches the browser. A missing or blocked photo is not an error: the caller
 * shows initials instead, and the object URL is released when it is replaced.
 */
export function useAvatar(userId?: string, enabled = true): string | undefined {
  const viewerId = useSession().me?.id;
  const { data, isError } = useQuery({
    queryKey: ['social', 'avatar', viewerId, userId],
    queryFn: ({ signal }) => apiBlob(`/people/${userId}/avatar`, signal),
    enabled: enabled && Boolean(viewerId && userId),
    staleTime: 30_000,
    gcTime: 30_000,
    retry: false,
  });
  const [photo, setPhoto] = useState<{ blob: Blob; url: string }>();

  useEffect(() => {
    if (!data || !enabled || isError) {
      setPhoto(undefined);
      return;
    }
    const url = URL.createObjectURL(data);
    setPhoto({ blob: data, url });
    return () => URL.revokeObjectURL(url);
  }, [data, enabled, isError]);

  return enabled && !isError && photo?.blob === data ? photo?.url : undefined;
}
