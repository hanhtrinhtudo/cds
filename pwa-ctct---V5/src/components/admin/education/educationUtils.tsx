import React from "react";
import { Bot, BookOpenCheck, ClipboardCheck, Newspaper, RotateCcw } from "lucide-react";
import { Exam, LearningTopic, Question, User, UserRole } from "../../../types";
import { EducationDashboardSpec } from "./educationTypes";
import { activityResourceLabel, activityTypeLabel } from "../../../utils/statusLabels";
import { displayPersonName, formatViScore } from "../../../utils/display";

interface BuildEducationSpecsInput {
  users: User[];
  topics: LearningTopic[];
  exams: Exam[];
  questions: Question[];
  analyticsLoading?: boolean;
  analyticsAvailable?: boolean;
  analyticsEvents?: any[];
  analyticsSummary?: any;
  range?: "today" | "7d" | "30d";
}

const analyticsHelper = "Từ dữ liệu học tập đã ghi nhận";
const unavailableHelper = "Chưa đủ dữ liệu để xác nhận";

export const eventsOf = (events: any[], types: string[]) =>
  events.filter(event => types.includes(String(event.eventType || "")));

export const uniqueUserCount = (events: any[]) =>
  new Set(events.map(event => event.userId || event.UserID).filter(Boolean)).size;

export const averageScore = (events: any[]) => {
  const scores = events
    .map(event => event.score ?? event.Score)
    .filter(score => score !== null && score !== undefined && score !== "")
    .map(score => Number(score))
    .filter(score => Number.isFinite(score) && score >= 0 && score <= 10);

  if (!scores.length) return undefined;

  return Number((scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1));
};

export const topResources = (events: any[], limit = 5) => {
  const map = new Map<string, { title: string; count: number }>();

  events.forEach(event => {
    const key =
      String(event.resourceId || event.ResourceID || event.resourceTitle || event.ResourceTitle || "unknown");

    const title = activityResourceLabel(
      event.resourceTitle || event.ResourceTitle || event.resourceId || event.ResourceID
    );

    const current = map.get(key) || { title, count: 0 };
    current.count += 1;
    map.set(key, current);
  });

  return Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
};

export const recentEvents = (events: any[], limit = 5) =>
  [...events]
    .sort((a, b) => {
      const at = new Date(a.createdAt || a.CreatedAt || a.clientTime || a.ClientTime || 0).getTime();
      const bt = new Date(b.createdAt || b.CreatedAt || b.clientTime || b.ClientTime || 0).getTime();
      return bt - at;
    })
    .slice(0, limit);

export const usersWithoutEvent = (users: User[], events: any[]) => {
  const activeUserIds = new Set(
    events.map(event => String(event.userId || event.UserID || "")).filter(Boolean)
  );

  return users.filter(user => user.role === UserRole.MEMBER && !activeUserIds.has(String(user.id))).length;
};

const toRanking = (items: Array<{ title: string; count: number }>) =>
  items.map((item, index) => ({
    id: item.title,
    rank: index + 1,
    title: item.title,
    value: item.count,
    helper: `${item.count} lượt`
  }));

const toActivities = (events: any[]) =>
  recentEvents(events, 5).map((event, index) => ({
    id: String(event.eventId || event.EventID || `${event.eventType}-${index}`),
    title: event.resourceTitle || event.ResourceTitle
      ? activityResourceLabel(event.resourceTitle || event.ResourceTitle)
      : activityTypeLabel(event.eventType, "Hoạt động"),
    description: displayPersonName(
      event.fullName || event.FullName,
      event.username || event.Username
    ),
    time: String(event.createdAt || event.CreatedAt || event.clientTime || event.ClientTime || "")
  }));

export function buildEducationDashboardSpecs({
  users,
  topics,
  exams,
  questions,
  analyticsLoading = false,
  analyticsAvailable = false,
  analyticsEvents = []
}: BuildEducationSpecsInput): EducationDashboardSpec[] {
  const learnerCount = users.filter(user => user.role === UserRole.MEMBER).length;
  const requiredTopicCount = topics.filter(topic => topic.required).length;

  const learningEvents = eventsOf(analyticsEvents, [
    "OPEN_TOPIC",
    "READ_PROGRESS",
    "MARK_COMPLETE",
    "BOOKMARK_ADD",
    "BOOKMARK_REMOVE"
  ]);

  const completedEvents = eventsOf(analyticsEvents, ["MARK_COMPLETE"]);

  const quizEvents = eventsOf(analyticsEvents, [
    "QUIZ_START",
    "QUIZ_SUBMIT"
  ]);

  const quizSubmitEvents = eventsOf(analyticsEvents, ["QUIZ_SUBMIT"]);

  const reviewEvents = eventsOf(analyticsEvents, [
    "REVIEW_OPEN",
    "REVIEW_COMPLETE"
  ]);

  const reviewCompleteEvents = eventsOf(analyticsEvents, ["REVIEW_COMPLETE"]);

  const aiEvents = eventsOf(analyticsEvents, [
    "AI_OPEN",
    "AI_PROMPT",
    "AI_RESPONSE"
  ]);

  const aiPromptEvents = eventsOf(analyticsEvents, ["AI_PROMPT"]);

  const newsEvents = eventsOf(analyticsEvents, ["NEWS_VIEW"]);

  const weakContent = topResources(
    quizSubmitEvents.filter(event => Number(event.score ?? event.Score) < 6),
    2
  );

  const weakQuizLearners = new Set(
    quizSubmitEvents
      .filter(event => Number(event.score ?? event.Score) < 6)
      .map(event => String(event.userId || event.UserID || ""))
      .filter(Boolean)
  ).size;

  const base = {
    analyticsAvailable,
    loading: analyticsLoading
  };

  return [
    {
      ...base,
      id: "learning",
      title: "Tiến độ học",
      subtitle: "Theo dõi tiến độ học tập theo học viên, chuyên đề và đơn vị.",
      badge: analyticsAvailable ? "Đã có dữ liệu phân tích" : "Chưa có dữ liệu phân tích",
      icon: <BookOpenCheck size={22} />,
      kpis: [
        { id: "totalLearners", label: "Tổng học viên", value: learnerCount, helper: "Từ danh sách tài khoản", tone: "info" },
        { id: "learningEvents", label: "Hoạt động học", value: analyticsAvailable ? learningEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "activeLearners", label: "Người học hoạt động", value: analyticsAvailable ? uniqueUserCount(learningEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "completed", label: "Hoàn thành", value: analyticsAvailable ? completedEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "slowLearners", label: "Chưa có hoạt động học", value: analyticsAvailable ? usersWithoutEvent(users, learningEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper, tone: "warning" },
        { id: "requiredTopics", label: "Chuyên đề bắt buộc", value: requiredTopicCount, helper: "Bắt buộc trong danh mục học tập gộp chuyên đề gốc và bài giảng/học liệu đã phát hành", tone: "info" }
      ],
      trends: topResources(learningEvents, 2).length
        ? topResources(learningEvents, 2).map(item => ({
            id: item.title,
            title: item.title,
            description: "Chuyên đề có nhiều hoạt động học.",
            value: item.count
          }))
        : [
            { id: "topicCompletion", title: "Chuyên đề nổi bật", description: "Hiển thị khi có tiến độ theo chuyên đề.", value: "--" },
            { id: "unitCompletion", title: "Đơn vị học tập", description: "Hiển thị khi có tiến độ theo đơn vị.", value: "--" }
          ],
      rankings: analyticsAvailable ? toRanking(topResources(learningEvents, 5)) : [],
      activities: analyticsAvailable ? toActivities(learningEvents) : [],
      drillDownTitle: "Theo dõi, bồi dưỡng",
      drillDownDescription: "Xác định học viên chưa học, học chậm và chuyên đề cần tổ chức bồi dưỡng.",
      emptyTitle: analyticsAvailable ? "Chưa có hoạt động học" : "Chưa có dữ liệu phân tích",
      emptyDescription: analyticsAvailable
        ? "Chưa ghi nhận sự kiện học tập trong khoảng thời gian đã chọn."
        : "Chưa có dữ liệu tiến độ học để theo dõi, bồi dưỡng."
    },
    {
      ...base,
      id: "exam",
      title: "Luyện tập",
      subtitle: "Theo dõi lượt luyện tập, điểm luyện tập và nội dung cần củng cố; không phải kết quả kiểm tra chính thức.",
      badge: analyticsAvailable ? "Đã có dữ liệu phân tích" : "Chưa có dữ liệu phân tích",
      icon: <ClipboardCheck size={22} />,
      kpis: [
        { id: "quizEvents", label: "Hoạt động luyện tập", value: analyticsAvailable ? quizEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "submissions", label: "Lượt luyện tập", value: analyticsAvailable ? quizSubmitEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        {
          id: "averageScore",
          label: "Điểm luyện tập TB",
          value: analyticsAvailable && averageScore(quizSubmitEvents) !== undefined ? formatViScore(averageScore(quizSubmitEvents)) : "--",
          helper: analyticsAvailable ? analyticsHelper : unavailableHelper
        },
        { id: "recentExams", label: "Kỳ kiểm tra", value: exams.length, helper: "Từ danh sách kỳ kiểm tra", tone: "info" },
        { id: "weakLearners", label: "Học viên cần bồi dưỡng", value: analyticsAvailable ? weakQuizLearners : "--", helper: analyticsAvailable ? "Có lượt luyện tập dưới 6 điểm" : unavailableHelper, tone: "warning" },
        { id: "activeLearners", label: "Người tham gia", value: analyticsAvailable ? uniqueUserCount(quizEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper }
      ],
      trends: weakContent.length
        ? weakContent.map(item => ({
            id: item.title,
            title: item.title,
            description: "Nội dung có lượt luyện tập dưới 6 điểm, cần tổ chức ôn tập và bồi dưỡng.",
            value: item.count
          }))
        : [
            { id: "recentExamList", title: "Kỳ kiểm tra gần đây", description: "Số liệu sẽ hiển thị khi có kết quả kiểm tra được ghi nhận.", value: exams.length },
            { id: "topicStatistics", title: "Thống kê chủ đề", description: "Thống kê theo chủ đề/câu hỏi cần dữ liệu kết quả.", value: "--" }
          ],
      rankings: analyticsAvailable ? toRanking(topResources(quizSubmitEvents, 5)) : [],
      activities: analyticsAvailable ? toActivities(quizEvents) : [],
      drillDownTitle: "Nội dung cần củng cố",
      drillDownDescription: "Xác định học viên điểm luyện tập thấp và nội dung còn yếu để giao ôn tập, bồi dưỡng.",
      emptyTitle: analyticsAvailable ? "Chưa có dữ liệu luyện tập" : "Chưa có dữ liệu phân tích",
      emptyDescription: analyticsAvailable
        ? "Chưa ghi nhận lượt luyện tập trong khoảng thời gian đã chọn."
        : "Không hiển thị số liệu khi chưa có dữ liệu phân tích hợp lệ."
    },
    {
      ...base,
      id: "review",
      title: "Ôn tập",
      subtitle: "Theo dõi tần suất ôn tập, chủ đề được xem lại và nhóm học viên chưa ôn.",
      badge: analyticsAvailable ? "Đã có dữ liệu phân tích" : "Chưa có dữ liệu phân tích",
      icon: <RotateCcw size={22} />,
      kpis: [
        { id: "reviewSessions", label: "Lượt ôn tập", value: analyticsAvailable ? reviewEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "reviewComplete", label: "Hoàn thành ôn", value: analyticsAvailable ? reviewCompleteEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "reviewUsers", label: "Người ôn tập", value: analyticsAvailable ? uniqueUserCount(reviewEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "withoutReview", label: "Chưa ôn tập", value: analyticsAvailable ? usersWithoutEvent(users, reviewEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper, tone: "warning" },
        { id: "mostReviewed", label: "Chủ đề ôn nhiều", value: analyticsAvailable ? topResources(reviewEvents, 1)[0]?.count ?? "--" : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "questionBank", label: "Ngân hàng câu hỏi", value: questions.length, helper: "Từ ngân hàng câu hỏi", tone: "info" }
      ],
      trends: topResources(reviewEvents, 2).length
        ? topResources(reviewEvents, 2).map(item => ({
            id: item.title,
            title: item.title,
            description: "Chủ đề được ôn tập nhiều.",
            value: item.count
          }))
        : [
            { id: "mostReviewedTopics", title: "Chủ đề ôn nhiều", description: "Cần dữ liệu ôn tập để xác định chủ đề được ôn nhiều.", value: "--" },
            { id: "reviewFrequency", title: "Tần suất ôn tập", description: "Cần dữ liệu ôn tập được ghi nhận để tính tần suất.", value: "--" }
          ],
      rankings: analyticsAvailable ? toRanking(topResources(reviewEvents, 5)) : [],
      activities: analyticsAvailable ? toActivities(reviewEvents) : [],
      drillDownTitle: "Theo dõi ôn tập",
      drillDownDescription: "Khu vực phân tích tần suất ôn, chủ đề và học viên chưa xem lại.",
      emptyTitle: analyticsAvailable ? "Chưa có dữ liệu ôn tập" : "Chưa có dữ liệu phân tích",
      emptyDescription: analyticsAvailable
        ? "Chưa ghi nhận hoạt động ôn tập trong khoảng thời gian đã chọn."
        : "Dữ liệu ôn tập sẽ hiển thị khi có hoạt động ôn tập được ghi nhận."
    },
    {
      ...base,
      id: "ai",
      title: "Trợ lý học tập",
      subtitle: "Theo dõi mức độ sử dụng trợ lý học tập theo chủ đề và học viên.",
      badge: analyticsAvailable ? "Đã có dữ liệu phân tích" : "Chưa có dữ liệu phân tích",
      icon: <Bot size={22} />,
      kpis: [
        { id: "aiEvents", label: "Hoạt động trợ lý học tập", value: analyticsAvailable ? aiEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "questions", label: "Lượt hỏi trợ lý", value: analyticsAvailable ? aiPromptEvents.length : "--", helper: analyticsAvailable ? "Không hiển thị nội dung hỏi" : unavailableHelper },
        { id: "activeUsers", label: "Người dùng trợ lý", value: analyticsAvailable ? uniqueUserCount(aiEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "topAskedTopics", label: "Chủ đề hỏi nhiều", value: analyticsAvailable ? topResources(aiPromptEvents, 1)[0]?.count ?? "--" : "--", helper: analyticsAvailable ? "Chỉ thống kê chủ đề, không hiển thị nội dung hỏi" : unavailableHelper },
        { id: "unknownTopics", label: "Chủ đề chưa phân loại", value: "--", helper: "Cần bổ sung phân loại chủ đề", tone: "warning" }
      ],
      trends: topResources(aiPromptEvents, 2).length
        ? topResources(aiPromptEvents, 2).map(item => ({
            id: item.title,
            title: item.title,
            description: "Nhóm chủ đề được hỏi nhiều qua trợ lý học tập.",
            value: item.count
          }))
        : [
            { id: "askedTopics", title: "Chủ đề hỏi nhiều", description: "Chỉ thống kê chủ đề, không hiển thị nội dung hỏi.", value: "--" },
            { id: "unknownTopicSignals", title: "Chủ đề chưa phân loại", description: "Chủ đề chưa phân loại cần được rà soát, bổ sung danh mục.", value: "--" }
          ],
      rankings: analyticsAvailable ? toRanking(topResources(aiPromptEvents, 5)) : [],
      activities: analyticsAvailable ? toActivities(aiEvents) : [],
      drillDownTitle: "Nhu cầu hỗ trợ học tập",
      drillDownDescription: "Khu vực xem nhóm chủ đề hỏi trợ lý học tập và học viên sử dụng nhiều.",
      emptyTitle: analyticsAvailable ? "Chưa có dữ liệu trợ lý học tập" : "Chưa có dữ liệu phân tích",
      emptyDescription: analyticsAvailable
        ? "Chưa ghi nhận hoạt động trợ lý học tập trong khoảng thời gian đã chọn."
        : "Chưa có dữ liệu phân tích hoạt động trợ lý học tập."
    },
    {
      ...base,
      id: "news",
      title: "Tin tức",
      subtitle: "Theo dõi lượt đọc tin, chuyên mục được quan tâm và nội dung chưa đọc.",
      badge: analyticsAvailable ? "Đã có dữ liệu phân tích" : "Chưa có dữ liệu phân tích",
      icon: <Newspaper size={22} />,
      kpis: [
        { id: "newsViewed", label: "Lượt đọc tin", value: analyticsAvailable ? newsEvents.length : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "readers", label: "Người đọc tin", value: analyticsAvailable ? uniqueUserCount(newsEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "mostRead", label: "Tin/chuyên mục nổi bật", value: analyticsAvailable ? topResources(newsEvents, 1)[0]?.count ?? "--" : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper },
        { id: "unreadNews", label: "Chưa đọc tin", value: analyticsAvailable ? usersWithoutEvent(users, newsEvents) : "--", helper: analyticsAvailable ? analyticsHelper : unavailableHelper, tone: "warning" },
        { id: "latestNews", label: "Tin mới", value: analyticsAvailable ? recentEvents(newsEvents, 1).length : "--", helper: analyticsAvailable ? analyticsHelper : "Chưa có dữ liệu đọc tin" }
      ],
      trends: topResources(newsEvents, 2).length
        ? topResources(newsEvents, 2).map(item => ({
            id: item.title,
            title: item.title,
            description: "Tin hoặc chuyên mục được đọc nhiều.",
            value: item.count
          }))
        : [
            { id: "categories", title: "Chuyên mục đọc nhiều", description: "Cần dữ liệu đọc tin để tổng hợp chuyên mục đọc nhiều.", value: "--" },
            { id: "unread", title: "Tin chưa đọc", description: "Cần dữ liệu người đọc để xác định tin chưa đọc.", value: "--" }
          ],
      rankings: analyticsAvailable ? toRanking(topResources(newsEvents, 5)) : [],
      activities: analyticsAvailable ? toActivities(newsEvents) : [],
      drillDownTitle: "Theo dõi thông tin, định hướng",
      drillDownDescription: "Khu vực phân tích lượt đọc theo tin, chuyên mục và đơn vị.",
      emptyTitle: analyticsAvailable ? "Chưa có dữ liệu đọc tin" : "Chưa có dữ liệu phân tích",
      emptyDescription: analyticsAvailable
        ? "Chưa ghi nhận lượt đọc tin trong khoảng thời gian đã chọn."
        : "Lượt đọc tin sẽ hiển thị khi có dữ liệu đọc tin được ghi nhận."
    }
  ];
}