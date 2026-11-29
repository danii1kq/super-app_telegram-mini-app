import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import type { Lang } from '@/shared/i18n';

export interface ZenConsent {
  accepted: boolean;
  version: number;
  required_version: number;
  generation_enabled: boolean;
  test_adapter: boolean;
}

export interface ZenMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  created_at: string;
  expires_at: string;
}

export interface ZenSendResult {
  message: ZenMessage;
  user_message: ZenMessage;
  crisis?: boolean;
  help?: boolean;
  generation_enabled: boolean;
}

const key = (accountId: string | undefined) => ['zen', accountId, 'history'] as const;

export function useZenConsent(accountId: string | undefined) {
  return useQuery({
    queryKey: ['zen', accountId, 'consent'],
    queryFn: ({ signal }) => api<{ consent: ZenConsent }>('/sruzen/consent', { signal }),
    select: data => data.consent,
    enabled: Boolean(accountId),
    staleTime: 0,
  });
}

export function useZenAccept(accountId: string | undefined) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (version: number) => api<{ consent: ZenConsent }>('/sruzen/consent', { method: 'PUT', body: { version } }),
    onSuccess: data => {
      cache.setQueryData(['zen', accountId, 'consent'], data);
      cache.removeQueries({ queryKey: key(accountId) });
    },
  });
}

export function useZenHistory(accountId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: key(accountId),
    queryFn: ({ signal }) => api<{ messages: ZenMessage[] }>('/sruzen/history', { signal }),
    select: data => data.messages,
    enabled: Boolean(accountId) && enabled,
    gcTime: 0,
    staleTime: 0,
  });
}

export function useZenSend(accountId: string | undefined) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ text, language, clientId }: { text: string; language: Lang; clientId: string }) =>
      api<ZenSendResult>('/sruzen/messages', { method: 'POST', body: { text, language }, clientId }),
    retry: false,
    onSuccess: data => {
      cache.setQueryData<{ messages: ZenMessage[] }>(key(accountId), current => {
        const messages = [...(current?.messages ?? [])];
        for (const message of [data.user_message, data.message]) {
          if (!messages.some(item => item.id === message.id)) messages.push(message);
        }
        return { messages };
      });
    },
  });
}

export function useZenClear(accountId: string | undefined, revoke: boolean) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: boolean }>(revoke ? '/sruzen/consent' : '/sruzen/history', { method: 'DELETE' }),
    onSuccess: () => {
      cache.removeQueries({ queryKey: key(accountId) });
      if (revoke) {
        cache.setQueryData<{ consent: ZenConsent } | undefined>(['zen', accountId, 'consent'], current => current ? {
          consent: { ...current.consent, accepted: false, version: 0 },
        } : current);
      }
    },
  });
}
