import { useState } from 'react';
import { Badge, Button, Dialog, Empty, Field, Pager, PageHeading, type PageProps } from './ui.tsx';
import type { ChangeLog, LogFilters, OperationLog } from './types.ts';
import { displayTime, downloadCsv, statusLabel } from './format.ts';

const fieldNames: Record<string, string> = {
  id: '编号', leaderId: '领导编号', leaderName: '领导', companyId: '单位编号', companyName: '单位',
  categoryId: '分类编号', title: '事由', startTime: '开始时间', endTime: '结束时间',
  location: '地点', content: '内容', createdBy: '创建人编号', creatorName: '创建人',
  status: '状态', createdAt: '创建时间', updatedAt: '更新时间',
};

function valueText(value: unknown): string {
  if (value === undefined || value === null) return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function LogsPage({ api, notify }: PageProps) {
  const [kind, setKind] = useState<'operation' | 'change'>('operation');
  const [draft, setDraft] = useState<LogFilters>({});
  const [filters, setFilters] = useState<LogFilters>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<OperationLog | ChangeLog | null>(null);
  const [error, setError] = useState('');
  const pageSize = 10;

  let rows: (OperationLog | ChangeLog)[] = [];
  let total = 0;
  let operators: { id: number; name: string }[] = [];
  let queryError = '';
  try {
    const response = kind === 'operation'
      ? api.operationLogs(filters, page, pageSize)
      : api.changeLogs(filters, page, pageSize);
    if (response.code !== 200) throw new Error(response.message);
    rows = response.data.list;
    total = response.data.total;
    operators = api.operatorOptions();
  } catch (cause) {
    queryError = cause instanceof Error ? cause.message : '日志读取失败';
  }
  const operatorName = (log: OperationLog | ChangeLog) => log.operatorName
    || operators.find(item => item.id === log.operatorId)?.name || `用户 #${log.operatorId}`;

  function exportCurrent() {
    try {
      const records = api.exportLogs(kind, filters);
      downloadCsv(`${kind === 'operation' ? '操作日志' : '行程变更记录'}.csv`,
        ['记录编号', '北京时间', '操作人', '操作类型', '模块或行程', '详情或旧值', '新值'],
        records.map(log => 'operation' in log
          ? [log.id, displayTime(log.createdAt), operatorName(log), statusLabel(log.operation), `行程 #${log.scheduleId}`, JSON.stringify(log.changes?.old ?? {}), JSON.stringify(log.changes?.new ?? {})]
          : [log.id, displayTime(log.createdAt), operatorName(log), statusLabel(log.action), statusLabel(log.module), log.detail, '']));
      setError('');
      notify(`已导出当前筛选范围内的 ${records.length} 条记录`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导出失败，请重试');
    }
  }

  const oldValues = selected && 'operation' in selected ? selected.changes?.old ?? {} : {};
  const newValues = selected && 'operation' in selected ? selected.changes?.new ?? {} : {};
  const changedKeys = [...new Set([...Object.keys(oldValues), ...Object.keys(newValues)])]
    .filter(key => JSON.stringify(oldValues[key]) !== JSON.stringify(newValues[key]));

  return <>
    <PageHeading title="操作日志与变更追溯" description="检索当前权限范围内的操作记录，追溯行程字段的修改。时间均为北京时间。"
      actions={<Button onClick={exportCurrent} disabled={!!queryError}>导出当前筛选</Button>} />
    <section className="panel">
      <div className="tabs" role="tablist" aria-label="日志类型">
        {([['operation', '操作日志'], ['change', '行程变更']] as const).map(([value, label]) =>
          <button key={value} type="button" role="tab" aria-selected={kind === value} className={kind === value ? 'active' : ''}
            onClick={() => { setKind(value); setPage(1); setSelected(null); setError(''); }}>{label}</button>)}
      </div>
      <form className="filters" onSubmit={event => {
        event.preventDefault();
        if (draft.startDate && draft.endDate && draft.startDate > draft.endDate) {
          setError('结束日期不能早于开始日期');
          return;
        }
        setFilters({ ...draft }); setPage(1); setError('');
      }}>
        <Field label="开始日期"><input type="date" value={draft.startDate ?? ''}
          onChange={event => setDraft({ ...draft, startDate: event.target.value || undefined })} /></Field>
        <Field label="结束日期"><input type="date" value={draft.endDate ?? ''}
          onChange={event => setDraft({ ...draft, endDate: event.target.value || undefined })} /></Field>
        <Field label="操作人"><select value={draft.operatorId ?? ''} onChange={event => setDraft({ ...draft, operatorId: event.target.value ? Number(event.target.value) : undefined })}>
          <option value="">全部操作人</option>{operators.map(operator => <option key={operator.id} value={operator.id}>{operator.name}</option>)}
        </select></Field>
        <Field label="操作类型"><select value={draft.action ?? ''} onChange={event => setDraft({ ...draft, action: event.target.value || undefined })}>
          <option value="">全部类型</option>{['create', 'update', 'delete', 'publish'].map(action => <option key={action} value={action}>{statusLabel(action)}</option>)}
        </select></Field>
        <Button type="submit" variant="primary">查询</Button>
        <Button type="button" onClick={() => { setDraft({}); setFilters({}); setPage(1); setError(''); }}>重置</Button>
      </form>
      {(error || queryError) && <p className="notice error" role="alert">{error || queryError}</p>}
      {!queryError && <>
        <div className="panel-head"><h2>{kind === 'operation' ? '操作记录' : '行程变更记录'}</h2><span className="muted">共 {total} 条</span></div>
        <div className="table-wrap"><table><thead><tr><th>操作时间</th><th>操作人</th><th>类型</th><th>{kind === 'operation' ? '模块' : '行程编号'}</th><th>记录内容</th><th>操作</th></tr></thead>
          <tbody>{rows.map(log => <tr key={log.id}>
            <td>{displayTime(log.createdAt)}</td><td>{operatorName(log)}</td>
            <td><Badge tone="blue">{statusLabel('operation' in log ? log.operation : log.action)}</Badge></td>
            <td>{'operation' in log ? `#${log.scheduleId}` : statusLabel(log.module)}</td>
            <td>{'operation' in log ? valueText(log.changes?.new?.title ?? log.changes?.old?.title) : log.detail || '—'}</td>
            <td><Button variant="quiet" onClick={() => setSelected(log)}>查看详情</Button></td>
          </tr>)}</tbody></table></div>
        {rows.length === 0 && <Empty title="暂无符合条件的日志" />}
        <Pager total={total} page={page} pageSize={pageSize} onPage={setPage} />
      </>}
    </section>
    {selected && <Dialog title={'operation' in selected ? '行程变更详情' : '操作日志详情'} onClose={() => setSelected(null)}
      description={`${operatorName(selected)} · ${displayTime(selected.createdAt)}（北京时间）`}>
      <p>记录 #{selected.id} · {statusLabel('operation' in selected ? selected.operation : selected.action)}
        {'operation' in selected ? ` · 行程 #${selected.scheduleId}` : ` · ${statusLabel(selected.module)}`}</p>
      {'operation' in selected ? changedKeys.length > 0
        ? <div className="table-wrap"><table><thead><tr><th>变更字段</th><th>旧值</th><th>新值</th></tr></thead>
          <tbody>{changedKeys.map(key => <tr key={key}><th>{fieldNames[key] ?? key}</th><td>{valueText(oldValues[key])}</td><td>{valueText(newValues[key])}</td></tr>)}</tbody></table></div>
        : <p className="notice">该记录未提供字段变更明细。</p>
        : <p>{selected.detail || '该记录未提供详情。'}</p>}
      <div className="dialog-actions"><Button onClick={() => setSelected(null)}>关闭</Button></div>
    </Dialog>}
  </>;
}
