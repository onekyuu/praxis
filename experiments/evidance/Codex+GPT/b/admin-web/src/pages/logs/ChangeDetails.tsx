import type { ChangeLog } from "../../mock/contracts.ts";
import { DataTable } from "../../shared/ui/DataTable.tsx";
import { Dialog } from "../../shared/ui/Dialog.tsx";

const fieldLabels: Record<string, string> = {
  title: "事由",
  location: "地点",
  leaderId: "领导 ID",
  leaderName: "领导姓名",
  companyId: "单位 ID",
  companyName: "单位名称",
  categoryId: "分类 ID",
  startTime: "开始时间",
  endTime: "结束时间",
  content: "行程内容",
  remark: "备注",
  status: "行程状态",
  updatedAt: "更新时间",
  createdAt: "创建时间",
  createdBy: "创建人 ID",
  creatorName: "创建人姓名",
};

export function ChangeDetails({
  row,
  onClose,
}: {
  row: ChangeLog;
  onClose: () => void;
}) {
  const oldValues = objectFields(row.changes?.old);
  const newValues = objectFields(row.changes?.new);
  const fields = new Set([
    ...Object.keys(oldValues),
    ...Object.keys(newValues),
  ]);
  const changes = Array.from(fields).flatMap((key) => {
    const oldValue = displayValue(oldValues[key]);
    const newValue = displayValue(newValues[key]);
    return oldValue === newValue ? [] : [{ key, oldValue, newValue }];
  });
  return (
    <Dialog title={`行程 #${row.scheduleId} 变更明细`} onClose={onClose}>
      {fields.size === 0 && row.changes ? (
        <dl className="detail-list">
          {Object.entries(row.changes).map(([key, value]) => (
            <div key={key}>
              <dt>{fieldLabels[key] ?? key}</dt>
              <dd>{displayValue(value)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <DataTable
          rows={changes}
          label="字段变更"
          rowKey={({ key }) => key}
          empty="该记录未返回字段差异"
          columns={[
            { label: "字段", render: ({ key }) => fieldLabels[key] ?? key },
            { label: "旧值", render: ({ oldValue }) => oldValue },
            { label: "新值", render: ({ newValue }) => newValue },
          ]}
        />
      )}
    </Dialog>
  );
}

function objectFields(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return {};
  return Object.fromEntries(Object.entries(value));
}

function displayValue(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}
