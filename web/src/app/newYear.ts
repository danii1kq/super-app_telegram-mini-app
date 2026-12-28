/** The season and midnight both follow the device's local calendar. */
export function holidayYear(date: Date): number | undefined {
  if (date.getMonth() === 11 && date.getDate() >= 15) return date.getFullYear() + 1;
  if (date.getMonth() === 0 && date.getDate() <= 10) return date.getFullYear();
}

export function countdown(year: number, now: number) {
  const seconds = Math.ceil((+new Date(year, 0, 1) - now) / 1000);
  if (seconds <= 0) return;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return days ? { days, hours, minutes } : { hours, minutes, seconds: seconds % 60 };
}
