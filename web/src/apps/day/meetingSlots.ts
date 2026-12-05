import { parseLocalInput, type CalendarEvent } from './calendar.ts';

export type MeetingSlot = { starts_at: string; ends_at: string };

export function availableMeetingSlots(day: string, from: string, to: string, minutes: number,
  events: Pick<CalendarEvent, 'starts_at' | 'ends_at'>[], now: number): MeetingSlot[] {
  const lower = parseLocalInput(day + 'T' + from);
  const upper = parseLocalInput(day + 'T' + to);
  const limit = new Date(now);
  limit.setUTCDate(limit.getUTCDate() + 30);
  if (!lower || !upper || lower >= upper) return [];
  const busy = events.map(item => [Date.parse(item.starts_at), Date.parse(item.ends_at)] as const);
  if (busy.some(([start, end]) => !Number.isFinite(start) || !Number.isFinite(end) || start >= end)) return [];
  const [hour = 0, minute = 0] = from.split(':').map(Number);
  const slots: MeetingSlot[] = [];
  for (let clock = Math.ceil((hour * 60 + minute) / 30) * 30; clock < 1440; clock += 30) {
    const time = [Math.floor(clock / 60), clock % 60].map(value => String(value).padStart(2, '0')).join(':');
    const start = parseLocalInput(day + 'T' + time)?.getTime();
    if (start === undefined || start <= now + 60_000 || start > limit.getTime()) continue;
    const end = start + minutes * 60_000;
    if (end > upper.getTime()) break;
    if (!busy.some(([a, b]) => start < b && end > a)) slots.push({
      starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString(),
    });
  }
  return slots;
}
