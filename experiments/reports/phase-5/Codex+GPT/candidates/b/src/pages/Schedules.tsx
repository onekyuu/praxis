import { useState } from 'react'
import type { MockApi } from '../mock/api.ts'
import type { Schedule, ScheduleFilter, ScheduleInput } from '../mock/types.ts'
import { displayTime, localInput } from '../mock/time.ts'
import { downloadCsv } from '../export.ts'
import { Icon } from '../components/Icon.tsx'
import {
  CategoryLabel, DateRange, Dialog, EditForm, Field, FilterSelect, PageHeader, Pagination, Table, Tag,
} from '../components/ui.tsx'
import type { PageProps } from '../components/ui.tsx'

function ScheduleForm({ api, write, item, onClose }: PageProps & { item?: Schedule; onClose: () => void }) {
  const { leaders, assignableLeaderIds } = api.scheduleOptions().data
  const categories = api.categories().data.filter(category => category.isActive || category.id === item?.categoryId)
  const leaderOptions = leaders.filter(leader => assignableLeaderIds.includes(leader.userId) || leader.userId === item?.leaderId)
  const [leader, setLeader] = useState(item?.leaderId ?? (leaderOptions.length === 1 ? leaderOptions[0].userId : 0))
  const [start, setStart] = useState(item ? localInput(item.startTime) : api.date + 'T09:00')
  const [end, setEnd] = useState(item ? localInput(item.endTime) : api.date + 'T10:00')
  function asTimestamp(value: string) { return value ? `${value}+08:00` : '' }
  const conflicts = leader && start && end && start < end
    ? api.conflicts({ leaderId: leader, startTime: asTimestamp(start), endTime: asTimestamp(end) }, item?.id).data
    : []
  async function save(values: FormData) {
    const input: ScheduleInput = {
      leaderId: leader,
      categoryId: values.get('categoryId') ? Number(values.get('categoryId')) : undefined,
      title: String(values.get('title')),
      startTime: item && start === localInput(item.startTime) ? item.startTime : asTimestamp(start),
      endTime: item && end === localInput(item.endTime) ? item.endTime : asTimestamp(end),
      location: String(values.get('location')),
      content: String(values.get('content')),
      remark: String(values.get('remark')),
    }
    await write(() => api.saveSchedule(input, item?.id), item ? '行程已更新并发布' : '行程已发布')
    onClose()
  }
  return <Dialog title={item ? '编辑行程' : '新增行程'} onClose={onClose}>
    <EditForm onSubmit={save} onClose={onClose} submitLabel={item ? '保存并发布' : '发布行程'}
      message={conflicts.length > 0 && <p className="form-warning" role="status">与{conflicts.map(conflict => `「${conflict.title}」`).join('、')}时间重叠，可继续发布。</p>}>
      <Field label="领导"><select required value={leader || ''} onChange={event => setLeader(Number(event.target.value))}>
        <option value="">选择领导</option>
        {leaderOptions.map(person => <option key={person.userId} value={person.userId}>
          {person.name}{assignableLeaderIds.includes(person.userId) ? '' : '（原负责人）'}
        </option>)}
      </select></Field>
      <Field label="分类"><select name="categoryId" defaultValue={item?.categoryId ?? ''}>
        <option value="">未分类</option>
        {categories.map(category => <option key={category.id} value={category.id}>{category.name}{category.isActive ? '' : '（停用）'}</option>)}
      </select></Field>
      <Field label="事由" wide><input name="title" defaultValue={item?.title} required minLength={2} maxLength={256} /></Field>
      <Field label="开始时间"><input type="datetime-local" required value={start} onChange={event => setStart(event.target.value)} /></Field>
      <Field label="结束时间"><input type="datetime-local" required value={end} onChange={event => setEnd(event.target.value)} /></Field>
      <Field label="地点" wide><input name="location" defaultValue={item?.location} required minLength={2} maxLength={256} /></Field>
      <Field label="内容" wide><textarea name="content" defaultValue={item?.content} required maxLength={100} rows={2} /></Field>
      <Field label="备注" wide><textarea name="remark" defaultValue={item?.remark} rows={2} /></Field>
    </EditForm>
  </Dialog>
}

function ScheduleDetail({ api, id, onClose }: { api: MockApi; id: number; onClose: () => void }) {
  const item = api.schedule(id).data
  const category = api.categories().data.find(category => category.id === item.categoryId)
  return <Dialog title="行程详情" onClose={onClose}>
    <div className="detail">
      <div className="detail-title"><h3>{item.title}</h3><Tag tone="green">已发布</Tag></div>
      <dl>
        <div><dt>领导</dt><dd>{item.leaderName ?? item.leaderId}</dd></div>
        <div><dt>单位</dt><dd>{item.companyName ?? '—'}</dd></div>
        <div><dt>开始时间</dt><dd>{displayTime(item.startTime)}</dd></div>
        <div><dt>结束时间</dt><dd>{displayTime(item.endTime)}</dd></div>
        <div><dt>地点</dt><dd>{item.location}</dd></div>
        <div><dt>分类</dt><dd><CategoryLabel category={category} /></dd></div>
        <div className="wide"><dt>内容</dt><dd>{item.content}</dd></div>
        {item.remark && <div className="wide"><dt>备注</dt><dd>{item.remark}</dd></div>}
      </dl>
    </div>
  </Dialog>
}

export function Schedules({ api, write, creation, startCreation, closeCreation }: PageProps & {
  creation: boolean; startCreation: () => void; closeCreation: () => void
}) {
  const [filter, setFilter] = useState<ScheduleFilter>({})
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState<number>()
  const [editing, setEditing] = useState<Schedule>()
  const categories = api.categories().data
  const { leaders, companies, editableLeaderIds, assignableLeaderIds } = api.scheduleOptions().data
  const data = api.schedules(filter, { page, pageSize: 10 }).data
  const categoryFor = (id?: number) => categories.find(category => category.id === id)
  const changeFilter = (query: ScheduleFilter) => { setFilter(query); setPage(1) }
  const canCreate = assignableLeaderIds.length > 0

  function exportResults() {
    const items = api.exportSchedules(filter).data
    downloadCsv('行程台账-' + api.date, ['事由', '领导', '单位', '开始时间', '结束时间', '地点', '分类', '内容', '备注', '状态'],
      items.map(item => [
        item.title, item.leaderName ?? item.leaderId, item.companyName, displayTime(item.startTime), displayTime(item.endTime),
        item.location, categoryFor(item.categoryId)?.name, item.content, item.remark, '已发布',
      ]))
  }

  return <>
    <PageHeader title="行程管理" description="查询、维护和导出领导行程台账。">
      <button className="button" onClick={exportResults} disabled={!data.total}><Icon name="download" size={17} />导出结果</button>
      {canCreate && <button className="button primary" onClick={startCreation}><Icon name="plus" size={17} />新增行程</button>}
    </PageHeader>
    <section className="panel">
      <div className="filters">
        <FilterSelect label="领导" value={filter.leaderId} options={leaders.map(leader => ({ id: leader.userId, name: leader.name }))}
          onChange={value => changeFilter({ ...filter, leaderId: Number(value) || undefined })} />
        <FilterSelect label="单位" value={filter.companyId} options={companies}
          onChange={value => changeFilter({ ...filter, companyId: Number(value) || undefined })} />
        <DateRange value={filter} onChange={values => changeFilter({ ...filter, ...values })} />
        <FilterSelect label="分类" value={filter.categoryId} options={categories}
          onChange={value => changeFilter({ ...filter, categoryId: Number(value) || undefined })} />
        <FilterSelect label="状态" value={filter.status} options={[{ id: 'published', name: '已发布' }]}
          onChange={value => changeFilter({ ...filter, status: value || undefined })} />
        <button className="button" onClick={() => changeFilter({})}>清空筛选</button>
      </div>
      <Table headings={['开始时间（北京时间）', '领导', '单位', '事由', '地点', '分类', '状态', '操作']}
        empty={data.total ? undefined : '没有符合筛选条件的行程'}>
        {data.list.map(item => <tr key={item.id}>
          <td className="nowrap numeric">{displayTime(item.startTime)}</td>
          <td>{item.leaderName ?? item.leaderId}</td><td>{item.companyName ?? '—'}</td>
          <td className="text-strong">{item.title}</td><td>{item.location}</td>
          <td><CategoryLabel category={categoryFor(item.categoryId)} /></td><td><Tag tone="green">已发布</Tag></td>
          <td><div className="row-actions">
            <button className="text-button" onClick={() => setDetail(item.id)}>查看</button>
            {editableLeaderIds.includes(item.leaderId) && <button className="text-button" onClick={() => setEditing(item)}>编辑</button>}
          </div></td>
        </tr>)}
      </Table>
      <Pagination data={data} onChange={setPage} />
    </section>
    {detail !== undefined && <ScheduleDetail api={api} id={detail} onClose={() => setDetail(undefined)} />}
    {editing && <ScheduleForm item={editing} api={api} write={write} onClose={() => setEditing(undefined)} />}
    {creation && canCreate && <ScheduleForm api={api} write={write} onClose={closeCreation} />}
  </>
}
