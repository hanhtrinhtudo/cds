/** Đưa vùng nội dung chính về đầu khi chuyển màn hình, tab hoặc mở chi tiết. */
export const scrollAppToTop = () => {
  if (typeof window === "undefined") return;
  const reset = () => {
    document.getElementById("app-main-viewport")?.scrollTo({ top: 0, left: 0, behavior: "auto" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  };
  reset();
  window.requestAnimationFrame(reset);
  window.setTimeout(reset, 0);
  window.setTimeout(reset, 220);
};
