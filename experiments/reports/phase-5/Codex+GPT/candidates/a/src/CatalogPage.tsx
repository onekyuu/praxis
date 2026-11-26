import { useState, type FormEvent } from 'react'
import { Badge, Button, Dialog, Empty, Field, PageHeading, type PageProps } from './ui.tsx'
import type { CategoryFormData, CompanyInfo, ScheduleCategory } from './types.ts'

export function CatalogPage({ api, onChange, notify }: PageProps) {
  const companies = api.companies().data.list
  const categories = api.categories().data
  const usage = api.categoryUsage()
  const [companyEditor, setCompanyEditor] = useState<{ company?: CompanyInfo } | null>(null)
  const [companyName, setCompanyName] = useState('')
  const [categoryEditor, setCategoryEditor] = useState<{ category?: ScheduleCategory } | null>(null)
  const [categoryForm, setCategoryForm] = useState<CategoryFormData>({ name: '', color: '#1890ff', sortOrder: 1, isActive: true })
  const [error, setError] = useState('')

  function editCompany(company?: CompanyInfo) {
    setCompanyEditor({ company })
    setCompanyName(company?.name ?? '')
    setError('')
  }

  function editCategory(category?: ScheduleCategory) {
    setCategoryEditor({ category })
    setCategoryForm(category ? { name: category.name, color: category.color, sortOrder: category.sortOrder, isActive: category.isActive } : {
      name: '', color: '#1890ff', sortOrder: Math.max(0, ...categories.map(item => item.sortOrder)) + 1, isActive: true,
    })
    setError('')
  }

  function saveCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!companyEditor) return
    try {
      api.saveCompany(companyEditor.company?.id, companyName.trim())
      setCompanyEditor(null)
      onChange()
      notify('单位信息已保存')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请重试')
    }
  }

  function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!categoryEditor) return
    try {
      api.saveCategory(categoryEditor.category?.id, { ...categoryForm, name: categoryForm.name.trim() })
      setCategoryEditor(null)
      onChange()
      notify('分类信息已保存')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请重试')
    }
  }

  return <>
    <PageHeading title="单位与分类" description="维护组织单位与行程分类，统一行程展示口径。" />
    <div className="split-panel">
      <section className="panel">
        <div className="panel-head"><div><h2>组织单位</h2><p className="muted">当前可见 {companies.length} 个单位</p></div>{api.isGroupAdmin && <Button onClick={() => editCompany()}>新增单位</Button>}</div>
        <p className="notice">{api.isGroupAdmin ? '所有子公司均直属集团。' : '当前展示本单位，单位信息由集团管理员维护。'}</p>
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">单位名称</th><th scope="col">类型</th>{api.isGroupAdmin && <th scope="col">操作</th>}</tr></thead>
          <tbody>{companies.map(company => <tr key={company.id}>
            <td><strong>{company.name}</strong><div className="muted">{company.code}</div></td>
            <td><Badge tone={company.type === 'group' ? 'blue' : 'gray'}>{company.type === 'group' ? '集团' : '子公司'}</Badge></td>
            {api.isGroupAdmin && <td><Button variant="quiet" onClick={() => editCompany(company)}>编辑</Button></td>}
          </tr>)}</tbody>
        </table></div>
        {companies.length === 0 && <Empty title="暂无可见单位" />}
      </section>
      <section className="panel">
        <div className="panel-head"><div><h2>行程分类</h2><p className="muted">按排序值展示，共 {categories.length} 项</p></div><Button onClick={() => editCategory()}>新增分类</Button></div>
        <p className="notice">{usage === null ? '当前范围无法取得完整行程数据，暂不展示使用次数。' : '使用次数依据当前授权范围内的完整行程统计。'}</p>
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">分类 / 色标</th><th scope="col">排序</th><th scope="col">状态</th>{usage !== null && <th scope="col">使用次数</th>}<th scope="col">操作</th></tr></thead>
          <tbody>{categories.map(category => <tr key={category.id}>
            <td><span className="category-color" style={{ backgroundColor: category.color }} aria-hidden="true" /> <strong>{category.name}</strong><div className="muted">{category.color}</div></td>
            <td>{category.sortOrder}</td>
            <td><Badge tone={category.isActive ? 'green' : 'gray'}>{category.isActive ? '启用' : '停用'}</Badge></td>
            {usage !== null && <td>{usage.get(category.id) ?? 0}</td>}
            <td><Button variant="quiet" onClick={() => editCategory(category)}>编辑</Button></td>
          </tr>)}</tbody>
        </table></div>
        {categories.length === 0 && <Empty title="暂无行程分类" />}
      </section>
    </div>
    {companyEditor && <Dialog title={companyEditor.company ? '编辑单位' : '新增单位'} description={companyEditor.company ? '更新单位名称。' : '新增单位将直属集团，单位编码自动生成。'} onClose={() => setCompanyEditor(null)}>
      <form onSubmit={saveCompany}>
        <Field label="单位名称"><input autoFocus required maxLength={100} value={companyName} onChange={event => setCompanyName(event.target.value)} /></Field>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="dialog-actions"><Button type="button" variant="secondary" onClick={() => setCompanyEditor(null)}>取消</Button><Button type="submit">保存</Button></div>
      </form>
    </Dialog>}
    {categoryEditor && <Dialog title={categoryEditor.category ? '编辑分类' : '新增分类'} description="分类名称、色标与启停状态将用于行程管理。" onClose={() => setCategoryEditor(null)}>
      <form onSubmit={saveCategory}>
        <div className="form-grid">
          <Field label="分类名称"><input autoFocus required maxLength={50} value={categoryForm.name} onChange={event => setCategoryForm({ ...categoryForm, name: event.target.value })} /></Field>
          <Field label="分类色标"><input type="color" required value={categoryForm.color} onChange={event => setCategoryForm({ ...categoryForm, color: event.target.value })} /><span className="muted">{categoryForm.color}</span></Field>
          <Field label="排序值"><input type="number" required min={0} step={1} value={categoryForm.sortOrder} onChange={event => setCategoryForm({ ...categoryForm, sortOrder: event.target.valueAsNumber })} /></Field>
          <Field label="启停状态"><select value={categoryForm.isActive ? 'active' : 'inactive'} onChange={event => setCategoryForm({ ...categoryForm, isActive: event.target.value === 'active' })}><option value="active">启用</option><option value="inactive">停用</option></select></Field>
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="dialog-actions"><Button type="button" variant="secondary" onClick={() => setCategoryEditor(null)}>取消</Button><Button type="submit">保存</Button></div>
      </form>
    </Dialog>}
  </>
}
