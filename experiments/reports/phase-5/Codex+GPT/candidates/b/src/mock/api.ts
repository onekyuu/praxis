import { listDaily, simulateDaily } from './deliveries.ts'
import type { DeliveryFilter } from './deliveries.ts'
import {
  canManageSchedule, canSeeLeader, canSeeSchedule, isAssignableLeader, isGroupAdmin, MockError,
  requireActor, requireAdmin, sameCompany,
} from './policy.ts'
import { nextId, paginate, success } from './store.ts'
import type { MockStore } from './store.ts'
import { businessDay, exampleDate, matchesDates, shiftDay, validDate, validTimestamp, weekOf } from './time.ts'
import type {
  CategoryInput, ChangeLog, LogFilter, MockState, OperationLog, PageQuery, Role,
  Schedule, ScheduleFilter, ScheduleInput, User,
} from './types.ts'

type UserFilter = { role?: Role | 'pending' }

function findById<T extends { id: number }>(rows: T[], id: number, label: string): T {
  const item = rows.find(row => row.id === id)
  if (!item) throw new MockError(404, `${label}不存在`)
  return item
}

function validText(value: string, label: string, min: number, max: number) {
  const text = value.trim()
  if (text.length < min || text.length > max) throw new MockError(400, `${label}需填写 ${min}–${max} 个字符`)
  return text
}

function sortedNewest<T extends { id: number; createdAt: string }>(rows: T[]) {
  return rows.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
}

function visibleUsers(state: MockState, actor: User, filter: UserFilter) {
  return state.users.data.list.filter(user => {
    if (filter.role === 'pending') return user.role === null && sameCompany(actor, user.companyId)
    return (isGroupAdmin(actor) || sameCompany(actor, user.companyId)) &&
      (!filter.role || user.role === filter.role)
  })
}

function withCompanyName(state: MockState, row: Schedule): Schedule {
  const company = state.companies.data.list.find(company => company.id === row.companyId)
  return { ...row, companyName: company?.name ?? row.companyName }
}

function querySchedules(state: MockState, actor: User, filter: ScheduleFilter) {
  return state.schedules.data.list.filter(row =>
    canSeeSchedule(state, actor, row) && matchesDates(row.startTime, filter) &&
    (filter.leaderId === undefined || row.leaderId === filter.leaderId) &&
    (filter.companyId === undefined || row.companyId === filter.companyId) &&
    (filter.categoryId === undefined || row.categoryId === filter.categoryId) &&
    (!filter.status || row.status === filter.status)
  ).map(row => withCompanyName(state, row))
    .sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime) || b.id - a.id)
}

export function createMockApi(store: MockStore, actorId: number, selectedDate = exampleDate) {
  const date = validDate(selectedDate) ? selectedDate : exampleDate
  const timestamp = `${date}T12:00:00+08:00`
  const getActor = (state: MockState) => state.users.data.list.find(user => user.id === actorId)

  function read<T>(query: (state: MockState, actor: User) => T) {
    const state = store.read()
    return success(query(state, requireActor(getActor(state))))
  }

  function write<T>(operation: (state: MockState, actor: User) => T) {
    return store.transact(state => success(operation(state, requireActor(getActor(state)))))
  }

  function adminOnly<T>(query: (state: MockState, actor: User) => T) {
    return read((state, actor) => query(state, requireAdmin(actor)))
  }

  function log(state: MockState, actor: User, entry: Pick<OperationLog, 'module' | 'action' | 'detail' | 'targetCompanyId'>) {
    const rows = state.operationLogs.data.list
    rows.push({ ...entry, id: nextId(rows), operatorId: actor.id, operatorCompanyId: actor.companyId, createdAt: timestamp })
  }

  function checkScheduleInput(input: ScheduleInput) {
    if (!validTimestamp(input.startTime) || !validTimestamp(input.endTime)) {
      throw new MockError(400, '请选择有效的开始和结束时间')
    }
    if (Date.parse(input.endTime) <= Date.parse(input.startTime)) {
      throw new MockError(400, '结束时间必须晚于开始时间')
    }
  }

  function schedules(filter: ScheduleFilter = {}, page?: PageQuery) {
    return read((state, actor) => paginate(querySchedules(state, actor, filter), page))
  }

  function exportSchedules(filter: ScheduleFilter = {}) {
    return read((state, actor) => querySchedules(state, actor, filter))
  }

  interface LogRows {
    operations: OperationLog
    changes: ChangeLog
  }

  function logRows<K extends keyof LogRows>(kind: K, filter: LogFilter) {
    return adminOnly(state => {
      const sources: { [Type in keyof LogRows]: LogRows[Type][] } = {
        operations: state.operationLogs.data.list,
        changes: state.changeLogs.data.list,
      }
      return sortedNewest(sources[kind].filter(row =>
        (!filter.operatorId || row.operatorId === filter.operatorId) &&
        (!filter.action || ('action' in row ? row.action : row.operation) === filter.action) &&
        matchesDates(row.createdAt, filter)))
    })
  }

  return {
    date,
    context: () => getActor(store.read()) ?? null,
    dashboard: () => adminOnly((state, actor) => {
      const rows = querySchedules(state, actor, { status: 'published' })
      const counts = new Map<string, number>()
      for (const row of rows) {
        const day = businessDay(row.startTime)
        counts.set(day, (counts.get(day) ?? 0) + 1)
      }
      const tripIds = new Set(state.categories.data.filter(category => ['外出', '出差'].includes(category.name)).map(category => category.id))
      const week = weekOf(date)
      return {
        todaySchedules: counts.get(date) ?? 0,
        weekTrips: rows.filter(row => row.categoryId !== undefined && tripIds.has(row.categoryId) && matchesDates(row.startTime, week)).length,
        boundUsers: new Set(visibleUsers(state, actor, {}).filter(user => user.role !== null).map(user => user.id)).size,
        trend: Array.from({ length: 7 }, (_, index) => {
          const day = shiftDay(date, index - 6)
          return { day, count: counts.get(day) ?? 0 }
        }),
        today: rows.filter(row => businessDay(row.startTime) === date),
        week,
      }
    }),
    schedules,
    exportSchedules,
    schedule: (id: number) => read((state, actor) => {
      const item = findById(state.schedules.data.list, id, '行程')
      if (!canSeeSchedule(state, actor, item)) throw new MockError(403, '权限不足，无法查看该行程')
      return withCompanyName(state, item)
    }),
    leaders: (manageable = false, page?: PageQuery) => read((state, actor) =>
      paginate(state.leaders.data.list.filter(leader => canSeeLeader(actor, leader) &&
        (!manageable || canManageSchedule(actor, leader))), page)),
    scheduleOptions: () => read((state, actor) => {
      const profiles = state.leaders.data.list
      const manageable = profiles.filter(leader => canManageSchedule(actor, leader))
      return {
        leaders: profiles.filter(leader => canSeeLeader(actor, leader)),
        companies: state.companies.data.list.filter(company => actor.role !== 'minister' || sameCompany(actor, company.id)),
        editableLeaderIds: manageable.map(leader => leader.userId),
        assignableLeaderIds: manageable.filter(leader => isAssignableLeader(state, leader)).map(leader => leader.userId),
      }
    }),
    conflicts: (input: Pick<ScheduleInput, 'leaderId' | 'startTime' | 'endTime'>, id?: number) =>
      read((state, actor) => querySchedules(state, actor, { leaderId: input.leaderId, status: 'published' })
        .filter(row => row.id !== id && Date.parse(row.startTime) < Date.parse(input.endTime) && Date.parse(row.endTime) > Date.parse(input.startTime))),
    saveSchedule: (input: ScheduleInput, id?: number) => write((state, actor) => {
      const rows = state.schedules.data.list
      const leaders = state.leaders.data.list
      const original = id === undefined ? undefined : findById(rows, id, '行程')
      const newLeader = leaders.find(leader => leader.userId === input.leaderId)
      const originalLeader = original && leaders.find(leader => leader.userId === original.leaderId)
      if ((original && (!originalLeader || !canManageSchedule(actor, originalLeader))) ||
        !newLeader || !canManageSchedule(actor, newLeader)) {
        throw new MockError(403, '权限不足，无法为该领导维护行程')
      }
      if (original?.leaderId !== newLeader.userId && !isAssignableLeader(state, newLeader)) {
        throw new MockError(400, '行程负责人须为当前具备领导角色且档案启用的人员')
      }
      const category = input.categoryId === undefined ? undefined : findById(state.categories.data, input.categoryId, '分类')
      if (category && !category.isActive && original?.categoryId !== category.id) throw new MockError(400, '该分类已停用')
      checkScheduleInput(input)
      const current: Schedule = {
        id: original?.id ?? nextId(rows),
        leaderId: newLeader.userId,
        leaderName: newLeader.name,
        companyId: newLeader.companyId,
        companyName: state.companies.data.list.find(company => company.id === newLeader.companyId)?.name,
        categoryId: category?.id,
        title: validText(input.title, '事由', 2, 256),
        startTime: input.startTime,
        endTime: input.endTime,
        location: validText(input.location, '地点', 2, 256),
        content: validText(input.content, '内容', 1, 100),
        remark: input.remark?.trim() || undefined,
        status: 'published',
        createdBy: original?.createdBy ?? actor.id,
        creatorName: original ? original.creatorName : actor.nickname,
        createdAt: original?.createdAt ?? timestamp,
        updatedAt: original ? timestamp : undefined,
      }
      if (original) rows[rows.indexOf(original)] = current
      else rows.push(current)
      const changes = state.changeLogs.data.list
      changes.push({
        id: nextId(changes), scheduleId: current.id, operatorId: actor.id,
        operation: original ? 'update' : 'create',
        changes: original ? { old: original, new: current } : { action: '创建并发布行程' },
        createdAt: timestamp,
      })
      log(state, actor, { module: 'schedule', action: original ? 'update' : 'create', targetCompanyId: current.companyId, detail: current.title })
      return current
    }),
    users: (filter: UserFilter = {}, page?: PageQuery) =>
      adminOnly((state, actor) => paginate(visibleUsers(state, actor, filter), page)),
    updateRole: (id: number, role: Role | null, companyId: number | undefined) => write((state, actor) => {
      requireAdmin(actor)
      const rows = state.users.data.list
      const user = findById(rows, id, '用户')
      const destination = companyId ?? user.companyId
      if (role !== null && !['admin', 'leader', 'minister'].includes(role)) throw new MockError(400, '无效的角色类型')
      if (user.role === null) {
        if (user.companyId === undefined) throw new MockError(400, '用户尚未选择所属单位')
        if (!sameCompany(actor, user.companyId) || !sameCompany(actor, destination)) {
          throw new MockError(403, '只能处理本单位的样本待分配用户，且须保留所属单位')
        }
      }
      if (user.role === 'admin' && role !== 'admin') {
        if (rows.filter(row => row.role === 'admin').length <= 1) throw new MockError(400, '系统至少需要保留一个管理员')
        if (actor.id === id) throw new MockError(400, '不能降级自己的管理员角色')
      }
      const company = destination === undefined ? undefined : findById(state.companies.data.list, destination, '单位')
      const updated = { ...user, role, companyId: company?.id, company }
      rows[rows.indexOf(user)] = updated
      const profiles = state.leaders.data.list
      if (role === 'leader' && !profiles.some(profile => profile.userId === id)) {
        profiles.push({
          id: nextId(profiles), userId: id, name: user.nickname || user.openid,
          companyId: company?.id, isPublic: false, isActive: true, createdAt: timestamp,
        })
      }
      log(state, actor, { module: 'user', action: 'update', targetCompanyId: company?.id, detail: `调整 ${user.nickname} 的角色或单位` })
      return updated
    }),
    companies: (page?: PageQuery) => adminOnly((state, actor) =>
      paginate(state.companies.data.list.filter(company => isGroupAdmin(actor) || sameCompany(actor, company.id)), page)),
    saveCompany: (name: string, id?: number) => write((state, actor) => {
      if (!isGroupAdmin(actor)) throw new MockError(403, '仅集团管理员可新增或编辑单位')
      const rows = state.companies.data.list
      const trimmedName = validText(name, '单位名称', 1, 128)
      const original = id === undefined ? undefined : findById(rows, id, '单位')
      const newId = original?.id ?? nextId(rows)
      const current = original ? { ...original, name: trimmedName } : {
        id: newId, name: trimmedName, code: `SUB${String(newId).padStart(6, '0')}`, type: 'subsidiary',
      }
      if (original) {
        rows[rows.indexOf(original)] = current
        for (const user of state.users.data.list) {
          if (user.companyId === id) user.company = current
        }
      } else rows.push(current)
      log(state, actor, { module: 'company', action: original ? 'update' : 'create', targetCompanyId: newId, detail: trimmedName })
      return current
    }),
    categories: () => read(state => state.categories.data.toSorted((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)),
    categoryUsage: () => adminOnly((state, actor) => {
      const counts: Record<number, number> = {}
      for (const row of querySchedules(state, actor, {})) {
        if (row.categoryId !== undefined) counts[row.categoryId] = (counts[row.categoryId] ?? 0) + 1
      }
      return counts
    }),
    saveCategory: (data: CategoryInput, id?: number) => write((state, actor) => {
      requireAdmin(actor)
      const name = validText(data.name, '分类名称', 1, 128)
      if (!/^#[0-9a-f]{6}$/i.test(data.color)) throw new MockError(400, '色标须为六位十六进制颜色')
      if (!Number.isSafeInteger(data.sortOrder)) throw new MockError(400, '排序须为整数')
      const rows = state.categories.data
      const original = id === undefined ? undefined : findById(rows, id, '分类')
      const current = {
        id: original?.id ?? nextId(rows), name, color: data.color, sortOrder: data.sortOrder,
        isActive: data.isActive, createdAt: original?.createdAt ?? timestamp,
      }
      if (original) rows[rows.indexOf(original)] = current
      else rows.push(current)
      log(state, actor, { module: 'category', action: original ? 'update' : 'create', detail: name })
      return current
    }),
    logs: <K extends keyof LogRows>(kind: K, filter: LogFilter = {}, page?: PageQuery) =>
      success(paginate(logRows(kind, filter).data, page)),
    exportLogs: <K extends keyof LogRows>(kind: K, filter: LogFilter = {}) => logRows(kind, filter),
    operatorOptions: () => adminOnly(state => {
      const operators = new Set([
        ...state.operationLogs.data.list.map(row => row.operatorId),
        ...state.changeLogs.data.list.map(row => row.operatorId),
      ])
      return [...operators].map(id => ({ id, name: state.users.data.list.find(user => user.id === id)?.nickname ?? `用户 #${id}` }))
    }),
    recipientOptions: () => adminOnly(state => state.users.data.list
      .filter(user => user.role !== null || state.dailyDeliveries.data.some(record => record.userId === user.id))
      .map(({ id, nickname }) => ({ id, name: nickname }))),
    dailyDeliveries: (filter: DeliveryFilter = {}) => {
      const state = store.read()
      return listDaily(state, getActor(state), filter)
    },
    sendDaily: (businessDate: string) => store.transact(state => simulateDaily(state, getActor(state), businessDate, timestamp)),
  }
}

export type MockApi = ReturnType<typeof createMockApi>
