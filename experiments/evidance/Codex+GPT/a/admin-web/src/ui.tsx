import { cloneElement, useEffect, useId, useRef } from 'react'
import type { ButtonHTMLAttributes, FormEvent, ReactElement, ReactNode } from 'react'
import type { Page, Result, Role } from './mock/types.ts'

const icons = {
  calendar: 'M8 2v4m8-4v4M3 9h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  dashboard: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-4a4 4 0 0 1 0 8',
  building: 'M3 21h18m-16 0V5l7-3 7 3v16M9 9h.01m5 0h.01M9 13h.01m5 0h.01M10 21v-4h4v4',
  logs: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 12h8m-8 4h8',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0',
  briefcase: 'M3 10h18m-14-3V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm5 3v3h4v-3',
  right: 'm9 18 6-6-6-6',
  left: 'm15 18-6-6 6-6',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  reset: 'M3 10a9 9 0 1 1 1.5 7M3 4v6h6',
  close: 'm6 6 12 12M6 18 18 6',
  pin: 'M20 10c0 6-8 11-8 11s-8-5-8-11a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  send: 'm22 2-7 20-4-9-9-4Zm0 0L11 13',
  lock: 'M7 11V7a5 5 0 0 1 10 0v4m-11 0h12a2 2 0 0 1 2 2v7H4v-7a2 2 0 0 1 2-2Z',
  check: 'm5 12 4 4 10-10',
} as const

export type IconName = keyof typeof icons

export function Icon({ name, size = 19 }: { name: IconName, size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
}

export function Button({ children, icon, variant = 'default', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: IconName
  variant?: 'default' | 'primary' | 'text'
}) {
  return <button type="button" className={`button button-${variant}`} {...props}>
    {icon && <Icon name={icon} size={17} />}{children}
  </button>
}

export function PageHeading({ title, description, actions }: { title: string, description?: string, actions?: ReactNode }) {
  return <header className="page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {actions && <div className="actions">{actions}</div>}
  </header>
}

export function Field({ label, children }: { label: string, children: ReactElement<{ id?: string }> }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>{cloneElement(children, { id })}</div>
}

export function Filters({ children, onClear }: { children: ReactNode, onClear: () => void }) {
  return <div className="filters">
    {children}
    <Button icon="reset" onClick={onClear}>清除筛选</Button>
  </div>
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode, tone?: 'blue' | 'good' | 'bad' | 'warn' | 'neutral' }) {
  return <span className={`badge badge-${tone}`}><i />{children}</span>
}

export function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" className="swatch" style={{ backgroundColor: color }} />
}

export function Notice({ children, error = false, warning = false }: { children: ReactNode, error?: boolean, warning?: boolean }) {
  if (!children) return null
  const tone = error ? ' notice-error' : warning ? ' notice-warning' : ''
  return <div className={`notice${tone}`} role={error ? 'alert' : 'status'}>
    <Icon name={error ? 'lock' : warning ? 'bell' : 'check'} size={17} />{children}
  </div>
}

export function ReadError({ response }: { response: Result<unknown> }) {
  return <Notice error>{response.message}</Notice>
}

export function Empty({ children = '暂无符合条件的记录' }: { children?: ReactNode }) {
  return <div className="empty"><Icon name="logs" size={24} /><p>{children}</p></div>
}

interface Column<T> {
  label: string
  render: (row: T) => ReactNode
}

export function Table<T extends { id: number }>({ columns, rows, label }: { columns: Column<T>[], rows: T[], label: string }) {
  if (!rows.length) return <Empty />
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
    <table>
      <thead><tr>{columns.map(column => <th key={column.label} scope="col">{column.label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>{columns.map(column => <td key={column.label}>{column.render(row)}</td>)}</tr>)}</tbody>
    </table>
  </div>
}

export function PageControls<T>({ data, onPage }: { data: Page<T>, onPage: (page: number) => void }) {
  return <div className="pagination">
    <span>共 {data.total} 条记录</span>
    <div className="actions">
      <Button icon="left" aria-label="上一页" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)} />
      <span aria-live="polite">{data.page} / {data.totalPages}</span>
      <Button icon="right" aria-label="下一页" disabled={data.page >= data.totalPages} onClick={() => onPage(data.page + 1)} />
    </div>
  </div>
}

export function Dialog({ title, children, onClose, onSubmit, submitText = '保存', error }: {
  title: string, children: ReactNode, onClose: () => void, onSubmit?: (event: FormEvent<HTMLFormElement>) => void,
  submitText?: string, error?: string,
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  const content = <div className="dialog-body">{children}<Notice error>{error}</Notice></div>
  return <dialog ref={ref} aria-labelledby={id} onCancel={onClose}>
    <header className="dialog-header">
      <h2 id={id}>{title}</h2>
      <Button icon="close" variant="text" aria-label="关闭" onClick={onClose} />
    </header>
    {onSubmit
      ? <form onSubmit={onSubmit}>{content}<footer className="dialog-footer">
        <Button onClick={onClose}>取消</Button><Button type="submit" variant="primary">{submitText}</Button>
      </footer></form>
      : <>{content}<footer className="dialog-footer"><Button onClick={onClose}>关闭</Button></footer></>}
  </dialog>
}

export function roleLabel(role: Role): string {
  if (role === null) return '待分配'
  return { admin: '管理员', leader: '领导', minister: '干部', privileged_staff: '授权人员' }[role]
}

type Cell = string | number | null | undefined

export function toCsv(rows: Cell[][]): string {
  return '\uFEFF' + rows.map(row => row.map(value => {
    const raw = String(value ?? '')
    const text = typeof value === 'string' && /^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw
    return `"${text.replaceAll('"', '""')}"`
  }).join(',')).join('\r\n')
}

export function downloadCsv(filename: string, rows: Cell[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
