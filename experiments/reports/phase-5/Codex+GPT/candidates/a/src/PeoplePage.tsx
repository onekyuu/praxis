import { useState, type FormEvent } from 'react'
import { Badge, Button, Dialog, Empty, Field, PageHeading, Pager, type PageProps } from './ui.tsx'
import { displayTime, roleLabel } from './format.ts'
import type { UserInfo, UserRole } from './types.ts'

export function PeoplePage({ api, onChange, notify }: PageProps) {
  const [tab, setTab] = useState<'all' | 'pending'>('all')
  const [role, setRole] = useState<UserRole | ''>('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<UserInfo | null>(null)
  const [editRole, setEditRole] = useState<UserRole | ''>('')
  const [companyId, setCompanyId] = useState('')
  const [error, setError] = useState('')
  const pageSize = 10
  const people = api.users(tab === 'pending' ? { role: null } : role ? { role } : {}, page, pageSize).data
  const companies = api.companies().data.list
  const pendingCount = api.users({ role: null }, 1, 1).data.total

  function openEditor(user: UserInfo) {
    setEditing(user)
    setEditRole(user.role ?? '')
    setCompanyId(String(user.companyId ?? ''))
    setError('')
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    try {
      api.saveUserRole(editing.id, editRole || null, Number(companyId))
      setEditing(null)
      setPage(1)
      onChange()
      notify('人员角色与所属单位已保存')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请重试')
    }
  }

  return <>
    <PageHeading title="人员与角色" description="管理小程序已建档人员，分配角色与所属单位。" />
    <section className="panel">
      <div className="panel-head">
        <div className="row-actions" aria-label="人员范围">
          <Button variant={tab === 'all' ? 'primary' : 'secondary'} aria-pressed={tab === 'all'} onClick={() => { setTab('all'); setPage(1) }}>人员名册</Button>
          <Button variant={tab === 'pending' ? 'primary' : 'secondary'} aria-pressed={tab === 'pending'} onClick={() => { setTab('pending'); setPage(1) }}>本单位待分配 · {pendingCount}</Button>
        </div>
        <span className="muted">{api.isGroupAdmin ? '集团可见范围' : '本单位范围'}</span>
      </div>
      {tab === 'all' ? <div className="filters">
        <Field label="人员角色">
          <select value={role} onChange={event => { setRole(event.target.value as UserRole | ''); setPage(1) }}>
            <option value="">全部角色</option><option value="leader">领导</option><option value="minister">干部</option><option value="admin">管理员</option>
          </select>
        </Field>
        <span className="muted">共 {people.total} 人</span>
      </div> : <p className="notice">样本待分配用户由其所属单位管理员处理；分配角色后即可使用对应功能。</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">人员</th><th scope="col">角色</th><th scope="col">所属单位</th><th scope="col">建档时间</th><th scope="col">操作</th></tr></thead>
          <tbody>{people.list.map(user => <tr key={user.id}>
            <td><strong>{user.nickname}</strong><div className="muted">人员编号 {user.id}</div></td>
            <td><Badge tone={user.role === null ? 'amber' : user.role === 'admin' ? 'blue' : 'gray'}>{roleLabel(user.role)}</Badge></td>
            <td>{user.company?.name ?? '未设置单位'}</td>
            <td>{displayTime(user.createdAt)}</td>
            <td>{user.role === null && user.companyId !== api.actor.companyId
              ? <span className="muted">由所属单位分配</span>
              : <Button variant="quiet" onClick={() => openEditor(user)}>{user.role === null ? '分配角色' : '调整角色'}</Button>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {people.list.length === 0 && <Empty title={tab === 'pending' ? '本单位暂无样本待分配用户' : '暂无符合条件的人员'} />}
      <Pager total={people.total} page={page} pageSize={pageSize} onPage={setPage} />
    </section>
    {editing && <Dialog title={editing.role === null ? '分配人员角色' : '调整人员角色'} description={`${editing.nickname} · 人员编号 ${editing.id}`} onClose={() => setEditing(null)}>
      <form onSubmit={save}>
        <div className="form-grid">
          <Field label="角色">
            <select required={editing.role === null} value={editRole} onChange={event => setEditRole(event.target.value as UserRole | '')}>
              <option value="">{editing.role === null ? '请选择角色' : '待分配'}</option><option value="leader">领导</option><option value="minister">干部</option><option value="admin">管理员</option>
            </select>
          </Field>
          <Field label="所属单位">
            <select required value={companyId} disabled={!api.isGroupAdmin || editing.role === null} onChange={event => setCompanyId(event.target.value)}>
              <option value="" disabled>请选择单位</option>
              {companies.filter(company => editing.role !== null || company.id === editing.companyId).map(company => <option value={company.id} key={company.id}>{company.name}</option>)}
            </select>
          </Field>
        </div>
        {editing.role === null && <p className="muted">首次分配保留人员当前所属单位。</p>}
        {editing.id === api.actor.id && <p className="muted">当前账号须保留管理员角色。</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="dialog-actions"><Button onClick={() => setEditing(null)}>取消</Button><Button type="submit" variant="primary">保存</Button></div>
      </form>
    </Dialog>}
  </>
}
