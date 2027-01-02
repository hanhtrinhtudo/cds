import React from "react";
import { paginateRows } from "../../utils/adminDisplay";

export const ADMIN_PAGE_SIZE = 20;

export function pageView<T>(rows: T[] = [], page = 1, pageSize = ADMIN_PAGE_SIZE) {
  return paginateRows(rows, page, pageSize);
}

export default function PaginationControls({ page, totalPages, total, from, to, onPageChange, label = "bản ghi" }: {
  page: number; totalPages: number; total: number; from: number; to: number;
  onPageChange: (page: number) => void; label?: string;
}) {
  if (!total) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold" aria-label={`Phân trang ${label}`}>
      <span role="status">Hiển thị {from}–{to}/{total} {label} · Trang {page}/{totalPages}</span>
      {totalPages > 1 && (
        <span className="flex gap-2">
          <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}
            className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 font-extrabold disabled:opacity-50">Trang trước</button>
          <button type="button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}
            className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 font-extrabold disabled:opacity-50">Trang sau</button>
        </span>
      )}
    </div>
  );
}
