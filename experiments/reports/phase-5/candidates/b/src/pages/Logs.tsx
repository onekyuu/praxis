import { useState } from 'react'
import type { ChangeLog, LogFilter } from '../mock/types.ts'
import { displayTime } from '../mock/time.ts'
import { downloadCsv } from '../export.ts'
import {
  actionNames, DateRange, Dialog, FilterSelect, moduleNames, PageHeader, Pagination, Table, Tag,
} from '../components/ui.tsx'
import type { PageProps } from '../components/ui.tsx'
import { Icon } from '../components/Icon.tsx'

const fields: Record<string, string> = {
  leaderId: '领导用户编号', leaderName: '领导', companyId: '单位编号', companyName: '单位', categoryId: '分类编号',
  title: '事由', startTime: '开始时间', endTime: '结束时间', location: '地点', content: '内容',
  remark: '备注', status: '状态', createdAt: '创建时间', updatedAt: '更新时间', action: '动作',
}

function asFields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function formatChange(value: unknown): string {
  if (value === undefined || value === null) return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  if (value === 'published') return '已发布'
  return String(value)
}

function changedFields(log: ChangeLog) {
  const changes = log.changes ?? {}
  const old = asFields(changes.old)
  const updated = asFields(changes.new)
  if (!('old' in changes || 'new' in changes)) {
    return Object.entries(changes).map(([key, value]) => ({ key, old: undefined, updated: value }))
  }
  return [...new Set([...Object.keys(old), ...Object.keys(updated)])]
    .filter(key => JSON.stringify(old[key]) !== JSON.stringify(updated[key]))
    .map(key => ({ key, old: old[key], updated: updated[key] }))
}

export function Logs({ api }: Pick<PageProps, 'api'>) {
  const [kind, setKind] = useState<'operations' | 'changes'>('operations')
  const [filter, setFilter] = useState<LogFilter>({})
  const [page, setPage] = useState(1)
  const [picked, setPicked] = useState<ChangeLog>()
  const operators = api.operatorOptions().data
  const nameFor = (id: number) => operators.find(operator => operator.id === id)?.name ?? `用户 #${id}`
  const operations = kind === 'operations' ? api.logs('operations', filter, { page }).data : null
  const changes = kind === 'changes' ? api.logs('changes', filter, { page }).data : null
  const allActions = kind === 'operations'
    ? api.exportLogs('operations').data.map(log => log.action)
    : api.exportLogs('changes').data.map(log => log.operation)
  const actionOptions = [...new Set(allActions)].map(action => ({ id: action, name: actionNames[action] ?? action }))
  const changeFilter = (query: LogFilter) => { setFilter(query); setPage(1) }
  function switchKind(value: typeof kind) {
    setKind(value)
    changeFilter({ ...filter, action: undefined })
  }

  function exportLogs() {
    if (operations) {
      const rows = api.exportLogs('operations', filter).data
      downloadCsv('操作日志-' + api.date, ['时间', '操作人', '模块', '操作类型', '详情'],
        rows.map(row => [displayTime(row.createdAt), nameFor(row.operatorId), moduleNames[row.module] ?? row.module,
          actionNames[row.action] ?? row.action, row.detail]))
    } else {
      const rows = api.exportLogs('changes', filter).data
      downloadCsv('行程变更记录-' + api.date, ['时间', '操作人', '操作类型', '行程编号', '变更明细'],
        rows.map(row => [displayTime(row.createdAt), nameFor(row.operatorId), actionNames[row.operation] ?? row.operation,
          row.scheduleId, changedFields(row).map(field => `${fields[field.key] ?? field.key}：${formatChange(field.old)} → ${formatChange(field.updated)}`).join('；')]))
    }
  }

  const data = operations ?? changes
  const detail = picked ? changedFields(picked) : []
  return <>
    <PageHeader title="操作日志与变更追溯" description="按时间、操作人和类型查询，并查看行程变更明细。">
      <button className="button" disabled={!data?.total} onClick={exportLogs}><Icon name="download" size={17} />导出日志</button>
    </PageHeader>
    <section className="panel">
      <div className="tabs" aria-label="日志类型">
        <button aria-pressed={kind === 'operations'} onClick={() => switchKind('operations')}>操作日志</button>
        <button aria-pressed={kind === 'changes'} onClick={() => switchKind('changes')}>行程变更记录</button>
      </div>
      <div className="filters">
        <DateRange value={filter} onChange={values => changeFilter({ ...filter, ...values })} />
        <FilterSelect label="操作人" value={filter.operatorId} options={operators}
          onChange={value => changeFilter({ ...filter, operatorId: Number(value) || undefined })} />
        <FilterSelect label="操作类型" value={filter.action} options={actionOptions}
          onChange={value => changeFilter({ ...filter, action: value || undefined })} />
        <button className="button" onClick={() => changeFilter({})}>清空筛选</button>
      </div>
      {operations && <Table headings={['时间（北京时间）', '操作人', '模块', '操作类型', '详情']}
        empty={operations.total ? undefined : '没有符合条件的操作记录'}>
        {operations.list.map(row => <tr key={row.id}>
          <td className="nowrap numeric">{displayTime(row.createdAt)}</td><td>{nameFor(row.operatorId)}</td>
          <td>{moduleNames[row.module] ?? row.module}</td><td><Tag>{actionNames[row.action] ?? row.action}</Tag></td><td>{row.detail ?? '—'}</td>
        </tr>)}
      </Table>}
      {changes && <Table headings={['时间（北京时间）', '操作人', '操作类型', '行程编号', '明细']}
        empty={changes.total ? undefined : '没有符合条件的变更记录'}>
        {changes.list.map(row => <tr key={row.id}>
          <td className="nowrap numeric">{displayTime(row.createdAt)}</td><td>{nameFor(row.operatorId)}</td>
          <td><Tag>{actionNames[row.operation] ?? row.operation}</Tag></td><td className="numeric">#{row.scheduleId}</td>
          <td>{row.changes ? <button className="text-button" onClick={() => setPicked(row)}>查看变更</button> : '—'}</td>
        </tr>)}
      </Table>}
      {data && <Pagination data={data} onChange={setPage} />}
    </section>
    {picked && <Dialog title="行程变更明细" onClose={() => setPicked(undefined)}>
      <div className="detail">
        <p className="muted">行程 #{picked.scheduleId} · {nameFor(picked.operatorId)} · {displayTime(picked.createdAt)}</p>
        <Table headings={['字段', '旧值', '新值']} empty={detail.length ? undefined : '没有字段级变更'}>
          {detail.map(field => <tr key={field.key}>
            <td className="text-strong">{fields[field.key] ?? field.key}</td><td>{formatChange(field.old)}</td><td>{formatChange(field.updated)}</td>
          </tr>)}
        </Table>
      </div>
    </Dialog>}
  </>
}
