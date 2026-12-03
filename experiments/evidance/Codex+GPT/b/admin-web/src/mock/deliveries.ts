import { businessDay, isBusinessDate } from "../shared/lib/business-time.ts";
import type { DailyDelivery, User } from "./contracts.ts";
import {
  MockError,
  nextId,
  recordOperation,
  reply,
  requireAdmin,
} from "./session.ts";
import type { MockContext, MockSession } from "./session.ts";
import { MOCK_FAILED_RECIPIENTS } from "./store.ts";

const MAX_SEND_ATTEMPTS = 3;

interface DailySendResult {
  businessDate: string;
  recipientCount: number;
  scheduleCount: number;
  sentCount: number;
  skippedCount: number;
  failedCount: number;
  mock: true;
}

export function deliveriesApi(session: MockSession) {
  return {
    list({
      businessDate,
      userId,
    }: { businessDate?: string; userId?: number } = {}) {
      return session.read(({ actor, state }) => {
        requireAdmin(actor);
        return reply(
          state.dailyDeliveries
            .filter(
              (row) =>
                (!businessDate || row.businessDate === businessDate) &&
                (!userId || row.userId === userId),
            )
            .sort(
              (a, b) =>
                b.businessDate.localeCompare(a.businessDate) || b.id - a.id,
            )
            .slice(0, 200),
        );
      });
    },
    recipients() {
      return session.read(({ actor, state }) => {
        requireAdmin(actor);
        const recipients = new Set(
          state.dailyDeliveries.map(({ userId }) => userId),
        );
        return reply(
          state.users
            .filter(({ id }) => recipients.has(id))
            .map(({ id, nickname }) => ({ id, nickname })),
        );
      });
    },
    send(businessDate: string) {
      return session.write((context) =>
        sendSummary(context, businessDate, session.now),
      );
    },
  };
}

function sendSummary(
  context: MockContext,
  date: string,
  now: string,
): DailySendResult {
  const { actor, state } = context;
  requireAdmin(actor);
  if (!isBusinessDate(date)) throw new MockError(400, "请选择有效的业务日期");
  const recipients = state.users.filter(({ role }) => role !== null);
  const scheduleCounts = new Map<number, number>();
  for (const schedule of state.schedules) {
    const companyId = schedule.companyId;
    if (companyId != null && businessDay(schedule.startTime) === date) {
      scheduleCounts.set(companyId, (scheduleCounts.get(companyId) ?? 0) + 1);
    }
  }
  const result: DailySendResult = {
    businessDate: date,
    recipientCount: recipients.length,
    scheduleCount: 0,
    sentCount: 0,
    skippedCount: 0,
    failedCount: 0,
    mock: true,
  };
  for (const user of recipients) {
    const count =
      user.companyId == null ? 0 : (scheduleCounts.get(user.companyId) ?? 0);
    result.scheduleCount += count;
    const existing = state.dailyDeliveries.find(
      (row) => row.userId === user.id && row.businessDate === date,
    );
    if (
      count === 0 ||
      existing?.status === "sent" ||
      existing?.status === "pending" ||
      (existing && existing.attemptCount >= MAX_SEND_ATTEMPTS)
    ) {
      result.skippedCount++;
      continue;
    }
    const delivery = simulateDelivery(
      user,
      date,
      now,
      count,
      existing?.id ?? nextId(state.dailyDeliveries),
      existing,
    );
    if (existing) Object.assign(existing, delivery);
    else state.dailyDeliveries.push(delivery);
    if (delivery.status === "sent") result.sentCount++;
    else result.failedCount++;
  }
  recordOperation(context, {
    module: "delivery",
    action: "send",
    detail: `${date} 每日总结：成功 ${result.sentCount}，失败 ${result.failedCount}，跳过 ${result.skippedCount}`,
    createdAt: now,
  });
  return result;
}

function simulateDelivery(
  user: User,
  date: string,
  now: string,
  scheduleCount: number,
  id: number,
  existing?: DailyDelivery,
): DailyDelivery {
  const failed = MOCK_FAILED_RECIPIENTS.has(user.id);
  return {
    id,
    userId: user.id,
    businessDate: date,
    status: failed ? "failed" : "sent",
    templateId: existing?.templateId ?? "mock-daily",
    recipientOpenid:
      existing?.recipientOpenid ?? `mock-official-openid-${user.id}`,
    scheduleCount,
    attemptCount: (existing?.attemptCount ?? 0) + 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    sentAt: failed ? null : now,
    errorCode: failed ? "MOCK_FAILURE" : null,
    errorMessage: failed ? "模拟发送失败" : null,
  };
}
