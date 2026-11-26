import { useState } from 'react';
import { Badge, Button, Dialog, Empty, Field, PageHeading, type PageProps } from './ui.tsx';
import type { DailyDelivery, DailySendResult, DeliveryFilters } from './types.ts';
import { displayTime, statusLabel } from './format.ts';

export function PushPage({ api, onChange, notify, today }: PageProps) {
  const [filters, setFilters] = useState<DeliveryFilters>({ businessDate: today });
  const [sendDate, setSendDate] = useState(today);
  const [result, setResult] = useState<DailySendResult | null>(null);
  const [selected, setSelected] = useState<DailyDelivery | null>(null);
  const [error, setError] = useState('');
  let records: DailyDelivery[] = [];
  let recipients: { id: number; name: string }[] = [];
  let queryError = '';
  try {
    const response = api.deliveries(filters);
    if (response.code !== 200) throw new Error(response.message);
    records = response.data;
    recipients = api.recipientOptions();
  } catch (cause) {
    queryError = cause instanceof Error ? cause.message : '推送记录读取失败';
  }
  const recipientName = (id: number) => recipients.find(item => item.id === id)?.name || `用户 #${id}`;

  function send() {
    setResult(null);
    setError('');
    try {
      const response = api.sendDaily(sendDate);
      if (response.code !== 200) throw new Error(response.message);
      setResult(response.data);
      setFilters({ businessDate: sendDate });
      onChange();
      notify(`模拟推送完成：成功 ${response.data.sentCount} 人，失败 ${response.data.failedCount} 人`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '模拟推送失败，请重试');
    }
  }

  return <>
    <PageHeading title="服务号推送管理" description="查看每日总结的模拟投递记录，按业务日期与接收人检索结果。" />
    <section className="panel">
      <div className="panel-head"><h2>手动触发每日总结</h2><Badge tone="amber">本地模拟</Badge></div>
      <p className="muted">仅生成本地模拟记录，不发送微信消息。接收人筛选仅影响下方查询，触发范围沿用当前角色的推送权限。</p>
      <form className="filters" onSubmit={event => { event.preventDefault(); send(); }}>
        <Field label="总结业务日期"><input type="date" required value={sendDate} onChange={event => setSendDate(event.target.value)} /></Field>
        <Button type="submit" variant="primary" disabled={!!queryError}>模拟发送每日总结</Button>
      </form>
      {error && <p className="notice error" role="alert">{error}</p>}
      {result && <div className={result.failedCount ? 'notice error' : 'notice'} role="status">
        <strong>{result.businessDate} 模拟处理完成</strong>
        <p>接收人 {result.recipientCount} 人 · 行程 {result.scheduleCount} 条 · 成功 {result.sentCount} 人 · 跳过 {result.skippedCount} 人 · 失败 {result.failedCount} 人</p>
        {result.failedCount > 0 && <p>失败原因见下方记录详情。</p>}
      </div>}
    </section>
    <section className="panel">
      <div className="panel-head"><h2>每日总结推送记录</h2><span className="muted">共 {records.length} 条</span></div>
      <div className="filters">
        <Field label="业务日期"><input type="date" value={filters.businessDate ?? ''} onChange={event => setFilters({ ...filters, businessDate: event.target.value || undefined })} /></Field>
        <Field label="接收人"><select value={filters.userId ?? ''} onChange={event => setFilters({ ...filters, userId: event.target.value ? Number(event.target.value) : undefined })}>
          <option value="">全部接收人</option>{recipients.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select></Field>
        <Button onClick={() => setFilters({})}>重置</Button>
      </div>
      {queryError ? <p className="notice error" role="alert">{queryError}</p> : <>
        <div className="table-wrap"><table><thead><tr><th>业务日期</th><th>接收人</th><th>行程数</th><th>结果</th><th>尝试次数</th><th>发送时间（北京）</th><th>结果说明</th><th>操作</th></tr></thead>
          <tbody>{records.map(record => <tr key={record.id}>
            <td>{record.businessDate}</td><td>{recipientName(record.userId)}</td><td>{record.scheduleCount}</td>
            <td><Badge tone={record.status === 'sent' ? 'green' : record.status === 'failed' ? 'red' : 'gray'}>{statusLabel(record.status)}</Badge></td>
            <td>{record.attemptCount}</td><td>{record.sentAt ? displayTime(record.sentAt) : '—'}</td>
            <td>{record.errorMessage || (record.status === 'sent' ? '模拟发送成功' : '—')}</td>
            <td><Button variant="quiet" onClick={() => setSelected(record)}>查看详情</Button></td>
          </tr>)}</tbody></table></div>
        {records.length === 0 && <Empty title="暂无符合条件的推送记录" />}
      </>}
    </section>
    {selected && <Dialog title="模拟推送详情" description={`${selected.businessDate} · ${recipientName(selected.userId)}`} onClose={() => setSelected(null)}>
      <dl className="form-grid">
        <div><dt>投递结果</dt><dd>{statusLabel(selected.status)}</dd></div>
        <div><dt>行程数量</dt><dd>{selected.scheduleCount}</dd></div>
        <div><dt>尝试次数</dt><dd>{selected.attemptCount}</dd></div>
        <div><dt>模板编号</dt><dd>{selected.templateId}</dd></div>
        <div><dt>创建时间（北京）</dt><dd>{displayTime(selected.createdAt)}</dd></div>
        <div><dt>发送时间（北京）</dt><dd>{selected.sentAt ? displayTime(selected.sentAt) : '—'}</dd></div>
      </dl>
      {selected.errorMessage && <p className="notice error">{selected.errorCode ? `${selected.errorCode}：` : ''}{selected.errorMessage}</p>}
      <div className="dialog-actions"><Button onClick={() => setSelected(null)}>关闭</Button></div>
    </Dialog>}
  </>;
}
