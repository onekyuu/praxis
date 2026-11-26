import type { UserRole } from './types.ts'

const beijingTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit',
})

export function displayTime(value: string) {
  const time = new Date(value)
  return Number.isNaN(time.valueOf()) ? '—' : beijingTime.format(time)
}

export function businessDate(value: string) {
  return displayTime(value).slice(0, 10)
}

export function isBusinessDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && businessDate(`${value}T12:00:00+08:00`) === value
}

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function roleLabel(role: UserRole | null) {
  return role === null ? '待分配' : { admin: '管理员', leader: '领导', minister: '干部' }[role]
}

export function statusLabel(key: string) {
  const labels: Record<string, string> = {
    published: '已发布', sent: '成功', failed: '失败', pending: '待发送', sending: '发送中',
    create: '新增', update: '修改', delete: '删除', publish: '发布',
    schedule: '行程', user: '人员', company: '单位', category: '分类',
  }
  return Object.hasOwn(labels, key) ? labels[key] : key
}

type Cell = string | number | undefined | null

export function csvContent(headers: string[], rows: Cell[][]) {
  return '\uFEFF' + [headers, ...rows].map(row => row.map(value => {
    let cell = String(value ?? '')
    if (typeof value === 'string' && /^(?:\s*[=+@-]|[\t\r\n])/.test(cell)) cell = "'" + cell
    return '"' + cell.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
}

export function downloadCsv(filename: string, headers: string[], rows: Cell[][]) {
  const blob = new Blob([csvContent(headers, rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const download = document.createElement('a')
  download.href = url
  download.download = filename.endsWith('.csv') ? filename : filename + '.csv'
  download.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
