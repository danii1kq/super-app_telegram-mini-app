import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/shared/api/client';
import { useSession } from './session';

const deniedEvent = 'sruzen:access-denied';

export function useZenAccess(inChat = false) {
  const { me } = useSession();
  const cache = useQueryClient();
  const account = me?.id;
  const access = useQuery({
    queryKey: ['zen-access', account],
    queryFn: async ({ signal }) => {
      const profile = await api<{ sruzen_access?: boolean }>('/me', { signal });
      return profile.sruzen_access === true;
    },
    enabled: Boolean(account),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: inChat ? 30_000 : false,
    staleTime: 0,
  });

  useEffect(() => {
    if (!account) return;
    const deny = () => {
      const queryKey = ['zen-access', account];
      void cache.cancelQueries({ queryKey });
      cache.setQueryData(queryKey, false);
    };
    window.addEventListener(deniedEvent, deny);
    return () => window.removeEventListener(deniedEvent, deny);
  }, [account, cache]);

  useEffect(() => {
    if (!account || access.data !== false) return;
    const filter = { queryKey: ['zen', account] };
    void cache.cancelQueries(filter);
    cache.removeQueries(filter);
  }, [access.data, account, cache]);

  return {
    allowed: access.data ?? me?.sruzen_access === true,
    confirmed: access.data,
    pending: access.isPending,
    verifying: access.isFetching && !access.isFetchedAfterMount,
    failed: access.isError,
    refetch: access.refetch,
  };
}

/** Only a current authenticated response can report loss of access. */
export async function zenApi<T>(...args: Parameters<typeof api>): Promise<T> {
  try {
    return await api<T>(...args);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'zen_access_required') {
      window.dispatchEvent(new Event(deniedEvent));
    }
    throw error;
  }
}
