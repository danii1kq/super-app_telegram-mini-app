import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';

export interface PulseStatus {
  id: string;
  author_id: string;
  author_name: string;
  text: string;
  expires_at: string;
  created_at: string;
  closed_at?: string;
  responses: number;
  mine: boolean;
  responded: boolean;
  meeting_scheduled?: boolean;
  time_slots?: PulseTimeSlot[];
  final_slot_id?: string;
}

export interface PulseTimeSlot {
  id: string;
  starts_at: string;
  ends_at: string;
  votes: number;
  voted: boolean;
}

export type Attendance = 'invited' | 'going' | 'declined';
export type PulseMeeting = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  cancelled_at?: string;
  mine: boolean;
  attendance: Attendance;
  in_calendar: boolean;
  going: number;
  revision: number;
  members?: (PulseResponder & { attendance: Attendance })[];
};

export const pulseKeys = {
  feed: ['pulse', 'feed'] as const,
  responses: (id: string) => ['pulse', 'responses', id] as const,
  meeting: (id: string) => ['pulse', 'meeting', id] as const,
  status: (id: string) => ['pulse', 'status', id] as const,
};

export function usePulseStatus(id: string, enabled: boolean) {
  const { me } = useSession();
  return useQuery({
    queryKey: [...pulseKeys.status(id), me?.id],
    queryFn: ({ signal }) => api<PulseStatus>(`/pulse/${id}`, { signal }),
    enabled,
    retry: false,
    refetchOnWindowFocus: 'always',
  });
}

export function usePulseFeed(enabled = true) {
  const { me } = useSession();
  return useQuery({
    queryKey: [...pulseKeys.feed, me?.id],
    queryFn: ({ signal }) => api<{ statuses: PulseStatus[]; meetings?: PulseMeeting[] }>('/pulse', { signal }),
    refetchOnWindowFocus: 'always',
    enabled,
  });
}

export interface PulseResponder {
  id: string;
  public_name: string;
}

export function usePulseResponders(id: string, enabled: boolean) {
  const { me } = useSession();
  return useQuery({
    queryKey: [...pulseKeys.responses(id), me?.id],
    queryFn: ({ signal }) => api<{ people: PulseResponder[] }>(`/pulse/${id}/responses`, { signal }),
    select: (data) => data.people,
    enabled,
    staleTime: 0,
  });
}

export function usePulseMeeting(id: string, enabled: boolean) {
  const { me } = useSession();
  return useQuery({
    queryKey: [...pulseKeys.meeting(id), me?.id],
    queryFn: ({ signal }) => api<PulseMeeting>(`/pulse-meetings/${id}`, { signal }),
    enabled,
    retry: false,
    refetchOnWindowFocus: 'always',
  });
}
