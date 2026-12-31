import React from "react";
import { Eye, LogOut, ShieldCheck } from "lucide-react";
import AdminPanel, { AdminPanelProps, AdminPanelSection } from "../AdminPanel";
import { AppCaption, AppHeading, Badge, Button } from "../ui";
import AdminCommandDashboard from "./AdminCommandDashboard";
import AdminCommandNav, { AdminCommandSection } from "./AdminCommandNav";
import { PoliticalEducationCenter } from "./education";
import { ForceManagement } from "./force";
import PoliticalEducationQualityCenter from "../PoliticalEducationQualityCenter";
import CdsV2Center from "../CdsV2Center";
import { useCommandWorkflow } from "./workflow/useCommandWorkflow";
import { permissionService } from "../../services/permissionService";
import { roleLabelOf } from "../../utils/roleCatalog";

export interface AdminCommandShellProps extends Omit<AdminPanelProps, "activeSection" | "embedded"> {
  onLogout: () => void | Promise<void>;
  onPreviewLearner?: () => void;
  /** Per-source load / pending-sync banners (BUG03/BUG04), shown under the topbar. */
  topBanner?: React.ReactNode;
}

const panelSection: Record<Exclude<AdminCommandSection, "overview" | "plan" | "force" | "education" | "exams" | "quality">, AdminPanelSection> = {
  reports: "reports",
  system: "organizations"
};

const sectionTitle: Record<Exclude<AdminCommandSection, "overview" | "plan" | "force" | "education" | "exams" | "quality">, string> = {
  reports: "Báo cáo",
  system: "Quản trị"
};

export default function AdminCommandShell({ onLogout, onPreviewLearner, topBanner, ...adminProps }: AdminCommandShellProps) {
  const { workflow, selectSection, openLearnerProfile, openEvent, openRiskDetail } = useCommandWorkflow();
  const section = workflow.selectedSection;
  const allowedSections = permissionService.adminSectionsFor(adminProps.currentUser) as AdminCommandSection[];
  const effectiveSection = allowedSections.includes(section) ? section : "overview";
  const mainRef = React.useRef<HTMLElement>(null);
  // Switching subsystem starts at the top of the Admin main scroll area,
  // like the learner viewport; otherwise the previous section's scroll
  // position hides the new section heading.
  React.useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: "auto" });
  }, [effectiveSection]);

  const renderSection = () => {
    if (effectiveSection === "overview") {
      return (
        <AdminCommandDashboard
          users={adminProps.users}
          progress={adminProps.progress}
          quizAttempts={adminProps.quizAttempts || []}
          onNavigateSection={next => selectSection(next, "dashboard")}
          onOpenLearner={userId => openLearnerProfile(userId, "dashboard")}
          onOpenEvent={(eventId, userId) => openEvent(eventId, userId, "dashboard")}
          onOpenRisk={riskId => openRiskDetail(riskId, "dashboard")}
        />
      );
    }

    if (effectiveSection === "plan") return (<div className="space-y-4"><AppHeading level="h1" variant="headingL">Kế hoạch giáo dục</AppHeading><CdsV2Center currentUser={adminProps.currentUser} users={adminProps.users} questions={adminProps.questions} topics={adminProps.topics} area="admin-plan" /></div>);
    if (effectiveSection === "exams") return (<div className="space-y-4">
          <AppHeading level="h1" variant="headingL">Kiểm tra</AppHeading>
          <AdminPanel key={`exams-${adminProps.questions.length}-${adminProps.exams.length}-${(adminProps.examAttempts || []).length}-${(adminProps.quizAttempts || []).length}`} {...adminProps} activeSection="exams" embedded />
          <CdsV2Center currentUser={adminProps.currentUser} users={adminProps.users} questions={adminProps.questions} topics={adminProps.topics} examAttempts={adminProps.examAttempts || []} area="admin-exams" />
        </div>);
    if (effectiveSection === "force") {
      return (
        <ForceManagement
          currentUser={adminProps.currentUser}
          users={adminProps.users}
          units={adminProps.units}
          topics={adminProps.topics}
          exams={adminProps.exams}
          progress={adminProps.progress}
          quizAttempts={adminProps.quizAttempts || []}
          examAttempts={adminProps.examAttempts || []}
          examAttemptsLoadState={adminProps.examAttemptsLoadState}
          onRetryExamAttempts={adminProps.onRetryExamAttempts}
          selectedLearnerId={workflow.selectedLearnerId}
          selectedCaseId={workflow.selectedCaseId}
          onUpdateUserStatus={adminProps.onUpdateUserStatus}
          onChangeUserRole={adminProps.onChangeUserRole}
          onChangeUserUnit={adminProps.onChangeUserUnit}
        />
      );
    }

    if (effectiveSection === "education") {
      return (
        <div className="space-y-4"><AppHeading level="h1" variant="headingL">Tổ chức giáo dục</AppHeading><CdsV2Center currentUser={adminProps.currentUser} users={adminProps.users} questions={adminProps.questions} topics={adminProps.topics} area="admin-education" /><details className="pixel-surface p-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Theo dõi tiến độ</summary><div className="mt-3"><PoliticalEducationCenter users={adminProps.users} topics={adminProps.topics} exams={adminProps.exams} questions={adminProps.questions} /></div></details></div>
      );
    }

    if (effectiveSection === "quality") {
      return (
        <div className="space-y-4"><AppHeading level="h1" variant="headingL">Chất lượng</AppHeading><PoliticalEducationQualityCenter
          user={adminProps.currentUser}
          users={adminProps.users}
          topics={adminProps.topics}
          progress={adminProps.progress}
          quizAttempts={adminProps.quizAttempts || []}
          examAttempts={adminProps.examAttempts || []}
          exams={adminProps.exams}
          examAttemptsLoadError={adminProps.examAttemptsLoadError}
          adminMode
        /><CdsV2Center currentUser={adminProps.currentUser} users={adminProps.users} questions={adminProps.questions} topics={adminProps.topics} examAttempts={adminProps.examAttempts || []} area="admin-quality" /></div>
      );
    }

    return (
      <div className="space-y-4">
        <div>
          <AppHeading level="h1" variant="headingL">{sectionTitle[effectiveSection]}</AppHeading>
        </div>
        <AdminPanel {...adminProps} activeSection={panelSection[effectiveSection]} embedded />
      </div>
    );
  };

  return (
    <div className="flex h-dvh min-h-dvh w-full min-w-0 max-w-full flex-col bg-[var(--app-color-bg)] text-[var(--app-color-text-primary)]" id="admin-command-shell">
      <header className="min-w-0 shrink-0 border-b border-white/10 bg-[var(--app-color-brand-primary-dark)] px-2 py-2 text-white sm:px-3 md:px-5" id="admin-command-topbar">
        <div className="mx-auto flex min-h-14 w-full min-w-0 max-w-[1440px] items-center justify-between gap-2 sm:gap-3">
          <div className="admin-top-brand flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] sm:h-11 sm:w-11 border border-[var(--app-color-on-dark-border)] bg-white/[.08] text-[var(--app-color-on-dark-accent)]">
              <span aria-hidden="true" className="inline-flex"><ShieldCheck size={22} /></span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-title font-extrabold uppercase leading-tight tracking-wide break-words [overflow-wrap:anywhere]">
                BAN CHQS XÃ YÊN THẾ
              </p>
              <AppCaption color="inverse" className="admin-top-user-unit leading-tight break-words [overflow-wrap:anywhere]">
                Trung tâm Giáo dục Chính trị số
              </AppCaption>
            </div>
          </div>

          <div className="admin-top-actions flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="admin-top-user hidden max-w-56 text-right lg:block">
              <AppCaption color="inverse" className="block font-bold">{adminProps.currentUser.fullName}</AppCaption>
              <Badge variant="inverse" className="mt-1">
                {roleLabelOf(adminProps.currentUser.role)}
              </Badge>
            </div>
            {onPreviewLearner && <Button type="button" variant="onDark" size="sm" onClick={onPreviewLearner} aria-label="Xem trước giao diện người học" className="w-11 min-w-11 shrink-0 !px-0 lg:w-auto lg:!px-3.5" leftIcon={<Eye size={20} aria-hidden="true" />}><span className="hidden lg:inline">Xem trước người học</span></Button>}
            <Button
              type="button"
              variant="onDark"
              size="sm"
              onClick={onLogout}
              aria-label="Đăng xuất"
              className="w-11 min-w-11 shrink-0 !px-0 sm:w-auto sm:!px-3.5"
              leftIcon={<LogOut size={20} aria-hidden="true" />}
            >
              <span className="hidden sm:inline">Đăng xuất</span>
            </Button>
          </div>
        </div>
      </header>
      {topBanner}
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        Khu vực quản trị: {{ overview: "Tổng quan", plan: "Kế hoạch", education: "Tổ chức giáo dục", exams: "Kiểm tra", force: "Người học", quality: "Chất lượng", reports: "Báo cáo", system: "Quản trị" }[effectiveSection]}
      </p>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row">
        <AdminCommandNav
          active={effectiveSection}
          allowedSections={allowedSections}
          onChange={next => selectSection(next, next === "force" ? "force" : next === "quality" ? "quality" : next === "reports" ? "reports" : "dashboard")}
        />
        <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain" id="admin-command-main">
          <div className="mx-auto w-full min-w-0 max-w-[1440px] p-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-5 lg:p-8">
            {renderSection()}
          </div>
        </main>
      </div>
    </div>
  );
}
