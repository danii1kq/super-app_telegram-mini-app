import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { friendKeys, type Relation } from './friends';
import { feedKeys } from './api';

/** Invalidates everything a friendship change touches. */
function refresh(queryClient: ReturnType<typeof useQueryClient>, userId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: friendKeys.all }),
    queryClient.invalidateQueries({ queryKey: friendKeys.relation(userId) }),
    queryClient.invalidateQueries({ queryKey: feedKeys.profile(userId) }),
    queryClient.invalidateQueries({ queryKey: feedKeys.all }),
  ]);
}

/** Sends a friend request. Asking back does not accept: the server decides. */
export function useRequestFriend(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<Relation>('/friend-requests', { method: 'POST', body: { user_id: userId } }),
    onSuccess: () => refresh(queryClient, userId),
  });
}

export function useCancelFriendRequest(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: boolean }>(`/friend-requests/${userId}`, { method: 'DELETE' }),
    onSuccess: () => refresh(queryClient, userId),
  });
}

/**
 * Answers a request. The version is sent so a button from an older message
 * cannot accept a request that was cancelled and sent again.
 */
export function useRespondFriendRequest(userId: string, version: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (accept: boolean) =>
      api<Relation>(`/friend-requests/${userId}/respond`, { method: 'POST', body: { accept, version } }),
    onSuccess: () => refresh(queryClient, userId),
  });
}

export function useRemoveFriend(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: boolean }>(`/friends/${userId}`, { method: 'DELETE' }),
    onSuccess: () => refresh(queryClient, userId),
  });
}
