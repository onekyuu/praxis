export const SAMPLE_DATE = '2026-11-26'

const beijing = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

export function isBusinessDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const instant = new Date(date)
  return Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === date
}

export function businessDate(value?: string | null): string {
  return value && isBusinessDate(value) ? value : SAMPLE_DATE
}

export function beijingTime(iso: string): string {
  return beijing.format(new Date(iso))
}

export function dayOf(iso: string): string {
  return beijingTime(iso).slice(0, 10)
}

export function localDateTime(iso: string): string {
  return beijingTime(iso).slice(0, 16).replace(' ', 'T')
}

export function shiftDay(date: string, days: number): string {
  const instant = new Date(date)
  instant.setUTCDate(instant.getUTCDate() + days)
  return instant.toISOString().slice(0, 10)
}

export function dayOfWeek(date: string): string {
  return weekdays[new Date(date).getUTCDay()]
}

export function weekBounds(date: string): [string, string] {
  const daysSinceMonday = (new Date(date).getUTCDay() + 6) % 7
  return [shiftDay(date, -daysSinceMonday), shiftDay(date, 6 - daysSinceMonday)]
}

export function inDateRange(iso: string, start?: string, end?: string): boolean {
  const day = dayOf(iso)
  return (!start || day >= start) && (!end || day <= end)
}
