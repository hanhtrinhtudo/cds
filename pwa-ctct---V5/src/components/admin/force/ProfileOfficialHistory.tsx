import React, { useMemo } from "react";
import { Exam, ExamAttempt, User } from "../../../types";
import { attemptIdentityKeys, officialAttempts } from "../../../utils/assessment";
import { buildLearnerProfile } from "../../../utils/learnerProfile";
import type { LoadState } from "../../../utils/loadState";
import { Alert, AppCaption, AppHeading, Badge, Button, EmptyState, Skeleton } from "../../ui";
import { formatViNumber, formatViPercent, formatViScore } from "../../../utils/display";
import { classificationLabel } from "../../../utils/statusLabels";

const fmtScore = (value: number | null | undefined) =>
  value === null || value === undefined ? "--" : formatViScore(value);
const fmtDelta = (value: number | null | undefined) =>
  value === null || value === undefined ? "--" : formatViNumber(value, 1);
const fmtDate = (value: string) => {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? new Date(time).toLocaleString("vi-VN") : "Chưa ghi thời gian";
};

/**
 * BUG-B3-05: lịch sử chính thức trong Hồ sơ học tập điện tử v2 lấy từ
 * cùng nguồn examAttempts (assessment_results) và cùng bộ tổng hợp hồ sơ
 * với Kiểm tra/Chất lượng/Báo cáo, lọc đúng userId của học viên được chọn
 * — không dùng lịch sử của tài khoản Admin đang đăng nhập, không suy từ
 * sự kiện analytics QUIZ_SUBMIT (ôn tập).
 */
export default function ProfileOfficialHistory({ user, exams = [], examAttempts = [], loadState, onRetry, canView = true }: {
  user: User;
  exams?: Exam[];
  examAttempts?: ExamAttempt[];
  loadState?: LoadState<ExamAttempt[]>;
  onRetry?: () => void | Promise<void>;
  canView?: boolean;
}) {
  const profile = useMemo(
    () => buildLearnerProfile({ userId: user.id, exams, examAttempts }),
    [user.id, exams, examAttempts]
  );
  const rows = useMemo(
    () => [...profile.officialResults].sort((a, b) => String(a.submittedAt || "").localeCompare(String(b.submittedAt || ""))),
    [profile.officialResults]
  );
  // Lượt gốc được nhận diện qua liên kết baseline của lượt kiểm tra lại
  // (baseline có thể trỏ bằng ResultID trong khi id hiển thị là AttemptID).
  const baselineKeys = useMemo(() => {
    const raw = officialAttempts(examAttempts, [user.id], { exams });
    const keys = new Set<string>();
    raw.filter((a: any) => a.baselineAttemptId).forEach((a: any) => keys.add(String(a.baselineAttemptId)));
    const entryKeys = new Map<string, string[]>();
    raw.forEach((a: any) => entryKeys.set(String(a.id), attemptIdentityKeys(a)));
    return { keys, entryKeys };
  }, [examAttempts, exams, user.id]);
  const isBaseline = (entryId: string) =>
    (baselineKeys.entryKeys.get(entryId) || [entryId]).some(key => baselineKeys.keys.has(key));
  const latestRetest = profile.retests[0];

  if (!canView) {
    return <section className="pixel-surface-flat p-3" id="profile-official-history">
      <AppHeading level="h3" variant="title">Lịch sử kiểm tra chính thức</AppHeading>
      <Alert className="mt-2" variant="warning" title="Không có quyền truy cập" description="Hồ sơ này nằm ngoài phạm vi quản lý của tài khoản hiện tại." />
    </section>;
  }

  const status = loadState?.status;
  const loading = status === "loading" && !rows.length;
  const failed = status === "error" && !rows.length;
  const stale = status === "stale";

  return <section className="pixel-surface-flat p-3" id="profile-official-history">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <AppHeading level="h3" variant="title">Lịch sử kiểm tra chính thức</AppHeading>
        <AppCaption>Kết quả chính thức của {user.fullName}, gồm lượt gốc và lượt kiểm tra lại sau bồi dưỡng.</AppCaption>
      </div>
      {(failed || stale) && onRetry && <Button size="sm" variant="secondary" onClick={() => void onRetry()}>Tải lại</Button>}
    </div>

    {loading && <div className="mt-3 space-y-2"><Skeleton variant="list" /><AppCaption>Đang tải lịch sử kiểm tra chính thức…</AppCaption></div>}
    {failed && <Alert className="mt-3" variant="danger" title="Chưa tải được lịch sử kiểm tra" description="Chưa xác định được kết quả của học viên; trạng thái này không đồng nghĩa chưa có lượt kiểm tra nào." />}
    {stale && <Alert className="mt-3" variant="warning" title={loadState?.error ? "Chưa tải được bản mới nhất" : "Đang tải lại lịch sử kiểm tra"} description={rows.length ? "Đang hiển thị dữ liệu đã tải trước đó." : "Chưa có dữ liệu đã tải trước đó để hiển thị."} />}

    {!loading && !failed && <>
      {rows.length ? <>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[["Lượt kiểm tra", String(profile.summary.officialCount)],
            ["Điểm trung bình", fmtScore(profile.summary.officialAverage)],
            ["Tỷ lệ đạt", profile.summary.officialPassRate === null ? "--" : formatViPercent(profile.summary.officialPassRate, 1)],
            ["Chênh lệch sau bồi dưỡng", latestRetest?.delta === null || latestRetest?.delta === undefined ? "--" : `${latestRetest.delta > 0 ? "+" : ""}${fmtDelta(latestRetest.delta)}`]
          ].map(([label, value]) => <div key={label} className="rounded-xl bg-[var(--app-color-surface-soft)] p-2">
            <AppCaption>{label}</AppCaption><p className="mt-1 font-extrabold">{value}</p>
          </div>)}
        </div>
        <div className="mt-3 space-y-2">
          {rows.map(entry => {
            const retest = entry.isRetest ? profile.retests.find(item => item.id === entry.id) : undefined;
            const label = entry.isRetest ? "Lượt kiểm tra lại" : isBaseline(entry.id) ? "Lượt gốc" : "Lượt kiểm tra";
            return <article key={entry.id} className="rounded-xl bg-[var(--app-color-surface-soft)] p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-extrabold">{label} · {entry.title}</p>
                  <AppCaption>{fmtDate(entry.submittedAt)}{entry.topicTitle ? ` · ${entry.topicTitle}` : ""}</AppCaption>
                </div>
                <Badge variant={entry.passed ? "success" : "danger"}>{entry.classification ? classificationLabel(entry.classification) : entry.passed ? "Đạt" : "Không đạt"}</Badge>
              </div>
              <p className="mt-2 font-extrabold">{fmtScore(entry.score)}</p>
              {entry.isRetest && <AppCaption className="mt-1 block">
                {retest?.comparable
                  ? `Liên kết lượt gốc ${fmtScore(retest.baselineScore)} · Chênh lệch ${retest.delta !== null && retest.delta > 0 ? "+" : ""}${fmtDelta(retest.delta)} · Kết quả gốc giữ nguyên.`
                  : "Đã liên kết nhiệm vụ bồi dưỡng; chưa đủ dữ liệu để tính chênh lệch."}
              </AppCaption>}
            </article>;
          })}
        </div>
      </> : !stale && <EmptyState className="mt-3" title="Chưa có lịch sử kiểm tra chính thức" description="Học viên chưa có lượt kiểm tra chính thức nào được máy chủ ghi nhận." />}
    </>}
  </section>;
}
