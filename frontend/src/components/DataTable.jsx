import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { EmptyState } from "./Feedback";

function compare(left, right, dir) {
  const emptyLeft = left == null || left === "";
  const emptyRight = right == null || right === "";
  if (emptyLeft && emptyRight) return 0;
  if (emptyLeft) return 1;
  if (emptyRight) return -1;
  const factor = dir === "asc" ? 1 : -1;
  if (left instanceof Date && right instanceof Date) return (left - right) * factor;
  if (typeof left === "number" && typeof right === "number") return (left - right) * factor;
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" }) * factor;
}

export default function DataTable({
  columns,
  rows,
  rowKey,
  onRowClick,
  pageSize = 10,
  pageSizeOptions = [10, 25, 50],
  resetKey = "",
  emptyTitle = "Nothing to show",
  emptyText = "Try a different search or filter.",
}) {
  const [sort, setSort] = useState(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(pageSize);
  const [seenKey, setSeenKey] = useState(resetKey);

  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setPage(0);
  }

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((item) => item.key === sort.key);
    if (!column?.sortValue) return rows;
    return [...rows].sort((a, b) => compare(column.sortValue(a), column.sortValue(b), sort.dir));
  }, [rows, sort, columns]);

  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const safePage = Math.min(page, pages - 1);
  const start = safePage * size;
  const visible = sorted.slice(start, start + size);

  function toggle(key) {
    setSort((current) => {
      if (current?.key !== key) return { key, dir: "asc" };
      if (current.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  }

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="min-w-full border-separate border-spacing-0 text-left text-sm">
          <thead className="bg-slate-50/90 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key;
                return (
                  <th key={column.key} className="border-b border-slate-200 px-4 py-3.5 whitespace-nowrap">
                    {column.sortValue ? (
                      <button
                        type="button"
                        className={`inline-flex items-center gap-1.5 transition hover:text-navy-900 ${active ? "text-navy-900" : ""}`}
                        onClick={() => toggle(column.key)}
                      >
                        {column.label}
                        {active ? (
                          sort.dir === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5 text-teal-700" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-teal-700" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-400" />
                        )}
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length}>
                  <EmptyState title={emptyTitle}>{emptyText}</EmptyState>
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={`transition ${onRowClick ? "cursor-pointer hover:bg-teal-50/35" : "hover:bg-slate-50/70"}`}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((column) => (
                    <td key={column.key} className="border-b border-slate-100 px-4 py-3.5 align-middle text-slate-700">
                      {column.render ? column.render(row) : row[column.key]}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {sorted.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/50 px-4 py-3 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <p className="tabular-nums">
              Showing <span className="font-semibold text-navy-900">{start + 1}–{Math.min(start + size, sorted.length)}</span> of{" "}
              <span className="font-semibold text-navy-900">{sorted.length}</span>
            </p>
            {sorted.length > Math.min(...pageSizeOptions) && (
              <label className="hidden items-center gap-1.5 sm:inline-flex">
                <span>Rows:</span>
                <select
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-navy-900 outline-none focus:border-teal-600"
                  value={size}
                  onChange={(e) => {
                    setSize(Number(e.target.value));
                    setPage(0);
                  }}
                >
                  {pageSizeOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn-ghost px-2 py-1.5 text-xs"
              disabled={safePage === 0}
              onClick={() => setPage(safePage - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-2 font-medium text-navy-900 tabular-nums">
              {safePage + 1} / {pages}
            </span>
            <button
              type="button"
              className="btn-ghost px-2 py-1.5 text-xs"
              disabled={safePage >= pages - 1}
              onClick={() => setPage(safePage + 1)}
              aria-label="Next page"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
