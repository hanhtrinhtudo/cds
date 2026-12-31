import React from "react";
import { BarChart3, BookOpenCheck, ClipboardCheck, Gauge, LayoutDashboard, Settings, Target, Users } from "lucide-react";
import { AppCaption } from "../ui";

export type AdminCommandSection = "overview" | "plan" | "education" | "exams" | "force" | "quality" | "reports" | "system";

const items: Array<{ id: AdminCommandSection; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
  { id: "plan", label: "Kế hoạch", icon: Target },
  { id: "education", label: "Tổ chức giáo dục", icon: BookOpenCheck },
  { id: "exams", label: "Kiểm tra", icon: ClipboardCheck },
  { id: "force", label: "Người học", icon: Users },
  { id: "quality", label: "Chất lượng", icon: Gauge },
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
    <nav aria-label="Điều hướng quản trị" className="min-w-0 shrink-0 border-b border-[var(--app-color-divider)] bg-[var(--app-color-surface)] md:w-60 md:border-b-0 md:border-r">
      <div className="app-admin-nav-grid grid grid-cols-4 gap-1 px-2 py-2 md:flex md:flex-col md:p-3" role="group" aria-label="Phân hệ quản trị">
        {visibleItems.map(item => {
          const Icon = item.icon;
          const selected = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={`Phân hệ ${item.label}`}
              aria-current={selected ? "page" : undefined}
              onClick={() => onChange(item.id)}
              className={`motion-interactive app-admin-nav-item flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-[9px] px-1 py-1.5 text-center md:min-h-11 md:w-full md:flex-row md:justify-start md:gap-2 md:px-3 md:text-left ${selected ? "is-active bg-[var(--app-color-brand-primary)] text-white" : "text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-surface-soft)]"}`}
            >
              <span aria-hidden="true" className="inline-flex shrink-0"><Icon size={20} /></span>
              <AppCaption as="span" color={selected ? "inverse" : "default"} className={`min-w-0 break-words leading-tight [overflow-wrap:anywhere] ${selected ? "font-extrabold" : "font-bold"}`}>
                {item.label}
              </AppCaption>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
