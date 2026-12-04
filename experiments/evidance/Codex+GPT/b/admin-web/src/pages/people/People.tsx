import { useState } from "react";
import type { PageProps } from "../../app/page-props.ts";
import { assignedRole } from "../../mock/contracts.ts";
import type { User } from "../../mock/contracts.ts";
import { businessDay } from "../../shared/lib/business-time.ts";
import { DataTable } from "../../shared/ui/DataTable.tsx";
import type { Column } from "../../shared/ui/DataTable.tsx";
import { PageHeading } from "../../shared/ui/PageHeading.tsx";
import { Pagination } from "../../shared/ui/Pagination.tsx";
import { SelectField } from "../../shared/ui/SelectField.tsx";
import { PersonEditor } from "./PersonEditor.tsx";
import { roleLabels, roleOptions } from "./role-options.ts";

const peopleFilters = [
  ...roleOptions,
  { value: "pending", label: "待分配（本单位）" },
];

export function People({ api, actor, notify }: PageProps) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState<number>();
  const role = assignedRole.safeParse(filter);
  const query = { role: role.data, pending: filter === "pending" };
  const result = api.people.list({ ...query, page }).data;
  const data =
    page <= result.totalPages
      ? result
      : api.people.list({ ...query, page: result.totalPages }).data;
  const editing = data.list.find(({ id }) => id === editingId);
  const columns: Column<User>[] = [
    {
      label: "人员",
      render: ({ nickname, id }) => (
        <div className="person-cell">
          <span className="avatar" aria-hidden="true">
            {nickname.slice(0, 1)}
          </span>
          <div>
            <strong>{nickname}</strong>
            <small>用户 ID {id}</small>
          </div>
        </div>
      ),
    },
    { label: "所属单位", render: ({ company }) => company?.name ?? "未选择" },
    {
      label: "角色",
      render: ({ role }) =>
        role ? (
          <span className="badge blue">{roleLabels[role]}</span>
        ) : (
          <span className="badge amber">待分配</span>
        ),
    },
    { label: "建档日期", render: ({ createdAt }) => businessDay(createdAt) },
    {
      label: "操作",
      render: (person) =>
        api.people.canEdit(person) ? (
          <button
            type="button"
            className="text-link"
            onClick={() => setEditingId(person.id)}
          >
            {person.role ? "调整角色与单位" : "分配角色"}
          </button>
        ) : (
          <span className="muted">由所属单位处理</span>
        ),
    },
  ];
  return (
    <>
      <PageHeading
        title="人员与角色"
        description="查看小程序人员档案并处理本单位的待分配人员。"
      />
      <section className="panel">
        <div className="filters">
          <SelectField
            label="人员角色"
            value={filter}
            placeholder="全部人员"
            options={peopleFilters}
            onChange={(value) => {
              setFilter(value);
              setPage(1);
            }}
          />
        </div>
        <DataTable
          label="人员档案"
          rows={data.list}
          columns={columns}
          rowKey={({ id }) => id}
        />
        <Pagination data={data} onPage={setPage} />
      </section>
      {editing && (
        <PersonEditor
          api={api}
          actor={actor}
          person={editing}
          companies={api.directory.companies({ pageSize: 500 }).data.list}
          onClose={() => setEditingId(undefined)}
          notify={notify}
        />
      )}
    </>
  );
}
