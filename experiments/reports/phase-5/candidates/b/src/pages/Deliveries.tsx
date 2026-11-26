import { useState } from 'react'
import type { PageProps } from '../components/ui.tsx'
import { errorText, Field, FilterSelect, PageHeader, Table, Tag } from '../components/ui.tsx'
import { Icon } from '../components/Icon.tsx'
import { displayTime } from '../mock/time.ts'
import type { DailyResult } from '../mock/types.ts'

const statuses = {
  sent: { name: '成功', tone: 'green' },
  failed: { name: '失败', tone: 'red' },
  pending: { name: '待处理', tone: 'orange' },
} as const

export function Deliveries({ api, write }: PageProps) {
  const [date, setDate] = useState(api.date)
  const [recipient, setRecipient] = useState<number>()
  const [result, setResult] = useState<DailyResult>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const recipients = api.recipientOptions().data
  const rows = api.dailyDeliveries({ businessDate: date, userId: recipient }).data

  async function send() {
    if (busy) return
    setError('')
    setResult(undefined)
    setBusy(true)
    try {
      const response = await write(() => api.sendDaily(date))
      setResult(response.data)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageHeader title="服务号推送管理" description="按业务日期查看每日总结的本地模拟发送结果。">
      <button className="button primary" onClick={send} disabled={busy || !date}><Icon name="send" size={17} />
        {busy ? '处理中…' : '模拟发送每日总结'}
      </button>
    </PageHeader>
    <section className="panel">
      <div className="filters">
        <Field label="业务日期"><input type="date" value={date} onChange={event => { setDate(event.target.value); setResult(undefined) }} /></Field>
        <FilterSelect label="接收人" value={recipient} options={recipients} onChange={value => setRecipient(Number(value) || undefined)} />
      </div>
      {!date && <p className="section-hint">请选择业务日期后发起模拟发送。清空日期时展示全部记录。</p>}
      {result && <p className="inline-result" role="status">
        <Icon name="info" size={20} />{result.businessDate} · 模拟发送结果 · 成功 {result.sentCount} · 失败 {result.failedCount} · 跳过 {result.skippedCount}
      </p>}
      {error && <p className="form-error inline-result" role="alert">{error}</p>}
      <Table headings={['业务日期', '接收人', '结果', '行程数', '尝试次数', '发送时间（北京时间）', '失败原因']}
        empty={rows.length ? undefined : '没有符合条件的推送记录'}>
        {rows.map(row => <tr key={row.id}>
          <td className="numeric">{row.businessDate}</td>
          <td className="text-strong">{recipients.find(recipient => recipient.id === row.userId)?.name ?? `用户 #${row.userId}`}</td>
          <td><Tag tone={statuses[row.status].tone}>{statuses[row.status].name}</Tag></td>
          <td className="numeric">{row.scheduleCount}</td><td className="numeric">{row.attemptCount}</td>
          <td className="nowrap numeric">{row.sentAt ? displayTime(row.sentAt) : '—'}</td><td>{row.errorMessage ?? '—'}</td>
        </tr>)}
      </Table>
      <footer className="pagination"><span>共 {rows.length} 条记录</span></footer>
    </section>
  </>
}
