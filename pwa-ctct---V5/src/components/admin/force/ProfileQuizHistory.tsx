import React from "react";
import { AnalyticsEventRecord } from "../../../services/analyticsService";
import { AppCaption, AppHeading, EmptyState } from "../../ui";
import { eventTime } from "./forceUtils";
import { activityResourceLabel } from "../../../utils/statusLabels";
import { formatViScore } from "../../../utils/display";
import type { ProfileHistoryEntry } from "../../../utils/learnerProfile";

// Cùng nguồn với Tóm tắt chỉ huy/Ma trận rủi ro: lịch sử chính thức +
// thi thử từ buildLearnerProfile (examHistory) hiển thị cùng khối với
// ôn tập QUIZ_SUBMIT. Trước đây khối này chỉ đọc sự kiện ôn tập nên
// tóm tắt có TB từ 4 lượt thi thử mà lịch sử vẫn báo "Chưa có".
export default function ProfileQuizHistory({ events, examHistory = [] }: { events: AnalyticsEventRecord[]; examHistory?: ProfileHistoryEntry[] }) {
  const quizRows = events.filter(event => event.eventType === "QUIZ_SUBMIT");
  const examRows = [...examHistory].sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")));
  const mockCount = examRows.filter(e => e.kind === "mock").length;
  const officialCount = examRows.filter(e => e.kind === "official").length;
  const truncated = events.length >= 100;
  return <section className="pixel-surface-flat p-3">
    <AppHeading level="h3" variant="title">Lịch sử kiểm tra/ôn tập</AppHeading>
    <AppCaption className="mt-1 block">Cùng nguồn với tóm tắt hồ sơ: {officialCount} lượt chính thức (gồm kiểm tra lại) · {mockCount} lượt thi thử · {quizRows.length} lượt ôn tập. Kiểm tra/thi thử: mọi lượt máy chủ đã ghi nhận; ôn tập: 30 ngày gần nhất{truncated ? " — đã chạm giới hạn 100 sự kiện đã tải, số ôn tập là tối thiểu, chưa gồm sự kiện cũ hơn" : ""}.</AppCaption>
    {examRows.length || quizRows.length ? <div className="mt-2 space-y-2">
      {examRows.map(entry => <div key={entry.id} className="rounded-xl bg-[var(--app-color-surface-soft)] p-2">
        <p className="font-semibold">{entry.typeLabel} · {entry.title}</p>
        <AppCaption>{entry.score == null ? "Chưa có điểm" : formatViScore(entry.score)}{entry.classification ? ` · ${entry.classification}` : ""} · {eventTime({ createdAt: entry.submittedAt } as any)}</AppCaption>
      </div>)}
      {quizRows.map(event => <div key={event.eventId} className="rounded-xl bg-[var(--app-color-surface-soft)] p-2">
        <p className="font-semibold">Ôn tập · {activityResourceLabel(event.resourceTitle) || "Bài ôn tập"}</p>
        <AppCaption>{event.score == null ? "Chưa có điểm" : formatViScore(event.score)} · {eventTime(event)}</AppCaption>
      </div>)}
    </div> : <EmptyState className="mt-2" title="Chưa có lịch sử kiểm tra/ôn tập" />}
  </section>;
}
