import seed from './seed.json' with { type: 'json' }
import type { ApiResponse, MockState, PageQuery } from './types.ts'

export const storageKey = 'schedule-eval.phase5-b.v1'
type MockStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const initial: MockState = {
  ...seed,
  users: seed.users as MockState['users'],
  schedules: seed.schedules as MockState['schedules'],
  changeLogs: seed.changeLogs as MockState['changeLogs'],
  dailyDeliveries: seed.dailyDeliveries as MockState['dailyDeliveries'],
}

export const sampleActors = initial.users.data.list.map(({ id, nickname }) => ({ id, nickname }))

export function success<T>(data: T): ApiResponse<T> {
  return { code: 200, message: 'success', data }
}

export function paginate<T>(rows: T[], query: PageQuery = {}) {
  const pageSize = query.pageSize ?? 10
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = Math.max(1, Math.min(query.page ?? 1, totalPages))
  return { list: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize, totalPages }
}

export function nextId(rows: { id: number }[]) {
  return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1
}

export function createStore(storage: MockStorage) {
  function read(): MockState {
    const saved = storage.getItem(storageKey)
    return saved ? JSON.parse(saved) as MockState : structuredClone(initial)
  }

  return {
    read,
    transact<T>(operation: (draft: MockState) => T): T {
      const draft = read()
      const result = operation(draft)
      for (const response of [draft.users, draft.companies, draft.leaders, draft.schedules, draft.operationLogs, draft.changeLogs]) {
        response.data.total = response.data.list.length
        response.data.totalPages = Math.max(1, Math.ceil(response.data.total / response.data.pageSize))
      }
      storage.setItem(storageKey, JSON.stringify(draft))
      return result
    },
    reset: () => storage.removeItem(storageKey),
  }
}

export type MockStore = ReturnType<typeof createStore>
