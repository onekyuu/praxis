import { categoryFields } from "./contracts.ts";
import { visibleSchedules } from "./schedules.ts";
import type { Category, CategoryFields, PageQuery } from "./contracts.ts";
import {
  isGroupAdmin,
  MockError,
  nextId,
  paginate,
  recordOperation,
  reply,
  requireAdmin,
  requireRecord,
} from "./session.ts";
import type { MockSession } from "./session.ts";

export function directoryApi(session: MockSession) {
  return {
    companies(query: PageQuery = {}) {
      return session.read((context) => {
        const { actor, state } = context;
        const canViewAll =
          actor.role === null ||
          actor.role === "leader" ||
          isGroupAdmin(context);
        const rows = state.companies.filter(
          ({ id }) => canViewAll || id === actor.companyId,
        );
        return paginate(rows, query);
      });
    },
    canManageCompanies() {
      return session.read(isGroupAdmin);
    },
    saveCompany(name: string, id?: number) {
      return session.write((context) => {
        if (!isGroupAdmin(context))
          throw new MockError(403, "仅集团管理员可维护单位");
        const trimmed = name.trim();
        if (!trimmed || trimmed.length > 128)
          throw new MockError(400, "请填写有效的单位名称");
        const { state } = context;
        const existing =
          id === undefined
            ? undefined
            : requireRecord(
                state.companies.find((row) => row.id === id),
                "单位",
              );
        const companyId = existing?.id ?? nextId(state.companies);
        const company = existing ?? {
          id: companyId,
          code: `MOCK-${companyId}`,
          type: "subsidiary" as const,
          name: trimmed,
        };
        company.name = trimmed;
        if (!existing) state.companies.push(company);
        for (const user of state.users) {
          if (user.companyId === companyId) user.company = company;
        }
        for (const schedule of state.schedules) {
          if (schedule.companyId === companyId) schedule.companyName = trimmed;
        }
        recordOperation(context, {
          module: "company",
          action: existing ? "update" : "create",
          targetCompanyId: companyId,
          detail: trimmed,
          createdAt: session.now,
        });
        return company;
      });
    },
    categories() {
      return session.read(({ state }) =>
        reply(
          [...state.categories].sort(
            (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
          ),
        ),
      );
    },
    categoryUsage() {
      return session.read((context) => {
        const usage = new Map<number, number>();
        for (const { categoryId } of visibleSchedules(context)) {
          if (categoryId != null)
            usage.set(categoryId, (usage.get(categoryId) ?? 0) + 1);
        }
        return reply([...usage]);
      });
    },
    saveCategory(fields: CategoryFields, id?: number) {
      return session.write((context) => {
        requireAdmin(context.actor);
        const parsed = categoryFields.safeParse(fields);
        if (!parsed.success)
          throw new MockError(400, "请填写有效的分类名称、色标与排序");
        const { state } = context;
        const existing =
          id === undefined
            ? undefined
            : requireRecord(
                state.categories.find((row) => row.id === id),
                "分类",
              );
        const category: Category = {
          ...parsed.data,
          id: existing?.id ?? nextId(state.categories),
          createdAt: existing?.createdAt ?? session.now,
        };
        if (existing) {
          state.categories = state.categories.map((row) =>
            row.id === existing.id ? category : row,
          );
        } else {
          state.categories.push(category);
        }
        recordOperation(context, {
          module: "category",
          action: existing ? "update" : "create",
          detail: category.name,
          createdAt: session.now,
        });
        return category;
      });
    },
  };
}
