import assert from 'node:assert/strict'
import { test } from 'node:test'
import seed from '../src/mock-data.json' with { type: 'json' }
import { createMockApi, STORAGE_KEY, TEST_DATE } from '../src/mock-api.ts'
import { csvContent } from '../src/format.ts'
import type { MockData } from '../src/types.ts'

function fixture() {
  let value: string | null = null
  const storage = {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next },
    removeItem: () => { value = null },
  }
  return { storage, api: (id = 1) => createMockApi(storage, id, TEST_DATE) }
}

const form = {
  leaderId: 3, categoryId: 1, title: '复验行程', location: '复验地点', content: '新增行程说明',
  startTime: '2026-11-26T09:15:00+08:00', endTime: '2026-11-26T10:15:00+08:00',
}

test('维持 camelCase 响应、资源分页或数组结构，以及领导用户 ID 的关联', () => {
  const api = fixture().api()
  for (const [key, result] of Object.entries({
    users: api.users(), companies: api.companies(), leaders: api.leaders(), schedules: api.schedules(),
    categories: api.categories(), operationLogs: api.operationLogs(), changeLogs: api.changeLogs(),
    dailyDeliveries: api.deliveries(),
  })) {
    assert.deepEqual(Object.keys(result).sort(), ['code', 'data', 'message'])
    assert.equal(result.code, 200)
    assert.equal(result.message, 'success')
    assert.equal(Array.isArray(result.data), ['categories', 'dailyDeliveries'].includes(key))
    if (!Array.isArray(result.data)) {
      assert.deepEqual(Object.keys(result.data).sort(), ['list', 'page', 'pageSize', 'total', 'totalPages'])
      assert.ok(result.data.list.length <= result.data.total)
    }
    assert.ok(!/"[a-z]+_[a-z]+":/.test(JSON.stringify(result)))
  }
  assert.deepEqual(api.users().data, seed.users.data)
  assert.deepEqual(api.categories(), seed.categories)
  assert.deepEqual(api.deliveries({ userId: 6 }).data, [seed.dailyDeliveries.data[1]])
  assert.deepEqual(api.leaders().data.list.map(row => row.userId), [3, 6])
})

test('完整范围统计人数，样本待分配用户本单位授权后刷新增加', () => {
  const { api } = fixture()
  assert.equal(api().dashboard().boundUsers, 5)
  assert.equal(api(2).dashboard().boundUsers, 3)
  assert.equal(api().users({ role: null }).data.total, 0)
  assert.throws(() => api().saveUserRole(5, 'minister', 2), /本单位/)
  assert.throws(() => api(2).saveUserRole(5, 'minister', 3), /调整/)
  assert.equal(api(2).users({ role: null }).data.total, 1)
  api(2).saveUserRole(5, 'leader', 2)
  assert.equal(api(2).dashboard().boundUsers, 4)
  assert.equal(api().dashboard().boundUsers, 6)
  assert.ok(api(2).leaders().data.list.some(leader => leader.userId === 5))
})

test('人员分页不影响去重人数和工作台北京日期统计', () => {
  const { api, storage } = fixture()
  const data = structuredClone(seed) as MockData
  data.users.data.list.push({ ...data.users.data.list[0] })
  for (let id = 10; id < 22; id++) {
    data.users.data.list.push({ ...data.users.data.list[0], id })
  }
  storage.setItem(STORAGE_KEY, JSON.stringify(data))
  assert.equal(api().users().data.list.length, 10)
  assert.equal(api().dashboard().boundUsers, 17)
  assert.deepEqual(api(2).dashboard().trend.map(day => day.count), [0, 0, 0, 0, 0, 1, 2])
  assert.equal(api(2).dashboard().todaySchedules, 2)
  assert.equal(api(2).dashboard().weeklyTrips, 1)
})

test('分类编辑刷新保留，非管理员及无效修改失败无副作用', () => {
  const { api, storage } = fixture()
  const meeting = api().categories().data[0]
  api().saveCategory(meeting.id, { ...meeting, color: '#9847d4' })
  assert.equal(api().categories().data[0].color, '#9847d4')
  const before = storage.getItem()
  assert.throws(() => api(3).saveCategory(meeting.id, { ...meeting, color: '#004488' }), /权限/)
  assert.throws(() => api().saveCategory(meeting.id, { ...meeting, color: '#INVALID' }), /色标/)
  assert.equal(storage.getItem(), before)
  assert.equal(api().categories().data[0].color, '#9847d4')
  api(2).saveCategory(meeting.id, { ...meeting, color: '#123456' })
  assert.equal(api().categories().data[0].color, '#123456')
  api().reset()
  assert.equal(api().categories().data[0].color, '#1890ff')
})

test('子公司管理员和领导可跨单位查看，写入仍以领导归属或本人为准', () => {
  const { api, storage } = fixture()
  assert.equal(api(2).schedules().data.total, 3)
  assert.equal(api(3).schedules().data.total, 3)
  assert.equal(api(4).schedules().data.total, 2)
  assert.throws(() => api(4).schedule(3), /无权/)
  assert.deepEqual(api(4).exportSchedules({}, [2, 3]).map(row => row.id), [2])
  assert.deepEqual(api(2).exportSchedules({ companyId: 3, startDate: TEST_DATE, categoryId: 1, status: 'published' }, [1, 3]).map(row => row.id), [3])
  assert.throws(() => api(2).saveSchedule(3, form), /无权限/)
  assert.throws(() => api(2).saveSchedule(1, { ...form, leaderId: 6 }), /无权限/)
  assert.throws(() => api(3).saveSchedule(undefined, { ...form, leaderId: 6 }), /无权限/)
  assert.throws(() => api(4).saveSchedule(1, form), /无权限/)
  assert.throws(() => api(5).schedules(), /待分配/)
  assert.throws(() => api(999), /样本角色/)
  assert.equal(storage.getItem(), null)
})

test('行程冲突只提示，保存直接发布，读回保留变更旧值和新值', () => {
  const { api, storage } = fixture()
  assert.deepEqual(api(2).scheduleConflicts(undefined, form).map(row => row.id), [2])
  const created = api(2).saveSchedule(undefined, form).data
  assert.equal(created.status, 'published')
  assert.equal(created.companyId, 2)
  api(3).saveSchedule(created.id, { ...form, location: '新地点' })
  assert.equal(api().schedule(created.id).data.location, '新地点')
  const change = api().changeLogs({ action: 'update', operatorId: 3, startDate: TEST_DATE }).data.list[0]
  assert.equal(change.changes?.old?.location, '复验地点')
  assert.equal(change.changes?.new?.location, '新地点')
  assert.equal(api().exportLogs('operation', { action: 'update', operatorId: 3, startDate: TEST_DATE })[0].id, 3)
  const before = storage.getItem()
  assert.throws(() => api().saveSchedule(created.id, { ...form, endTime: form.startTime }), /结束时间/)
  assert.equal(storage.getItem(), before)
})

test('领导降级后仍可按原权限编辑历史行程，并保留负责人和变更记录', () => {
  const { api } = fixture()
  const previous = api(2).schedule(2).data
  api(2).saveUserRole(3, 'minister', 2)
  api(2).saveSchedule(2, { ...previous, location: '样本地点二' })

  const saved = api(2).schedule(2).data
  assert.deepEqual(saved, { ...previous, location: '样本地点二', updatedAt: saved.updatedAt })
  const change = api(2).changeLogs({ operatorId: 2, action: 'update' }).data.list[0]
  assert.equal(change.scheduleId, 2)
  assert.equal(change.changes?.old?.location, '样本地点一')
  assert.equal(change.changes?.new?.location, '样本地点二')
  assert.equal(change.changes?.new?.leaderId, 3)
})

test('降级人员退出可选名单，新增或改派给该人员失败且无副作用', () => {
  const { api, storage } = fixture()
  api(2).saveUserRole(3, 'minister', 2)
  assert.deepEqual(api(1).leaders().data.list.map(leader => leader.userId), [6])
  const before = storage.getItem()
  const otherSchedule = api(1).schedule(3).data
  assert.throws(() => api(2).saveSchedule(undefined, form), /在任/)
  assert.throws(() => api(1).saveSchedule(3, { ...otherSchedule, leaderId: 3 }), /在任/)
  assert.throws(() => api(3).saveSchedule(2, form), /无权限/)
  assert.equal(storage.getItem(), before)
})

test('单位维护仅集团管理员可写，人员和单位的读范围独立于行程', () => {
  const { api, storage } = fixture()
  assert.deepEqual(api(2).companies().data.list.map(row => row.id), [2])
  assert.equal(api(2).users().data.total, 4)
  assert.throws(() => api(2).saveCompany(2, '改名'), /集团管理员/)
  assert.throws(() => api(3).users(), /权限/)
  assert.throws(() => api(4).operationLogs(), /权限/)
  assert.equal(storage.getItem(), null)
  api().saveCompany(2, '样本单位一新名称')
  assert.equal(api(2).companies().data.list[0].name, '样本单位一新名称')
  assert.equal(api().schedule(1).data.companyName, '样本单位一新名称')
  assert.equal(api(2).users().data.list[0].company?.name, '样本单位一新名称')
  assert.equal(api().saveCompany(undefined, '新单位').data.type, 'subsidiary')
  assert.throws(() => api().saveUserRole(1, 'leader', 1), /自己/)
})

test('手动每日总结按接收人和业务日期写成功或失败，不重复发送成功记录', () => {
  const { api, storage } = fixture()
  const before = storage.getItem()
  assert.throws(() => api(3).sendDaily(TEST_DATE), /权限/)
  assert.throws(() => api().sendDaily('2026-02-30'), /日期/)
  assert.equal(storage.getItem(), before)
  assert.deepEqual(api().sendDaily(TEST_DATE).data, {
    businessDate: TEST_DATE, recipientCount: 5, scheduleCount: 4,
    sentCount: 2, failedCount: 1, skippedCount: 2, mock: true,
  })
  assert.equal(api().deliveries({ businessDate: TEST_DATE, userId: 6 }).data[0].attemptCount, 2)
  assert.equal(api().deliveries({ businessDate: TEST_DATE, userId: 6 }).data[0].status, 'failed')
  assert.equal(api().deliveries({ businessDate: TEST_DATE, userId: 4 }).data[0].status, 'sent')
  assert.equal(api().deliveries({ businessDate: TEST_DATE, userId: 3 }).data[0].attemptCount, 1)
})

test('写入存储失败时保留原状态，CSV 转义文本和公式', () => {
  const api = createMockApi({
    getItem: () => null, removeItem() {}, setItem: () => { throw new Error('存储已满') },
  }, 1, TEST_DATE)
  const meeting = api.categories().data[0]
  assert.throws(() => api.saveCategory(1, { ...meeting, color: '#000000' }), /存储已满/)
  assert.equal(api.categories().data[0].color, '#1890ff')
  assert.equal(csvContent(['事由'], [['=1+1'], ['会议, "A"']]), '\uFEFF"事由"\r\n"\'=1+1"\r\n"会议, ""A"""')
})
