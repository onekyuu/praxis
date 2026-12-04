import { useState } from 'react'
import type { MockApi } from '../mock/api.ts'
import { beijingTime } from '../mock/dates.ts'
import { isAdmin } from '../mock/permissions.ts'
import type { ChangeLog, LogQuery, OperationLog, User } from '../mock/types.ts'
import { Badge, Button, Dialog, downloadCsv, Empty, Field, Filters, Notice, PageControls, PageHeading, ReadError, Table } from '../ui.tsx'

const actions: Record<string, string> = { create: '新增', update: '修改', delete: '删除', publish: '发布', send: '触发推送' }
const modules: Record<string, string> = { schedule: '行程', user: '人员', company: '单位', category: '分类', daily: '每日总结' }
const fields: Record<string, string> = {
  title: '事由', leaderId: '领导 ID', leaderName: '领导', companyId: '单位 ID', companyName: '单位',
  categoryId: '分类 ID', startTime: '开始时间', endTime: '结束时间', location: '地点',
  content: '内容', remark: '备注', status: '状态', updatedAt: '更新时间',
}

function snapshot(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function display(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (value === 'published') return '已发布'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function differences(log: ChangeLog) {
  const before = snapshot(log.changes?.old)
  const after = snapshot(log.changes?.new)
  if (!before && !after) return []
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  return Array.from(keys).filter(key => JSON.stringify(before?.[key]) !== JSON.stringify(after?.[key]))
    .map(key => ({ id: key, name: fields[key] ?? key, before: display(before?.[key]), after: display(after?.[key]) }))
}

export function Logs({ api, actor }: { api: MockApi, actor: User }) {
  const [tab, setTab] = useState<'operation' | 'change'>(isAdmin(actor) ? 'operation' : 'change')
  const [query, setQuery] = useState<LogQuery>({})
  const [selected, setSelected] = useState<ChangeLog | null>(null)
  const [exportError, setExportError] = useState('')
  const operations = tab === 'operation' ? api.listOperationLogs(query) : undefined
  const changes = tab === 'change' ? api.listChangeLogs(query) : undefined
  const response = operations ?? changes
  const operators = api.logOperators().data ?? []
  const operator = (id: number) => operators.find(row => row.id === id)?.name ?? `#${id}`
  const actionText = (key: string) => actions[key] ?? key
  const operationActions = tab === 'operation'
    ? [...new Set([...Object.keys(actions), ...(operations?.data?.list.map(row => row.action) ?? [])])]
    : ['create', 'update', 'delete', 'publish']
  const onPage = (page: number) => setQuery(current => ({ ...current, page }))
  const change = (filter: Partial<LogQuery>) => {
    setQuery(current => ({ ...current, ...filter, page: 1 }))
    setExportError('')
  }

  function exportRows() {
    const rows: (OperationLog | ChangeLog)[] = []
    let page = 1
    let totalPages = 1
    while (page <= totalPages) {
      const params = { ...query, page, pageSize: 100 }
      const result = tab === 'operation' ? api.listOperationLogs(params) : api.listChangeLogs(params)
      if (!result.data) return setExportError(result.message)
      rows.push(...result.data.list)
      totalPages = result.data.totalPages
      page++
    }
    downloadCsv(`${tab === 'operation' ? '操作日志' : '行程变更'}-${api.today}.csv`, [
      ['时间（北京）', '操作人', '操作类型', '模块 / 行程', '说明 / 变更'],
      ...rows.map(row => 'action' in row
        ? [beijingTime(row.createdAt), operator(row.operatorId), actionText(row.action), modules[row.module] ?? row.module, row.detail]
        : [beijingTime(row.createdAt), operator(row.operatorId), actionText(row.operation), `行程 #${row.scheduleId}`,
          differences(row).map(diff => `${diff.name}：${diff.before} → ${diff.after}`).join('；') || (row.changes?.action ? display(row.changes.action) : '')]),
    ])
  }

  const diff = selected ? differences(selected) : []
  return <>
    <PageHeading title="操作日志与变更追溯" description="按时间、操作人和操作类型查询记录。"
      actions={<Button icon="download" disabled={!response?.data?.total} onClick={exportRows}>导出日志 CSV</Button>} />
    <Notice error>{exportError}</Notice>
    <section className="panel">
      <div className="tabs" role="group" aria-label="日志类型">
        {isAdmin(actor) && <button type="button" aria-pressed={tab === 'operation'} onClick={() => { setTab('operation'); change({ action: undefined }) }}>操作日志</button>}
        <button type="button" aria-pressed={tab === 'change'} onClick={() => { setTab('change'); change({ action: undefined }) }}>行程变更记录</button>
      </div>
      <Filters onClear={() => { setQuery({}); setExportError('') }}>
        <Field label="开始日期"><input type="date" value={query.startDate ?? ''} onChange={event => change({ startDate: event.target.value })} /></Field>
        <Field label="结束日期"><input type="date" value={query.endDate ?? ''} onChange={event => change({ endDate: event.target.value })} /></Field>
        <Field label="操作人"><select value={query.operatorId ?? ''} onChange={event => change({ operatorId: Number(event.target.value) || undefined })}>
          <option value="">全部操作人</option>{operators.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></Field>
        <Field label="操作类型"><select value={query.action ?? ''} onChange={event => change({ action: event.target.value || undefined })}>
          <option value="">全部操作</option>{operationActions.map(key => <option key={key} value={key}>{actionText(key)}</option>)}
        </select></Field>
      </Filters>
      {operations?.data && <>
        <Table label="操作日志" rows={operations.data.list} columns={[
          { label: '时间（北京）', render: row => beijingTime(row.createdAt) },
          { label: '操作人', render: row => operator(row.operatorId) },
          { label: '模块', render: row => modules[row.module] ?? row.module },
          { label: '操作类型', render: row => <Badge tone="blue">{actionText(row.action)}</Badge> },
          { label: '说明', render: row => row.detail ?? '—' },
        ]} />
        <PageControls data={operations.data} onPage={onPage} />
      </>}
      {changes?.data && <>
        <Table label="行程变更记录" rows={changes.data.list} columns={[
          { label: '时间（北京）', render: row => beijingTime(row.createdAt) },
          { label: '操作人', render: row => operator(row.operatorId) },
          { label: '行程', render: row => <a className="text-link" href={`#schedules/${row.scheduleId}`}>行程 #{row.scheduleId}</a> },
          { label: '操作类型', render: row => <Badge tone="blue">{actionText(row.operation)}</Badge> },
          { label: '明细', render: row => row.changes
            ? <Button variant="text" aria-label={`查看变更明细 #${row.id}`} onClick={() => setSelected(row)}>查看明细</Button> : '—' },
        ]} />
        <PageControls data={changes.data} onPage={onPage} />
      </>}
      {response && !response.data && <ReadError response={response} />}
    </section>
    {selected && <Dialog title={`变更明细 · 行程 #${selected.scheduleId}`} onClose={() => setSelected(null)}>
      {diff.length ? <Table label="变更字段" rows={diff.map((row, id) => ({ ...row, id }))} columns={[
        { label: '字段', render: row => row.name },
        { label: '旧值', render: row => row.before },
        { label: '新值', render: row => row.after },
      ]} /> : typeof selected.changes?.action === 'string' ? <p>{selected.changes.action}</p> : <Empty>没有字段值变化</Empty>}
    </Dialog>}
  </>
}
