import { useState } from 'react'
import type { FormEvent } from 'react'
import type { MockApi } from '../mock/api.ts'
import { beijingTime } from '../mock/dates.ts'
import { canUpdateUser, isGroupAdmin } from '../mock/permissions.ts'
import type { AssignedRole, Role, User } from '../mock/types.ts'
import { Badge, Button, Dialog, Field, Notice, PageControls, PageHeading, ReadError, roleLabel, Table } from '../ui.tsx'

const roles: AssignedRole[] = ['leader', 'minister', 'admin']

export function People({ api, actor, onSaved }: { api: MockApi, actor: User, onSaved: () => void }) {
  const [role, setRole] = useState<Role | undefined>()
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<User | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const response = api.listUsers({ page, role })
  const data = response.data
  const visibleCompanies = api.listCompanies({ pageSize: 100 }).data?.list ?? []
  const scheduleCompanies = api.scheduleOptions().data?.companies ?? []
  const companies = [...new Map([...visibleCompanies, ...scheduleCompanies].map(row => [row.id, row])).values()]

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const form = new FormData(event.currentTarget)
    const value = form.get('role')
    const assigned = roles.find(item => item === value) ?? null
    const result = api.updateUser(editing.id, assigned, Number(form.get('company')) || undefined)
    if (!result.data) return setError(result.message)
    setEditing(null)
    setPage(1)
    setMessage(`已保存 ${result.data.nickname} 的人员设置`)
    onSaved()
  }

  return <>
    <PageHeading title="人员与角色" description={isGroupAdmin(actor)
      ? '集团人员名录。待分配申请由申请人所属单位管理员处理。'
      : `${actor.company?.name ?? '本单位'}人员名录与待分配申请。`} />
    <Notice>{message}</Notice>
    <section className="panel">
      <div className="tabs" role="group" aria-label="人员角色筛选">
        {[undefined, ...roles, null].map(item => <button type="button" key={String(item)} aria-pressed={item === role}
          onClick={() => { setRole(item); setPage(1) }}>{item === undefined ? '全部人员' : roleLabel(item)}</button>)}
      </div>
      {data ? <>
        <Table label="人员名录" rows={data.list} columns={[
          { label: '姓名', render: row => <strong>{row.nickname}</strong> },
          { label: '角色', render: row => <Badge tone={row.role === null ? 'warn' : 'blue'}>{roleLabel(row.role)}</Badge> },
          { label: '所属单位', render: row => row.company?.name ?? '—' },
          { label: '建档时间', render: row => beijingTime(row.createdAt).slice(0, 10) },
          { label: '操作', render: row => canUpdateUser(actor, row)
            ? <Button variant="text" aria-label={`调整人员：${row.nickname}`} onClick={() => {
              setEditing(row); setMessage(''); setError('')
            }}>{row.role === null ? '分配角色' : '调整'}</Button>
            : <span className="muted">由本单位处理</span> },
        ]} />
        <PageControls data={data} onPage={setPage} />
      </> : <ReadError response={response} />}
    </section>
    {editing && <Dialog title={`人员设置 · ${editing.nickname}`} onClose={() => setEditing(null)} onSubmit={save} error={error}>
      <div className="form-grid">
        <Field label="角色"><select name="role" required={editing.role === null} defaultValue={editing.role ?? ''}>
          <option value="" disabled={editing.role === null}>{editing.role === null ? '选择角色' : '待分配'}</option>
          {roles.map(item => <option key={item} value={item}>{roleLabel(item)}</option>)}
        </select></Field>
        {editing.role === null
          ? <Field label="所属单位"><input readOnly value={editing.company?.name ?? '未选择单位'} /></Field>
          : <Field label="所属单位"><select name="company" defaultValue={editing.companyId ?? ''}>
            {editing.companyId === undefined && <option value="">未选择单位</option>}
            {editing.company && !companies.some(row => row.id === editing.companyId)
              && <option value={editing.companyId}>{editing.company.name}</option>}
            {companies.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></Field>}
      </div>
    </Dialog>}
  </>
}
