import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';

export interface Report {
  id: string;
  target_kind: string;
  target_id: string;
  reason: string;
  state: string;
  category: string;
  target_user_id: string;
  target_name: string;
  target_hidden?: boolean;
  created_at: string;
  resolution_note?: string;
}

export interface AdminUser {
  id: string;
  public_name: string;
  username: string;
  role: 'user' | 'moderator' | 'admin';
  status: string;
}

export interface AuditAction {
  id: string;
  moderator: string;
  target_kind: string;
  target_id: string;
  action: string;
  note: string;
  created_at: string;
}

export const moderationKeys = {
  reports: (state: string) => ['moderation', 'reports', state] as const,
  users: (query: string) => ['moderation', 'users', query] as const,
  audit: ['moderation', 'audit'] as const,
};

export function useReports(state: string) {
  return useInfiniteQuery({
    queryKey: moderationKeys.reports(state),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api<{ reports: Report[]; next_before: string | null }>(`/mod/reports?state=${encodeURIComponent(state)}&before=${pageParam}`, { signal }),
    getNextPageParam: page => page.next_before ?? undefined,
    select: data => data.pages.flatMap(page => page.reports),
    staleTime: 15_000,
  });
}

export function useAdminUsers(query: string) {
  return useQuery({
    queryKey: moderationKeys.users(query),
    queryFn: () => api<{ users: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(query)}`),
    select: (data) => data.users,
    enabled: query.trim().length >= 2,
  });
}

export function useAudit() {
  return useQuery({
    queryKey: moderationKeys.audit,
    queryFn: () => api<{ actions: AuditAction[] }>('/admin/audit'),
    select: (data) => data.actions,
  });
}

export function useResolveReport() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; state: 'resolved' | 'rejected'; note: string }) =>
      api<{ ok: boolean }>(`/mod/reports/${input.id}/resolve`, { method: 'POST', body: { state: input.state, note: input.note } }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['moderation', 'reports'] }),
  });
}

export function useHideTarget(kind: 'post' | 'comment') {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ ok: boolean }>(`/mod/${kind}s/${id}/hide`, { method: 'POST' }),
    onSuccess: () => Promise.all([
      cache.invalidateQueries({ queryKey: ['moderation', 'reports'] }),
      cache.resetQueries({ queryKey: ['social', 'comments'] }),
      cache.invalidateQueries({ queryKey: ['social', 'post'] }),
      cache.invalidateQueries({ queryKey: ['social', 'feed'] }),
    ]),
  });
}

export function useArtVisibility() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ id, hide }: { id: string; hide: boolean }) =>
      api<{ ok: boolean }>(`/mod/art/posts/${id}/${hide ? 'hide' : 'restore'}`, { method: 'POST' }),
    onSuccess: () => Promise.all([
      cache.invalidateQueries({ queryKey: ['moderation', 'reports'] }),
      cache.invalidateQueries({ queryKey: ['art'] }),
      cache.resetQueries({ queryKey: ['art-images'] }),
    ]),
  });
}

export function useWarn() {
  return useMutation({
    mutationFn: (input: { id: string; note: string; report_id: string }) => api<{ ok: boolean }>(`/mod/users/${input.id}/warn`, { method: 'POST', body: input }),
  });
}

export function useMute() {
  return useMutation({
    mutationFn: (input: { id: string; reason: string; duration_hours: number; report_id: string }) => api<{ ok: boolean }>(`/mod/users/${input.id}/mute`, { method: 'POST', body: input }),
  });
}

export function useSetRole() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; role: 'user' | 'moderator' | 'admin' }) => api<{ ok: boolean }>(`/admin/users/${input.id}/role`, { method: 'POST', body: { role: input.role } }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['moderation', 'users'] }),
  });
}

export function useBan(ban: boolean) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; reason: string }) => api<{ ok: boolean }>(`/admin/users/${input.id}/${ban ? 'ban' : 'unban'}`, { method: 'POST', body: { reason: input.reason } }),
    onSuccess: () => Promise.all([
      cache.invalidateQueries({ queryKey: ['moderation', 'users'] }),
      cache.resetQueries({ queryKey: ['social'] }),
      cache.invalidateQueries({ queryKey: ['art'] }),
      cache.resetQueries({ queryKey: ['art-images'] }),
    ]),
  });
}

export function useSubmitReport() {
  return useMutation({
    mutationFn: (input: { target_kind: string; target_id: string; category: string; reason: string }) => api<{ id: string; state: string }>('/reports', { method: 'POST', body: input }),
  });
}
