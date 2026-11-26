import { MockError, requireAdmin } from './policy.ts'
import { nextId, success } from './store.ts'
import { businessDay, validDate } from './time.ts'
import type { DailyDelivery, DailyResult, MockState, User } from './types.ts'

export interface DeliveryFilter {
  businessDate?: string
  userId?: number
}

export function listDaily(state: MockState, actor: User | undefined, filter: DeliveryFilter) {
  requireAdmin(actor)
  const rows = state.dailyDeliveries.data.filter(row =>
    (!filter.businessDate || row.businessDate === filter.businessDate) &&
    (!filter.userId || row.userId === filter.userId))
  return success(rows.sort((a, b) => b.businessDate.localeCompare(a.businessDate) || b.id - a.id))
}

export function simulateDaily(state: MockState, actor: User | undefined, date: string, timestamp: string) {
  requireAdmin(actor)
  if (!validDate(date)) throw new MockError(400, '请选择有效的业务日期')
  const recipients = state.users.data.list.filter(user => user.role !== null)
  const records = state.dailyDeliveries.data
  const result: DailyResult = {
    businessDate: date, recipientCount: recipients.length, scheduleCount: 0,
    sentCount: 0, skippedCount: 0, failedCount: 0, mock: true,
  }
  const counts = new Map<number, number>()
  for (const schedule of state.schedules.data.list) {
    const companyId = schedule.companyId
    if (companyId !== undefined && schedule.status === 'published' && businessDay(schedule.startTime) === date) {
      counts.set(companyId, (counts.get(companyId) ?? 0) + 1)
    }
  }
  for (const recipient of recipients) {
    const count = counts.get(recipient.companyId ?? 0) ?? 0
    result.scheduleCount += count
    const previous = records.find(row => row.userId === recipient.id && row.businessDate === date)
    if (!count || previous?.status === 'sent' || previous?.status === 'pending' || (previous?.attemptCount ?? 0) >= 3) {
      result.skippedCount++
      continue
    }
    const record: DailyDelivery = {
      id: previous?.id ?? nextId(records),
      userId: recipient.id,
      businessDate: date,
      templateId: previous?.templateId ?? 'sample-daily',
      recipientOpenid: previous?.recipientOpenid ?? `sample-recipient-${recipient.id}`,
      scheduleCount: count,
      attemptCount: (previous?.attemptCount ?? 0) + 1,
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
      // 固定用样本领导二复现失败，便于重复核对失败与重试结果。
      ...(recipient.id === 6
        ? { status: 'failed', errorCode: 'MOCK_FAILURE', errorMessage: '模拟发送失败' }
        : { status: 'sent', sentAt: timestamp }),
    }
    if (previous) records[records.indexOf(previous)] = record
    else records.push(record)
    if (record.status === 'sent') result.sentCount++
    else result.failedCount++
  }
  return success(result)
}
