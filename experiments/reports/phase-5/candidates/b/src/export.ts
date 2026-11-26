function csvCell(value: unknown) {
  const text = String(value ?? '')
  // 电子表格打开 CSV 时，将公式前缀按普通文本处理。
  const safeText = /^[\u0000-\u0020]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text
  return `"${safeText.replaceAll('"', '""')}"`
}

export function downloadCsv(name: string, headers: string[], rows: unknown[][]) {
  const csv = '\ufeff' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.csv'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}
