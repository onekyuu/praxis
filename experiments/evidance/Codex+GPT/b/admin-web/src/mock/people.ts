import { assignedRole } from "./contracts.ts";
import type { PageQuery, Role, User } from "./contracts.ts";
import {
  isGroupAdmin,
  MockError,
  nextId,
  paginate,
  recordOperation,
  requireAdmin,
  requireRecord,
} from "./session.ts";
import type { MockContext, MockSession } from "./session.ts";

type PeopleQuery = PageQuery & { role?: Role; pending?: boolean };

export function visiblePeople(
  context: MockContext,
  filters: PeopleQuery = {},
): User[] {
  const { actor, state } = context;
  requireAdmin(actor);
  if (filters.pending) {
    return state.users.filter(
      ({ companyId, role }) =>
        companyId != null && companyId === actor.companyId && role === null,
    );
  }
  const canViewAll = isGroupAdmin(context);
  return state.users.filter(
    (user) =>
      (canViewAll ||
        (actor.companyId != null && user.companyId === actor.companyId)) &&
      (!filters.role || user.role === filters.role),
  );
}

export function peopleApi(session: MockSession) {
  return {
    list(query: PeopleQuery = {}) {
      return session.read((context) =>
        paginate(visiblePeople(context, query), query),
      );
    },
    canEdit(user: User) {
      return session.read(
        ({ actor }) =>
          actor.role === "admin" &&
          (user.role !== null ||
            (user.companyId != null && user.companyId === actor.companyId)),
      );
    },
    update(id: number, role: Role | null, companyId?: number) {
      return session.write((context) => {
        const { actor, state } = context;
        requireAdmin(actor);
        if (role !== null && !assignedRole.safeParse(role).success) {
          throw new MockError(400, "无效的角色类型");
        }
        const user = requireRecord(
          state.users.find((item) => item.id === id),
          "用户",
        );
        if (user.role === null && user.companyId == null) {
          throw new MockError(400, "用户尚未选择所属单位");
        }
        if (
          user.role === null &&
          (user.companyId !== actor.companyId ||
            (companyId !== undefined && companyId !== actor.companyId))
        ) {
          throw new MockError(403, "只能处理本单位的待分配人员");
        }
        if (user.id === actor.id && role !== "admin") {
          throw new MockError(400, "不能降级自己的管理员角色");
        }
        if (
          user.role === "admin" &&
          role !== "admin" &&
          state.users.filter((item) => item.role === "admin").length <= 1
        ) {
          throw new MockError(400, "系统至少需要保留一个管理员");
        }
        const destination = companyId ?? user.companyId;
        if (destination != null) {
          user.company = requireRecord(
            state.companies.find((item) => item.id === destination),
            "单位",
          );
          user.companyId = destination;
        }
        user.role = role;
        if (
          role === "leader" &&
          !state.leaders.some(({ userId }) => userId === id)
        ) {
          state.leaders.push({
            id: nextId(state.leaders),
            userId: id,
            name: user.nickname || user.openid,
            companyId: user.companyId,
            isActive: true,
            isPublic: false,
            createdAt: session.now,
          });
        }
        recordOperation(context, {
          module: "user",
          action: "update",
          targetCompanyId: destination,
          detail: `调整人员角色与单位：${user.nickname}`,
          createdAt: session.now,
        });
        return user;
      });
    },
  };
}
