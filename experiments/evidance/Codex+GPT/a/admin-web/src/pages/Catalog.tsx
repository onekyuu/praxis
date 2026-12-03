import { useState } from 'react'
import type { FormEvent } from 'react'
import type { MockApi } from '../mock/api.ts'
import { isAdmin, isGroupAdmin } from '../mock/permissions.ts'
import type { Category, Company, User } from '../mock/types.ts'
import { Badge, Button, Dialog, Empty, Field, Icon, Notice, PageControls, PageHeading, ReadError, Swatch, Table } from '../ui.tsx'

type Editor = { kind: 'company', row?: Company } | { kind: 'category', row?: Category }

export function Catalog({ api, actor, onSaved }: { api: MockApi, actor: User, onSaved: () => void }) {
  const [page, setPage] = useState(1)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const companies = api.listCompanies({ page })
  const categories = api.listCategories()
  const usage = api.categoryUsage().data
  const companyEditor = editor?.kind === 'company' ? editor : null
  const categoryEditor = editor?.kind === 'category' ? editor : null

  function open(next: Editor) {
    setEditor(next)
    setError('')
    setMessage('')
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name'))
    const result = editor.kind === 'company'
      ? api.saveCompany(editor.row?.id, { name })
      : api.saveCategory(editor.row?.id, {
        name, color: String(form.get('color')), sortOrder: Number(form.get('sort')), isActive: form.get('status') === 'active',
      })
    if (!result.data) return setError(result.message)
    setEditor(null)
    setMessage(`已保存 ${result.data.name}`)
    onSaved()
  }

  return <>
    <PageHeading title="单位与分类" description="维护单位名录和行程分类。所有子公司直属集团。" />
    <Notice>{message}</Notice>
    <div className="catalog-grid">
      <section className="panel">
        <div className="panel-heading"><h2>单位名录</h2>
          {isGroupAdmin(actor) && <Button icon="plus" onClick={() => open({ kind: 'company' })}>新增单位</Button>}
        </div>
        {companies.data ? <>
          {companies.data.list.length ? <ul className="company-list">
            {companies.data.list.map(company => <li key={company.id}>
              <span className="metric-icon"><Icon name="building" size={19} /></span>
              <div><strong>{company.name}</strong><small>{company.type === 'group' ? '集团' : '子公司'} · {company.code}</small></div>
              {isGroupAdmin(actor) && <Button variant="text" aria-label={`编辑单位：${company.name}`} onClick={() => open({ kind: 'company', row: company })}>编辑</Button>}
            </li>)}
          </ul> : <Empty>暂无可见单位</Empty>}
          {companies.data.totalPages > 1 && <PageControls data={companies.data} onPage={setPage} />}
        </> : <ReadError response={companies} />}
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>行程分类</h2>{usage && <p>使用次数按可见行程统计</p>}</div>
          {isAdmin(actor) && <Button variant="primary" icon="plus" onClick={() => open({ kind: 'category' })}>新增分类</Button>}
        </div>
        {categories.data ? <Table label="行程分类" rows={categories.data} columns={[
          { label: '名称', render: row => <strong>{row.name}</strong> },
          { label: '色标', render: row => <span className="color-label"><Swatch color={row.color} />{row.color}</span> },
          { label: '排序', render: row => row.sortOrder },
          { label: '状态', render: row => <Badge tone={row.isActive ? 'good' : 'neutral'}>{row.isActive ? '已启用' : '已停用'}</Badge> },
          ...(usage ? [{ label: '使用次数', render: (row: Category) => usage[row.id] ?? 0 }] : []),
          ...(isAdmin(actor) ? [{ label: '操作', render: (row: Category) =>
            <Button variant="text" aria-label={`编辑分类：${row.name}`} onClick={() => open({ kind: 'category', row })}>编辑</Button> }] : []),
        ]} /> : <ReadError response={categories} />}
      </section>
    </div>
    {editor && <Dialog title={`${editor.row ? '编辑' : '新增'}${companyEditor ? '单位' : '分类'}`}
      onClose={() => setEditor(null)} onSubmit={save} error={error}>
      <div className="form-grid">
        <div className="full"><Field label={companyEditor ? '单位名称' : '分类名称'}>
          <input name="name" required maxLength={128} defaultValue={editor.row?.name} />
        </Field></div>
        {categoryEditor && <>
          <Field label="色标"><input name="color" type="text" required pattern="#[A-Fa-f0-9]{6}" defaultValue={categoryEditor.row?.color ?? '#1890ff'} /></Field>
          <Field label="排序"><input name="sort" type="number" step={1} required defaultValue={categoryEditor.row?.sortOrder ?? 0} /></Field>
          <Field label="状态"><select name="status" defaultValue={categoryEditor.row?.isActive === false ? 'inactive' : 'active'}>
            <option value="active">启用</option><option value="inactive">停用</option>
          </select></Field>
        </>}
      </div>
    </Dialog>}
  </>
}
