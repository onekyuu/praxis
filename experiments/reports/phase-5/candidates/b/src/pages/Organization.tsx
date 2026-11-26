import { useState } from 'react'
import type { Category, Company } from '../mock/types.ts'
import { Icon } from '../components/Icon.tsx'
import { CategoryLabel, Dialog, EditForm, Field, PageHeader, Pagination, Table, Tag } from '../components/ui.tsx'
import type { PageProps } from '../components/ui.tsx'

export function Organization({ api, write }: PageProps) {
  const [companyPage, setCompanyPage] = useState(1)
  const [company, setCompany] = useState<Company | 'new'>()
  const [category, setCategory] = useState<Category | 'new'>()
  const canEditCompanies = api.context()?.company?.type === 'group'
  const companies = api.companies({ page: companyPage }).data
  const categories = api.categories().data
  const usage = api.categoryUsage().data

  return <>
    <PageHeader title="单位与分类" description="查看单位名录，维护行程的分类、色标和启停状态。" />
    <div className="organization-grid">
      <section className="panel">
        <header className="panel-heading">
          <div><h2>单位名录</h2><p>子公司直属集团</p></div>
          {canEditCompanies && <button className="button compact" onClick={() => setCompany('new')}><Icon name="plus" size={16} />新增单位</button>}
        </header>
        <Table headings={['单位名称', '单位代码', '类型', ...(canEditCompanies ? ['操作'] : [])]}
          empty={companies.total ? undefined : '暂无可见单位'}>
          {companies.list.map(unit => <tr key={unit.id}>
            <td className="text-strong">{unit.name}</td><td className="numeric">{unit.code}</td>
            <td><Tag tone={unit.type === 'group' ? 'blue' : 'gray'}>{unit.type === 'group' ? '集团' : '子公司'}</Tag></td>
            {canEditCompanies && <td><button className="text-button" onClick={() => setCompany(unit)}>编辑</button></td>}
          </tr>)}
        </Table>
        <Pagination data={companies} onChange={setCompanyPage} />
      </section>
      <section className="panel">
        <header className="panel-heading">
          <div><h2>行程分类</h2><p>使用次数按可见行程统计</p></div>
          <button className="button compact" onClick={() => setCategory('new')}><Icon name="plus" size={16} />新增分类</button>
        </header>
        <Table headings={['分类名称', '色标', '排序', '使用次数', '状态', '操作']}
          empty={categories.length ? undefined : '暂无行程分类'}>
          {categories.map(item => <tr key={item.id}>
            <td><CategoryLabel category={item} /></td><td className="numeric">{item.color}</td>
            <td className="numeric">{item.sortOrder}</td><td className="numeric">{usage[item.id] ?? 0}</td>
            <td><Tag tone={item.isActive ? 'green' : 'gray'}>{item.isActive ? '启用' : '停用'}</Tag></td>
            <td><button className="text-button" onClick={() => setCategory(item)}>编辑</button></td>
          </tr>)}
        </Table>
      </section>
    </div>
    {company && <Dialog title={company === 'new' ? '新增单位' : '编辑单位'} onClose={() => setCompany(undefined)}>
      <EditForm onClose={() => setCompany(undefined)} onSubmit={async values => {
        await write(() => api.saveCompany(String(values.get('name')), company === 'new' ? undefined : company.id), '单位信息已保存')
        setCompany(undefined)
      }}>
        <Field label="单位名称" wide><input name="name" defaultValue={company === 'new' ? '' : company.name} required maxLength={128} /></Field>
      </EditForm>
    </Dialog>}
    {category && <CategoryForm category={category === 'new' ? undefined : category} api={api} write={write} onClose={() => setCategory(undefined)} />}
  </>
}

function CategoryForm({ api, write, category, onClose }: PageProps & { category?: Category; onClose: () => void }) {
  const [color, setColor] = useState(category?.color ?? '#1890ff')
  return <Dialog title={category ? '编辑分类' : '新增分类'} onClose={onClose}>
    <EditForm onClose={onClose} onSubmit={async values => {
      await write(() => api.saveCategory({
        name: String(values.get('name')), color, sortOrder: Number(values.get('sortOrder')), isActive: values.get('isActive') === 'true',
      }, category?.id), '分类已保存')
      onClose()
    }}>
      <Field label="分类名称" wide><input name="name" defaultValue={category?.name} required maxLength={128} /></Field>
      <Field label="色标值"><input value={color} onChange={event => setColor(event.target.value)} required pattern="#[0-9a-fA-F]{6}" /></Field>
      <Field label="选择色标"><input type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#1890ff'} onChange={event => setColor(event.target.value)} /></Field>
      <Field label="排序"><input name="sortOrder" type="number" step="1" required defaultValue={category?.sortOrder ?? 0} /></Field>
      <Field label="状态"><select name="isActive" defaultValue={String(category?.isActive ?? true)}>
        <option value="true">启用</option><option value="false">停用</option>
      </select></Field>
    </EditForm>
  </Dialog>
}
