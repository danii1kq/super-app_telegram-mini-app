import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { useSession } from '@/app/session';
import { updateReaction, type Page, type Post } from './model';

export function useArtQuery<T>(path: string, enabled = true) {
  const { me } = useSession();
  return useQuery({ queryKey: ['art', me?.id, path], queryFn: ({ signal }) => api<T>(`/art${path}`, { signal }), enabled: !!me && enabled });
}
export function useArtPages<T>(path: string) {
  const { me } = useSession();
  return useInfiniteQuery({ queryKey: ['art', me?.id, 'pages', path], initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api<Page<T>>(`/art${path}${path.includes('?') ? '&' : '?'}before=${pageParam}`, { signal }),
    getNextPageParam: (last: Page<T>) => last.next || undefined, enabled: !!me });
}
export function useArtAction() {
  const cache = useQueryClient(); const { me } = useSession();
  return useMutation({ mutationFn: ({ path, method = 'PUT', body }: { path: string; method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown }) => api(`/art${path}`, { method, body }),
    onSuccess: async (result, variables) => {
      if (/^\/posts\/\d+\/(like|save)$/.test(variables.path)) {
        const changed = result as Post;
        cache.setQueryData<Post>(['art', me?.id, `/posts/${changed.id}`], old => old ? updateReaction([old], changed)[0] : old);
        for (const [key, data] of cache.getQueriesData<InfiniteData<Page<Post>>>({ queryKey: ['art', me?.id, 'pages'] })) {
          const path = String(key.at(-1));
          if (!data || !data.pages.every(page => page.items.every(item => item && typeof item === 'object' && 'likes' in item && 'liked' in item && 'saved' in item))) continue;
          cache.setQueryData(key, { ...data, pages: data.pages.map(page => ({ ...page, items: updateReaction(page.items, changed, path.includes('mode=saved')) })) });
        }
        if (variables.path.endsWith('/save')) {
          if (!changed.saved && me) {
            try {
              const { removeSavedFromCollections } = await import('@/core/collections/storage');
              await removeSavedFromCollections(me.id, { source: 'art', id: changed.id });
            } catch { /* The bookmark changed even if device storage is unavailable. */ }
          }
          await cache.invalidateQueries({ predicate: query => query.queryKey[0] === 'art' && String(query.queryKey.at(-1)).includes('mode=saved'), refetchType: 'none' });
        }
        return;
      }
      await cache.invalidateQueries({ queryKey: ['art'] });
    } });
}
