import seed from './mock-data.json' with { type: 'json' }
import { businessDate, isBusinessDate, shiftDate } from './format.ts'
import type {
  ApiResponse, CategoryFormData, ChangeLog, CompanyInfo, DailyDelivery, DailySendResult, DeliveryFilters,
  LogFilters, MockData, OperationLog, PaginatedData, PeopleFilters, Schedule, ScheduleCategory,
  ScheduleFilters, ScheduleFormData, UserInfo, UserRole,
} from './types.ts'

export const STORAGE_KEY = 'schedule-eval.phase5-a.v1'
export const TEST_DATE = '2026-11-26'

type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function success<T>(data: T): ApiResponse<T> {
  return { code: 200, message: 'success', data }
}

function paged<T>(rows: T[], requestedPage = 1, pageSize = 10): ApiResponse<PaginatedData<T>> {
  const total = rows.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(requestedPage, totalPages)
  const offset = (page - 1) * pageSize
  return success({ list: rows.slice(offset, offset + pageSize), total, page, pageSize, totalPages })
}

function nextId(rows: { id: number }[]) {
  return rows.reduce((highest, row) => Math.max(row.id, highest), 0) + 1
}

function writeRow<T extends { id: number }>(rows: T[], row: T) {
  const index = rows.findIndex(item => item.id === row.id)
  if (index === -1) rows.push(row)
  else rows[index] = row
}

function inRange(value: string, start?: string, end?: string) {
  return (!start || value >= start) && (!end || value <= end)
}

function groupAdmin(actor: UserInfo) {
  return actor.role === 'admin' && actor.company?.type === 'group'
}

function requireAdmin(actor: UserInfo) {
  if (actor.role !== 'admin') throw new Error('权限不足，此操作仅限管理员。')
}

function requireAssigned(actor: UserInfo) {
  if (actor.role === null) throw new Error('角色待分配，请联系所属单位管理员。')
}

function personName(state: MockData, userId: number) {
  return state.users.data.list.find(user => user.id === userId)?.nickname || `用户 #${userId}`
}

function visibleSchedules(state: MockData, actor: UserInfo) {
  requireAssigned(actor)
  const { list } = state.schedules.data
  if (actor.role !== 'minister') return list
  const leaderIds = new Set(state.leaders.data.list
    .filter(leader => actor.companyId !== undefined && leader.companyId === actor.companyId)
    .map(leader => leader.userId))
  return list.filter(row => leaderIds.has(row.leaderId))
}

function scheduleEditor(state: MockData, actor: UserInfo, leaderId: number) {
  if (groupAdmin(actor)) return true
  if (actor.role === 'leader') return actor.id === leaderId
  const leader = state.leaders.data.list.find(row => row.userId === leaderId)
  return actor.role === 'admin' && actor.companyId !== undefined && leader?.companyId === actor.companyId
}

function filterSchedules(state: MockData, actor: UserInfo, filters: ScheduleFilters = {}) {
  return visibleSchedules(state, actor).filter(row =>
    (filters.leaderId === undefined || row.leaderId === filters.leaderId) &&
    (filters.companyId === undefined || row.companyId === filters.companyId) &&
    (filters.categoryId === undefined || row.categoryId === filters.categoryId) &&
    (!filters.status || row.status === filters.status) &&
    inRange(businessDate(row.startTime), filters.startDate, filters.endDate))
    .sort((left, right) => Date.parse(right.startTime) - Date.parse(left.startTime) || right.id - left.id)
}

function visibleUsers(state: MockData, actor: UserInfo, filters: PeopleFilters = {}) {
  requireAdmin(actor)
  return state.users.data.list.filter(user => {
    const sameUnit = actor.companyId !== undefined && user.companyId === actor.companyId
    const visible = filters.role === null ? sameUnit : groupAdmin(actor) || sameUnit
    return visible && (filters.role === undefined || user.role === filters.role)
  })
}

function findCompany(state: MockData, companyId?: number) {
  return state.companies.data.list.find(item => item.id === companyId)
}

function validateSchedule(form: ScheduleFormData) {
  const title = form.title.trim()
  const location = form.location.trim()
  const content = form.content.trim()
  if (title.length < 2 || title.length > 256) throw new Error('事由须为 2 至 256 个字符。')
  if (location.length < 2 || location.length > 256) throw new Error('地点须为 2 至 256 个字符。')
  if (!content || content.length > 100) throw new Error('行程内容须为 1 至 100 个字符。')
  const start = Date.parse(form.startTime)
  const end = Date.parse(form.endTime)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('结束时间必须晚于有效的开始时间。')
  }
  return { title, location, content, remark: form.remark?.trim() || undefined }
}

function logRows(state: MockData, actor: UserInfo, kind: 'operation', filters?: LogFilters): OperationLog[]
function logRows(state: MockData, actor: UserInfo, kind: 'change', filters?: LogFilters): ChangeLog[]
function logRows(state: MockData, actor: UserInfo, kind: 'operation' | 'change', filters: LogFilters = {}) {
  function matches(row: OperationLog | ChangeLog, action: string) {
    return (filters.operatorId === undefined || row.operatorId === filters.operatorId) &&
      (!filters.action || action === filters.action) &&
      inRange(businessDate(row.createdAt), filters.startDate, filters.endDate)
  }
  if (kind === 'operation') {
    requireAdmin(actor)
    return state.operationLogs.data.list.filter(row => matches(row, row.action)).sort(newestFirst)
  }
  const ids = new Set(visibleSchedules(state, actor).map(row => row.id))
  return state.changeLogs.data.list.filter(row => ids.has(row.scheduleId) && matches(row, row.operation)).sort(newestFirst)
}

function newestFirst(left: { id: number; createdAt: string }, right: { id: number; createdAt: string }) {
  return Date.parse(right.createdAt) - Date.parse(left.createdAt) || right.id - left.id
}

export function createMockApi(storage: StorageAccess, userId = 1, today = TEST_DATE) {
  if (!isBusinessDate(today)) throw new Error('模拟业务日期格式无效，请使用 YYYY-MM-DD。')

  function readState() {
    const value = storage.getItem(STORAGE_KEY)
    return (value ? JSON.parse(value) : structuredClone(seed)) as MockData
  }

  function read() {
    const state = readState()
    const actor = state.users.data.list.find(row => row.id === userId)
    if (!actor) throw new Error('样本角色不存在。')
    return { state, actor }
  }

  function mutate<T>(update: (state: MockData, actor: UserInfo) => T): ApiResponse<T> {
    const { state, actor } = read()
    const response = update(state, actor)
    for (const resource of Object.values(state)) {
      if (Array.isArray(resource.data)) continue
      resource.data.total = resource.data.list.length
      resource.data.totalPages = Math.max(1, Math.ceil(resource.data.total / resource.data.pageSize))
    }
    storage.setItem(STORAGE_KEY, JSON.stringify(state))
    return success(response)
  }

  function timestamp() {
    const nowInBeijing = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString()
    return today + nowInBeijing.slice(10, -1) + '+08:00'
  }

  function addOperation(state: MockData, actor: UserInfo, module: string, action: string, detail: string, targetCompanyId?: number) {
    const { list } = state.operationLogs.data
    list.push({
      id: nextId(list), operatorId: actor.id, operatorCompanyId: actor.companyId,
      targetCompanyId, module, action, detail, createdAt: timestamp(),
    })
  }

  read()

  return {
    get actor() { return read().actor },
    get isGroupAdmin() { return groupAdmin(read().actor) },
    reset() { storage.removeItem(STORAGE_KEY) },

    dashboard() {
      const { state, actor } = read()
      const rows = filterSchedules(state, actor, { status: 'published' })
      const monday = shiftDate(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
      const sunday = shiftDate(monday, 6)
      // The sample contract identifies trips by the shared “出差” category.
      const tripCategory = seed.categories.data.find(category => category.name === '出差')?.id
      const trend = Array.from({ length: 7 }, (_, index) => {
        const date = shiftDate(today, index - 6)
        return { date, count: rows.filter(row => businessDate(row.startTime) === date).length }
      })
      return {
        todaySchedules: trend[6].count,
        weeklyTrips: rows.filter(row => row.categoryId === tripCategory && inRange(businessDate(row.startTime), monday, sunday)).length,
        boundUsers: new Set(visibleUsers(state, actor).filter(user => user.role !== null).map(user => user.id)).size,
        trend,
        todayRows: rows.filter(row => businessDate(row.startTime) === today),
      }
    },

    users(filters?: PeopleFilters, page?: number, pageSize?: number) {
      const { state, actor } = read()
      return paged(visibleUsers(state, actor, filters), page, pageSize)
    },

    saveUserRole(id: number, role: UserRole | null, companyId: number) {
      return mutate((state, actor) => {
        requireAdmin(actor)
        const user = state.users.data.list.find(item => item.id === id)
        if (!user) throw new Error('用户不存在。')
        if (user.role === null && (user.companyId === undefined || user.companyId !== actor.companyId)) {
          throw new Error('只能处理本单位的样本待分配用户。')
        }
        if (user.role === null && companyId !== actor.companyId) throw new Error('不能将样本待分配用户调整到其他单位。')
        if (![null, 'admin', 'leader', 'minister'].includes(role)) throw new Error('无效的角色。')
        if (id === actor.id && role !== 'admin') throw new Error('不能降级自己的管理员角色。')
        const admins = state.users.data.list.filter(item => item.role === 'admin')
        if (user.role === 'admin' && role !== 'admin' && admins.length <= 1) throw new Error('系统至少需要保留一个管理员。')
        const company = findCompany(state, companyId)
        if (!company) throw new Error('单位不存在。')
        const updated = { ...user, role, companyId, company }
        writeRow(state.users.data.list, updated)
        if (role === 'leader' && !state.leaders.data.list.some(leader => leader.userId === id)) {
          const { list } = state.leaders.data
          list.push({ id: nextId(list), userId: id, companyId, name: user.nickname, isPublic: false, isActive: true, createdAt: timestamp() })
        }
        addOperation(state, actor, 'user', 'update', `调整 ${user.nickname} 的角色与单位`, companyId)
        return updated
      })
    },

    companies(page = 1, pageSize?: number) {
      const { state, actor } = read()
      requireAssigned(actor)
      const all = actor.role === 'leader' || groupAdmin(actor)
      const rows = state.companies.data.list.filter(company => all || company.id === actor.companyId)
      return paged(rows, page, pageSize ?? Math.max(rows.length, 10))
    },

    saveCompany(id: number | undefined, rawName: string) {
      return mutate((state, actor) => {
        if (!groupAdmin(actor)) throw new Error('仅集团管理员可以新增或编辑单位。')
        const name = rawName.trim()
        if (!name || name.length > 128) throw new Error('单位名称须为 1 至 128 个字符。')
        const { list } = state.companies.data
        const previous = findCompany(state, id)
        if (id !== undefined && !previous) throw new Error('单位不存在。')
        const newId = nextId(list)
        const company: CompanyInfo = previous ? { ...previous, name } : { id: newId, name, code: `SUB-MOCK-${newId}`, type: 'subsidiary' }
        writeRow(list, company)
        for (const user of state.users.data.list) {
          if (user.companyId === company.id) user.company = company
        }
        for (const schedule of state.schedules.data.list) {
          if (schedule.companyId === company.id) schedule.companyName = company.name
        }
        addOperation(state, actor, 'company', previous ? 'update' : 'create', name, company.id)
        return company
      })
    },

    leaders(page = 1, pageSize?: number) {
      const { state, actor } = read()
      requireAssigned(actor)
      const leaderUsers = new Set(state.users.data.list.filter(user => user.role === 'leader').map(user => user.id))
      const rows = state.leaders.data.list.filter(leader =>
        leaderUsers.has(leader.userId) && (actor.role !== 'minister' || leader.companyId === actor.companyId))
      return paged(rows, page, pageSize ?? Math.max(rows.length, 10))
    },

    schedules(filters?: ScheduleFilters, page?: number, pageSize?: number) {
      const { state, actor } = read()
      return paged(filterSchedules(state, actor, filters), page, pageSize)
    },

    exportSchedules(filters?: ScheduleFilters, selectedIds?: number[]) {
      const { state, actor } = read()
      const rows = filterSchedules(state, actor, filters)
      return selectedIds === undefined ? rows : rows.filter(row => selectedIds.includes(row.id))
    },

    schedule(id: number) {
      const { state, actor } = read()
      const row = visibleSchedules(state, actor).find(item => item.id === id)
      if (!row) throw new Error('行程不存在或无权查看。')
      return success(row)
    },

    canEditSchedule(leaderId: number) {
      const { state, actor } = read()
      return scheduleEditor(state, actor, leaderId)
    },

    scheduleConflicts(id: number | undefined, form: ScheduleFormData) {
      const { state, actor } = read()
      const start = Date.parse(form.startTime)
      const end = Date.parse(form.endTime)
      return visibleSchedules(state, actor).filter(row => row.id !== id && row.leaderId === form.leaderId &&
        Date.parse(row.startTime) < end && Date.parse(row.endTime) > start)
    },

    saveSchedule(id: number | undefined, form: ScheduleFormData) {
      return mutate((state, actor) => {
        const { list } = state.schedules.data
        const previous = list.find(row => row.id === id)
        if (id !== undefined && !previous) throw new Error('行程不存在。')
        if (previous && !scheduleEditor(state, actor, previous.leaderId)) throw new Error('无权限编辑该行程。')
        if (!scheduleEditor(state, actor, form.leaderId)) throw new Error('无权限为该领导发布行程。')
        const leader = state.leaders.data.list.find(row => row.userId === form.leaderId)
        if (!leader) throw new Error('指定的领导不存在。')
        const retainingLeader = previous?.leaderId === form.leaderId
        if (!retainingLeader && (!leader.isActive || !state.users.data.list.some(user =>
          user.id === form.leaderId && user.role === 'leader'))) {
          throw new Error('新增或改派行程须选择在任且启用的领导。')
        }
        const owner = retainingLeader ? previous : {
          leaderName: leader.name, companyId: leader.companyId, companyName: findCompany(state, leader.companyId)?.name,
        }
        const category = state.categories.data.find(row => row.id === form.categoryId)
        if (form.categoryId !== undefined && (!category || (!category.isActive && previous?.categoryId !== category.id))) {
          throw new Error('请从启用的分类中选择。')
        }
        const schedule: Schedule = {
          ...form, ...validateSchedule(form),
          id: previous?.id ?? nextId(list),
          leaderName: owner.leaderName, companyId: owner.companyId, companyName: owner.companyName,
          status: 'published', createdBy: previous?.createdBy ?? actor.id, creatorName: previous?.creatorName ?? actor.nickname,
          createdAt: previous?.createdAt ?? timestamp(), updatedAt: previous ? timestamp() : undefined,
        }
        writeRow(list, schedule)
        const { list: changes } = state.changeLogs.data
        const operation = previous ? 'update' : 'create'
        changes.push({
          id: nextId(changes), scheduleId: schedule.id, operatorId: actor.id, operatorName: actor.nickname, operation,
          changes: previous ? { old: { ...previous }, new: { ...schedule } } : undefined,
          createdAt: timestamp(),
        })
        addOperation(state, actor, 'schedule', operation, schedule.title, schedule.companyId)
        return schedule
      })
    },

    categories() {
      const { state, actor } = read()
      requireAssigned(actor)
      return success(state.categories.data.sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id))
    },

    saveCategory(id: number | undefined, form: CategoryFormData) {
      return mutate((state, actor) => {
        requireAdmin(actor)
        const rows = state.categories.data
        const current = rows.find(row => row.id === id)
        if (id !== undefined && !current) throw new Error('分类不存在。')
        const name = form.name.trim()
        if (!name || name.length > 128) throw new Error('分类名称须为 1 至 128 个字符。')
        if (!/^#[0-9a-f]{6}$/i.test(form.color)) throw new Error('色标须使用 #RRGGBB 格式。')
        if (!Number.isSafeInteger(form.sortOrder)) throw new Error('排序须为整数。')
        if (typeof form.isActive !== 'boolean') throw new Error('请选择启用状态。')
        const category: ScheduleCategory = {
          id: current?.id ?? nextId(rows), name, color: form.color, sortOrder: form.sortOrder,
          isActive: form.isActive, createdAt: current?.createdAt ?? timestamp(),
        }
        writeRow(rows, category)
        addOperation(state, actor, 'category', current ? 'update' : 'create', name)
        return category
      })
    },

    categoryUsage() {
      const { state, actor } = read()
      requireAdmin(actor)
      if (state.schedules.data.total !== state.schedules.data.list.length) return null
      const counts = new Map<number, number>()
      for (const row of visibleSchedules(state, actor)) {
        if (row.categoryId !== undefined) counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1)
      }
      return counts
    },

    operationLogs(filters?: LogFilters, page?: number, pageSize?: number) {
      const { state, actor } = read()
      return paged(logRows(state, actor, 'operation', filters), page, pageSize)
    },

    changeLogs(filters?: LogFilters, page?: number, pageSize?: number) {
      const { state, actor } = read()
      return paged(logRows(state, actor, 'change', filters), page, pageSize)
    },

    exportLogs(kind: 'operation' | 'change', filters?: LogFilters) {
      const { state, actor } = read()
      return kind === 'operation' ? logRows(state, actor, 'operation', filters) : logRows(state, actor, 'change', filters)
    },

    operatorOptions() {
      const { state, actor } = read()
      const operations = logRows(state, actor, 'operation')
      const changes = logRows(state, actor, 'change')
      const ids = new Set([...operations, ...changes].map(row => row.operatorId))
      return Array.from(ids, id => ({ id, name: personName(state, id) }))
    },

    deliveries(filters: DeliveryFilters = {}) {
      const { state, actor } = read()
      requireAdmin(actor)
      const rows = state.dailyDeliveries.data.filter(row =>
        (!filters.businessDate || row.businessDate === filters.businessDate) &&
        (filters.userId === undefined || row.userId === filters.userId))
      return success(rows.sort((left, right) => right.businessDate.localeCompare(left.businessDate) || right.id - left.id))
    },

    recipientOptions() {
      const { state, actor } = read()
      requireAdmin(actor)
      const ids = new Set([
        ...state.users.data.list.filter(user => user.role !== null).map(user => user.id),
        ...state.dailyDeliveries.data.map(row => row.userId),
      ])
      return Array.from(ids, id => ({ id, name: personName(state, id) }))
    },

    sendDaily(date: string) {
      return mutate((state, actor) => {
        requireAdmin(actor)
        if (!isBusinessDate(date)) throw new Error('请选择有效的业务日期。')
        const rows = state.dailyDeliveries.data
        const recipients = state.users.data.list.filter(user => user.role !== null)
        const results: DailySendResult = {
          businessDate: date, recipientCount: recipients.length, scheduleCount: 0,
          sentCount: 0, skippedCount: 0, failedCount: 0, mock: true,
        }
        const scheduleCounts = new Map<number, number>()
        for (const row of state.schedules.data.list) {
          if (row.companyId !== undefined && row.status === 'published' && businessDate(row.startTime) === date) {
            scheduleCounts.set(row.companyId, (scheduleCounts.get(row.companyId) ?? 0) + 1)
          }
        }
        for (const user of recipients) {
          const count = user.companyId === undefined ? 0 : (scheduleCounts.get(user.companyId) ?? 0)
          const prior = rows.find(row => row.userId === user.id && row.businessDate === date)
          results.scheduleCount += count
          if (!count || (prior && (['pending', 'sent'].includes(prior.status) || prior.attemptCount >= 3))) {
            results.skippedCount++
            continue
          }
          const sample = seed.dailyDeliveries.data.find(row => row.userId === user.id)
          const fails = sample?.status === 'failed'
          const time = timestamp()
          const delivery: DailyDelivery = {
            id: prior?.id ?? nextId(rows), userId: user.id, businessDate: date,
            status: fails ? 'failed' : 'sent', templateId: prior?.templateId ?? sample?.templateId ?? 'sample-daily',
            recipientOpenid: prior?.recipientOpenid ?? sample?.recipientOpenid ?? `sample-recipient-${user.id}`,
            scheduleCount: count, attemptCount: (prior?.attemptCount ?? 0) + 1, createdAt: prior?.createdAt ?? time,
            updatedAt: prior ? time : undefined, sentAt: fails ? undefined : time,
            errorCode: fails ? sample.errorCode : undefined, errorMessage: fails ? sample.errorMessage : undefined,
          }
          writeRow(rows, delivery)
          if (fails) results.failedCount++
          else results.sentCount++
        }
        return results
      })
    },
  }
}

export type MockApi = ReturnType<typeof createMockApi>
