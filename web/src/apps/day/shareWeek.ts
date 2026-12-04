import { addDays, localDayKey, sortEvents } from './calendar.ts';
import type { DayEvent } from './api.ts';

export function daysForShare(events: DayEvent[], monday: Date) {
  const sorted = sortEvents(events);
  const end = addDays(monday, 7).getTime();
  const groups = new Map<string, DayEvent[]>();
  for (const event of sorted) {
    const starts = Date.parse(event.starts_at);
    const ends = Date.parse(event.ends_at);
    if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts || starts >= end || ends <= monday.getTime()) continue;
    const key = localDayKey(new Date(Math.max(starts, monday.getTime())));
    const items = groups.get(key) ?? [];
    items.push(event);
    groups.set(key, items);
  }
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(monday, index);
    return { date, items: groups.get(localDayKey(date)) ?? [] };
  });
}

const singleLine = (value: string) => value.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();

export function formatSharedEvent(event: DayEvent, locale: string, allDay: string, includeLocation: boolean) {
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const datedTime = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  // All-day ends are exclusive.
  const lastDay = event.all_day ? new Date(end.getTime() - 1) : end;
  const multipleDays = localDayKey(start) !== localDayKey(lastDay);
  const when = event.all_day ? multipleDays ? `${allDay}, ${date.format(start)} – ${date.format(lastDay)}` : allDay
    : (multipleDays ? datedTime : time).formatRange(start, end);
  const place = includeLocation && event.location ? singleLine(event.location) : '';
  return `${when} · ${singleLine(event.title)}${place ? ` · ${place}` : ''}`;
}
