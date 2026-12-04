export const DEFAULT_BUSINESS_DATE = "2026-11-26";

const beijingTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  dateStyle: "short",
  timeStyle: "medium",
});

export function isBusinessDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = new Date(value);
  return (
    Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === value
  );
}

export function displayTime(value: string): string {
  return beijingTime.format(new Date(value));
}

export function businessDay(value: string): string {
  return displayTime(value).slice(0, 10);
}

export function shiftDays(date: string, days: number): string {
  const timestamp = new Date(date);
  timestamp.setUTCDate(timestamp.getUTCDate() + days);
  return timestamp.toISOString().slice(0, 10);
}

export function weekStart(date: string): string {
  const weekday = new Date(date).getUTCDay();
  return shiftDays(date, -((weekday + 6) % 7));
}

export function inDateRange(
  value: string,
  startDate?: string,
  endDate?: string,
): boolean {
  const date = businessDay(value);
  return (!startDate || date >= startDate) && (!endDate || date <= endDate);
}
