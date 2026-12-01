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
  sruzen_access: boolean;
  sruzen_access_granted: boolean;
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

export function useReports(state: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: moderationKeys.reports(state),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api<{ reports: Report[]; next_before: string | null }>(`/mod/reports?state=${encodeURIComponent(state)}&before=${pageParam}`, { signal }),
    getNextPageParam: page => page.next_before ?? undefined,
    select: data => data.pages.flatMap(page => page.reports),
    staleTime: 15_000,
    enabled,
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

export const contentRoutes = { post: 'posts', comment: 'comments', art_post: 'art/posts', art_comment: 'art/comments' } as const;
export type ContentKind = keyof typeof contentRoutes;

export function isContentKind(kind: string): kind is ContentKind {
  return Object.hasOwn(contentRoutes, kind);
}

export function useTargetVisibility() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, id, reason }: { kind: ContentKind; id: string; reason?: string }) =>
      api<{ ok: boolean }>(`/mod/${contentRoutes[kind]}/${id}/${reason ? 'hide' : 'restore'}`, {
        method: 'POST', body: reason ? { reason } : undefined,
      }),
    onSuccess: () => Promise.all([
      cache.invalidateQueries({ queryKey: ['moderation', 'reports'] }),
      cache.invalidateQueries({ queryKey: ['social'] }),
      cache.invalidateQueries({ queryKey: ['art'] }),
      cache.resetQueries({ queryKey: ['art-images'] }),
      cache.invalidateQueries({ queryKey: ['moderation', 'personal'] }),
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

export function useSetZenAccess() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api<{ sruzen_access: boolean; sruzen_access_granted: boolean }>(`/admin/users/${encodeURIComponent(id)}/sruzen-access`, {
      method: 'PUT', body: { enabled },
    }),
    onSuccess: (access, { id }) => {
      cache.setQueriesData<{ users: AdminUser[] }>({ queryKey: ['moderation', 'users'] }, current => current && ({
        users: current.users.map(user => user.id === id ? { ...user, ...access } : user),
      }));
      return Promise.all([
        cache.invalidateQueries({ queryKey: ['moderation', 'users'] }),
        cache.invalidateQueries({ queryKey: moderationKeys.audit }),
      ]);
    },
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
