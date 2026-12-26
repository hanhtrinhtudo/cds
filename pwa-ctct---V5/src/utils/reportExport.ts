// Xuất báo cáo tổng hợp dạng CSV mở được bằng Excel.
// Chỉ xuất số liệu tổng hợp đang hiển thị; không xuất email, số điện thoại,
// mật khẩu, đáp án hay dữ liệu cá nhân không cần thiết.

export type ReportCell = string | number | null | undefined;

export const escapeCsvCell = (value: ReportCell): string => {
  const text = value === null || value === undefined ? "" : String(value);
  // Ngăn Excel diễn giải ô bắt đầu bằng ký tự công thức, kể cả khi có
  // khoảng trắng đứng trước (" =SUM(...)"). Số âm thật giữ nguyên dạng số.
  const safeText = typeof value !== "number" && /^[ \t\r\n]*[=+\-@|]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

export const buildCsv = (rows: ReportCell[][]): string =>
  rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n");

export const downloadCsvReport = (fileName: string, rows: ReportCell[][]): void => {
  const blob = new Blob(["\uFEFF", buildCsv(rows)], {
    type: "text/csv;charset=utf-8"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName.endsWith(".csv") ? fileName : `${fileName}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};
