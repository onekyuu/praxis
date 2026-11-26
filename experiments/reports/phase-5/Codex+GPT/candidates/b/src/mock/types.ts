export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

export interface PaginatedData<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface PageQuery {
  page?: number
  pageSize?: number
}

export interface Company {
  id: number
  name: string
  code: string
  type: string
}

export type Role = 'admin' | 'leader' | 'minister'

export interface User {
  id: number
  openid: string
  unionid?: string
  nickname: string
  avatarUrl?: string | null
  role: Role | null
  companyId?: number
  company?: Company
  createdAt: string
}

export interface LeaderProfile {
  id: number
  userId: number
  name: string
  companyId?: number
  isActive: boolean
  isPublic: boolean
  createdAt: string
}

export interface ScheduleInput {
  leaderId: number
  categoryId?: number
  title: string
  startTime: string
  endTime: string
  location: string
  content: string
  remark?: string
}

export interface Schedule extends ScheduleInput {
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

export interface DateFilter {
  startDate?: string
  endDate?: string
}

export interface ScheduleFilter extends DateFilter {
  leaderId?: number
  companyId?: number
  categoryId?: number
  status?: string
}

export interface CategoryInput {
  name: string
  color: string
  sortOrder: number
  isActive: boolean
}

export interface Category extends CategoryInput {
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
  ipAddress?: string
  createdAt: string
}

export interface ChangeLog {
  id: number
  scheduleId: number
  operatorId: number
  operation: 'create' | 'update' | 'delete' | 'publish'
  changes?: Record<string, unknown>
  createdAt: string
}

export interface LogFilter extends DateFilter {
  operatorId?: number
  action?: string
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
  updatedAt?: string
  sentAt?: string
  wechatMsgid?: string
  errorCode?: string
  errorMessage?: string
}

export interface DailyResult {
  businessDate: string
  recipientCount: number
  scheduleCount: number
  sentCount: number
  skippedCount: number
  failedCount: number
  mock: true
}

export interface MockState {
  users: ApiResponse<PaginatedData<User>>
  companies: ApiResponse<PaginatedData<Company>>
  leaders: ApiResponse<PaginatedData<LeaderProfile>>
  schedules: ApiResponse<PaginatedData<Schedule>>
  categories: ApiResponse<Category[]>
  operationLogs: ApiResponse<PaginatedData<OperationLog>>
  changeLogs: ApiResponse<PaginatedData<ChangeLog>>
  dailyDeliveries: ApiResponse<DailyDelivery[]>
}
