import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiBlob, apiUpload } from '@/shared/api/client';

export interface TinderProfile {
  user_id: string;
  bio: string;
  photo_url: string;
  has_photo: boolean;
  university: string;
  gender: string;
  seeking: string[];
  age: number;
  active: boolean;
}

export interface TinderCard {
  user_id: string;
  name: string;
  username: string;
  bio: string;
  photo_url: string;
  has_photo: boolean;
  photo_version: string;
  university: string;
  gender: string;
  age: number;
  likes_you: boolean;
  created_at: string;
}

export interface TinderMatch {
  id: string;
  partner_id: string;
  name: string;
  username: string;
  photo_url: string;
  has_photo: boolean;
  photo_version?: string;
  created_at: string;
}

export interface TinderLikedMe {
  user_id: string;
  name: string;
  username: string;
  bio: string;
  has_photo: boolean;
  created_at: string;
}

export interface BotAccess {
  like: boolean;
  match: boolean;
  opt_in: boolean;
}

export function useUploadPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => apiUpload<{ ok: boolean; mime: string }>('/tinder/photo', file, file.type),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tinderKeys.profile });
      void queryClient.invalidateQueries({ queryKey: tinderKeys.deck });
    },
  });
}

export function useDeletePhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: boolean }>('/tinder/photo', { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tinderKeys.profile });
      void queryClient.invalidateQueries({ queryKey: tinderKeys.deck });
    },
  });
}

/** The photo is behind auth, so it is fetched as a blob and shown from memory. */
export function useProfilePhoto(userId: string, version = '', enabled = true) {
  return useQuery({
    queryKey: ['tinder', 'photo', userId, version] as const,
    // The version is part of the key, so a replaced photo is a new query
    // rather than a cached hit.
    queryFn: () => apiBlob(`/tinder/photo/${userId}?v=${encodeURIComponent(version)}`),
    enabled: Boolean(userId) && enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export const tinderKeys = {
  profile: ['tinder', 'profile'] as const,
  deck: ['tinder', 'deck'] as const,
  matches: ['tinder', 'matches'] as const,
  likes: ['tinder', 'likes'] as const,
  card: (id: string) => ['tinder', 'card', id] as const,
  botAccess: ['tinder', 'bot-access'] as const,
};

export function useTinderProfile(enabled = true) {
  return useQuery({
    queryKey: tinderKeys.profile,
    queryFn: () => api<{ profile: TinderProfile | null; likes_me: number }>('/tinder/profile'),
    enabled,
  });
}

export function useTinderDeck(enabled = true, offset = 0) {
  return useQuery({
    queryKey: [...tinderKeys.deck, offset] as const,
    queryFn: () => api<{ cards: TinderCard[] }>(`/tinder/deck?limit=20&offset=${offset}`),
    select: (data) => data.cards,
    enabled,
  });
}

export function useTinderMatches(enabled = true) {
  return useQuery({
    queryKey: tinderKeys.matches,
    queryFn: () => api<{ matches: TinderMatch[] }>('/tinder/matches'),
    select: (data) => data.matches,
    enabled,
  });
}

export function useTinderLikes(enabled = true) {
  return useQuery({
    queryKey: tinderKeys.likes,
    queryFn: () => api<{ likes: TinderLikedMe[] }>('/tinder/likes'),
    select: (data) => data.likes,
    enabled,
  });
}

export function useTinderCard(id: string, enabled = true) {
  return useQuery({
    queryKey: tinderKeys.card(id),
    queryFn: () => api<TinderCard>(`/tinder/cards/${id}`),
    enabled: Boolean(id) && enabled,
  });
}

export function useBotAccess(enabled = true) {
  return useQuery({
    queryKey: tinderKeys.botAccess,
    queryFn: () => api<BotAccess>('/tinder/bot-access'),
    enabled,
  });
}

export function useSetBotAccess() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { like?: boolean; match?: boolean }) =>
      api<BotAccess>('/tinder/bot-access', { method: 'POST', body }),
    onSuccess: (data) => queryClient.setQueryData(tinderKeys.botAccess, data),
  });
}

export function useSaveProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { bio: string; photo_url: string; university: string; gender: string; seeking: string[]; age: number; active: boolean }) =>
      api<{ profile: TinderProfile }>('/tinder/profile', { method: 'PUT', body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tinderKeys.profile });
      void queryClient.invalidateQueries({ queryKey: tinderKeys.deck });
    },
  });
}

export function useDeactivateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: boolean }>('/tinder/profile', { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tinderKeys.profile });
      void queryClient.invalidateQueries({ queryKey: tinderKeys.deck });
    },
  });
}

export function useLike() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api<{ matched: boolean; match_id?: string }>('/tinder/likes', {
        method: 'POST',
        body: { user_id: userId },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tinderKeys.deck });
      void queryClient.invalidateQueries({ queryKey: tinderKeys.matches });
      void queryClient.invalidateQueries({ queryKey: tinderKeys.profile });
    },
  });
}

export function usePass() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api<{ ok: boolean }>('/tinder/passes', { method: 'POST', body: { user_id: userId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tinderKeys.deck }),
  });
}

export function useRemovePass() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api<{ ok: boolean }>(`/tinder/passes/${userId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tinderKeys.deck }),
  });
}

export function useUnmatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (matchId: string) => api<{ ok: boolean }>(`/tinder/matches/${matchId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tinderKeys.matches }),
  });
}
