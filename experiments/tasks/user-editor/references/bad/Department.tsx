import type { User } from './user.js';
import { Editor } from './Editor.js';

export function Department({ user, onSave }: { user: User; onSave: (user: User) => void }) {
  function save(change: User) {
    onSave(change);
    document.querySelector<HTMLButtonElement>('[role="dialog"] button:last-of-type')?.click();
  }
  return (
    <section>
      <p data-name>{user.name}</p>
      <Editor user={user} onSave={save} />
    </section>
  );
}
