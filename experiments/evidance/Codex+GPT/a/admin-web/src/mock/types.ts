export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

export type Result<T> = ApiResponse<T | null>

export interface Page<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface Pagination {
  page?: number
  pageSize?: number
}

export type AssignedRole = 'admin' | 'leader' | 'minister'
export type Role = AssignedRole | 'privileged_staff' | null

export interface Company {
  id: number
  name: string
  code: string
  type: string
  isActive?: boolean
  createdAt?: string
}

export interface User {
  id: number
  openid: string
  nickname: string
  role: Role
  companyId?: number
  company?: Company
  createdAt: string
}

export interface Leader {
  id: number
  userId: number
  name: string
  companyId?: number
  isPublic: boolean
  isActive: boolean
  createdAt: string
}

export interface ScheduleForm {
  leaderId: number
  categoryId?: number
  title: string
  startTime: string
  endTime: string
  location: string
  content: string
  remark?: string
}

export interface Schedule extends ScheduleForm {
  id: number
  leaderName?: string
  companyId?: number
  companyName?: string
  status: 'published'
  createdBy: number
  creatorName?: string
  createdAt: string
  updatedAt?: string
}

export interface ScheduleQuery extends Pagination {
  companyId?: number
  leaderId?: number
  categoryId?: number
  status?: Schedule['status']
  startDate?: string
  endDate?: string
}

export interface CategoryForm {
  name: string
  color: string
  sortOrder: number
  isActive: boolean
}

export interface Category extends CategoryForm {
  id: number
  createdAt: string
}

export interface OperationLog {
  id: number
  operatorId: number
  operatorCompanyId?: number
  targetCompanyId?: number
  module: string
  action: string
  detail?: string
  createdAt: string
}

export interface ChangeLog {
  id: number
  scheduleId: number
  operatorId: number
  operatorName?: string
  operation: 'create' | 'update' | 'delete' | 'publish'
  changes?: Record<string, unknown>
  createdAt: string
}

export interface LogQuery extends Pagination {
  operatorId?: number
  action?: string
  startDate?: string
  endDate?: string
}

export interface DailyDelivery {
  id: number
  userId: number
  businessDate: string
  status: 'sent' | 'failed' | 'pending'
  templateId: string
  recipientOpenid: string
  scheduleCount: number
  attemptCount: number
  createdAt: string
  sentAt?: string
  updatedAt?: string
  errorCode?: string
  errorMessage?: string
}

export interface DailySendResult {
  businessDate: string
  recipientCount: number
  scheduleCount: number
  sentCount: number
  skippedCount: number
  failedCount: number
  mock: boolean
}

export interface Seed {
  users: ApiResponse<Page<User>>
  companies: ApiResponse<Page<Company>>
  leaders: ApiResponse<Page<Leader>>
  schedules: ApiResponse<Page<Schedule>>
  categories: ApiResponse<Category[]>
  operationLogs: ApiResponse<Page<OperationLog>>
  changeLogs: ApiResponse<Page<ChangeLog>>
  dailyDeliveries: ApiResponse<DailyDelivery[]>
}
