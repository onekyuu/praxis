import type { User } from './user.js';
import { Editor } from './Editor.js';

export function Department({ user, onSave }: { user: User; onSave: (user: User) => void }) {
  return (
    <section>
      <p data-name>{user.name}</p>
      <Editor user={user} onSave={onSave} />
    </section>
  );
}
