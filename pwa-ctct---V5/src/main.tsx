import { Component, StrictMode } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Lỗi hiển thị ứng dụng", error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f4f1ea] px-4 text-center">
        <section role="alert" className="w-full min-w-0 max-w-lg break-words rounded-2xl border border-[#d8c49a] bg-white p-5 shadow-sm sm:p-6">
          <p className="text-sm font-bold uppercase tracking-wide text-[#8f1d22]">BAN CHQS XÃ YÊN THẾ</p>
          <h1 className="mt-2 text-2xl font-extrabold text-[#172033]">Trung tâm Giáo dục Chính trị số</h1>
          <p className="mt-3 leading-relaxed text-slate-600">
            Hệ thống tạm thời chưa hiển thị được nội dung. Đồng chí vui lòng tải lại trang hoặc liên hệ cán bộ phụ trách.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 min-h-11 rounded-xl bg-[#2f5233] px-5 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f5233]"
          >
            Tải lại trang
          </button>
        </section>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
