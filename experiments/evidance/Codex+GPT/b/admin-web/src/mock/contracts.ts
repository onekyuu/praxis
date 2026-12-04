import { z } from "zod";
import { isBusinessDate } from "../shared/lib/business-time.ts";

export const assignedRole = z.enum(["admin", "leader", "minister"]);
const id = z.number().int().positive();
const timestamp = z.iso.datetime({ offset: true });
const company = z.object({
  id,
  name: z.string(),
  code: z.string(),
  type: z.enum(["group", "subsidiary"]),
});
const user = z.object({
  id,
  openid: z.string(),
  unionid: z.string().nullish(),
  nickname: z.string(),
  avatarUrl: z.string().nullish(),
  role: assignedRole.nullable(),
  companyId: id.nullish(),
  company: company.nullish(),
  createdAt: timestamp,
});
const leader = z.object({
  id,
  userId: id,
  name: z.string(),
  title: z.string().nullish(),
  department: z.string().nullish(),
  phone: z.string().nullish(),
  remark: z.string().nullish(),
  companyId: id.nullish(),
  isPublic: z.boolean(),
  isActive: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp.nullish(),
});

export const categoryFields = z.object({
  name: z.string().trim().min(1).max(128),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
});
const category = categoryFields.extend({ id, createdAt: timestamp });

export const scheduleFields = z.object({
  leaderId: id,
  categoryId: id.nullish(),
  title: z.string().trim().min(2).max(256),
  startTime: timestamp,
  endTime: timestamp,
  location: z.string().trim().min(2).max(256),
  content: z.string().trim().min(1).max(100),
  remark: z.string().nullish(),
});
const schedule = scheduleFields.extend({
  id,
  leaderName: z.string().nullish(),
  companyId: id.nullish(),
  companyName: z.string().nullish(),
  createdBy: id,
  creatorName: z.string().nullish(),
  status: z.literal("published"),
  createdAt: timestamp,
  updatedAt: timestamp.nullish(),
});
const operationLog = z.object({
  id: z.number().int(),
  operatorId: id,
  operatorCompanyId: id.nullish(),
  targetCompanyId: id.nullish(),
  module: z.string(),
  action: z.string(),
  detail: z.string().nullish(),
  ipAddress: z.string().nullish(),
  createdAt: timestamp,
});
const changeLog = z.object({
  id,
  scheduleId: id,
  operatorId: id,
  operation: z.enum(["create", "update", "delete", "publish"]),
  changes: z.record(z.string(), z.unknown()).nullish(),
  createdAt: timestamp,
});
const dailyDelivery = z.object({
  id,
  userId: id,
  businessDate: z.string().refine(isBusinessDate),
  status: z.enum(["pending", "sent", "failed"]),
  templateId: z.string(),
  recipientOpenid: z.string(),
  scheduleCount: z.number().int().nonnegative(),
  attemptCount: z.number().int().nonnegative(),
  requestPayload: z.record(z.string(), z.unknown()).nullish(),
  wechatMsgid: z.string().nullish(),
  errorCode: z.string().nullish(),
  errorMessage: z.string().nullish(),
  sentAt: timestamp.nullish(),
  createdAt: timestamp,
  updatedAt: timestamp.nullish(),
});

function envelope<T extends z.ZodType>(data: T) {
  return z.object({ code: z.literal(200), message: z.string(), data });
}

function paginated<T extends z.ZodType>(row: T) {
  return envelope(
    z.object({
      list: z.array(row),
      total: z.number().int().nonnegative(),
      page: id,
      pageSize: id,
      totalPages: id,
    }),
  );
}

export const mockSeed = z.object({
  users: paginated(user),
  companies: paginated(company),
  leaders: paginated(leader),
  schedules: paginated(schedule),
  categories: envelope(z.array(category)),
  operationLogs: paginated(operationLog),
  changeLogs: paginated(changeLog),
  dailyDeliveries: envelope(z.array(dailyDelivery)),
});

export const mockState = z.object({
  users: z.array(user),
  companies: z.array(company),
  leaders: z.array(leader),
  schedules: z.array(schedule),
  categories: z.array(category),
  operationLogs: z.array(operationLog),
  changeLogs: z.array(changeLog),
  dailyDeliveries: z.array(dailyDelivery),
});

export type MockState = z.infer<typeof mockState>;
export type Company = z.infer<typeof company>;
export type User = z.infer<typeof user>;
export type Role = z.infer<typeof assignedRole>;
export type Leader = z.infer<typeof leader>;
export type Schedule = z.infer<typeof schedule>;
export type ScheduleFields = z.infer<typeof scheduleFields>;
export type Category = z.infer<typeof category>;
export type CategoryFields = z.infer<typeof categoryFields>;
export type OperationLog = z.infer<typeof operationLog>;
export type ChangeLog = z.infer<typeof changeLog>;
export type DailyDelivery = z.infer<typeof dailyDelivery>;

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface Page<T> {
  list: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
}
