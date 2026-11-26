import { useState } from 'react'
import { Badge, Button, Dialog, Empty, Field, Pager, PageHeading } from './ui.tsx'
import type { PageProps } from './ui.tsx'
import type { Schedule, ScheduleFilters, ScheduleFormData } from './types.ts'
import { displayTime, downloadCsv, isBusinessDate, statusLabel } from './format.ts'

const PAGE_SIZE = 10

function localTime(value: string) {
  return displayTime(value).replace(' ', 'T')
}

function payload(form: ScheduleFormData): ScheduleFormData {
  return {
    ...form,
    title: form.title.trim(),
    location: form.location.trim(),
    content: form.content.trim(),
    startTime: `${form.startTime}:00+08:00`,
    endTime: `${form.endTime}:00+08:00`,
  }
}

export function SchedulesPage({ api, onChange, notify, today }: PageProps) {
  const [filters, setFilters] = useState<ScheduleFilters>(() => {
    const date = new URLSearchParams(location.hash.split('?')[1]).get('date')
    return date && isBusinessDate(date) ? { startDate: date, endDate: date } : {}
  })
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number[]>([])
  const [detail, setDetail] = useState<Schedule | null>(null)
  const [editingSchedule, setEditingSchedule] = useState<Schedule>()
  const [form, setForm] = useState<ScheduleFormData | null>(null)
  const [error, setError] = useState('')
  const leaders = api.leaders().data.list
  const categories = api.categories().data
  const visibleSchedules = api.exportSchedules()
  const companies = new Map(api.companies().data.list.map(company => [company.id, company.name]))
  // Schedule visibility can exceed the company maintenance list.
  for (const schedule of visibleSchedules) {
    if (schedule.companyId !== undefined) {
      companies.set(schedule.companyId, schedule.companyName || companies.get(schedule.companyId) || `单位 ${schedule.companyId}`)
    }
  }
  const result = api.schedules(filters, page, PAGE_SIZE).data
  const editableLeaders = leaders.filter(leader => leader.isActive && api.canEditSchedule(leader.userId))
  const editingId = editingSchedule?.id
  const historicalLeader = editingSchedule && !editableLeaders.some(leader => leader.userId === editingSchedule.leaderId)
    ? editingSchedule
    : undefined
  const conflicts = form && form.startTime && form.endTime && form.startTime < form.endTime
    ? api.scheduleConflicts(editingId, payload(form))
    : []

  function filter<K extends keyof ScheduleFilters>(key: K, value: ScheduleFilters[K]) {
    setFilters(current => ({ ...current, [key]: value }))
    setPage(1)
    setSelected([])
    setError('')
  }

  function update<K extends keyof ScheduleFormData>(key: K, value: ScheduleFormData[K]) {
    setForm(current => current ? { ...current, [key]: value } : current)
    setError('')
  }

  function openEditor(schedule?: Schedule) {
    setDetail(null)
    setError('')
    setEditingSchedule(schedule)
    setForm(schedule ? {
      leaderId: schedule.leaderId,
      categoryId: schedule.categoryId,
      title: schedule.title,
      startTime: localTime(schedule.startTime),
      endTime: localTime(schedule.endTime),
      location: schedule.location,
      content: schedule.content,
      remark: schedule.remark || '',
    } : {
      leaderId: editableLeaders[0]?.userId ?? 0,
      categoryId: categories.find(category => category.isActive)?.id,
      title: '',
      startTime: `${today}T09:00`,
      endTime: `${today}T10:00`,
      location: '',
      content: '',
      remark: '',
    })
  }

  function save() {
    if (!form) return
    if (!form.title.trim() || !form.location.trim() || !form.content.trim()) {
      setError('请填写事由、地点和行程内容。')
      return
    }
    if (!form.startTime || !form.endTime || form.startTime >= form.endTime) {
      setError('结束时间必须晚于开始时间。')
      return
    }
    try {
      api.saveSchedule(editingId, payload(form))
      setForm(null)
      setSelected([])
      onChange()
      notify(editingId ? '行程已更新并直接发布' : '行程已直接发布')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败，请重试。')
    }
  }

  function exportRows(selectedOnly: boolean) {
    try {
      const rows = api.exportSchedules(filters, selectedOnly ? selected : undefined)
      if (!rows.length) {
        notify('当前没有可导出的行程')
        return
      }
      downloadCsv(`行程台账-${today}.csv`, ['日期时间（北京）', '结束时间（北京）', '领导', '单位', '事由', '地点', '分类', '状态', '内容', '备注'], rows.map(row => [
        displayTime(row.startTime), displayTime(row.endTime), row.leaderName, row.companyName,
        row.title, row.location, categories.find(category => category.id === row.categoryId)?.name || '未分类',
        statusLabel(row.status), row.content, row.remark,
      ]))
      notify(`已导出 ${rows.length} 条行程`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '导出失败，请重试。')
    }
  }

  return <>
    <PageHeading title="行程管理" description="统一查看领导行程，新增与修改后直接发布。所有时间均为北京时间。" actions={editableLeaders.length > 0 ? <Button variant="primary" onClick={() => openEditor()}>新增行程</Button> : undefined} />
    <section className="panel" aria-label="行程筛选与台账">
      <div className="filters">
        <Field label="领导"><select value={filters.leaderId ?? ''} onChange={event => filter('leaderId', event.target.value ? Number(event.target.value) : undefined)}><option value="">全部领导</option>{leaders.map(leader => <option key={leader.userId} value={leader.userId}>{leader.name}</option>)}</select></Field>
        <Field label="单位"><select value={filters.companyId ?? ''} onChange={event => filter('companyId', event.target.value ? Number(event.target.value) : undefined)}><option value="">全部单位</option>{[...companies].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
        <Field label="开始日期"><input type="date" value={filters.startDate ?? ''} max={filters.endDate || undefined} onChange={event => filter('startDate', event.target.value || undefined)} /></Field>
        <Field label="结束日期"><input type="date" value={filters.endDate ?? ''} min={filters.startDate || undefined} onChange={event => filter('endDate', event.target.value || undefined)} /></Field>
        <Field label="分类"><select value={filters.categoryId ?? ''} onChange={event => filter('categoryId', event.target.value ? Number(event.target.value) : undefined)}><option value="">全部分类</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}{category.isActive ? '' : '（已停用）'}</option>)}</select></Field>
        <Field label="状态"><select value={filters.status ?? ''} onChange={event => filter('status', event.target.value || undefined)}><option value="">全部状态</option><option value="published">已发布</option></select></Field>
        <Button onClick={() => { setFilters({}); setPage(1); setSelected([]); setError('') }}>重置筛选</Button>
      </div>
      <div className="panel-head"><div><strong>行程台账</strong> <span className="muted">共 {result.total} 条 · 已选 {selected.length} 条</span></div><div className="row-actions"><Button disabled={selected.length === 0} onClick={() => exportRows(true)}>导出所选</Button><Button disabled={result.total === 0} onClick={() => exportRows(false)}>导出筛选结果</Button></div></div>
      {error && !form && <p className="notice error" role="alert">{error}</p>}
      <div className="table-wrap"><table><thead><tr>
        <th><input type="checkbox" aria-label="选择本页全部行程" checked={result.list.length > 0 && result.list.every(row => selected.includes(row.id))} disabled={result.list.length === 0} onChange={event => { const ids = result.list.map(row => row.id); setSelected(current => event.target.checked ? [...new Set([...current, ...ids])] : current.filter(id => !ids.includes(id))) }} /></th>
        <th>日期 / 时间</th><th>领导 / 单位</th><th>事由</th><th>地点</th><th>分类</th><th>状态</th><th>操作</th>
      </tr></thead><tbody>{result.list.map(row => {
        const category = categories.find(item => item.id === row.categoryId)
        return <tr key={row.id}>
          <td><input type="checkbox" aria-label={`选择行程 ${row.title}`} checked={selected.includes(row.id)} onChange={event => setSelected(current => event.target.checked ? [...current, row.id] : current.filter(id => id !== row.id))} /></td>
          <td><div>{displayTime(row.startTime)}</div><small className="muted">至 {displayTime(row.endTime)}</small></td>
          <td><strong>{row.leaderName || '—'}</strong><div className="muted">{row.companyName || '—'}</div></td>
          <td>{row.title}</td><td>{row.location}</td>
          <td>{category ? <span><span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', backgroundColor: category.color, marginRight: 6 }} />{category.name}</span> : '未分类'}</td>
          <td><Badge tone="green">{statusLabel(row.status)}</Badge></td>
          <td><div className="row-actions"><Button variant="quiet" onClick={() => { try { setDetail(api.schedule(row.id).data); setError('') } catch (failure) { setError(failure instanceof Error ? failure.message : '读取失败。') } }}>详情</Button>{api.canEditSchedule(row.leaderId) && <Button variant="quiet" onClick={() => openEditor(row)}>编辑</Button>}</div></td>
        </tr>
      })}</tbody></table></div>
      {result.total === 0 && <Empty title="暂无符合条件的行程" />}
      <Pager total={result.total} page={page} pageSize={PAGE_SIZE} onPage={setPage} />
    </section>
    {detail && <Dialog title="行程详情" description="行程已直接发布，无需审批。" onClose={() => setDetail(null)}>
      <dl className="form-grid">
        <div><dt className="muted">事由</dt><dd>{detail.title}</dd></div>
        <div><dt className="muted">状态</dt><dd><Badge tone="green">{statusLabel(detail.status)}</Badge></dd></div>
        <div><dt className="muted">领导</dt><dd>{detail.leaderName || '—'}</dd></div>
        <div><dt className="muted">单位</dt><dd>{detail.companyName || '—'}</dd></div>
        <div><dt className="muted">开始时间（北京）</dt><dd>{displayTime(detail.startTime)}</dd></div>
        <div><dt className="muted">结束时间（北京）</dt><dd>{displayTime(detail.endTime)}</dd></div>
        <div><dt className="muted">地点</dt><dd>{detail.location}</dd></div>
        <div><dt className="muted">分类</dt><dd>{categories.find(category => category.id === detail.categoryId)?.name || '未分类'}</dd></div>
        <div><dt className="muted">行程内容</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{detail.content}</dd></div>
        <div><dt className="muted">备注</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{detail.remark || '—'}</dd></div>
        <div><dt className="muted">创建人</dt><dd>{detail.creatorName || '—'}</dd></div>
        <div><dt className="muted">创建时间（北京）</dt><dd>{displayTime(detail.createdAt)}</dd></div>
      </dl>
      <div className="dialog-actions"><Button onClick={() => setDetail(null)}>关闭</Button>{api.canEditSchedule(detail.leaderId) && <Button variant="primary" onClick={() => openEditor(detail)}>编辑行程</Button>}</div>
    </Dialog>}
    {form && <Dialog title={editingId ? '编辑行程' : '新增行程'} description="保存后直接发布；时间冲突仅作提醒，不阻止保存。" onClose={() => { setForm(null); setError('') }}>
      <form onSubmit={event => { event.preventDefault(); save() }}>
        <div className="form-grid">
          <Field label="领导">
            <select required value={form.leaderId} onChange={event => update('leaderId', Number(event.target.value))}>
              {historicalLeader && <option value={historicalLeader.leaderId}>{historicalLeader.leaderName || `人员 #${historicalLeader.leaderId}`}（原负责人）</option>}
              {editableLeaders.map(leader => <option key={leader.userId} value={leader.userId}>{leader.name}</option>)}
            </select>
          </Field>
          <Field label="分类"><select value={form.categoryId ?? ''} onChange={event => update('categoryId', event.target.value ? Number(event.target.value) : undefined)}><option value="">未分类</option>{categories.filter(category => category.isActive || category.id === form.categoryId).map(category => <option key={category.id} value={category.id}>{category.name}{category.isActive ? '' : '（已停用）'}</option>)}</select></Field>
          <Field label="事由"><input required minLength={2} maxLength={256} value={form.title} onChange={event => update('title', event.target.value)} /></Field>
          <Field label="地点"><input required minLength={2} maxLength={256} value={form.location} onChange={event => update('location', event.target.value)} /></Field>
          <Field label="开始时间（北京）"><input required type="datetime-local" value={form.startTime} onChange={event => update('startTime', event.target.value)} /></Field>
          <Field label="结束时间（北京）"><input required type="datetime-local" value={form.endTime} onChange={event => update('endTime', event.target.value)} /></Field>
          <Field label="行程内容"><textarea required maxLength={100} rows={3} value={form.content} onChange={event => update('content', event.target.value)} /></Field>
          <Field label="备注"><textarea rows={3} value={form.remark ?? ''} onChange={event => update('remark', event.target.value)} /></Field>
        </div>
        {conflicts.length > 0 && <div className="notice" role="status"><strong>时间冲突提醒</strong><p>与 {conflicts.map(row => `「${row.title}」`).join('、')} 时间重叠，仍可保存并发布。</p></div>}
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="dialog-actions"><Button type="button" onClick={() => { setForm(null); setError('') }}>取消</Button><Button type="submit" variant="primary">{editingId ? '保存并发布' : '直接发布'}</Button></div>
      </form>
    </Dialog>}
  </>
}
