import { useState } from 'react';
import type { User } from './user.js';

type Props = { user: User; onSave: (user: User) => void };

export function Editor(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>编辑</button>
      {open && <Dialog {...props} close={() => setOpen(false)} />}
    </>
  );
}

function Dialog({ user, onSave, close }: Props & { close: () => void }) {
  const [name, setName] = useState(user.name);
  const [invalid, setInvalid] = useState(false);
  function submit() {
    if (!name.trim()) {
      setInvalid(true);
      return;
    }
    onSave({ ...user, name: name.trim() });
    close();
  }
  return (
    <div role="dialog" aria-label="编辑用户">
      <label>
        姓名
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      {invalid && <p role="alert">请输入姓名</p>}
      <button onClick={submit}>保存</button>
      <button onClick={close}>取消</button>
    </div>
  );
}
