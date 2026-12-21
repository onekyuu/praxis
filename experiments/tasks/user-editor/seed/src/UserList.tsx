import { useState } from 'react';
import type { User } from './user.js';

export function UserList({
  users,
  onSave,
}: {
  users: readonly User[];
  onSave: (user: User) => void;
}) {
  const [page, setPage] = useState(0);
  const user = users[page];
  if (!user) return null;
  return (
    <section>
      <button disabled={page === 0} onClick={() => setPage(page - 1)}>
        上一页
      </button>
      <span data-page>{page + 1}</span>
      <button disabled={page + 1 === users.length} onClick={() => setPage(page + 1)}>
        下一页
      </button>
      <p data-name>{user.name}</p>
      <button>编辑</button>
    </section>
  );
}
