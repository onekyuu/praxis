import { cloneElement, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactElement, ReactNode } from 'react'
import type { MockApi } from '../mock/api.ts'
import type { Category, DateFilter, PaginatedData, Role } from '../mock/types.ts'
import { Icon } from './Icon.tsx'

export type RunWrite = <T>(action: () => T, message?: string) => Promise<T>
export interface PageProps { api: MockApi; write: RunWrite }

export const roleNames: Record<Role, string> = { admin: '管理员', leader: '领导', minister: '干部' }
export const actionNames: Record<string, string> = { create: '新增', update: '修改', delete: '删除', publish: '发布' }
export const moduleNames: Record<string, string> = { schedule: '行程', user: '人员', company: '单位', category: '分类' }
export const errorText = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试'

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <header className="page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="actions">{children}</div>}
  </header>
}

export function Field({ label, children, wide }: { label: string; children: ReactElement<{ id?: string }>; wide?: boolean }) {
  const id = useId()
  return <div className={wide ? 'field wide' : 'field'}>
    <label htmlFor={id}>{label}</label>{cloneElement(children, { id })}
  </div>
}

export interface Option { id: number | string; name: string }

export function FilterSelect({ label, options, value, onChange, all = '全部' }: {
  label: string; options: Option[]; value?: number | string; all?: string; onChange: (value: string) => void
}) {
  return <Field label={label}>
    <select value={value ?? ''} onChange={event => onChange(event.target.value)}>
      <option value="">{all}</option>
      {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
  </Field>
}

export function DateRange({ value, onChange }: { value: DateFilter; onChange: (change: DateFilter) => void }) {
  return <>
    <Field label="开始日期"><input type="date" value={value.startDate ?? ''} max={value.endDate}
      onChange={event => onChange({ ...value, startDate: event.target.value || undefined })} /></Field>
    <Field label="结束日期"><input type="date" value={value.endDate ?? ''} min={value.startDate}
      onChange={event => onChange({ ...value, endDate: event.target.value || undefined })} /></Field>
  </>
}

export function Table({ headings, children, empty }: { headings: string[]; children: ReactNode; empty?: string }) {
  return <div className="table-scroll"><table>
    <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{children}{empty && <tr><td colSpan={headings.length} className="empty">{empty}</td></tr>}</tbody>
  </table></div>
}

export function Pagination({ data, onChange }: { data: PaginatedData<unknown>; onChange: (page: number) => void }) {
  return <footer className="pagination">
    <span>共 {data.total} 条记录</span>
    <div className="actions">
      <button className="button compact" disabled={data.page <= 1} onClick={() => onChange(data.page - 1)}>上一页</button>
      <span>第 {data.page} / {data.totalPages} 页</span>
      <button className="button compact" disabled={data.page >= data.totalPages} onClick={() => onChange(data.page + 1)}>下一页</button>
    </div>
  </footer>
}

export function Tag({ children, tone = 'blue' }: { children: ReactNode; tone?: 'blue' | 'green' | 'gray' | 'orange' | 'red' }) {
  return <span className={`tag tag-${tone}`}>{children}</span>
}

export function CategoryLabel({ category }: { category?: Category }) {
  if (!category) return <span className="muted">—</span>
  return <span className="category-label"><span className="color-dot" style={{ backgroundColor: category.color }} />{category.name}</span>
}

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  return <dialog ref={dialog} className="dialog" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header className="dialog-heading"><h2 id={heading}>{title}</h2>
      <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}><Icon name="close" /></button>
    </header>
    {children}
  </dialog>
}

export function EditForm({ children, onSubmit, onClose, submitLabel = '保存', message }: {
  children: ReactNode; onSubmit: (data: FormData) => Promise<void>; onClose: () => void; submitLabel?: string; message?: ReactNode
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      await onSubmit(data)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return <form onSubmit={submit} className="edit-form">
    <fieldset className="form-grid" disabled={busy}>{children}</fieldset>
    {message}
    {error && <p role="alert" className="form-error">{error}</p>}
    <footer className="dialog-actions">
      <button type="button" className="button" onClick={onClose} disabled={busy}>取消</button>
      <button className="button primary" disabled={busy}>{busy ? '处理中…' : submitLabel}</button>
    </footer>
  </form>
}
