import { useEffect, useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { apiBlob, ApiError } from '@/shared/api/client';
import { observeFeedIntersection } from './feedObservers';

/**
 * A Telegram avatar for one account.
 *
 * The bytes come from the server cache through the session, so no Bot API URL
 * reaches the browser. A missing or blocked photo is not an error: the caller
 * shows initials instead, and the object URL is released when it is replaced.
 */
export function useAvatar(userId?: string, enabled = true, size: 'preview' | 'full' = 'preview'): string | undefined {
  const viewerId = useSession().me?.id;
  const { data, isError } = useQuery({
    queryKey: ['social', 'avatar', viewerId, userId, size],
    queryFn: ({ signal }) => apiBlob(`/people/${userId}/avatar${size === 'preview' ? '?size=preview' : ''}`, signal),
    enabled: enabled && Boolean(viewerId && userId),
    staleTime: 30_000,
    gcTime: 30_000,
    retry: (failures, error) => size === 'preview' && failures < 2 && error instanceof ApiError && error.status === 429 && error.retryAt === undefined,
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

export function useAvatarNearScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !ref.current) return;
    let stop = () => {};
    stop = observeFeedIntersection(ref.current, (entry) => {
      if (!entry.isIntersecting) return;
      stop();
      setNear(true);
    }, { rootMargin: '160px 0px' });
    return stop;
  }, [near, ref]);
  return near;
}
