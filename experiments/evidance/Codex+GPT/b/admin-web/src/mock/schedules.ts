import { inDateRange } from "../shared/lib/business-time.ts";
import { scheduleFields } from "./contracts.ts";
import type {
  Leader,
  PageQuery,
  Schedule,
  ScheduleFields,
} from "./contracts.ts";
import {
  isGroupAdmin,
  MockError,
  nextId,
  paginate,
  recordOperation,
  reply,
  requireRecord,
} from "./session.ts";
import type { MockContext, MockSession } from "./session.ts";

type ScheduleFilters = {
  leaderId?: number;
  companyId?: number;
  categoryId?: number;
  startDate?: string;
  endDate?: string;
  status?: string;
};

export function visibleLeaders({ actor, state }: MockContext): Leader[] {
  if (actor.role === "admin" || actor.role === "leader") return state.leaders;
  if (actor.role === "minister" && actor.companyId) {
    return state.leaders.filter(
      ({ companyId }) => companyId === actor.companyId,
    );
  }
  return [];
}

export function visibleSchedules(context: MockContext): Schedule[] {
  const { actor, state } = context;
  if (actor.role === "admin" || actor.role === "leader") return state.schedules;
  const visibleIds = new Set(
    visibleLeaders(context).map(({ userId }) => userId),
  );
  return state.schedules.filter(({ leaderId }) => visibleIds.has(leaderId));
}

export function scheduleApi(session: MockSession) {
  return {
    list(filters: ScheduleFilters & PageQuery = {}) {
      return session.read((context) =>
        paginate(filteredSchedules(context, filters), filters),
      );
    },
    get(id: number) {
      return session.read((context) =>
        reply(
          requireRecord(
            visibleSchedules(context).find((row) => row.id === id),
            "行程",
          ),
        ),
      );
    },
    exportRows(filters: ScheduleFilters = {}) {
      return session.read((context) => {
        const rows = filteredSchedules(context, filters);
        return reply(
          context.actor.role === "minister"
            ? rows.filter(
                ({ companyId }) => companyId === context.actor.companyId,
              )
            : rows,
        );
      });
    },
    leaders(query: PageQuery = {}) {
      return session.read((context) =>
        paginate(visibleLeaders(context), query),
      );
    },
    filterOptions() {
      return session.read((context) => {
        const schedules = visibleSchedules(context);
        const leaders = visibleLeaders(context);
        const companyIds = new Set([
          ...schedules.map(({ companyId }) => companyId),
          ...leaders.map(({ companyId }) => companyId),
        ]);
        return reply({
          leaders,
          companies: context.state.companies.filter(({ id }) =>
            companyIds.has(id),
          ),
          editableLeaders: leaders.filter(
            (leader) => leader.isActive && canManage(context, leader.userId),
          ),
        });
      });
    },
    canEdit(schedule: Schedule) {
      return session.read((context) => canManage(context, schedule.leaderId));
    },
    conflicts(
      fields: Pick<ScheduleFields, "leaderId" | "startTime" | "endTime">,
      id?: number,
    ) {
      return session.read((context) => {
        if (!canManage(context, fields.leaderId))
          throw new MockError(403, "无权检查该领导的行程");
        const conflicts = context.state.schedules.filter(
          (row) =>
            row.id !== id &&
            row.leaderId === fields.leaderId &&
            Date.parse(row.startTime) < Date.parse(fields.endTime) &&
            Date.parse(row.endTime) > Date.parse(fields.startTime),
        );
        return reply({ conflicts, hasConflict: conflicts.length > 0 });
      });
    },
    create(fields: ScheduleFields) {
      return session.write((context) =>
        saveSchedule(context, session.now, fields),
      );
    },
    update(id: number, fields: Partial<ScheduleFields>) {
      return session.write((context) => {
        const original = requireRecord(
          context.state.schedules.find((row) => row.id === id),
          "行程",
        );
        return saveSchedule(
          context,
          session.now,
          { ...original, ...fields },
          original,
        );
      });
    },
  };
}

function filteredSchedules(
  context: MockContext,
  filters: ScheduleFilters,
): Schedule[] {
  return visibleSchedules(context)
    .filter(
      (row) =>
        (!filters.leaderId || row.leaderId === filters.leaderId) &&
        (!filters.companyId || row.companyId === filters.companyId) &&
        (!filters.categoryId || row.categoryId === filters.categoryId) &&
        (!filters.status || row.status === filters.status) &&
        inDateRange(row.startTime, filters.startDate, filters.endDate),
    )
    .sort(
      (a, b) =>
        Date.parse(b.startTime) - Date.parse(a.startTime) || b.id - a.id,
    );
}

function canManage(context: MockContext, leaderId: number): boolean {
  const { actor, state } = context;
  if (actor.role === "leader") return actor.id === leaderId;
  if (actor.role !== "admin") return false;
  if (isGroupAdmin(context)) return true;
  return Boolean(
    actor.companyId &&
    state.leaders.some(
      (leader) =>
        leader.userId === leaderId && leader.companyId === actor.companyId,
    ),
  );
}

function saveSchedule(
  context: MockContext,
  now: string,
  fields: ScheduleFields,
  original?: Schedule,
): Schedule {
  const { actor, state } = context;
  if (
    (original && !canManage(context, original.leaderId)) ||
    !canManage(context, fields.leaderId)
  ) {
    throw new MockError(403, "无权维护该领导的行程");
  }
  const parsed = scheduleFields.safeParse(fields);
  if (!parsed.success) throw new MockError(400, "请填写有效的行程信息");
  const input = parsed.data;
  if (Date.parse(input.startTime) >= Date.parse(input.endTime)) {
    throw new MockError(400, "结束时间必须晚于开始时间");
  }

  const leaderChanged = !original || input.leaderId !== original.leaderId;
  const leader = state.leaders.find(({ userId }) => userId === input.leaderId);
  if (leaderChanged && !leader?.isActive)
    throw new MockError(400, "请选择在用领导档案");
  if (
    input.categoryId != null &&
    input.categoryId !== original?.categoryId &&
    !state.categories.some(
      ({ id, isActive }) => id === input.categoryId && isActive,
    )
  ) {
    throw new MockError(400, "请选择启用的分类");
  }

  const companyId = leaderChanged ? leader?.companyId : original.companyId;
  const schedule: Schedule = {
    ...input,
    id: original?.id ?? nextId(state.schedules),
    leaderName: leader?.name ?? original?.leaderName,
    companyId,
    companyName: state.companies.find(({ id }) => id === companyId)?.name,
    status: "published",
    createdAt: original?.createdAt ?? now,
    ...(original && { updatedAt: now }),
    createdBy: original?.createdBy ?? actor.id,
    creatorName: original?.creatorName ?? actor.nickname,
  };
  const operation = original ? "update" : "create";
  if (original) {
    state.schedules = state.schedules.map((row) =>
      row.id === original.id ? schedule : row,
    );
  } else {
    state.schedules.push(schedule);
  }
  state.changeLogs.push({
    id: nextId(state.changeLogs),
    scheduleId: schedule.id,
    operatorId: actor.id,
    operation,
    changes: { old: original ?? {}, new: schedule },
    createdAt: now,
  });
  recordOperation(context, {
    module: "schedule",
    action: operation,
    targetCompanyId: companyId,
    detail: `行程#${schedule.id}：${schedule.title}`,
    createdAt: now,
  });
  return schedule;
}
