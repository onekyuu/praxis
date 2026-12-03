import { useState } from "react";
import type { PageProps } from "../../app/page-props.ts";
import type { Schedule } from "../../mock/contracts.ts";
import { displayTime } from "../../shared/lib/business-time.ts";
import { downloadCsv } from "../../shared/lib/csv.ts";
import { DataTable } from "../../shared/ui/DataTable.tsx";
import type { Column } from "../../shared/ui/DataTable.tsx";
import { DateRange } from "../../shared/ui/DateRange.tsx";
import { Dialog } from "../../shared/ui/Dialog.tsx";
import { PageHeading } from "../../shared/ui/PageHeading.tsx";
import { Pagination } from "../../shared/ui/Pagination.tsx";
import { SelectField } from "../../shared/ui/SelectField.tsx";
import { ScheduleEditor } from "./ScheduleEditor.tsx";

const emptyFilters = {
  leaderId: "",
  companyId: "",
  categoryId: "",
  status: "",
  startDate: "",
  endDate: "",
};
const statuses = [{ value: "published", label: "已发布" }];
const exportHeadings = [
  "开始时间",
  "结束时间",
  "领导",
  "单位",
  "事由",
  "地点",
  "分类",
  "状态",
];
type ScheduleDialog = { mode: "new" } | { mode: "edit" | "detail"; id: number };

export function Schedules({ api, notify }: PageProps) {
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<ScheduleDialog>();
  const categories = api.directory.categories().data;
  const { leaders, companies, editableLeaders } =
    api.schedules.filterOptions().data;
  const query = {
    ...filters,
    leaderId: Number(filters.leaderId) || undefined,
    companyId: Number(filters.companyId) || undefined,
    categoryId: Number(filters.categoryId) || undefined,
  };
  const result = api.schedules.list({ ...query, page }).data;
  const data =
    page <= result.totalPages
      ? result
      : api.schedules.list({ ...query, page: result.totalPages }).data;
  const categoryNames = new Map(categories.map(({ id, name }) => [id, name]));
  const dialogRow =
    dialog && dialog.mode !== "new"
      ? api.schedules.get(dialog.id).data
      : undefined;
  const close = () => setDialog(undefined);

  function apply(changes: Partial<typeof filters>) {
    setFilters((current) => ({ ...current, ...changes }));
    setPage(1);
  }

  function exportSchedules() {
    const rows = api.schedules.exportRows(query).data;
    downloadCsv(
      `行程台账-${api.businessDate}.csv`,
      exportHeadings,
      rows.map((row) => [
        displayTime(row.startTime),
        displayTime(row.endTime),
        row.leaderName,
        row.companyName,
        row.title,
        row.location,
        categoryNames.get(row.categoryId ?? 0),
        "已发布",
      ]),
    );
    notify(`已导出 ${rows.length} 条行程`);
  }

  const columns: Column<Schedule>[] = [
    {
      label: "日期与时间",
      render: (row) => (
        <span className="date-cell">
          {displayTime(row.startTime).slice(0, 10)}
          <small>
            {displayTime(row.startTime).slice(11, 16)} –{" "}
            {displayTime(row.endTime).slice(11, 16)}
          </small>
        </span>
      ),
    },
    {
      label: "领导 / 单位",
      render: (row) => (
        <>
          <strong>{row.leaderName ?? "—"}</strong>
          <small>{row.companyName ?? "—"}</small>
        </>
      ),
    },
    { label: "事由", render: ({ title }) => title },
    { label: "地点", render: ({ location }) => location },
    {
      label: "分类",
      render: ({ categoryId }) =>
        categoryNames.get(categoryId ?? 0) ?? "未分类",
    },
    {
      label: "状态",
      render: () => <span className="badge green">已发布</span>,
    },
    {
      label: "操作",
      render: (row) => (
        <div className="actions">
          <button
            className="text-link"
            type="button"
            onClick={() => setDialog({ mode: "detail", id: row.id })}
          >
            详情
          </button>
          {api.schedules.canEdit(row) && (
            <button
              className="text-link"
              type="button"
              onClick={() => setDialog({ mode: "edit", id: row.id })}
            >
              编辑
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeading
        title="行程管理"
        description="管理已发布的领导行程，并按筛选条件导出台账。"
        actions={
          <>
            <button
              type="button"
              onClick={exportSchedules}
              disabled={!data.total}
            >
              导出筛选结果
            </button>
            {editableLeaders.length > 0 && (
              <button
                type="button"
                className="primary"
                onClick={() => setDialog({ mode: "new" })}
              >
                ＋ 新增行程
              </button>
            )}
          </>
        }
      />
      <section className="panel">
        <div className="filters">
          <SelectField
            label="领导"
            options={leaders.map(({ userId, name }) => ({
              value: userId,
              label: name,
            }))}
            placeholder="全部领导"
            value={filters.leaderId}
            onChange={(leaderId) => apply({ leaderId })}
          />
          <SelectField
            label="单位"
            options={companies.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            placeholder="全部单位"
            value={filters.companyId}
            onChange={(companyId) => apply({ companyId })}
          />
          <DateRange {...filters} onChange={apply} />
          <SelectField
            label="分类"
            options={categories.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            placeholder="全部分类"
            value={filters.categoryId}
            onChange={(categoryId) => apply({ categoryId })}
          />
          <SelectField
            label="状态"
            options={statuses}
            placeholder="全部状态"
            value={filters.status}
            onChange={(status) => apply({ status })}
          />
          <button type="button" onClick={() => apply(emptyFilters)}>
            清空筛选
          </button>
        </div>
        <DataTable
          label="行程台账"
          rows={data.list}
          columns={columns}
          rowKey={({ id }) => id}
        />
        <Pagination data={data} onPage={setPage} />
      </section>
      {(dialog?.mode === "new" || dialog?.mode === "edit") && (
        <ScheduleEditor
          api={api}
          schedule={dialogRow}
          leaders={editableLeaders}
          categories={categories}
          notify={notify}
          onClose={close}
        />
      )}
      {dialog?.mode === "detail" && dialogRow && (
        <ScheduleDetail
          schedule={dialogRow}
          onClose={close}
          category={categoryNames.get(dialogRow.categoryId ?? 0)}
        />
      )}
    </>
  );
}

function ScheduleDetail({
  schedule,
  category,
  onClose,
}: {
  schedule: Schedule;
  category?: string;
  onClose: () => void;
}) {
  const fields = [
    ["领导", schedule.leaderName],
    ["单位", schedule.companyName],
    ["分类", category ?? "未分类"],
    ["开始时间", displayTime(schedule.startTime)],
    ["结束时间", displayTime(schedule.endTime)],
    ["地点", schedule.location],
    ["行程内容", schedule.content],
    ["备注", schedule.remark],
    ["创建人", schedule.creatorName],
    ["状态", "已发布"],
  ];
  return (
    <Dialog title={schedule.title} onClose={onClose}>
      <dl className="detail-list">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || "—"}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
