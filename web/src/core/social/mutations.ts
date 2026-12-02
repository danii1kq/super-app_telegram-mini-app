import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api, ApiError, retryQueryOnce } from '@/shared/api/client';
import { feedKeys, type Post } from './api';
import { useSession } from '@/app/session';

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, image, ...input }: { body: string; audience: Post['audience']; image: File | null; clientId: string }) => {
      if (!image) return api<Post>('/posts', { method: 'POST', body: input, clientId });
      const form = new FormData();
      form.append('body', input.body);
      form.append('audience', input.audience);
      form.append('image', image);
      return api<Post>('/posts', { method: 'POST', body: form, clientId });
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: feedKeys.all }),
      queryClient.invalidateQueries({ queryKey: feedKeys.authorPostsAll }),
      queryClient.invalidateQueries({ queryKey: feedKeys.profiles }),
    ]),
  });
}

export function useSavePost(postId: string) {
  const cache = useQueryClient();
  const { me } = useSession();
  return useMutation({
    mutationFn: (saved: boolean) => api<void>(`/posts/${postId}/save`, { method: saved ? 'PUT' : 'DELETE' }),
    onSuccess: async (_data, saved) => {
      cache.setQueryData<Post>(feedKeys.post(postId), post => post ? { ...post, saved } : post);
      if (!saved && me) {
        try {
          const { removeSavedFromCollections } = await import('@/core/collections/storage');
          await removeSavedFromCollections(me.id, { source: 'feed', id: postId });
        } catch { /* The bookmark changed even if device storage is unavailable. */ }
      }
      return Promise.all([
        cache.invalidateQueries({ queryKey: feedKeys.all }),
        cache.invalidateQueries({ queryKey: feedKeys.authorPostsAll, refetchType: 'none' }),
      ]);
    },
  });
}

export function useEditPost(postId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (body: { body: string; edited_at: string }) =>
      api<{ body: string; edited_at: string }>(`/posts/${postId}`, { method: 'PATCH', body }),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void cache.invalidateQueries({ queryKey: feedKeys.post(postId), refetchType: 'none' });
        void cache.invalidateQueries({ queryKey: feedKeys.all, refetchType: 'none' });
        void cache.invalidateQueries({ queryKey: feedKeys.authorPostsAll, refetchType: 'none' });
      }
    },
    onSuccess: (edit) => {
      cache.setQueryData<Post>(feedKeys.post(postId), post => post ? { ...post, ...edit } : post);
      void cache.invalidateQueries({ queryKey: feedKeys.all, refetchType: 'none' });
      void cache.invalidateQueries({ queryKey: feedKeys.authorPostsAll, refetchType: 'none' });
    },
  });
}

export function useToggleReaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (postId: string) =>
      api<{ added: boolean }>(`/posts/${postId}/reactions`, {
        method: 'POST',
        body: { kind: 'like' },
      }),
    onSettled: (_data, _error, postId) => Promise.all([
      queryClient.invalidateQueries({ queryKey: feedKeys.all }),
      queryClient.invalidateQueries({ queryKey: feedKeys.post(postId) }),
      queryClient.invalidateQueries({ queryKey: feedKeys.authorPostsAll }),
    ]),
  });
}

export function useDeletePost(onDeleted?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (postId: string) => api<{ ok: boolean }>(`/posts/${postId}`, { method: 'DELETE' }),
    onSuccess: (_data, postId) => {
      onDeleted?.();
      return Promise.all([
      queryClient.invalidateQueries({ queryKey: feedKeys.all }),
      queryClient.invalidateQueries({ queryKey: feedKeys.post(postId) }),
      queryClient.invalidateQueries({ queryKey: feedKeys.authorPostsAll }),
      queryClient.invalidateQueries({ queryKey: feedKeys.profiles }),
      ]);
    },
  });
}

export function useSetFollowing(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (following: boolean) => api<{ ok: boolean }>(`/authors/${userId}/follow`, { method: following ? 'POST' : 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['social'] }),
  });
}

export function useRecordView(postId: string, viewerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ views: number }>(`/posts/${postId}/view`, { method: 'POST' }),
    retry: retryQueryOnce,
    onSuccess: ({ views }) => {
      queryClient.setQueryData(feedKeys.viewed(viewerId, postId), true);
      const update = (post: Post) => post.id === postId ? { ...post, views: Math.max(post.views, views) } : post;
      queryClient.setQueryData<Post>(feedKeys.post(postId), (post) => post ? update(post) : post);
      for (const queryKey of [feedKeys.all, feedKeys.authorPostsAll]) {
        queryClient.setQueriesData<InfiniteData<{ posts: Post[]; next_before: string | null }>>({ queryKey },
          (data) => data ? { ...data, pages: data.pages.map((page) => ({ ...page, posts: page.posts.map(update) })) } : data);
      }
    },
  });
}
