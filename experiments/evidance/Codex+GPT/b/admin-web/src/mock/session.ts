import type {
  ApiResponse,
  MockState,
  OperationLog,
  Page,
  PageQuery,
  User,
} from "./contracts.ts";
import type { MockStore } from "./store.ts";

export class MockError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export type MockSession = ReturnType<typeof createSession>;
export type MockContext = { state: MockState; actor: User };

export function createSession(
  store: MockStore,
  actorId: number,
  businessDate: string,
  view?: MockState,
) {
  function context(state: MockState): MockContext {
    return {
      state,
      actor: requireRecord(
        state.users.find(({ id }) => id === actorId),
        "模拟用户",
      ),
    };
  }

  return {
    businessDate,
    now: `${businessDate}T12:00:00+08:00`,
    read<T>(query: (context: MockContext) => T): T {
      if (view) return query(context(view));
      const snapshot = store.getSnapshot();
      if ("error" in snapshot) throw new Error(snapshot.error);
      return query(context(snapshot.state));
    },
    write<T>(change: (context: MockContext) => T): Promise<ApiResponse<T>> {
      return store.write((state) => reply(change(context(state))));
    },
  };
}

export function requireAdmin(actor: User): void {
  if (actor.role !== "admin")
    throw new MockError(403, "权限不足，仅管理员可执行此操作");
}

export function isGroupAdmin({ actor, state }: MockContext): boolean {
  return (
    actor.role === "admin" &&
    state.companies.some(
      ({ id, type }) => id === actor.companyId && type === "group",
    )
  );
}

export function requireRecord<T>(
  record: T | undefined,
  description: string,
): T {
  if (record === undefined)
    throw new MockError(404, `${description}不存在或无权访问`);
  return record;
}

export function reply<T>(data: T): ApiResponse<T> {
  return { code: 200, message: "success", data: structuredClone(data) };
}

export function paginate<T>(rows: T[], query: PageQuery): ApiResponse<Page<T>> {
  const { page = 1, pageSize = 10 } = query;
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 500
  ) {
    throw new MockError(400, "分页参数无效");
  }
  const total = rows.length;
  const offset = (page - 1) * pageSize;
  return reply({
    list: rows.slice(offset, offset + pageSize),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}

export function nextId(rows: { id: number }[]): number {
  return rows.reduce((largest, { id }) => Math.max(largest, id), 0) + 1;
}

export function recordOperation(
  { state, actor }: MockContext,
  entry: Omit<OperationLog, "id" | "operatorId" | "operatorCompanyId">,
): void {
  state.operationLogs.push({
    ...entry,
    id: nextId(state.operationLogs),
    operatorId: actor.id,
    operatorCompanyId: actor.companyId,
  });
}
