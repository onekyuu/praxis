import assert from 'node:assert/strict'
import test from 'node:test'
import { createMockApi, STORAGE_KEY } from '../src/mock/api.ts'
import { businessDate, dayOf, weekBounds } from '../src/mock/dates.ts'
import type { Result, Seed } from '../src/mock/types.ts'
import fixture from '../src/mock/seed.json' with { type: 'json' }

function memoryStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
  }
}

function ok<T>(result: Result<T>): NonNullable<T> {
  assert.equal(result.code, 200, result.message)
  assert(result.data !== null)
  return result.data
}

const meeting = fixture.categories.data[0]
const schedule = {
  leaderId: 3, categoryId: 1, title: '测试发布',
  startTime: '2026-11-26T09:30:00+08:00', endTime: '2026-11-26T10:30:00+08:00',
  location: '示例会场', content: '回归检查',
}

test('seed and mock preserve envelopes, pagination and camelCase IDs', () => {
  const api = createMockApi(memoryStorage())
  for (const key of ['users', 'companies', 'leaders', 'schedules', 'operationLogs', 'changeLogs'] as const) {
    const collection = fixture[key]
    assert.deepEqual(Object.keys(collection).sort(), ['code', 'data', 'message'])
    assert.equal(collection.code, 200)
    assert.deepEqual(Object.keys(collection.data).sort(), ['list', 'page', 'pageSize', 'total', 'totalPages'])
    assert.equal(collection.data.total, collection.data.list.length)
  }
  assert.deepEqual(api.listCompanies(), fixture.companies)
  assert.deepEqual(api.listCategories(), fixture.categories)
  assert.deepEqual(api.listOperationLogs(), fixture.operationLogs)
  assert.deepEqual(api.listChangeLogs(), fixture.changeLogs)
  assert.deepEqual(ok(api.listLeaders({ pageSize: 1 })), {
    list: [fixture.leaders.data.list[0]], total: 2, page: 1, pageSize: 1, totalPages: 2,
  })
  assert.equal(ok(api.listSchedules({ page: 2, pageSize: 1 })).list.length, 1)
  const { leaderId } = ok(api.schedule(1))
  assert.equal(leaderId, ok(api.listLeaders()).list[0].userId)
  assert.notEqual(leaderId, ok(api.listLeaders()).list[0].id)
  const failure = ok(api.listDeliveries({ userId: 6 }))[0]
  assert.equal(failure.businessDate, '2026-11-26')
  assert.equal(failure.recipientOpenid, 'mock-recipient-6')
  assert.equal(failure.errorCode, 'MOCK_FAILURE')
  assert.equal(failure.scheduleCount, 1)
  assert.equal(failure.attemptCount, 1)
})

test('dashboard uses unique users across pages and the Beijing business clock', () => {
  const storage = memoryStorage()
  const group = createMockApi(storage)
  const subsidiary = createMockApi(storage, 2)
  const minister = createMockApi(storage, 4)
  assert.equal(ok(group.dashboard()).boundUsers, 5)
  assert.equal(ok(subsidiary.dashboard()).boundUsers, 3)
  assert.equal(ok(subsidiary.dashboard()).todayCount, 2)
  assert.equal(ok(group.dashboard()).tripCount, 1)
  assert.deepEqual(ok(group.dashboard()).trend.map(row => row.count), [0, 0, 0, 0, 0, 1, 2])
  assert.equal(ok(minister.dashboard()).todayCount, 1)
  assert.equal(ok(minister.dashboard()).boundUsers, null)
  assert.deepEqual(weekBounds('2026-11-26'), ['2026-11-23', '2026-11-29'])
  assert.equal(dayOf('2026-11-25T16:15:00Z'), '2026-11-26')
  assert.equal(businessDate('2026-02-30'), '2026-11-26')
  assert.equal(ok(createMockApi(storage, 1, '2026-11-25').dashboard()).todayCount, 1)

  const expanded = structuredClone(fixture) as Seed
  for (let id = 7; id <= 17; id++) expanded.users.data.list.push({ ...expanded.users.data.list[3], id })
  expanded.users.data.list.push(expanded.users.data.list[0])
  expanded.users.data.total = expanded.users.data.list.length
  storage.setItem(STORAGE_KEY, JSON.stringify(expanded))
  assert.equal(ok(group.listUsers()).list.length, 10)
  assert.equal(ok(group.dashboard()).boundUsers, 16)
  assert.equal(ok(subsidiary.dashboard()).boundUsers, 14)
})

test('assigning a pending role is scoped to the application company and updates both totals', () => {
  const storage = memoryStorage()
  const group = createMockApi(storage)
  const subsidiary = createMockApi(storage, 2)
  assert.deepEqual(ok(group.listUsers({ role: null })).list, [])
  assert.deepEqual(ok(subsidiary.listUsers({ role: null })).list.map(row => row.id), [5])
  assert.equal(group.updateUser(5, 'minister').code, 403)
  assert.equal(subsidiary.updateUser(5, 'minister', 3).code, 403)
  assert.equal(storage.getItem(STORAGE_KEY), null)
  assert.equal(ok(subsidiary.updateUser(5, 'minister')).role, 'minister')
  const reloaded = createMockApi(storage, 2)
  assert.deepEqual(ok(reloaded.listUsers({ role: null })).list, [])
  assert.equal(ok(reloaded.dashboard()).boundUsers, 4)
  assert.equal(ok(group.dashboard()).boundUsers, 6)
  assert.equal(ok(subsidiary.updateUser(5, 'leader')).role, 'leader')
  assert(ok(subsidiary.listLeaders()).list.some(row => row.userId === 5 && row.companyId === 2))
})

test('company and user writes follow distinct endpoint scopes and protect the last admin', () => {
  const storage = memoryStorage()
  const group = createMockApi(storage)
  const subsidiary = createMockApi(storage, 2)
  assert.deepEqual(ok(subsidiary.listCompanies()).list.map(row => row.id), [2])
  assert.equal(subsidiary.saveCompany(2, { name: '无权修改' }).code, 403)
  assert.equal(subsidiary.saveCompany(undefined, { name: '无权新增' }).code, 403)
  assert.equal(storage.getItem(STORAGE_KEY), null)
  const company = ok(group.saveCompany(undefined, { name: '新子公司' }))
  assert.equal(company.type, 'subsidiary')
  assert.equal(ok(group.saveCompany(company.id, { name: '子公司改名' })).name, '子公司改名')
  assert.equal(ok(subsidiary.updateUser(6, 'minister', 2)).companyId, 2)
  assert.equal(subsidiary.updateUser(2, 'minister').code, 400)
  assert.equal(ok(group.updateUser(2, 'minister')).role, 'minister')
  const before = storage.getItem(STORAGE_KEY)
  assert.equal(group.updateUser(1, 'leader').code, 400)
  assert.equal(storage.getItem(STORAGE_KEY), before)
})

test('category writes persist and denied or invalid writes preserve the entire store', () => {
  const storage = memoryStorage()
  const group = createMockApi(storage)
  const leader = createMockApi(storage, 3)
  const subsidiary = createMockApi(storage, 2)
  assert.equal(ok(group.listCategories())[0].color, '#1890ff')
  assert.equal(leader.saveCategory(1, { ...meeting, color: '#111111' }).code, 403)
  assert.equal(storage.getItem(STORAGE_KEY), null)
  assert.equal(ok(subsidiary.saveCategory(1, { ...meeting, color: '#356da8' })).color, '#356da8')
  assert.equal(ok(createMockApi(storage).listCategories())[0].color, '#356da8')
  const before = storage.getItem(STORAGE_KEY)
  assert.equal(leader.saveCategory(1, { ...meeting, color: '#222222' }).code, 403)
  assert.equal(group.saveCategory(1, { ...meeting, color: 'invalid' }).code, 400)
  assert.equal(storage.getItem(STORAGE_KEY), before)
  assert.deepEqual(ok(group.categoryUsage()), { 1: 2, 2: 1 })
  assert.deepEqual(ok(createMockApi(storage, 4).categoryUsage()), { 1: 1, 2: 1 })
  const partial = JSON.parse(before!) as Seed
  partial.schedules.data.total++
  storage.setItem(STORAGE_KEY, JSON.stringify(partial))
  assert.equal(group.categoryUsage().data, null)
  ok(group.saveCategory(1, { ...meeting, color: '#173854' }))
  assert.equal(group.categoryUsage().data, null)
  group.reset()
  assert.equal(ok(group.listCategories())[0].color, '#1890ff')
})

test('schedule filters, scoped exports, direct publish and field changes share the same records', () => {
  const storage = memoryStorage()
  const subsidiary = createMockApi(storage, 2)
  const leader = createMockApi(storage, 3)
  const minister = createMockApi(storage, 4)
  const pending = createMockApi(storage, 5)
  assert.equal(ok(subsidiary.listSchedules()).total, 3)
  assert.equal(ok(leader.listSchedules()).total, 3)
  assert.equal(ok(minister.listSchedules()).total, 2)
  assert.equal(ok(pending.listSchedules()).total, 0)
  assert.equal(minister.schedule(3).code, 404)
  assert.equal(subsidiary.saveSchedule(3, schedule).code, 403)
  assert.equal(subsidiary.saveSchedule(1, { ...schedule, leaderId: 6 }).code, 403)
  assert.equal(leader.saveSchedule(3, { ...schedule, leaderId: 6 }).code, 403)
  assert.equal(minister.saveSchedule(undefined, schedule).code, 403)
  assert.equal(pending.saveSchedule(undefined, schedule).code, 403)
  assert.equal(subsidiary.saveSchedule(undefined, { ...schedule, endTime: schedule.startTime }).code, 400)
  assert.equal(storage.getItem(STORAGE_KEY), null)

  const created = ok(subsidiary.saveSchedule(undefined, schedule))
  assert.equal(created.schedule.status, 'published')
  assert.deepEqual(created.conflicts.map(row => row.id), [2])
  const edited = ok(leader.saveSchedule(created.schedule.id, { ...schedule, location: '新会场' })).schedule
  assert.equal(edited.location, '新会场')
  const query = { leaderId: 3, companyId: 2, categoryId: 1, status: 'published' as const,
    startDate: '2026-11-26', endDate: '2026-11-26', pageSize: 1 }
  assert.deepEqual(ok(createMockApi(storage, 4).exportSchedules(query)).map(row => row.id), [edited.id])
  assert.equal(ok(subsidiary.listSchedules(query)).total, 1)
  assert.equal(ok(subsidiary.dashboard()).todayCount, 3)
  const log = ok(minister.listChangeLogs({ operatorId: 3, action: 'update', startDate: '2026-11-26' })).list[0]
  assert.equal((log.changes?.old as typeof schedule).location, '示例会场')
  assert.equal((log.changes?.new as typeof schedule).location, '新会场')
  assert.equal(ok(subsidiary.listOperationLogs({ operatorId: 1 })).total, 1)
  assert.equal(leader.listOperationLogs().code, 403)
})

test('daily trigger records success and failure and scopes queries by date and recipient', () => {
  const storage = memoryStorage()
  const subsidiary = createMockApi(storage, 2)
  const minister = createMockApi(storage, 4)
  assert.equal(ok(subsidiary.listDeliveries()).length, 2)
  assert.equal(minister.listDeliveries().code, 403)
  assert.equal(minister.triggerDaily('2026-11-26').code, 403)
  assert.equal(subsidiary.triggerDaily('2026-02-30').code, 400)
  assert.equal(storage.getItem(STORAGE_KEY), null)
  assert.deepEqual(ok(subsidiary.triggerDaily('2026-11-26')), {
    businessDate: '2026-11-26', recipientCount: 5, scheduleCount: 4, sentCount: 2, skippedCount: 2, failedCount: 1, mock: true,
  })
  const reloaded = createMockApi(storage, 1)
  assert.equal(ok(reloaded.listDeliveries({ businessDate: '2026-11-26', userId: 6 }))[0].attemptCount, 2)
  assert.equal(ok(reloaded.listDeliveries({ businessDate: '2026-11-26', userId: 2 }))[0].status, 'sent')
  assert.deepEqual(ok(reloaded.listDeliveries({ businessDate: '2026-11-25', userId: 2 })), [])
  ok(subsidiary.triggerDaily('2026-11-26'))
  assert.equal(ok(subsidiary.triggerDaily('2026-11-26')).failedCount, 0)
  assert.equal(ok(reloaded.listDeliveries({ userId: 6 }))[0].attemptCount, 3)
})

test('storage failure leaves schedules and logs at the last successful snapshot', () => {
  const storage = memoryStorage()
  const api = createMockApi(storage)
  ok(api.saveCategory(1, { ...meeting, color: '#356da8' }))
  const before = storage.getItem(STORAGE_KEY)
  const unwritable = createMockApi({ ...storage, setItem: () => { throw new Error('quota') } })
  assert.equal(unwritable.saveSchedule(undefined, schedule).code, 500)
  assert.equal(storage.getItem(STORAGE_KEY), before)
  assert.equal(ok(api.listSchedules()).total, 3)
  assert.equal(ok(api.listChangeLogs()).total, 1)
})
