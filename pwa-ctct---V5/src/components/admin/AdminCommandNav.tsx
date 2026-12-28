import React from "react";
import { BarChart3, BookOpenCheck, ClipboardCheck, LayoutDashboard, Settings, Target, Users } from "lucide-react";
import { AppCaption } from "../ui";

export type AdminCommandSection = "overview" | "plan" | "education" | "exams" | "force" | "quality" | "reports" | "system";

const items: Array<{ id: AdminCommandSection; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
  { id: "plan", label: "Kế hoạch", icon: Target },
  { id: "education", label: "Tổ chức giáo dục", icon: BookOpenCheck },
  { id: "exams", label: "Kiểm tra", icon: ClipboardCheck },
  { id: "force", label: "Người học", icon: Users },
  { id: "quality", label: "Chất lượng", icon: Target },
  { id: "reports", label: "Báo cáo", icon: BarChart3 },
  { id: "system", label: "Quản trị", icon: Settings }
];

export interface AdminCommandNavProps {
  active: AdminCommandSection;
  allowedSections?: AdminCommandSection[];
  onChange: (section: AdminCommandSection) => void;
}

export default function AdminCommandNav({ active, allowedSections, onChange }: AdminCommandNavProps) {
  const visibleItems = allowedSections ? items.filter(item => allowedSections.includes(item.id)) : items;
  return (
    <nav aria-label="Điều hướng khu vực chỉ huy" className="shrink-0 border-b border-[var(--app-color-divider)] bg-[var(--app-color-surface)] md:w-60 md:border-b-0 md:border-r">
      <div className="app-admin-nav-scroll flex gap-1 overflow-x-auto px-2 py-2 md:flex-col md:overflow-visible md:p-3" aria-label="Phân hệ quản trị, vuốt ngang để xem thêm">
        {visibleItems.map(item => {
          const Icon = item.icon;
          const selected = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={selected ? "page" : undefined}
              onClick={() => onChange(item.id)}
              className={`motion-interactive flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-left md:w-full ${selected ? "bg-[var(--app-color-brand-primary)] text-white" : "text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-surface-soft)]"}`}
            >
              <Icon size={18} />
              <AppCaption as="span" className={selected ? "font-extrabold text-white" : "font-bold"}>
                {item.label}
              </AppCaption>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
