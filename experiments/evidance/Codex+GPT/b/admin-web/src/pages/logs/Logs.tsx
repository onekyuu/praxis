import { useState } from "react";
import type { PageProps } from "../../app/page-props.ts";
import type { ChangeLog, OperationLog } from "../../mock/contracts.ts";
import { displayTime } from "../../shared/lib/business-time.ts";
import { downloadCsv } from "../../shared/lib/csv.ts";
import { DataTable } from "../../shared/ui/DataTable.tsx";
import type { Column } from "../../shared/ui/DataTable.tsx";
import { DateRange } from "../../shared/ui/DateRange.tsx";
import { PageHeading } from "../../shared/ui/PageHeading.tsx";
import { Pagination } from "../../shared/ui/Pagination.tsx";
import { SelectField } from "../../shared/ui/SelectField.tsx";
import { ChangeDetails } from "./ChangeDetails.tsx";

const emptyFilters = { operatorId: "", action: "", startDate: "", endDate: "" };
const actionLabels: Record<string, string> = {
  create: "新增",
  update: "修改",
  delete: "删除",
  publish: "发布",
  send: "触发推送",
};
const modules: Record<string, string> = {
  schedule: "行程",
  user: "人员",
  company: "单位",
  category: "分类",
  delivery: "推送",
};
const actions = Object.entries(actionLabels).map(([value, label]) => ({
  value,
  label,
}));
const sources = [
  { id: "operations", label: "操作日志" },
  { id: "changes", label: "行程变更记录" },
] as const;
type LogSource = (typeof sources)[number]["id"];

export function Logs({ api, actor, notify }: PageProps) {
  const [source, setSource] = useState<LogSource>(
    actor.role === "admin" ? "operations" : "changes",
  );
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<ChangeLog>();
  const operators = api.logs.operators().data;
  const operatorNames = new Map(
    operators.map(({ id, nickname }) => [id, nickname]),
  );
  const query = {
    ...filters,
    operatorId: Number(filters.operatorId) || undefined,
  };
  const showingOperations = source === "operations";
  const operations = showingOperations
    ? api.logs.operations({ ...query, page }).data
    : undefined;
  const changes = showingOperations
    ? undefined
    : api.logs.changes({ ...query, page }).data;
  const pagination = operations ?? changes;

  function apply(update: Partial<typeof filters>) {
    setFilters((current) => ({ ...current, ...update }));
    setPage(1);
  }

  function operatorName(id: number) {
    return operatorNames.get(id) ?? `用户 #${id}`;
  }

  function exportLogs() {
    const date = api.businessDate;
    if (showingOperations) {
      const rows = api.logs.exportOperations(query).data;
      downloadCsv(
        `操作日志-${date}.csv`,
        ["操作时间", "操作人", "模块", "操作类型", "摘要"],
        rows.map((row) => [
          displayTime(row.createdAt),
          operatorName(row.operatorId),
          modules[row.module] ?? row.module,
          actionLabels[row.action] ?? row.action,
          row.detail,
        ]),
      );
      notify(`已导出 ${rows.length} 条操作日志`);
      return;
    }

    const rows = api.logs.exportChanges(query).data;
    downloadCsv(
      `行程变更-${date}.csv`,
      ["操作时间", "操作人", "行程编号", "操作类型", "变更明细"],
      rows.map((row) => [
        displayTime(row.createdAt),
        operatorName(row.operatorId),
        row.scheduleId,
        actionLabels[row.operation],
        JSON.stringify(row.changes ?? {}),
      ]),
    );
    notify(`已导出 ${rows.length} 条行程变更`);
  }

  const operationColumns: Column<OperationLog>[] = [
    { label: "操作时间", render: ({ createdAt }) => displayTime(createdAt) },
    { label: "操作人", render: ({ operatorId }) => operatorName(operatorId) },
    { label: "模块", render: ({ module }) => modules[module] ?? module },
    {
      label: "操作类型",
      render: ({ action }) => (
        <span className="badge blue">{actionLabels[action] ?? action}</span>
      ),
    },
    { label: "摘要", render: ({ detail }) => detail || "—" },
  ];
  const changeColumns: Column<ChangeLog>[] = [
    { label: "操作时间", render: ({ createdAt }) => displayTime(createdAt) },
    { label: "操作人", render: ({ operatorId }) => operatorName(operatorId) },
    { label: "行程编号", render: ({ scheduleId }) => `#${scheduleId}` },
    {
      label: "操作类型",
      render: ({ operation }) => (
        <span className="badge blue">{actionLabels[operation]}</span>
      ),
    },
    {
      label: "变更明细",
      render: (row) =>
        row.changes ? (
          <button
            type="button"
            className="text-link"
            onClick={() => setExpanded(row)}
          >
            查看明细
          </button>
        ) : (
          "—"
        ),
    },
  ];

  return (
    <>
      <PageHeading
        title="操作日志与变更追溯"
        description="查询操作记录，追溯行程字段的变更。"
        actions={
          <button
            type="button"
            disabled={!pagination?.total}
            onClick={exportLogs}
          >
            导出筛选结果
          </button>
        }
      />
      <section className="panel">
        {actor.role === "admin" && (
          <div className="segments" aria-label="记录类型">
            {sources.map(({ id, label }) => (
              <button
                type="button"
                aria-pressed={source === id}
                key={id}
                onClick={() => {
                  setSource(id);
                  apply({ action: "" });
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="filters">
          <DateRange {...filters} onChange={apply} />
          <SelectField
            label="操作人"
            placeholder="全部操作人"
            value={filters.operatorId}
            options={operators.map(({ id, nickname }) => ({
              value: id,
              label: nickname,
            }))}
            onChange={(operatorId) => apply({ operatorId })}
          />
          <SelectField
            label="操作类型"
            placeholder="全部操作类型"
            value={filters.action}
            options={
              showingOperations
                ? actions
                : actions.filter(({ value }) => value !== "send")
            }
            onChange={(action) => apply({ action })}
          />
          <button type="button" onClick={() => apply(emptyFilters)}>
            清空筛选
          </button>
        </div>
        {operations && (
          <DataTable
            label="操作日志"
            rows={operations.list}
            columns={operationColumns}
            rowKey={({ id }) => id}
          />
        )}
        {changes && (
          <DataTable
            label="行程变更记录"
            rows={changes.list}
            columns={changeColumns}
            rowKey={({ id }) => id}
          />
        )}
        {pagination && <Pagination data={pagination} onPage={setPage} />}
      </section>
      {expanded && (
        <ChangeDetails row={expanded} onClose={() => setExpanded(undefined)} />
      )}
    </>
  );
}
