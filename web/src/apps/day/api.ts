import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';

export interface DayEvent {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  location?: string;
  source_ref?: string;
  reminder_minutes?: number;
  recurring?: boolean;
  editable?: boolean;
  version?: number;
  pulse_meeting_id?: string;
  series_id?: string;
  occurrence_date?: string;
  series_version?: number;
  timezone?: string;
  first_date?: string;
  last_date?: string;
}

type CalendarMeeting = Pick<DayEvent, 'id' | 'title' | 'starts_at' | 'ends_at'>;
function calendarEvents(result: { events: DayEvent[]; meetings?: CalendarMeeting[] }): DayEvent[] {
  if (!result.meetings?.length) return result.events;
  return [...result.events, ...result.meetings.map(meeting => ({
    ...meeting, id: 'pulse:' + meeting.id, pulse_meeting_id: meeting.id, all_day: false,
  }))];
}

export const dayKeys = {
  all: ['day'] as const,
  status: ['day', 'status'] as const,
  events: (from: string, to: string) => ['day', 'events', from, to] as const,
};

export function useDayStatus(enabled = true) {
  return useQuery({
    queryKey: dayKeys.status,
    queryFn: () => api<{ linked: boolean; configured: boolean; builtin: boolean; import_available: boolean }>('/apps/day/status'),
    enabled,
  });
}

export function useDayEvents(from: string, to: string, enabled: boolean, options?: { refetchOnMount: 'always' }) {
  const { me } = useSession();
  return useQuery({
    queryKey: [...dayKeys.events(from, to), me?.id],
    queryFn: ({ signal }) => api<{ events: DayEvent[]; meetings?: CalendarMeeting[] }>(`/apps/day/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { signal }),
    select: calendarEvents,
    enabled,
    refetchOnWindowFocus: 'always',
    ...options,
  });
}

export function useDayEvent(id: string) {
  return useQuery({
    queryKey: ['day', 'event', id],
    queryFn: ({ signal }) => api<DayEvent>(`/day/events/${id}`, { signal }),
    refetchOnWindowFocus: false,
    staleTime: 0,
  });
}

export interface WeatherCity { id: number; name: string; region: string; country: string; latitude: number; longitude: number }
export interface WeatherDay { date: string; code: number; min: number; max: number }
export interface WeatherHour { time: string; code: number; temp: number; rain: number }

export function useWeatherCities(query: string, language: string) {
  return useQuery({
    queryKey: ['day', 'weather-cities', query, language],
    queryFn: ({ signal }) => api<{ cities: WeatherCity[] }>(`/day/weather/cities?q=${encodeURIComponent(query)}&language=${language}`, { signal }),
    select: (result) => result.cities,
    enabled: query.length >= 2,
    staleTime: 15 * 60_000,
  });
}

export function useWeather(city: WeatherCity | null, timezone: string, enabled = true) {
  return useQuery({
    queryKey: ['day', 'weather', city?.latitude, city?.longitude, timezone],
    queryFn: ({ signal }) => api<{ days: WeatherDay[] }>(`/day/weather?latitude=${city?.latitude}&longitude=${city?.longitude}&timezone=${encodeURIComponent(timezone)}`, { signal }),
    select: (result) => result.days,
    enabled: city !== null && enabled,
    staleTime: 15 * 60_000,
    refetchInterval: 15 * 60_000,
  });
}

export function useWeatherHourly(city: WeatherCity | null, timezone: string, enabled = true) {
  return useQuery({
    queryKey: ['day', 'weather-hourly', city?.latitude, city?.longitude, timezone],
    queryFn: ({ signal }) => api<{ hours: WeatherHour[] }>(`/day/weather/hourly?latitude=${city?.latitude}&longitude=${city?.longitude}&timezone=${encodeURIComponent(timezone)}`, { signal }),
    select: (result) => result.hours,
    enabled: city !== null && enabled,
    staleTime: 10 * 60_000,
    refetchInterval: 15 * 60_000,
  });
}
