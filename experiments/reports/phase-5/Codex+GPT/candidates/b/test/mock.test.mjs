import assert from 'node:assert/strict'
import test from 'node:test'
import { createMockApi } from '../src/mock/api.ts'
import { createStore, storageKey } from '../src/mock/store.ts'
import seed from '../src/mock/seed.json' with { type: 'json' }

function fixture() {
  const data = new Map()
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  }
  return { storage, api: (id = 1) => createMockApi(createStore(storage), id) }
}

const conference = { name: '会议', color: '#ab1234', sortOrder: 1, isActive: true }
const itinerary = {
  leaderId: 3, categoryId: 2, title: '样本外出二', location: '样本地点四', content: '样本外出二',
  startTime: '2026-11-26T09:30:00+08:00', endTime: '2026-11-26T10:30:00+08:00',
}

test('种子保留接口外壳、集合类型和关联键', () => {
  const { api } = fixture()
  const initial = api()
  for (const resource of Object.values(seed)) {
    assert.equal(resource.code, 200)
    assert.equal(resource.message, 'success')
    if (!Array.isArray(resource.data)) {
      assert.deepEqual(Object.keys(resource.data), ['list', 'total', 'page', 'pageSize', 'totalPages'])
      assert.equal(resource.data.total, resource.data.list.length)
    }
  }
  assert.equal(seed.leaders.data.list[0].userId, seed.schedules.data.list[0].leaderId)
  assert.equal(initial.categories().data[0].color, '#1890ff')
  assert.equal(initial.dailyDeliveries().data[1].recipientOpenid, 'sample-recipient-3')
  assert.equal(initial.schedules({}, { pageSize: 1 }).data.totalPages, 3)
  assert.deepEqual(initial.users().data, seed.users.data)
  assert.deepEqual(initial.leaders().data, seed.leaders.data)
  assert.deepEqual(initial.companies().data, seed.companies.data)
  assert.deepEqual(initial.logs('operations').data, seed.operationLogs.data)
  assert.deepEqual(initial.logs('changes').data, seed.changeLogs.data)
})

test('人数按完整可见范围计算，待分配后可从新实例读回', () => {
  const { api } = fixture()
  assert.equal(api().dashboard().data.boundUsers, 5)
  assert.equal(api(2).dashboard().data.boundUsers, 3)
  assert.equal(api(2).users({ role: 'pending' }).data.total, 1)
  assert.equal(api().users({ role: 'pending' }).data.total, 0)
  assert.throws(() => api().updateRole(5, 'minister', 2), /本单位/)
  api(2).updateRole(5, 'minister', 2)
  assert.equal(api(2).dashboard().data.boundUsers, 4)
  assert.equal(api().dashboard().data.boundUsers, 6)
  assert.equal(api(2).users({ role: 'pending' }).data.total, 0)
})

test('已绑定人数跨页去重并按单位范围统计', () => {
  const { api, storage } = fixture()
  createStore(storage).transact(state => {
    const rows = state.users.data.list
    const sample = rows.find(user => user.id === 4)
    for (let id = 7; id < 17; id++) rows.push({ ...sample, id, openid: 'fixture-' + id })
    rows.push({ ...sample })
  })
  assert.equal(api(2).users().data.list.length, 10)
  assert.equal(api(2).dashboard().data.boundUsers, 13)
  assert.equal(api().dashboard().data.boundUsers, 15)
})

test('分类更新持久化，越权与无效值均保留此前状态', () => {
  const { storage, api } = fixture()
  api(2).saveCategory(conference, 1)
  const saved = storage.getItem(storageKey)
  assert.equal(api().categories().data[0].color, '#ab1234')
  assert.throws(() => api(3).saveCategory({ ...conference, color: '#000000' }, 1), /权限不足/)
  assert.throws(() => api().saveCategory({ ...conference, color: 'blue' }, 1), /色标/)
  assert.equal(storage.getItem(storageKey), saved)
  createStore(storage).reset()
  assert.equal(api().categories().data[0].color, '#1890ff')
})

test('行程查询与导出共用组合条件和实际可见范围', () => {
  const { api } = fixture()
  assert.equal(api(2).schedules().data.total, 3)
  assert.deepEqual(api(4).exportSchedules().data.map(item => item.id), [2, 1])
  assert.throws(() => api(4).schedule(3), /权限不足/)
  assert.equal(api(5).context().role, null)
  assert.throws(() => api(5).schedules(), /角色/)
  const filter = { companyId: 2, leaderId: 3, categoryId: 2, status: 'published', startDate: '2026-11-26', endDate: '2026-11-26' }
  assert.deepEqual(api().exportSchedules(filter).data.map(item => item.id), [2])
  assert.equal(api().schedules(filter).data.total, 1)
  assert.equal(api().dashboard().data.todaySchedules, 2)
  assert.equal(api().dashboard().data.weekTrips, 1)
  assert.deepEqual(api().dashboard().data.trend.map(item => item.count), [0, 0, 0, 0, 0, 1, 2])
})

test('跨 UTC 日界的行程计入北京时间业务日期', () => {
  const { api, storage } = fixture()
  api().saveSchedule({ ...itinerary, startTime: '2026-11-25T16:30:00Z', endTime: '2026-11-25T17:30:00Z' })
  assert.equal(api().dashboard().data.todaySchedules, 3)
  assert.equal(createMockApi(createStore(storage), 1, '2026-11-25').dashboard().data.todaySchedules, 1)
})

test('行程直接发布、提示冲突，并记录更新前后值', () => {
  const { storage, api } = fixture()
  assert.deepEqual(api(2).conflicts(itinerary).data.map(item => item.id), [2])
  const created = api(2).saveSchedule(itinerary).data
  assert.equal(created.status, 'published')
  assert.equal(created.companyId, 2)
  const saved = storage.getItem(storageKey)
  assert.throws(() => api(2).saveSchedule({ ...itinerary, leaderId: 6 }, created.id), /权限不足/)
  assert.throws(() => api(2).saveSchedule(itinerary, 3), /权限不足/)
  assert.throws(() => api(3).saveSchedule({ ...itinerary, leaderId: 6 }), /权限不足/)
  assert.throws(() => api(4).saveSchedule(itinerary), /权限不足/)
  assert.throws(() => api(2).saveSchedule({ ...itinerary, endTime: itinerary.startTime }), /结束/)
  assert.equal(storage.getItem(storageKey), saved)
  api(3).saveSchedule({ ...itinerary, location: '样本地点五' }, created.id)
  assert.equal(api().schedule(created.id).data.location, '样本地点五')
  const trace = api().logs('changes', { operatorId: 3, action: 'update', startDate: '2026-11-26' }).data.list[0]
  assert.equal(trace.changes.old.location, '样本地点四')
  assert.equal(trace.changes.new.location, '样本地点五')
  assert.throws(() => api(3).logs('operations'), /权限不足/)
})

test('领导降级后禁止新增与改派，原行程仍可更新地点并记入变更', () => {
  const { storage, api } = fixture()
  const historical = api().schedule(1).data
  api(2).updateRole(3, 'minister', 2)
  const beforeDeniedWrites = storage.getItem(storageKey)

  assert.throws(() => api(2).saveSchedule(itinerary), error => error.code === 400 && /领导/.test(error.message))
  const otherSchedule = api().schedule(3).data
  assert.throws(() => api().saveSchedule({ ...otherSchedule, leaderId: 3 }, 3), error => error.code === 400 && /领导/.test(error.message))
  assert.equal(storage.getItem(storageKey), beforeDeniedWrites)
  assert.equal(api(4).schedule(1).data.leaderId, 3)

  api(2).saveSchedule({ ...historical, location: '样本地点三' }, 1)
  const updated = api(2).schedule(1).data
  assert.equal(updated.leaderId, 3)
  assert.equal(updated.leaderName, historical.leaderName)
  assert.equal(updated.companyId, historical.companyId)
  assert.equal(updated.location, '样本地点三')
  const [latest] = api(2).logs('changes', { operatorId: 2, action: 'update' }).data.list
  assert.equal(latest.changes.old.location, historical.location)
  assert.equal(latest.changes.new.location, '样本地点三')
  assert.equal(latest.changes.new.leaderId, 3)
})

test('已分配人员写入按管理员权限，样本待分配用户仍限定本单位', () => {
  const { storage, api } = fixture()
  const updated = api(2).updateRole(3, 'minister', 3)
  assert.equal(updated.code, 200)
  assert.equal(updated.data.role, 'minister')
  assert.equal(updated.data.companyId, 3)
  assert.equal(updated.data.company.name, '样本单位二')
  assert.deepEqual(api(3).context(), updated.data)
  assert.equal(api(2).users().data.list.some(user => user.id === 3), false)
  assert.deepEqual(api(2).companies().data.list.map(item => item.id), [2])

  const beforeDeniedWrites = storage.getItem(storageKey)
  assert.throws(() => api(2).updateRole(5, 'leader', 3), /本单位/)
  assert.throws(() => api().updateRole(5, 'leader', 2), /本单位/)
  assert.throws(() => api(4).updateRole(6, 'minister', 2), /权限不足/)
  assert.throws(() => api(2).updateRole(6, 'minister', 999), /单位不存在/)
  assert.equal(storage.getItem(storageKey), beforeDeniedWrites)
  assert.equal(api(5).context().role, null)
  assert.equal(api(5).context().companyId, 2)
  assert.equal(api(2).updateRole(6, 'minister', 2).data.companyId, 2)
})

test('单位仅集团管理员可维护，管理员不能降级自己', () => {
  const { api } = fixture()
  assert.deepEqual(api(2).companies().data.list.map(item => item.id), [2])
  assert.throws(() => api(2).saveCompany('越权改名', 2), /集团管理员/)
  assert.throws(() => api(2).updateRole(2, 'minister', 2), /自己的/)
  const company = api().saveCompany('样本新增单位二').data
  assert.equal(company.type, 'subsidiary')
  api().saveCompany('样本新增单位三', company.id)
  api().updateRole(6, 'minister', company.id)
  assert.equal(api().users({ role: 'minister' }).data.list.find(user => user.id === 6).company.name, '样本新增单位三')
})

test('每日总结结果可筛选，已发送跳过，失败按现有规则保留重试次数', () => {
  const { storage, api } = fixture()
  assert.deepEqual(api().dailyDeliveries({ userId: 6 }).data.map(row => row.status), ['failed'])
  const result = api(2).sendDaily('2026-11-26').data
  assert.deepEqual(result, {
    businessDate: '2026-11-26', recipientCount: 5, scheduleCount: 4, sentCount: 2, skippedCount: 2, failedCount: 1, mock: true,
  })
  assert.equal(api().dailyDeliveries({ userId: 6 }).data[0].attemptCount, 2)
  assert.equal(api().dailyDeliveries({ userId: 3 }).data[0].attemptCount, 1)
  assert.equal(api().sendDaily('2026-11-26').data.failedCount, 1)
  assert.equal(api().sendDaily('2026-11-26').data.skippedCount, 5)
  const saved = storage.getItem(storageKey)
  assert.throws(() => api(4).sendDaily('2026-11-26'), /权限不足/)
  assert.throws(() => api().sendDaily('2026-02-31'), /日期/)
  assert.equal(storage.getItem(storageKey), saved)
})
