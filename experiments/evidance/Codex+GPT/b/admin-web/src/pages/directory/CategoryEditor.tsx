import { useState } from "react";
import type { MockApi } from "../../mock/api.ts";
import type { Category } from "../../mock/contracts.ts";
import { Dialog } from "../../shared/ui/Dialog.tsx";

export function CategoryEditor({
  api,
  category,
  onClose,
  notify,
}: {
  api: MockApi;
  category?: Category;
  onClose: () => void;
  notify: (message: string) => void;
}) {
  const [color, setColor] = useState(category?.color ?? "#1890ff");
  const validColor = /^#[\da-f]{6}$/i.test(color);
  return (
    <Dialog
      title={category ? "编辑分类" : "新增分类"}
      onClose={onClose}
      onSave={async (form) => {
        await api.directory.saveCategory(
          {
            name: String(form.get("name")),
            color,
            sortOrder: Number(form.get("sortOrder")),
            isActive: form.has("isActive"),
          },
          category?.id,
        );
        notify("分类已保存");
      }}
    >
      <div className="form-grid">
        <label className="span-all">
          分类名称
          <input
            name="name"
            required
            maxLength={128}
            defaultValue={category?.name}
          />
        </label>
        <div className="color-fields">
          <label>
            色标
            <input
              value={color}
              required
              pattern="#[0-9a-fA-F]{6}"
              onChange={(event) => setColor(event.target.value)}
            />
          </label>
          <label className="swatch-input">
            取色
            <input
              type="color"
              value={validColor ? color : "#1890ff"}
              onChange={(event) => setColor(event.target.value)}
            />
          </label>
        </div>
        <label>
          排序
          <input
            name="sortOrder"
            type="number"
            required
            step={1}
            defaultValue={category?.sortOrder ?? 0}
          />
        </label>
        <label className="check">
          <input
            name="isActive"
            type="checkbox"
            defaultChecked={category?.isActive ?? true}
          />
          启用分类
        </label>
      </div>
    </Dialog>
  );
}
