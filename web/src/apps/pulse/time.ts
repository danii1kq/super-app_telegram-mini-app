export function minutesLeft(expiresAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60_000));
}

export function localDateTime(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function meetingInput(title: string, start: string, end: string) {
  const starts = new Date(start).getTime();
  const ends = new Date(end).getTime();
  if (!title.trim() || title.trim().length > 200 || !Number.isFinite(starts) || !Number.isFinite(ends)
    || ends <= starts || ends - starts > 30 * 24 * 60 * 60_000) return null;
  return { title: title.trim(), starts_at: new Date(starts).toISOString(), ends_at: new Date(ends).toISOString(), all_day: false };
}

export function scheduledMeetingInput(title: string, start: string, end: string, now = Date.now()) {
  const input = meetingInput(title, start, end);
  if (!input) return null;
  const starts = new Date(input.starts_at);
  const ends = new Date(input.ends_at);
  if (localDateTime(starts) !== start || localDateTime(ends) !== end || +starts <= now ||
    +ends - +starts < 60_000 || +ends - +starts > 24 * 3_600_000) return null;
  return { title: input.title, starts_at: input.starts_at, ends_at: input.ends_at };
}
