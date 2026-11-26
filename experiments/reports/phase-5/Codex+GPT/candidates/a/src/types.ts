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

export type UserRole = 'admin' | 'leader' | 'minister'

export interface CompanyInfo {
  id: number
  name: string
  code: string
  type: string
}

export interface UserInfo {
  id: number
  openid: string
  nickname: string
  role: UserRole | null
  companyId?: number
  company?: CompanyInfo
  createdAt: string
}

export interface LeaderProfile {
  id: number
  userId: number
  name: string
  companyId?: number
  isPublic: boolean
  isActive: boolean
  createdAt: string
}

export interface ScheduleFormData {
  leaderId: number
  categoryId?: number
  title: string
  startTime: string
  endTime: string
  location: string
  content: string
  remark?: string
}

export interface Schedule extends ScheduleFormData {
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

interface DateRange {
  startDate?: string
  endDate?: string
}

export interface ScheduleFilters extends DateRange {
  leaderId?: number
  companyId?: number
  categoryId?: number
  status?: string
}

export interface PeopleFilters {
  role?: UserRole | null
}

export interface CategoryFormData {
  name: string
  color: string
  sortOrder: number
  isActive: boolean
}

export interface ScheduleCategory extends CategoryFormData {
  id: number
  createdAt: string
}

export interface OperationLog {
  id: number
  operatorId: number
  operatorName?: string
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
  changes?: { old?: Record<string, unknown>; new?: Record<string, unknown> }
  createdAt: string
}

export interface LogFilters extends DateRange {
  operatorId?: number
  action?: string
}

export interface DailyDelivery {
  id: number
  userId: number
  businessDate: string
  status: string
  templateId: string
  recipientOpenid: string
  scheduleCount: number
  attemptCount: number
  createdAt: string
  sentAt?: string
  errorCode?: string
  errorMessage?: string
  updatedAt?: string
}

export interface DeliveryFilters {
  businessDate?: string
  userId?: number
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

export interface MockData {
  users: ApiResponse<PaginatedData<UserInfo>>
  companies: ApiResponse<PaginatedData<CompanyInfo>>
  leaders: ApiResponse<PaginatedData<LeaderProfile>>
  schedules: ApiResponse<PaginatedData<Schedule>>
  categories: ApiResponse<ScheduleCategory[]>
  operationLogs: ApiResponse<PaginatedData<OperationLog>>
  changeLogs: ApiResponse<PaginatedData<ChangeLog>>
  dailyDeliveries: ApiResponse<DailyDelivery[]>
}
