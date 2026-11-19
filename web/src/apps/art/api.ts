import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { useSession } from '@/app/session';
import { updateReaction, type Page, type Post } from './model';

export function useArtQuery<T>(path: string, enabled = true) {
  const { me } = useSession();
  return useQuery({ queryKey: ['art', me?.id, path], queryFn: ({ signal }) => api<T>(`/art${path}`, { signal }), enabled: !!me && enabled });
}
export function useArtPages<T>(path: string, enabled = true) {
  const { me } = useSession();
  return useInfiniteQuery({ queryKey: ['art', me?.id, 'pages', path], initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api<Page<T>>(`/art${path}${path.includes('?') ? '&' : '?'}before=${pageParam}`, { signal }),
    getNextPageParam: (last: Page<T>) => last.next || undefined, enabled: !!me && enabled });
}
export function useArtAction(commentPostId?: string) {
  const cache = useQueryClient(); const { me } = useSession();
  return useMutation({ mutationFn: ({ path, method = 'PUT', body }: { path: string; method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown }) => api(`/art${path}`, { method, body }),
    onSuccess: async (result, variables) => {
      if (commentPostId) {
        await Promise.all([
          cache.invalidateQueries({ queryKey: ['art', me?.id, 'pages', `/posts/${commentPostId}/comments`] }),
          cache.invalidateQueries({ queryKey: ['art', me?.id, `/posts/${commentPostId}`] }),
          cache.invalidateQueries({
            queryKey: ['art', me?.id, 'pages'],
            predicate: query => String(query.queryKey.at(-1)).startsWith('/feed'),
            refetchType: 'none',
          }),
        ]);
        return;
      }
      if (/^\/posts\/\d+\/(like|save)$/.test(variables.path)) {
        const changed = result as Post;
        cache.setQueryData<Post>(['art', me?.id, `/posts/${changed.id}`], old => old ? updateReaction([old], changed)[0] : old);
        for (const [key, data] of cache.getQueriesData<InfiniteData<Page<Post>>>({ queryKey: ['art', me?.id, 'pages'] })) {
          const path = String(key.at(-1)); if (!path.startsWith('/feed') || !data) continue;
          cache.setQueryData(key, { ...data, pages: data.pages.map(page => ({ ...page, items: updateReaction(page.items, changed, path.includes('mode=saved')) })) });
        }
        if (variables.path.endsWith('/save')) await cache.invalidateQueries({ predicate: query => query.queryKey[0] === 'art' && String(query.queryKey.at(-1)).includes('mode=saved'), refetchType: 'none' });
        return;
      }
      await cache.invalidateQueries({ queryKey: ['art'] });
    } });
}
