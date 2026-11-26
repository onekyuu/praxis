import { useEffect, useId, useRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { MockApi } from './mock-api.ts'

export interface PageProps {
  api: MockApi
  today: string
  onChange: () => void
  notify: (message: string) => void
}

export function Button({ variant = 'secondary', className = '', type = 'button', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet' }) {
  return <button type={type} className={`button button--${variant} ${className}`} {...props} />
}

export function PageHeading({ title, description, actions }:
  { title: string; description?: string; actions?: ReactNode }) {
  return <header className="page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {actions && <div className="row-actions">{actions}</div>}
  </header>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function Badge({ children, tone = 'blue' }:
  { children: ReactNode; tone?: 'blue' | 'green' | 'red' | 'gray' | 'amber' }) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

export function Empty({ title = '暂无记录' }: { title?: string }) {
  return <div className="empty"><span aria-hidden="true">—</span>{title}</div>
}

export function Pager({ total, page, pageSize, onPage }:
  { total: number; page: number; pageSize: number; onPage: (page: number) => void }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const currentPage = Math.min(page, totalPages)
  return <div className="pager" aria-label="分页">
    <span>共 {total} 条</span>
    <Button onClick={() => onPage(currentPage - 1)} disabled={currentPage === 1}>上一页</Button>
    <span>{currentPage} / {totalPages}</span>
    <Button onClick={() => onPage(currentPage + 1)} disabled={currentPage === totalPages}>下一页</Button>
  </div>
}

export function Dialog({ title, description, children, onClose }:
  { title: string; description?: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog ref={ref} className="dialog" aria-labelledby={headingId}
    aria-describedby={description ? descriptionId : undefined}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="dialog-head">
      <div><h2 id={headingId}>{title}</h2>{description && <p id={descriptionId}>{description}</p>}</div>
      <Button variant="quiet" className="icon-button" aria-label="关闭弹窗" onClick={onClose}>×</Button>
    </div>
    {children}
  </dialog>
}
