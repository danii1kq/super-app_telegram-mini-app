import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { pulseKeys, type Attendance, type PulseMeeting, type PulseStatus } from './api';

export function useCreateStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { text: string; expiresAt: string; audience: string[] }) =>
      api<PulseStatus>('/pulse', {
        method: 'POST',
        body: { text: input.text, expires_at: input.expiresAt, audience: input.audience },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: pulseKeys.feed }),
  });
}

export function useRespond() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (statusId: string) =>
      api<{ ok: boolean }>(`/pulse/${statusId}/responses`, { method: 'POST' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: pulseKeys.feed }),
  });
}

export function useCloseStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (statusId: string) =>
      api<{ ok: boolean }>(`/pulse/${statusId}/close`, { method: 'POST' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: pulseKeys.feed }),
  });
}

export function useCancelResponse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (statusId: string) => api<{ ok: boolean }>(`/pulse/${statusId}/responses`, { method: 'DELETE' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: pulseKeys.feed }),
  });
}

export function useSavePulseMeeting() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { title: string; starts_at: string; ends_at: string; all_day: boolean }) =>
      api<{ id: string }>('/day/events', { method: 'POST', body: input }),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ['day'] }), queryClient.invalidateQueries({ queryKey: ['today'] })]),
  });
}

export function useScheduleMeeting(statusId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (body: { title: string; starts_at: string; ends_at: string }) =>
      api<PulseMeeting>(`/pulse/${statusId}/meeting`, { method: 'POST', body }),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: pulseKeys.feed }),
        cache.invalidateQueries({ queryKey: ['today'] }),
      ]);
    },
  });
}

type MeetingAction = { attendance: Exclude<Attendance, 'invited'> } | { enabled: boolean } | { cancel: true };

export function useChangeMeeting(id: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (action: MeetingAction) => {
      const path = `/pulse-meetings/${id}`;
      if ('cancel' in action) return api<void>(path, { method: 'DELETE' });
      return api<void>(path + ('attendance' in action ? '/attendance' : '/calendar'), { method: 'PUT', body: action });
    },
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: pulseKeys.meeting(id) }),
        cache.invalidateQueries({ queryKey: pulseKeys.feed }),
        cache.invalidateQueries({ queryKey: ['day'] }),
        cache.invalidateQueries({ queryKey: ['today'] }),
      ]);
    },
  });
}
