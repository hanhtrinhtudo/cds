import React, { useEffect, useState } from "react";
import { User } from "../../../types";
import { analyticsService } from "../../../services/analyticsService";
import { apiClient } from "../../../services/apiClient";
import { AppCaption, AppHeading, Chip } from "../../ui";
import ApprovalQueue from "./ApprovalQueue";
import ElectronicLearningProfileV2 from "./ElectronicLearningProfileV2";
import ForceOverview from "./ForceOverview";
import { ForceSharedProps, ForceTab } from "./forceTypes";
import PersonnelRoster from "./PersonnelRoster";
import MilitiaManagement from "./MilitiaManagement";
import RolePermissionPanel from "./RolePermissionPanel";
import { permissionService } from "../../../services/permissionService";
import { resolveUserUnitName } from "../../../utils/unitCatalog";

const tabs: Array<{ id: ForceTab; label: string; prominent?: boolean }> = [
  { id: "militia", label: "Dân quân Yên Thế", prominent: true },
  { id: "militia_accounts", label: "Tạo tài khoản", prominent: true },
  { id: "overview", label: "Tổng quan" }, { id: "roster", label: "Quân số" },
  { id: "profile", label: "Hồ sơ" }, { id: "approval", label: "Phê duyệt" },
  { id: "permissions", label: "Phân quyền" }
];

export default function ForceManagement(props: ForceSharedProps & { initialTab?: ForceTab; selectedLearnerId?: string; selectedCaseId?: string }) {
  const [tab, setTab] = useState<ForceTab>(props.initialTab || "militia");
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [analytics, setAnalytics] = useState({ loading: true, available: false, activityToday: undefined as number | undefined });
  useEffect(() => { if (props.initialTab) setTab(props.initialTab); }, [props.initialTab]);
  useEffect(() => {
    if (!props.selectedLearnerId) return;
    setSelectedUser(props.users.find(user => user.id === props.selectedLearnerId) || null);
    setTab("profile");
  }, [props.selectedLearnerId, props.users]);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const token = apiClient.getAuthToken();
      if (!token) { if (!cancelled) setAnalytics({ loading: false, available: false, activityToday: undefined }); return; }
      try {
        const health = await analyticsService.health(token);
        if (!analyticsService.isSupported(health)) throw new Error("unsupported");
        const summary = await analyticsService.getAdminSummary(token, { range: "today" });
        if (!cancelled) setAnalytics({ loading: false, available: true, activityToday: summary.activeToday ?? summary.loggedInToday });
      } catch { if (!cancelled) setAnalytics({ loading: false, available: false, activityToday: undefined }); }
    };
    void load(); return () => { cancelled = true; };
  }, []);
  const openProfile = (user: User) => { setSelectedUser(user); setTab("profile"); };
  // Hồ sơ chỉ mở cho học viên còn trong phạm vi quân số hiện tại; học viên
  // ngoài phạm vi (kể cả mã cũ sau tải lại/đổi phiên) không hiển thị dữ liệu.
  const scopedSelectedUser = selectedUser ? props.users.find(user => user.id === selectedUser.id) || null : null;
  // Nhất quán ma trận phân quyền: giảng viên xem tổng hợp lực lượng nhưng
  // không quản lý quân số/phân quyền; phê duyệt theo quyền riêng.
  const appRole = permissionService.roleOf(props.currentUser || null);
  const canManageRoster = ["admin", "political_officer", "leader"].includes(appRole);
  const visibleTabs = tabs.filter(item => {
    if (item.id === "approval") return permissionService.canApproveAccounts(props.currentUser || null);
    if (["roster", "profile", "permissions"].includes(item.id)) return canManageRoster;
    return true;
  });
  const effectiveTab = visibleTabs.some(item => item.id === tab) ? tab : "militia";
  const unitName = (user: User) => resolveUserUnitName(user, props.units);
  return <div className="space-y-4" id="force-management">
    <div><AppCaption overline>Quản lý lực lượng</AppCaption><AppHeading level="h1" variant="headingL">Quản lý lực lượng</AppHeading><AppCaption>Dân quân theo thôn/bản, tạo tài khoản, quân số, hồ sơ học tập, phê duyệt và phân quyền trong một đầu mối.</AppCaption></div>
    <nav aria-label="Chức năng quản lý lực lượng" className="no-scrollbar flex gap-2 overflow-x-auto pb-1">{visibleTabs.map(item => <Chip key={item.id} selected={effectiveTab === item.id} onClick={() => setTab(item.id)} className={item.prominent ? "border-[var(--app-color-brand-primary)] font-extrabold shadow-sm" : ""}>{item.label}</Chip>)}</nav>
    {(effectiveTab === "militia" || effectiveTab === "militia_accounts") && <MilitiaManagement key={effectiveTab} currentUser={props.currentUser} users={props.users} topics={props.topics} exams={props.exams || []} progress={props.progress} quizAttempts={props.quizAttempts || []} examAttempts={props.examAttempts || []} initialSubtab={effectiveTab === "militia_accounts" ? "import" : "overview"} />}
    {effectiveTab === "overview" && <ForceOverview users={props.users} units={props.units} analyticsLoading={analytics.loading} analyticsAvailable={analytics.available} activityToday={analytics.activityToday} />}
    {effectiveTab === "roster" && <PersonnelRoster currentUser={props.currentUser} users={props.users} units={props.units} onOpenProfile={openProfile} onUpdateUserStatus={props.onUpdateUserStatus} onChangeUserRole={props.onChangeUserRole} onChangeUserUnit={props.onChangeUserUnit} />}
    {effectiveTab === "profile" && (scopedSelectedUser ? <ElectronicLearningProfileV2 user={scopedSelectedUser} progress={props.progress} topics={props.topics} exams={props.exams || []} examAttempts={props.examAttempts || []} examAttemptsLoadState={props.examAttemptsLoadState} onRetryExamAttempts={props.onRetryExamAttempts} canViewProfile={canManageRoster} unitName={unitName(scopedSelectedUser)} selectedCaseId={props.selectedCaseId} onBack={() => setTab("roster")} /> : props.selectedLearnerId ? <div className="pixel-surface-flat p-3"><AppHeading level="h2" variant="title">Không tìm thấy học viên</AppHeading><AppCaption>Mã học viên: {props.selectedLearnerId}. Kiểm tra đồng bộ quân số hoặc mở hồ sơ từ danh sách.</AppCaption></div> : <PersonnelRoster currentUser={props.currentUser} users={props.users} units={props.units} onOpenProfile={openProfile} onUpdateUserStatus={props.onUpdateUserStatus} onChangeUserRole={props.onChangeUserRole} onChangeUserUnit={props.onChangeUserUnit} />)}
    {effectiveTab === "approval" && <ApprovalQueue users={props.users} canApprove={permissionService.canApproveAccounts(props.currentUser || null)} onUpdateUserStatus={props.onUpdateUserStatus} />}
    {effectiveTab === "permissions" && <RolePermissionPanel />}
  </div>;
}
