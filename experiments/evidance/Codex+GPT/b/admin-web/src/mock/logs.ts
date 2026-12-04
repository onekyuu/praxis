import { inDateRange } from "../shared/lib/business-time.ts";
import type { ChangeLog, OperationLog, PageQuery } from "./contracts.ts";
import { visibleSchedules } from "./schedules.ts";
import { paginate, reply, requireAdmin } from "./session.ts";
import type { MockContext, MockSession } from "./session.ts";

type LogFilters = {
  operatorId?: number;
  startDate?: string;
  endDate?: string;
  action?: string;
};

export function logsApi(session: MockSession) {
  return {
    operations(query: PageQuery & LogFilters = {}) {
      return session.read((context) =>
        paginate(operationRows(context, query), query),
      );
    },
    changes(query: PageQuery & LogFilters = {}) {
      return session.read((context) =>
        paginate(changeRows(context, query), query),
      );
    },
    exportOperations(filters: LogFilters) {
      return session.read((context) => reply(operationRows(context, filters)));
    },
    exportChanges(filters: LogFilters) {
      return session.read((context) => reply(changeRows(context, filters)));
    },
    operators() {
      return session.read((context) => {
        const { actor, state } = context;
        const rows =
          actor.role === "admin"
            ? [...operationRows(context, {}), ...changeRows(context, {})]
            : changeRows(context, {});
        const ids = new Set(rows.map(({ operatorId }) => operatorId));
        return reply(
          state.users
            .filter(({ id }) => ids.has(id))
            .map(({ id, nickname }) => ({ id, nickname })),
        );
      });
    },
  };
}

function operationRows(
  context: MockContext,
  filters: LogFilters,
): OperationLog[] {
  requireAdmin(context.actor);
  return context.state.operationLogs
    .filter(
      (row) =>
        (!filters.action || row.action === filters.action) &&
        matchesLog(row, filters),
    )
    .sort(newestFirst);
}

function changeRows(context: MockContext, filters: LogFilters): ChangeLog[] {
  const visibleIds = new Set(visibleSchedules(context).map(({ id }) => id));
  return context.state.changeLogs
    .filter(
      (row) =>
        visibleIds.has(row.scheduleId) &&
        (!filters.action || row.operation === filters.action) &&
        matchesLog(row, filters),
    )
    .sort(newestFirst);
}

function matchesLog(
  row: { operatorId: number; createdAt: string },
  filters: LogFilters,
) {
  return (
    (!filters.operatorId || row.operatorId === filters.operatorId) &&
    inDateRange(row.createdAt, filters.startDate, filters.endDate)
  );
}

function newestFirst(
  a: { createdAt: string; id: number },
  b: { createdAt: string; id: number },
) {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id;
}
