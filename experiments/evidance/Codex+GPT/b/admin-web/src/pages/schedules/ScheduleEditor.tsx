import { useState } from "react";
import type { MockApi } from "../../mock/api.ts";
import type {
  Category,
  Leader,
  Schedule,
  ScheduleFields,
} from "../../mock/contracts.ts";
import { displayTime } from "../../shared/lib/business-time.ts";
import { Dialog } from "../../shared/ui/Dialog.tsx";
import { SelectField } from "../../shared/ui/SelectField.tsx";

export function ScheduleEditor({
  api,
  schedule: initialSchedule,
  leaders,
  categories,
  onClose,
  notify,
}: {
  api: MockApi;
  schedule?: Schedule;
  leaders: Leader[];
  categories: Category[];
  onClose: () => void;
  notify: (message: string) => void;
}) {
  const [schedule] = useState(initialSchedule);
  const [conflict, setConflict] = useState<{
    signature: string;
    titles: string[];
  }>();
  const leaderOptions = leaders.map(({ userId, name }) => ({
    value: userId,
    label: name,
  }));
  if (
    schedule &&
    !leaderOptions.some(({ value }) => value === schedule.leaderId)
  ) {
    leaderOptions.unshift({
      value: schedule.leaderId,
      label: schedule.leaderName ?? `领导 #${schedule.leaderId}`,
    });
  }
  const categoryOptions = categories
    .filter(({ id, isActive }) => isActive || schedule?.categoryId === id)
    .map(({ id, name, isActive }) => ({
      value: id,
      label: isActive ? name : `${name}（已停用）`,
    }));

  const initialStartTime = schedule
    ? editTime(schedule.startTime)
    : `${api.businessDate}T09:00`;
  const initialEndTime = schedule
    ? editTime(schedule.endTime)
    : `${api.businessDate}T10:00`;

  async function publish(form: FormData) {
    const input = {
      leaderId: Number(form.get("leaderId")),
      categoryId: Number(form.get("categoryId")) || null,
      title: String(form.get("title")),
      startTime: submittedTime(
        String(form.get("startTime")),
        schedule?.startTime,
      ),
      endTime: submittedTime(String(form.get("endTime")), schedule?.endTime),
      location: String(form.get("location")),
      content: String(form.get("content")),
      remark: String(form.get("remark")),
    } satisfies ScheduleFields;
    if (Date.parse(input.startTime) >= Date.parse(input.endTime)) {
      throw new Error("结束时间必须晚于开始时间");
    }
    const { conflicts, hasConflict } = api.schedules.conflicts(
      input,
      schedule?.id,
    ).data;
    const signature = JSON.stringify([
      input.leaderId,
      input.startTime,
      input.endTime,
      conflicts.map(({ id, startTime, endTime }) => ({
        id,
        startTime,
        endTime,
      })),
    ]);
    if (hasConflict && conflict?.signature !== signature) {
      setConflict({ signature, titles: conflicts.map(({ title }) => title) });
      return false;
    }
    if (schedule) {
      const originalFields = new Map(Object.entries(schedule));
      const updates: Partial<ScheduleFields> = Object.fromEntries(
        Object.entries(input).filter(
          ([key, value]) => (value ?? "") !== (originalFields.get(key) ?? ""),
        ),
      );
      await api.schedules.update(schedule.id, updates);
    } else {
      await api.schedules.create(input);
    }
    notify("行程已发布");
  }

  return (
    <Dialog
      title={schedule ? "编辑行程" : "新增行程"}
      submitLabel={conflict ? "仍然发布" : "发布行程"}
      onClose={onClose}
      onSave={publish}
    >
      <div className="form-grid" onChange={() => setConflict(undefined)}>
        <SelectField
          label="领导"
          name="leaderId"
          required
          options={leaderOptions}
          placeholder="请选择领导"
          defaultValue={schedule?.leaderId ?? ""}
        />
        <SelectField
          label="分类"
          name="categoryId"
          options={categoryOptions}
          placeholder="未分类"
          defaultValue={schedule?.categoryId ?? ""}
        />
        <label className="span-all">
          事由
          <input
            name="title"
            required
            minLength={2}
            maxLength={256}
            defaultValue={schedule?.title}
          />
        </label>
        <label>
          开始时间（北京时间）
          <input
            name="startTime"
            type="datetime-local"
            required
            step="1"
            defaultValue={initialStartTime}
          />
        </label>
        <label>
          结束时间（北京时间）
          <input
            name="endTime"
            type="datetime-local"
            required
            step="1"
            defaultValue={initialEndTime}
          />
        </label>
        <label className="span-all">
          地点
          <input
            name="location"
            required
            minLength={2}
            maxLength={256}
            defaultValue={schedule?.location}
          />
        </label>
        <label className="span-all">
          行程内容
          <textarea
            name="content"
            required
            maxLength={100}
            defaultValue={schedule?.content}
          />
        </label>
        <label className="span-all">
          备注
          <textarea name="remark" defaultValue={schedule?.remark ?? ""} />
        </label>
      </div>
      {conflict && (
        <p role="alert" className="notice warning">
          与「{conflict.titles.join("」「")}」时间重叠，可继续发布。
        </p>
      )}
    </Dialog>
  );
}

function editTime(value: string): string {
  return displayTime(value).replace(" ", "T");
}

function submittedTime(value: string, original?: string): string {
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  if (original && withSeconds === editTime(original)) return original;
  return `${withSeconds}+08:00`;
}
