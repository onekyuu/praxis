import type { Page } from "../../mock/contracts.ts";

export function Pagination({
  data,
  onPage,
}: {
  data: Pick<Page<unknown>, "total" | "page" | "totalPages">;
  onPage: (page: number) => void;
}) {
  return (
    <nav className="pagination" aria-label="分页">
      <span>共 {data.total} 条</span>
      <div className="actions">
        <button
          type="button"
          disabled={data.page <= 1}
          onClick={() => onPage(data.page - 1)}
        >
          上一页
        </button>
        <span>
          第 {data.page} / {data.totalPages} 页
        </span>
        <button
          type="button"
          disabled={data.page >= data.totalPages}
          onClick={() => onPage(data.page + 1)}
        >
          下一页
        </button>
      </div>
    </nav>
  );
}
