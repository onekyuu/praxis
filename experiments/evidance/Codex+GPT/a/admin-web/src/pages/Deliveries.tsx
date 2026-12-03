import { useState } from 'react'
import type { FormEvent } from 'react'
import type { MockApi } from '../mock/api.ts'
import { beijingTime } from '../mock/dates.ts'
import type { DailySendResult } from '../mock/types.ts'
import { Badge, Button, Dialog, Field, Filters, Notice, PageHeading, ReadError, Table } from '../ui.tsx'

const statuses = { sent: '已发送', failed: '发送失败', pending: '待发送' }

export function Deliveries({ api, onSaved }: { api: MockApi, onSaved: () => void }) {
  const [date, setDate] = useState(api.today)
  const [recipient, setRecipient] = useState<number | undefined>()
  const [trigger, setTrigger] = useState(false)
  const [summary, setSummary] = useState<DailySendResult | null>(null)
  const [error, setError] = useState('')
  const response = api.listDeliveries({ businessDate: date, userId: recipient })
  const recipients = api.deliveryRecipients().data ?? []

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const result = api.triggerDaily(String(form.get('date')))
    if (!result.data) return setError(result.message)
    setSummary(result.data)
    setDate(result.data.businessDate)
    setRecipient(undefined)
    setTrigger(false)
    onSaved()
  }

  return <>
    <PageHeading title="服务号推送管理" description="按业务日期和接收人查看每日总结模拟记录。"
      actions={<Button icon="send" variant="primary" onClick={() => { setTrigger(true); setError('') }}>触发每日总结</Button>} />
    {summary && <Notice>{summary.businessDate} 模拟执行完成 · 成功 {summary.sentCount} 条 · 失败 {summary.failedCount} 条 · 跳过 {summary.skippedCount} 条</Notice>}
    <section className="panel">
      <Filters onClear={() => { setDate(''); setRecipient(undefined) }}>
        <Field label="业务日期"><input type="date" value={date} onChange={event => setDate(event.target.value)} /></Field>
        <Field label="接收人"><select value={recipient ?? ''} onChange={event => setRecipient(Number(event.target.value) || undefined)}>
          <option value="">全部接收人</option>{recipients.map(row => <option key={row.id} value={row.id}>{row.nickname}</option>)}
        </select></Field>
      </Filters>
      {response.data ? <>
        <Table label="每日总结推送记录" rows={response.data} columns={[
          { label: '业务日期', render: row => row.businessDate },
          { label: '接收人', render: row => recipients.find(user => user.id === row.userId)?.nickname ?? `#${row.userId}` },
          { label: '推送结果', render: row => <Badge tone={row.status === 'sent' ? 'good' : row.status === 'failed' ? 'bad' : 'warn'}>{statuses[row.status]}</Badge> },
          { label: '行程数', render: row => row.scheduleCount },
          { label: '尝试次数', render: row => row.attemptCount },
          { label: '发送时间（北京）', render: row => row.sentAt ? beijingTime(row.sentAt) : '—' },
          { label: '结果说明', render: row => row.errorMessage ? `${row.errorMessage}${row.errorCode ? `（${row.errorCode}）` : ''}` : '—' },
        ]} />
        <div className="pagination">显示 {response.data.length} 条记录</div>
      </> : <ReadError response={response} />}
    </section>
    {trigger && <Dialog title="触发每日总结" onClose={() => setTrigger(false)} error={error} onSubmit={send} submitText="生成模拟结果">
      <Field label="业务日期"><input type="date" name="date" required defaultValue={date || api.today} /></Field>
      <p className="muted">按当天各单位已发布行程生成模拟推送结果。</p>
    </Dialog>}
  </>
}
