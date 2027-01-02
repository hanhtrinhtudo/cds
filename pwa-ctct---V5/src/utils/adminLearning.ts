import { LearningStatus, type LearningProgress, type QuizAttempt } from "../types";
import type { ReviewPack } from "../services/reviewService";
import { pickReflection, reflectionState } from "./learnerHome";

/**
 * WP01 final blocker: Report reads analytics + server review packs, while
 * Force/Learner/Quality/Overview read progress + quizAttempts. On the test
 * backend adminLearningData returns reviews=4 but progress=0/attempts=0
 * (material self-checks persisted only as review packs), so those screens
 * showed 0%/--/10 and no weak content. Derive the missing rows from the
 * same server evidence — never invent completion: a lesson completes only
 * with a currently-reviewed reflection plus a valid self-check >= 6/10
 * (or an existing completed progress row, preserved by merge).
 */
const normTitle = (v: any) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLocaleLowerCase("vi").replace(/[^a-z0-9]+/g, " ").trim();
const validPack = (r: any) => {
  const total = Number(r?.total ?? r?.Total), correct = Number(r?.correct ?? r?.Correct),
    wrong = Number(r?.wrong ?? r?.Wrong), skip = Number((r?.skip ?? r?.Skip) || 0),
    score = Number(r?.score ?? r?.Score);
  return total > 0 && correct >= 0 && wrong >= 0 && skip >= 0 &&
    correct + wrong + skip === total && Number.isFinite(score) && score >= 0 && score <= 10;
};

export function deriveAdminLearningData(input: {
  progress?: LearningProgress[];
  quizAttempts?: QuizAttempt[];
  reviews?: Array<ReviewPack & { userId?: string }>;
  qualityRecords?: any[];
  topics?: Array<{ id: string; title: string }>;
}): { progress: LearningProgress[]; quizAttempts: QuizAttempt[] } {
  const topics = input.topics || [];
  // One lesson can exist under two ids: the materials catalog id
  // (cds_material_<fileId>, where completion evidence was recorded) and the
  // published-lesson record id (the only catalog entry left after title
  // dedupe). Canonicalise every alias sharing a title to the published id,
  // otherwise List/Quality match progress against the wrong id -> 0/1.
  const idsByTitle = new Map<string, string[]>();
  const addAlias = (title: any, id: any) => {
    const key = normTitle(title), value = String(id || "");
    if (!key || !value) return;
    const ids = idsByTitle.get(key) || [];
    if (!ids.includes(value)) ids.push(value);
    idsByTitle.set(key, ids);
  };
  for (const t of topics) addAlias(t.title, t.id);
  for (const r of input.qualityRecords || []) {
    if (r?.type === "lesson" && r.payload?.title) { addAlias(r.payload.title, r.id); addAlias(r.payload.title, r.payload.topicId); }
    // Legacy review packs carry title but no topicId; the reviewed
    // reflection for the same lesson carries topicId + topicTitle. Alias
    // them so evidence still joins even if the catalog fetch is empty or
    // published topics have not hydrated yet (966d779: attempts orphaned).
    if (r?.type === "reflection" && r.payload?.topicId) addAlias(r.payload.topicTitle || r.payload.title, r.payload.topicId);
  }
  const topicByTitle = new Map<string, string>();
  const canonicalTopicId = new Map<string, string>();
  for (const [title, ids] of idsByTitle) {
    const canonical = ids.find(id => !id.startsWith("cds_material_")) || ids[0];
    topicByTitle.set(title, canonical);
    for (const id of ids) canonicalTopicId.set(id, canonical);
  }
  const canon = (id: any) => canonicalTopicId.get(String(id || "")) || String(id || "");
  const attempts: QuizAttempt[] = (input.quizAttempts || []).map(a => a.topicId ? { ...a, topicId: canon(a.topicId) } : a);
  const seenAttempt = new Set(attempts.map(a => a.id).filter(Boolean));
  for (const r of input.reviews || []) {
    const userId = String((r as any).userId || (r as any).UserID || "");
    const type = String(r.sourceType || (r as any).SourceType || "");
    if (!userId || !["practice", "learningQuiz"].includes(type) || !validPack(r)) continue;
    const id = String(r.attemptId || (r as any).AttemptID || "");
    if (!id || seenAttempt.has(id)) continue;
    seenAttempt.add(id);
    attempts.push({
      id, userId, quizType: "topic",
      topicId: canon(String(r.topicId || (r as any).TopicID || "")) || topicByTitle.get(normTitle(r.title)) || undefined,
      startedAt: r.submittedAt || "", submittedAt: r.submittedAt || undefined,
      score: Number(r.score), correctCount: Number(r.correct), wrongCount: Number(r.wrong),
      totalQuestions: Number(r.total), answers: {}, status: "submitted",
      assessmentType: "review", gradedByBackend: true
    } as QuizAttempt);
  }

  const progress: LearningProgress[] = (input.progress || []).map(p => ({ ...p, topicId: canon(p.topicId) }));
  const byKey = new Map(progress.map(p => [`${p.userId}:${p.topicId}`, p]));
  const reflections = (input.qualityRecords || []).filter(r => r?.type === "reflection" && !r.deletedAt)
    .map(r => r.payload?.topicId ? { ...r, payload: { ...r.payload, topicId: canon(r.payload.topicId) } } : r);
  const keys = new Set<string>();
  for (const r of reflections) {
    const userId = String(r.learnerId || r.payload?.userId || ""), topicId = String(r.payload?.topicId || "");
    if (userId && topicId) keys.add(`${userId}:${topicId}`);
  }
  for (const a of attempts) if (a.topicId) keys.add(`${a.userId}:${a.topicId}`);
  for (const key of keys) {
    const [userId, topicId] = key.split(/:(.+)/).filter(Boolean);
    const existing = byKey.get(key);
    if (existing?.status === LearningStatus.COMPLETED) continue;
    const topic = topics.find(t => t.id === topicId);
    const best = Math.max(-1, ...attempts
      .filter(a => a.userId === userId && a.topicId === topicId && a.status === "submitted" && Number.isFinite(a.score))
      .map(a => a.score));
    const reflection = pickReflection(reflections, userId, topicId);
    const state = reflectionState(reflection);
    const completed = state === "reviewed" && best >= 6;
    const active = completed || best >= 0 || state !== "none";
    if (!active) continue;
    const at = reflection?.updatedAt || reflection?.createdAt || new Date().toISOString();
    const derived: LearningProgress = {
      id: existing?.id || `derived_${userId}_${topicId}`, userId, topicId,
      status: completed ? LearningStatus.COMPLETED : best >= 0 && best < 6 ? LearningStatus.NEED_REVIEW : LearningStatus.IN_PROGRESS,
      progressPercent: completed ? 100 : Math.max(existing?.progressPercent || 0, 50),
      startedAt: existing?.startedAt || at, completedAt: completed ? at : existing?.completedAt,
      lastAccessedAt: at, needReview: !completed && best >= 0 && best < 6
    };
    if (existing) progress[progress.indexOf(existing)] = derived; else progress.push(derived);
    byKey.set(key, derived);
    void topic;
  }
  return { progress, quizAttempts: attempts };
}
