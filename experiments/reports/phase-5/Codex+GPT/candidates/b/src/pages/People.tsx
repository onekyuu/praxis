import { useState } from 'react'
import type { Role, User } from '../mock/types.ts'
import { displayTime } from '../mock/time.ts'
import {
  Dialog, EditForm, Field, FilterSelect, PageHeader, Pagination, roleNames, Table, Tag,
} from '../components/ui.tsx'
import type { PageProps } from '../components/ui.tsx'

const roleOptions = (Object.keys(roleNames) as Role[]).map(id => ({ id, name: roleNames[id] }))

export function People({ api, write }: PageProps) {
  const [role, setRole] = useState<Role | 'pending'>()
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<User>()
  const data = api.users({ role }, { page }).data
  const actor = api.context()

  function canAdjust(person: User) {
    return person.role !== null || (actor?.companyId !== undefined && person.companyId === actor.companyId)
  }

  return <>
    <PageHeader title="人员与角色" description="查看已建档人员，维护角色与所属单位。" />
    <section className="panel">
      <div className="filters">
        <FilterSelect label="人员角色" value={role} options={[...roleOptions, { id: 'pending', name: '本单位待分配' }]}
          onChange={value => { setRole(value ? value as Role | 'pending' : undefined); setPage(1) }} />
      </div>
      <Table headings={['昵称', '用户编号', '角色', '所属单位', '建档时间', '操作']}
        empty={data.total ? undefined : '没有符合条件的人员'}>
        {data.list.map(user => <tr key={user.id}>
          <td><span className="person"><span className="person-avatar" aria-hidden="true">{user.nickname.slice(0, 1)}</span>{user.nickname || '未设置昵称'}</span></td>
          <td className="muted numeric">{user.id}</td>
          <td><Tag tone={user.role ? 'blue' : 'orange'}>{user.role ? roleNames[user.role] : '待分配'}</Tag></td>
          <td>{user.company?.name ?? '—'}</td><td className="nowrap numeric">{displayTime(user.createdAt)}</td>
          <td>{canAdjust(user)
            ? <button className="text-button" onClick={() => setEditing(user)}>{user.role ? '调整角色' : '分配角色'}</button>
            : <span className="muted">由所属单位处理</span>}</td>
        </tr>)}
      </Table>
      <Pagination data={data} onChange={setPage} />
    </section>
    {editing && <PersonForm api={api} write={write} user={editing} onClose={() => setEditing(undefined)} />}
  </>
}

function PersonForm({ api, write, user, onClose }: PageProps & { user: User; onClose: () => void }) {
  const companies = api.companies({ pageSize: 500 }).data.list
  const self = api.context()?.id === user.id
  const onlyOwnCompany = user.role === null || api.context()?.company?.type !== 'group'
  return <Dialog title={user.role ? '调整角色' : '分配角色'} onClose={onClose}>
    <EditForm onClose={onClose} onSubmit={async values => {
      const nextRole = self ? 'admin' : (String(values.get('role')) || null) as Role | null
      await write(() => api.updateRole(user.id, nextRole, onlyOwnCompany ? user.companyId : Number(values.get('companyId')) || undefined), '人员信息已保存')
      onClose()
    }}>
      <Field label="人员" wide><input readOnly value={user.nickname} /></Field>
      <Field label="角色"><select name="role" defaultValue={user.role ?? ''} disabled={self} required={user.role === null}>
        {(!self) && <option value="">{user.role === null ? '选择角色' : '待分配'}</option>}
        {(self ? roleOptions.filter(role => role.id === 'admin') : roleOptions)
          .map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
      </select></Field>
      <Field label="所属单位">{onlyOwnCompany
        ? <input readOnly value={user.company?.name ?? '未选择单位'} />
        : <select name="companyId" defaultValue={user.companyId ?? ''}>
          {user.companyId === undefined && <option value="">未选择单位</option>}
          {companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
        </select>}
      </Field>
    </EditForm>
  </Dialog>
}
