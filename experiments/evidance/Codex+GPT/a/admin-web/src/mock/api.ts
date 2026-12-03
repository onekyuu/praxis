import seedJson from './seed.json' with { type: 'json' }
import { businessDate, dayOf, inDateRange, isBusinessDate, shiftDay, weekBounds } from './dates.ts'
import { canManageSchedule, canReadSchedules, canUpdateUser, canViewScheduleCompany, isAdmin, isGroupAdmin } from './permissions.ts'
import type {
  ApiResponse, Category, CategoryForm, DailySendResult, Leader, LogQuery, OperationLog,
  Page, Pagination, Result, Role, Schedule, ScheduleForm, ScheduleQuery, Seed, User,
} from './types.ts'

export const STORAGE_KEY = 'leader-schedule-admin.mock.v1'
const seed = seedJson as Seed
const failureRecipients = new Set(seed.dailyDeliveries.data.filter(row => row.status === 'failed').map(row => row.userId))

interface StoragePort {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

class MockFailure extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

function requireValue(condition: unknown, code: number, message: string): asserts condition {
  if (!condition) throw new MockFailure(code, message)
}

function success<T>(data: T): ApiResponse<T> {
  return { code: 200, message: 'success', data }
}

function paginated<T>(rows: T[], options: Pagination = {}): Page<T> {
  const pageSize = options.pageSize ?? 10
  const page = options.page ?? 1
  requireValue(Number.isInteger(page) && page >= 1 && Number.isInteger(pageSize) && pageSize >= 1,
    400, '无效的分页参数')
  const start = (page - 1) * pageSize
  return {
    list: rows.slice(start, start + pageSize),
    total: rows.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(rows.length / pageSize)),
  }
}

function nextId(rows: { id: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1
}

function byTime<T extends { id: number }>(rows: T[], time: (row: T) => string): T[] {
  return rows.toSorted((a, b) => Date.parse(time(b)) - Date.parse(time(a)) || b.id - a.id)
}

function namedUser(data: Seed, user: User): User {
  return { ...user, company: data.companies.data.list.find(company => company.id === user.companyId) }
}

function actorFor(data: Seed, id: number): User {
  const actor = data.users.data.list.find(user => user.id === id)
  requireValue(actor, 401, '模拟用户不存在')
  return namedUser(data, actor)
}

function hasCompleteSchedules(data: Seed): boolean {
  return data.schedules.data.total === data.schedules.data.list.length
}

function scheduleScope(data: Seed, actor: User): Schedule[] {
  const allowed = new Set(data.leaders.data.list
    .filter(leader => canViewScheduleCompany(actor, leader.companyId))
    .map(leader => leader.userId))
  return data.schedules.data.list
    .filter(row => isAdmin(actor) || actor.role === 'leader' || allowed.has(row.leaderId))
    .map(row => ({
      ...row,
      companyName: data.companies.data.list.find(company => company.id === row.companyId)?.name ?? row.companyName,
    }))
}

function filterSchedules(rows: Schedule[], query: ScheduleQuery): Schedule[] {
  return byTime(rows.filter(row =>
    (!query.leaderId || row.leaderId === query.leaderId)
    && (!query.companyId || row.companyId === query.companyId)
    && (!query.categoryId || row.categoryId === query.categoryId)
    && (!query.status || row.status === query.status)
    && inDateRange(row.startTime, query.startDate, query.endDate)), row => row.startTime)
}

function userScope(data: Seed, actor: User, pending = false): User[] {
  return data.users.data.list.filter(user => {
    const ownCompany = actor.companyId !== undefined && actor.companyId === user.companyId
    return pending ? ownCompany && user.role === null : isGroupAdmin(actor) || ownCompany
  })
}

function matchesLog(row: { operatorId: number, createdAt: string }, action: string, query: LogQuery) {
  return (!query.operatorId || row.operatorId === query.operatorId)
    && (!query.action || action === query.action)
    && inDateRange(row.createdAt, query.startDate, query.endDate)
}

function addOperation(data: Seed, actor: User, now: string, entry: Omit<OperationLog, 'id' | 'operatorId' | 'operatorCompanyId' | 'createdAt'>) {
  data.operationLogs.data.list.push({
    ...entry,
    id: nextId(data.operationLogs.data.list),
    operatorId: actor.id,
    operatorCompanyId: actor.companyId,
    createdAt: now,
  })
}

function checkedText(text: string, max: number, field: string, min = 1): string {
  const value = text.trim()
  requireValue(value.length >= min && value.length <= max, 400, `${field}须为 ${min}–${max} 个字符`)
  return value
}

export function createMockApi(storage: StoragePort, actorId = 1, date?: string) {
  const today = businessDate(date)
  const now = `${today}T12:00:00+08:00`
  const load = (): Seed => {
    const saved = storage.getItem(STORAGE_KEY)
    return saved ? JSON.parse(saved) as Seed : structuredClone(seed)
  }

  function request<T>(action: (data: Seed, actor: User) => T, write = false): Result<T> {
    try {
      const data = load()
      const result = write ? persist(data, action) : action(data, actorFor(data, actorId))
      return success(result)
    } catch (error) {
      if (error instanceof MockFailure) return { code: error.code, message: error.message, data: null }
      return { code: 500, message: write ? '保存失败，请检查浏览器存储后重试' : '无法读取本地样本，可重置后重试', data: null }
    }
  }

  function persist<T>(data: Seed, action: (data: Seed, actor: User) => T): T {
    const pages = [data.users, data.companies, data.leaders, data.schedules, data.operationLogs, data.changeLogs]
      .map(({ data: page }) => ({ page, originalLength: page.list.length }))
    const result = action(data, actorFor(data, actorId))
    for (const { page, originalLength } of pages) {
      page.total += page.list.length - originalLength
      page.totalPages = Math.max(1, Math.ceil(page.total / page.pageSize))
    }
    storage.setItem(STORAGE_KEY, JSON.stringify(data))
    return result
  }

  return {
    today,
    actor: () => request((_data, actor) => actor),
    samples: () => seed.users.data.list.map(({ id, nickname }) => ({ id, nickname })),
    reset: () => storage.removeItem(STORAGE_KEY),

    dashboard: () => request((data, actor) => {
      requireValue(canReadSchedules(actor), 403, '当前角色无法访问工作台')
      const rows = filterSchedules(scheduleScope(data, actor), { status: 'published' })
      const [weekStart, weekEnd] = weekBounds(today)
      const current = rows.filter(row => dayOf(row.startTime) === today)
      const tripCategoryIds = new Set(data.categories.data.filter(category => category.name === '出差').map(category => category.id))
      return {
        todayCount: current.length,
        tripCount: rows.filter(row => row.categoryId !== undefined && tripCategoryIds.has(row.categoryId)
          && inDateRange(row.startTime, weekStart, weekEnd)).length,
        boundUsers: isAdmin(actor) ? new Set(userScope(data, actor).filter(user => user.role !== null).map(user => user.id)).size : null,
        weekStart,
        weekEnd,
        trend: Array.from({ length: 7 }, (_, index) => {
          const day = shiftDay(today, index - 6)
          return { day, count: rows.filter(row => dayOf(row.startTime) === day).length }
        }),
        current: current.toSorted((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime)),
      }
    }),

    listCompanies: (options: Pagination = {}) => request((data, actor) => paginated(data.companies.data.list
      .filter(company => company.isActive !== false && (isGroupAdmin(actor) || actor.role === 'leader' || actor.role === null
        || ((isAdmin(actor) || actor.role === 'minister') && company.id === actor.companyId))), options)),

    saveCompany: (id: number | undefined, input: { name: string }) => request((data, actor) => {
      requireValue(isGroupAdmin(actor), 403, '仅集团管理员可新增或编辑单位')
      const name = checkedText(input.name, 128, '单位名称')
      const rows = data.companies.data.list
      const existing = rows.find(row => row.id === id)
      requireValue(id === undefined || existing, 404, '单位不存在')
      const newId = nextId(rows)
      const company = existing ?? { id: newId, name, code: `SUB-MOCK-${newId}`, type: 'subsidiary', isActive: true, createdAt: now }
      company.name = name
      if (!existing) rows.push(company)
      addOperation(data, actor, now, { module: 'company', action: existing ? 'update' : 'create', targetCompanyId: company.id, detail: name })
      return company
    }, true),

    listUsers: (options: Pagination & { role?: Role } = {}) => request((data, actor) => {
      requireValue(isAdmin(actor), 403, '仅管理员可查看人员')
      const rows = userScope(data, actor, options.role === null)
        .filter(user => options.role === undefined || user.role === options.role)
        .map(user => namedUser(data, user))
      return paginated(rows, options)
    }),

    updateUser: (id: number, role: Role, companyId?: number) => request((data, actor) => {
      requireValue(isAdmin(actor), 403, '仅管理员可调整人员角色')
      const rows = data.users.data.list
      const user = rows.find(row => row.id === id)
      requireValue(user, 404, '人员不存在')
      requireValue(role === null || role === 'admin' || role === 'leader' || role === 'minister', 400, '无效的角色')
      requireValue(canUpdateUser(actor, user), 403, '只能处理本单位的待分配人员')
      requireValue(user.role !== null || (role !== null && (companyId === undefined || companyId === user.companyId)),
        403, '待分配人员须在原单位分配角色')
      requireValue(user.role !== 'admin' || role === 'admin' || rows.filter(row => row.role === 'admin').length > 1,
        400, '系统至少需要保留一个管理员')
      requireValue(id !== actor.id || role === 'admin', 400, '不能降级自己的管理员角色')
      requireValue(companyId === undefined || data.companies.data.list.some(row => row.id === companyId), 404, '单位不存在')

      user.role = role
      user.companyId = companyId ?? user.companyId
      if (role === 'leader' && !data.leaders.data.list.some(row => row.userId === id)) {
        data.leaders.data.list.push({
          id: nextId(data.leaders.data.list), userId: id, name: user.nickname, companyId: user.companyId,
          isActive: true, isPublic: false, createdAt: now,
        })
      }
      const updated = namedUser(data, user)
      user.company = updated.company
      addOperation(data, actor, now, { module: 'user', action: 'update', targetCompanyId: user.companyId, detail: `调整 ${user.nickname} 的角色或单位` })
      return updated
    }, true),

    listLeaders: (options: Pagination = {}) => request((data, actor) => {
      const leaders = data.leaders.data.list.filter(leader =>
        canViewScheduleCompany(actor, leader.companyId)
        && data.users.data.list.some(user => user.id === leader.userId && user.role === 'leader'))
      return paginated(leaders, options)
    }),

    listCategories: () => request(data => data.categories.data.toSorted((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)),

    categoryUsage: () => request((data, actor) => {
      if (!canReadSchedules(actor) || !hasCompleteSchedules(data)) return null
      const counts: Record<number, number> = {}
      for (const row of scheduleScope(data, actor)) {
        if (row.categoryId !== undefined) counts[row.categoryId] = (counts[row.categoryId] ?? 0) + 1
      }
      return counts
    }),

    saveCategory: (id: number | undefined, input: CategoryForm) => request((data, actor) => {
      requireValue(isAdmin(actor), 403, '仅管理员可维护分类')
      const rows = data.categories.data
      const existing = rows.find(row => row.id === id)
      requireValue(id === undefined || existing, 404, '分类不存在')
      const name = checkedText(input.name, 128, '分类名称')
      requireValue(/^#[0-9a-f]{6}$/i.test(input.color), 400, '色标须为六位十六进制颜色')
      requireValue(Number.isSafeInteger(input.sortOrder), 400, '排序须为整数')
      const category: Category = {
        id: existing?.id ?? nextId(rows), createdAt: existing?.createdAt ?? now, ...input, name,
      }
      if (existing) rows[rows.indexOf(existing)] = category
      else rows.push(category)
      addOperation(data, actor, now, { module: 'category', action: existing ? 'update' : 'create', detail: name })
      return category
    }, true),

    listSchedules: (query: ScheduleQuery = {}) => request((data, actor) =>
      paginated(filterSchedules(scheduleScope(data, actor), query), query)),

    exportSchedules: (query: ScheduleQuery = {}) => request((data, actor) =>
      filterSchedules(scheduleScope(data, actor).filter(row => canViewScheduleCompany(actor, row.companyId)), query)),

    schedule: (id: number) => request((data, actor) => {
      const row = scheduleScope(data, actor).find(schedule => schedule.id === id)
      requireValue(row, 404, '行程不存在或无权查看')
      return row
    }),

    scheduleOptions: () => request((data, actor) => {
      const leaders = data.leaders.data.list.filter(leader => canViewScheduleCompany(actor, leader.companyId))
      const canEdit = (leader: Leader) => canManageSchedule(actor, leader)
      const rows = scheduleScope(data, actor)
      const companyIds = new Set([...leaders.map(leader => leader.companyId), ...rows.map(row => row.companyId)])
      return {
        leaders,
        editableLeaders: leaders.filter(leader => canEdit(leader) && leader.isActive
          && data.users.data.list.some(user => user.id === leader.userId && user.role === 'leader')),
        editableLeaderIds: leaders.filter(canEdit).map(leader => leader.userId),
        companies: data.companies.data.list.filter(company => companyIds.has(company.id)),
      }
    }),

    saveSchedule: (id: number | undefined, input: ScheduleForm) => request((data, actor) => {
      const rows = data.schedules.data.list
      const existing = rows.find(row => row.id === id)
      requireValue(id === undefined || existing, 404, '行程不存在')
      const profiles = data.leaders.data.list
      if (existing) {
        requireValue(canManageSchedule(actor, profiles.find(profile => profile.userId === existing.leaderId)), 403, '无权编辑该行程')
      }
      const leader = profiles.find(profile => profile.userId === input.leaderId)
      requireValue(leader, 404, '指定的领导不存在')
      requireValue(canManageSchedule(actor, leader), 403, '无权为该领导管理行程')
      if (input.categoryId !== undefined) {
        const category = data.categories.data.find(row => row.id === input.categoryId)
        requireValue(category && (category.isActive || existing?.categoryId === category.id), 400, '请选择已启用的分类')
      }
      const title = checkedText(input.title, 256, '事由', 2)
      const location = checkedText(input.location, 256, '地点', 2)
      const content = checkedText(input.content, 100, '行程内容')
      const start = Date.parse(input.startTime)
      const end = Date.parse(input.endTime)
      requireValue(Number.isFinite(start) && Number.isFinite(end) && end > start, 400, '结束时间须晚于开始时间')
      const row: Schedule = {
        ...input, title, location, content,
        id: existing?.id ?? nextId(rows), status: 'published',
        leaderName: leader.name, companyId: leader.companyId,
        companyName: data.companies.data.list.find(company => company.id === leader.companyId)?.name,
        createdBy: existing?.createdBy ?? actor.id, creatorName: existing?.creatorName ?? actor.nickname,
        createdAt: existing?.createdAt ?? now, updatedAt: existing && now,
      }
      const conflicts = rows.filter(other => other.id !== row.id && other.leaderId === row.leaderId
        && Date.parse(other.startTime) < end && Date.parse(other.endTime) > start)
      if (existing) rows[rows.indexOf(existing)] = row
      else rows.push(row)
      const logs = data.changeLogs.data.list
      logs.push({
        id: nextId(logs), scheduleId: row.id, operatorId: actor.id, operatorName: actor.nickname,
        operation: existing ? 'update' : 'create',
        changes: existing ? { old: existing, new: row } : { action: '创建并发布行程' }, createdAt: now,
      })
      addOperation(data, actor, now, { module: 'schedule', action: existing ? 'update' : 'create', targetCompanyId: row.companyId, detail: `行程#${row.id}：${row.title}` })
      return { schedule: row, conflicts }
    }, true),

    listOperationLogs: (query: LogQuery = {}) => request((data, actor) => {
      requireValue(isAdmin(actor), 403, '仅管理员可查看操作日志')
      return paginated(byTime(data.operationLogs.data.list.filter(row => matchesLog(row, row.action, query)), row => row.createdAt), query)
    }),

    listChangeLogs: (query: LogQuery = {}) => request((data, actor) => {
      const visibleIds = new Set(scheduleScope(data, actor).map(row => row.id))
      const rows = data.changeLogs.data.list.filter(row => visibleIds.has(row.scheduleId) && matchesLog(row, row.operation, query))
      return paginated(byTime(rows, row => row.createdAt), query)
    }),

    logOperators: () => request((data, actor) => {
      const visibleIds = new Set(scheduleScope(data, actor).map(row => row.id))
      const ids = new Set(data.changeLogs.data.list.filter(row => visibleIds.has(row.scheduleId)).map(row => row.operatorId))
      if (isAdmin(actor)) data.operationLogs.data.list.forEach(row => ids.add(row.operatorId))
      return [...ids].map(id => ({ id, name: data.users.data.list.find(user => user.id === id)?.nickname ?? `#${id}` }))
    }),

    listDeliveries: (filters: { businessDate?: string, userId?: number } = {}) => request((data, actor) => {
      requireValue(isAdmin(actor), 403, '仅管理员可查看推送记录')
      return data.dailyDeliveries.data
        .filter(row => (!filters.businessDate || row.businessDate === filters.businessDate)
          && (!filters.userId || row.userId === filters.userId))
        .toSorted((a, b) => b.businessDate.localeCompare(a.businessDate) || b.id - a.id)
        .slice(0, 200)
    }),

    deliveryRecipients: () => request((data, actor) => {
      requireValue(isAdmin(actor), 403, '仅管理员可查看接收人')
      const recorded = new Set(data.dailyDeliveries.data.map(row => row.userId))
      return data.users.data.list.filter(user => user.role !== null || recorded.has(user.id))
        .map(({ id, nickname }) => ({ id, nickname }))
    }),

    triggerDaily: (target: string) => request((data, actor) => {
      requireValue(isAdmin(actor), 403, '仅管理员可触发每日总结')
      requireValue(isBusinessDate(target), 400, '请选择有效的业务日期')
      const recipients = data.users.data.list.filter(user => user.role !== null)
      const result: DailySendResult = {
        businessDate: target, recipientCount: recipients.length, scheduleCount: 0,
        sentCount: 0, failedCount: 0, skippedCount: 0, mock: true,
      }
      const deliveries = data.dailyDeliveries.data
      for (const user of recipients) {
        const count = data.schedules.data.list.filter(row => user.companyId !== undefined && row.companyId === user.companyId
          && row.status === 'published' && dayOf(row.startTime) === target).length
        result.scheduleCount += count
        const existing = deliveries.find(row => row.userId === user.id && row.businessDate === target)
        if (!count || (existing && (existing.status !== 'failed' || existing.attemptCount >= 3))) {
          result.skippedCount++
          continue
        }
        const failed = failureRecipients.has(user.id)
        const sample = seed.dailyDeliveries.data.find(row => row.userId === user.id)
        const row = {
          id: existing?.id ?? nextId(deliveries), userId: user.id,
          businessDate: target, scheduleCount: count, attemptCount: (existing?.attemptCount ?? 0) + 1,
          recipientOpenid: sample?.recipientOpenid ?? `mock-official-openid-${user.id}`,
          templateId: sample?.templateId ?? 'mock-daily',
          status: failed ? 'failed' as const : 'sent' as const,
          createdAt: existing?.createdAt ?? now, updatedAt: now,
          ...(failed ? { errorCode: 'MOCK_FAILURE', errorMessage: '模拟发送失败' } : { sentAt: now }),
        }
        if (existing) deliveries[deliveries.indexOf(existing)] = row
        else deliveries.push(row)
        if (failed) result.failedCount++
        else result.sentCount++
      }
      addOperation(data, actor, now, { module: 'daily', action: 'send', detail: `触发 ${target} 每日总结` })
      return result
    }, true),
  }
}

export type MockApi = ReturnType<typeof createMockApi>
