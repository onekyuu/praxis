import { useState } from 'react'
import type { FormEvent } from 'react'
import type { MockApi } from '../mock/api.ts'
import { beijingTime, localDateTime } from '../mock/dates.ts'
import type { Schedule, ScheduleQuery } from '../mock/types.ts'
import { Badge, Button, Dialog, downloadCsv, Field, Filters, Notice, PageControls, PageHeading, ReadError, Swatch, Table } from '../ui.tsx'

export function Schedules({ api, detailId, onSaved }: { api: MockApi, detailId?: number, onSaved: () => void }) {
  const [query, setQuery] = useState<ScheduleQuery>({})
  const [editor, setEditor] = useState<Schedule | 'create' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ text: string, warning: boolean } | null>(null)
  const [exportError, setExportError] = useState('')
  const options = api.scheduleOptions().data
  const categories = api.listCategories().data ?? []
  const response = api.listSchedules({ ...query, pageSize: 10 })
  const data = response.data
  const detail = detailId === undefined ? null : api.schedule(detailId)
  const cat = (id?: number) => categories.find(row => row.id === id)
  const change = (filter: Partial<ScheduleQuery>) => {
    setQuery(current => ({ ...current, ...filter, page: 1 }))
    setExportError('')
  }

  function beginEdit(row: Schedule | 'create') {
    setEditor(row)
    setError('')
    setNotice(null)
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const value = (name: string) => String(fields.get(name) ?? '')
    const result = api.saveSchedule(editor && editor !== 'create' ? editor.id : undefined, {
      leaderId: Number(value('leader')),
      categoryId: Number(value('category')) || undefined,
      title: value('title'), location: value('location'), content: value('content'), remark: value('remark'),
      startTime: `${value('start')}:00+08:00`, endTime: `${value('end')}:00+08:00`,
    })
    if (!result.data) return setError(result.message)
    const { conflicts } = result.data
    setNotice({
      text: conflicts.length
        ? `行程已发布，存在 ${conflicts.length} 项时间冲突（${conflicts.map(row => row.title).join('、')}）`
        : '行程已发布',
      warning: conflicts.length > 0,
    })
    setEditor(null)
    onSaved()
  }

  function exportRows() {
    const response = api.exportSchedules(query)
    if (!response.data) return setExportError(response.message)
    downloadCsv(`行程台账-${api.today}.csv`, [
      ['事由', '领导', '单位', '开始时间（北京）', '结束时间（北京）', '地点', '分类', '状态', '内容', '备注'],
      ...response.data.map(row => [row.title, row.leaderName, row.companyName, beijingTime(row.startTime), beijingTime(row.endTime),
        row.location, cat(row.categoryId)?.name, '已发布', row.content, row.remark]),
    ])
  }

  const editing = editor && editor !== 'create' ? editor : undefined
  const leaderChoices = options?.editableLeaders ?? []
  const previousLeader = options?.leaders.find(leader => leader.userId === editing?.leaderId)
  const closeDetail = () => { location.hash = 'schedules' }
  const canEdit = (row: Schedule) => options?.editableLeaderIds.includes(row.leaderId)

  return <>
    <PageHeading title="行程管理" description="行程保存后直接发布。按筛选范围导出台账。"
      actions={<>
        <Button icon="download" disabled={!data?.total} onClick={exportRows}>批量导出 CSV</Button>
        {leaderChoices.length > 0 && <Button icon="plus" variant="primary" onClick={() => beginEdit('create')}>新增行程</Button>}
      </>} />
    <Notice warning={notice?.warning}>{notice?.text}</Notice><Notice error>{exportError}</Notice>
    <section className="panel">
      <Filters onClear={() => { setQuery({}); setExportError('') }}>
        <Field label="领导"><select value={query.leaderId ?? ''} onChange={event => change({ leaderId: Number(event.target.value) || undefined })}>
          <option value="">全部领导</option>{options?.leaders.map(leader => <option key={leader.userId} value={leader.userId}>{leader.name}</option>)}
        </select></Field>
        <Field label="单位"><select value={query.companyId ?? ''} onChange={event => change({ companyId: Number(event.target.value) || undefined })}>
          <option value="">全部单位</option>{options?.companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
        </select></Field>
        <Field label="开始日期"><input type="date" value={query.startDate ?? ''} onChange={event => change({ startDate: event.target.value })} /></Field>
        <Field label="结束日期"><input type="date" value={query.endDate ?? ''} onChange={event => change({ endDate: event.target.value })} /></Field>
        <Field label="分类"><select value={query.categoryId ?? ''} onChange={event => change({ categoryId: Number(event.target.value) || undefined })}>
          <option value="">全部分类</option>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></Field>
        <Field label="状态"><select value={query.status ?? ''} onChange={event => change({ status: event.target.value === 'published' ? 'published' : undefined })}>
          <option value="">全部状态</option><option value="published">已发布</option>
        </select></Field>
      </Filters>
      {data ? <>
        <Table label="行程台账" rows={data.list} columns={[
          { label: '日期 / 时间', render: row => <span className="date-cell">{beijingTime(row.startTime).slice(0, 16)}</span> },
          { label: '领导 / 单位', render: row => <div className="cell-stack">{row.leaderName ?? `#${row.leaderId}`}<small>{row.companyName}</small></div> },
          { label: '事由', render: row => <strong>{row.title}</strong> },
          { label: '地点', render: row => row.location },
          { label: '分类', render: row => {
            const category = cat(row.categoryId)
            return category ? <span className="color-label"><Swatch color={category.color} />{category.name}</span> : '—'
          } },
          { label: '状态', render: () => <Badge tone="good">已发布</Badge> },
          { label: '操作', render: row => <div className="row-actions">
            <a className="text-link" href={`#schedules/${row.id}`} aria-label={`查看详情：${row.title}`}>详情</a>
            {canEdit(row) && <Button variant="text" aria-label={`编辑行程：${row.title}`} onClick={() => beginEdit(row)}>编辑</Button>}
          </div> },
        ]} />
        <PageControls data={data} onPage={page => setQuery(current => ({ ...current, page }))} />
      </> : <ReadError response={response} />}
    </section>
    {detail && editor === null && <Dialog title={detail.data?.title ?? '行程详情'} onClose={closeDetail} error={detail.data ? undefined : detail.message}>
      {detail.data && <dl className="details">
        <div><dt>领导</dt><dd>{detail.data.leaderName ?? `#${detail.data.leaderId}`}</dd></div>
        <div><dt>单位</dt><dd>{detail.data.companyName ?? '—'}</dd></div>
        <div><dt>开始时间</dt><dd>{beijingTime(detail.data.startTime)}</dd></div>
        <div><dt>结束时间</dt><dd>{beijingTime(detail.data.endTime)}</dd></div>
        <div><dt>地点</dt><dd>{detail.data.location}</dd></div>
        <div><dt>分类</dt><dd>{cat(detail.data.categoryId)?.name ?? '—'}</dd></div>
        <div><dt>状态</dt><dd><Badge tone="good">已发布</Badge></dd></div>
        <div><dt>创建人</dt><dd>{detail.data.creatorName ?? `#${detail.data.createdBy}`}</dd></div>
        <div className="full"><dt>行程内容</dt><dd>{detail.data.content}</dd></div>
        {detail.data.remark && <div className="full"><dt>备注</dt><dd>{detail.data.remark}</dd></div>}
      </dl>}
    </Dialog>}
    {editor && <Dialog title={editing ? '编辑行程' : '新增行程'} onClose={() => setEditor(null)}
      onSubmit={save} submitText="保存并发布" error={error}>
      <div className="form-grid">
        <Field label="领导"><select name="leader" required defaultValue={editing?.leaderId ?? ''}>
          <option value="" disabled>选择领导</option>
          {previousLeader && !leaderChoices.some(row => row.userId === previousLeader.userId)
            && <option value={previousLeader.userId}>{previousLeader.name}</option>}
          {leaderChoices.map(row => <option key={row.userId} value={row.userId}>{row.name}</option>)}
        </select></Field>
        <Field label="分类"><select name="category" defaultValue={editing?.categoryId ?? ''}>
          <option value="">未分类</option>
          {categories.filter(row => row.isActive || row.id === editing?.categoryId).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></Field>
        <Field label="开始时间（北京）"><input name="start" type="datetime-local" required defaultValue={editing ? localDateTime(editing.startTime) : `${api.today}T09:00`} /></Field>
        <Field label="结束时间（北京）"><input name="end" type="datetime-local" required defaultValue={editing ? localDateTime(editing.endTime) : `${api.today}T10:00`} /></Field>
        <Field label="事由"><input name="title" required minLength={2} maxLength={256} defaultValue={editing?.title} /></Field>
        <Field label="地点"><input name="location" required minLength={2} maxLength={256} defaultValue={editing?.location} /></Field>
        <div className="full"><Field label="行程内容"><textarea name="content" rows={3} required maxLength={100} defaultValue={editing?.content} /></Field></div>
        <div className="full"><Field label="备注"><textarea name="remark" rows={2} defaultValue={editing?.remark} /></Field></div>
      </div>
    </Dialog>}
  </>
}
