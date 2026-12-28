import { useState } from 'react';
import type { User } from './user.js';

export function Editor({ user, onSave }: { user: User; onSave: (user: User) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  function open() {
    setDraft(user.name);
    setInvalid(false);
  }
  function save() {
    const name = draft?.trim();
    if (!name) {
      setInvalid(true);
      return;
    }
    onSave({ id: user.id, name });
    setDraft(null);
  }
  return (
    <>
      <button onClick={open}>编辑</button>
      <div role="dialog" aria-label="编辑用户" hidden={draft === null}>
        <label>
          姓名
          <input value={draft ?? ''} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <p role="alert" hidden={!invalid}>
          请输入姓名
        </p>
        <button onClick={save}>保存</button>
        <button onClick={() => setDraft(null)}>取消</button>
      </div>
    </>
  );
}
