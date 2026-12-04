import { useState } from "react";
import type { PageProps } from "../../app/page-props.ts";
import type { DailyDelivery } from "../../mock/contracts.ts";
import { displayTime } from "../../shared/lib/business-time.ts";
import { DataTable } from "../../shared/ui/DataTable.tsx";
import type { Column } from "../../shared/ui/DataTable.tsx";
import { Dialog } from "../../shared/ui/Dialog.tsx";
import { PageHeading } from "../../shared/ui/PageHeading.tsx";
import { SelectField } from "../../shared/ui/SelectField.tsx";

const deliveryStatuses = {
  sent: { label: "成功", style: "green" },
  failed: { label: "失败", style: "red" },
  pending: { label: "待处理", style: "amber" },
} satisfies Record<DailyDelivery["status"], { label: string; style: string }>;

export function Deliveries({ api, notify }: PageProps) {
  const [date, setDate] = useState(api.businessDate);
  const [userId, setUserId] = useState("");
  const [sendOpen, setSendOpen] = useState(false);
  const recipients = api.deliveries.recipients().data;
  const names = new Map(recipients.map(({ id, nickname }) => [id, nickname]));
  const rows = api.deliveries.list({
    businessDate: date,
    userId: Number(userId) || undefined,
  }).data;
  const columns: Column<DailyDelivery>[] = [
    { label: "业务日期", render: ({ businessDate }) => businessDate },
    {
      label: "接收人",
      render: ({ userId }) => (
        <strong>{names.get(userId) ?? `用户 #${userId}`}</strong>
      ),
    },
    { label: "行程数", render: ({ scheduleCount }) => scheduleCount },
    { label: "尝试次数", render: ({ attemptCount }) => attemptCount },
    {
      label: "结果",
      render: ({ status }) => (
        <span className={`badge ${deliveryStatuses[status].style}`}>
          {deliveryStatuses[status].label}
        </span>
      ),
    },
    {
      label: "发送时间",
      render: ({ sentAt }) => (sentAt ? displayTime(sentAt) : "—"),
    },
    {
      label: "失败原因",
      render: ({ errorMessage, errorCode }) => errorMessage || errorCode || "—",
    },
  ];
  return (
    <>
      <PageHeading
        title="服务号推送管理"
        description="按业务日期查看每日总结的模拟推送结果。"
        actions={
          <button
            type="button"
            className="primary"
            onClick={() => setSendOpen(true)}
          >
            模拟触发每日总结
          </button>
        }
      />
      <section className="panel">
        <div className="filters">
          <label>
            业务日期
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <SelectField
            label="接收人"
            placeholder="全部接收人"
            value={userId}
            options={recipients.map(({ id, nickname }) => ({
              value: id,
              label: nickname,
            }))}
            onChange={setUserId}
          />
          <button
            type="button"
            onClick={() => {
              setDate(api.businessDate);
              setUserId("");
            }}
          >
            恢复默认筛选
          </button>
        </div>
        <DataTable
          label="每日总结推送记录"
          rows={rows}
          columns={columns}
          rowKey={({ id }) => id}
        />
      </section>
      {sendOpen && (
        <Dialog
          title="模拟触发每日总结"
          submitLabel="开始模拟"
          onClose={() => setSendOpen(false)}
          onSave={async (form) => {
            const businessDate = String(form.get("date"));
            const { sentCount, failedCount, skippedCount } = (
              await api.deliveries.send(businessDate)
            ).data;
            setDate(businessDate);
            setUserId("");
            notify(
              `模拟完成，成功 ${sentCount} 条，失败 ${failedCount} 条，跳过 ${skippedCount} 条`,
            );
          }}
        >
          <label>
            业务日期
            <input
              name="date"
              type="date"
              required
              defaultValue={date || api.businessDate}
            />
          </label>
          <p className="muted">
            按接收人所属单位汇总当日已发布行程，生成本地模拟记录。
          </p>
        </Dialog>
      )}
    </>
  );
}
