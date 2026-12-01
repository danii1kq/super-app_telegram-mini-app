import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { zenApi } from '@/app/zenAccess';
import type { Lang } from '@/shared/i18n';

export interface ZenConsent {
  accepted: boolean;
  version: number;
  required_version: number;
  generation_enabled: boolean;
  test_adapter: boolean;
  deepseek_check?: boolean;
}

export interface ZenMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  created_at: string;
  expires_at: string;
  is_crisis?: boolean;
}

export interface ZenSendResult {
  message: ZenMessage;
  user_message: ZenMessage;
  crisis?: boolean;
  isCrisis?: boolean;
  help?: boolean;
  generation_enabled: boolean;
}

export interface ZenSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  legacy?: boolean;
}

export interface ZenMemory {
  enabled: boolean;
  summary?: string;
  draft?: string;
  revision: number;
}

export type ZenMemoryAction =
  | { action: 'enable' | 'disable' }
  | { action: 'approve'; revision: number; summary: string }
  | { action: 'reject'; revision: number };

export const zenKeys = {
  sessions: (account: string) => ['zen', account, 'sessions'] as const,
  history: (account: string, session?: string) => ['zen', account, 'history', ...(session ? [session] : [])] as const,
  memory: (account: string) => ['zen', account, 'memory'] as const,
};

function withCursor(path: string, before: string | null) {
  return before ? `${path}?${new URLSearchParams({ before })}` : path;
}

export function useZenConsent(accountId: string | undefined) {
  return useQuery({
    queryKey: ['zen', accountId, 'consent'],
    queryFn: ({ signal }) => zenApi<{ consent: ZenConsent }>('/sruzen/consent', { signal }),
    select: data => data.consent,
    enabled: Boolean(accountId),
    staleTime: 0,
  });
}

export function useZenAccept(accountId: string | undefined) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (version: number) => zenApi<{ consent: ZenConsent }>('/sruzen/consent', { method: 'PUT', body: { version } }),
    onSuccess: data => {
      cache.setQueryData(['zen', accountId, 'consent'], data);
      if (accountId) cache.removeQueries({ queryKey: zenKeys.history(accountId) });
    },
  });
}

export function useZenSessions(account: string) {
  return useInfiniteQuery({
    queryKey: zenKeys.sessions(account),
    queryFn: ({ signal, pageParam }) => zenApi<{ sessions: ZenSession[]; next_before?: string }>(withCursor('/chat/sessions', pageParam), { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next_before || undefined,
    enabled: Boolean(account),
    gcTime: 0,
  });
}

export function useZenHistory(account: string, sessionId: string) {
  return useInfiniteQuery({
    queryKey: zenKeys.history(account, sessionId),
    queryFn: ({ signal, pageParam }) => zenApi<{ messages: ZenMessage[]; next_before?: string }>(withCursor(`/chat/sessions/${encodeURIComponent(sessionId)}/messages`, pageParam), { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next_before || undefined,
    enabled: Boolean(account && sessionId),
    gcTime: 0,
  });
}

export function useZenMemory(account: string) {
  return useQuery({
    queryKey: zenKeys.memory(account),
    queryFn: ({ signal }) => zenApi<{ memory: ZenMemory }>('/chat/memory', { signal }),
    select: data => data.memory,
    gcTime: 0,
  });
}

export function createZenSession(title: string, signal: AbortSignal) {
  return zenApi<{ session: ZenSession }>('/chat/sessions', { method: 'POST', body: { title }, signal });
}

export function sendZenMessage(sessionId: string, text: string, language: Lang, clientId: string, signal: AbortSignal) {
  return zenApi<ZenSendResult>('/chat', { method: 'POST', body: { session_id: sessionId, text, language }, clientId, signal });
}

export function checkZenDeepSeek(language: Lang, signal: AbortSignal) {
  return api<{ answer: string; model: string; reasoning_effort: string }>('/admin/sruzen/deepseek-check', { method: 'POST', body: { language }, signal });
}

export function useZenProviderStatus() {
  return useQuery({
    queryKey: ['admin', 'zen-provider-status'],
    queryFn: ({ signal }) => api<{ key_configured: boolean; check_enabled: boolean; model: string }>('/admin/sruzen/provider-status', { signal }),
    gcTime: 0,
    retry: false,
  });
}

export function updateZenMemory(action: ZenMemoryAction, signal: AbortSignal) {
  return zenApi<{ memory: ZenMemory }>('/chat/memory', { method: 'PATCH', body: action, signal });
}

export function deleteZenData(scope: 'chat' | 'all' | 'consent', sessionId: string, signal: AbortSignal) {
  const path = scope === 'chat' ? `/chat/sessions/${encodeURIComponent(sessionId)}` : scope === 'all' ? '/chat/memory' : '/sruzen/consent';
  return zenApi<{ ok: boolean }>(path, { method: 'DELETE', signal });
}
