import type { DateFilter } from './types.ts'

export const exampleDate = '2026-11-26'
const chinaDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function displayTime(value: string) {
  return chinaDateTime.format(new Date(value))
}

export function businessDay(value: string) {
  return displayTime(value).slice(0, 10)
}

export function matchesDates(timestamp: string, { startDate, endDate }: DateFilter) {
  const day = businessDay(timestamp)
  return (!startDate || day >= startDate) && (!endDate || day <= endDate)
}

export function localInput(value: string) {
  return displayTime(value).replace(' ', 'T')
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(value)
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value
}

export function shiftDay(value: string, days: number) {
  const date = new Date(value)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function weekOf(value: string) {
  const offset = (new Date(value).getUTCDay() + 6) % 7
  return { startDate: shiftDay(value, -offset), endDate: shiftDay(value, 6 - offset) }
}

export function validTimestamp(value: string) {
  return validDate(value.slice(0, 10)) &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
}
