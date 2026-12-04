import { useState } from "react";
import type { PageProps } from "../../app/page-props.ts";
import type { Category, Company } from "../../mock/contracts.ts";
import { DataTable } from "../../shared/ui/DataTable.tsx";
import type { Column } from "../../shared/ui/DataTable.tsx";
import { Dialog } from "../../shared/ui/Dialog.tsx";
import { PageHeading } from "../../shared/ui/PageHeading.tsx";
import { Pagination } from "../../shared/ui/Pagination.tsx";
import { CategoryEditor } from "./CategoryEditor.tsx";
import "./directory.css";

type DirectoryDialog =
  | { kind: "company"; row?: Company }
  | { kind: "category"; row?: Category };

export function Directory({ api, actor, notify }: PageProps) {
  const [companyPage, setCompanyPage] = useState(1);
  const [dialog, setDialog] = useState<DirectoryDialog>();
  const companies = api.directory.companies({ page: companyPage }).data;
  const categories = api.directory.categories().data;
  const usage = new Map(api.directory.categoryUsage().data);
  const canManageCompanies = api.directory.canManageCompanies();
  const canManageCategories = actor.role === "admin";
  const close = () => setDialog(undefined);

  const companiesColumns: Column<Company>[] = [
    {
      label: "单位名称",
      render: ({ name, code }) => (
        <>
          <strong>{name}</strong>
          <small>{code}</small>
        </>
      ),
    },
    {
      label: "类型",
      render: ({ type }) => (type === "group" ? "集团" : "子公司"),
    },
  ];
  if (canManageCompanies)
    companiesColumns.push({
      label: "操作",
      render: (row) => (
        <button
          type="button"
          className="text-link"
          onClick={() => setDialog({ kind: "company", row })}
        >
          编辑
        </button>
      ),
    });

  const categoryColumns: Column<Category>[] = [
    { label: "分类", render: ({ name }) => <strong>{name}</strong> },
    {
      label: "色标",
      render: ({ color }) => (
        <span className="color-cell">
          <i aria-hidden="true" style={{ backgroundColor: color }} />
          {color}
        </span>
      ),
    },
    { label: "排序", render: ({ sortOrder }) => sortOrder },
    { label: "可见使用次数", render: ({ id }) => usage.get(id) ?? 0 },
    {
      label: "状态",
      render: ({ isActive }) =>
        isActive ? (
          <span className="badge green">启用</span>
        ) : (
          <span className="badge">停用</span>
        ),
    },
  ];
  if (canManageCategories)
    categoryColumns.push({
      label: "操作",
      render: (row) => (
        <button
          type="button"
          className="text-link"
          onClick={() => setDialog({ kind: "category", row })}
        >
          编辑
        </button>
      ),
    });

  return (
    <>
      <PageHeading
        title="单位与分类"
        description="查看集团单位，并维护行程分类的色标、排序和启停状态。"
      />
      <div className="directory-grid">
        <section className="panel">
          <header className="panel-heading">
            <div>
              <h2>单位列表</h2>
              <p>当前身份可见的单位</p>
            </div>
            {canManageCompanies && (
              <button
                type="button"
                className="primary"
                onClick={() => setDialog({ kind: "company" })}
              >
                ＋ 新增单位
              </button>
            )}
          </header>
          <DataTable
            label="单位列表"
            rows={companies.list}
            columns={companiesColumns}
            rowKey={({ id }) => id}
          />
          <Pagination data={companies} onPage={setCompanyPage} />
        </section>
        <section className="panel">
          <header className="panel-heading">
            <div>
              <h2>行程分类</h2>
              <p>使用次数按当前可见的全部行程统计</p>
            </div>
            {canManageCategories && (
              <button
                type="button"
                className="primary"
                onClick={() => setDialog({ kind: "category" })}
              >
                ＋ 新增分类
              </button>
            )}
          </header>
          <DataTable
            label="行程分类"
            rows={categories}
            columns={categoryColumns}
            rowKey={({ id }) => id}
          />
        </section>
      </div>
      {dialog?.kind === "company" && (
        <Dialog
          title={dialog.row ? "编辑单位" : "新增子公司"}
          onClose={close}
          onSave={async (form) => {
            await api.directory.saveCompany(
              String(form.get("name")),
              dialog.row?.id,
            );
            notify("单位已保存");
          }}
        >
          <label>
            单位名称
            <input
              name="name"
              required
              maxLength={128}
              defaultValue={dialog.row?.name}
            />
          </label>
        </Dialog>
      )}
      {dialog?.kind === "category" && (
        <CategoryEditor
          api={api}
          category={dialog.row}
          onClose={close}
          notify={notify}
        />
      )}
    </>
  );
}
