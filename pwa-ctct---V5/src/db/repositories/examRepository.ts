import { supabase } from "../supabaseClient";
import { Exam, ExamAttempt, ExamAnswer } from "../../types";
import { fetchAllPages } from "../../utils/learningParticipation";

/**
 * Trường giao kỳ thi theo thôn/đối tượng dân quân lưu trên bảng exams
 * (assigned_user_ids/assigned_village_ids/assigned_militia_categories/
 * assignment_scope). Kiểu Exam dùng chung chưa khai báo các trường này nên
 * repository nhận/trả qua kiểu mở rộng; server kiểm tra scope Ban CHQS
 * trước khi ghi.
 */
export type ExamAssignmentFields = {
  assignedUserIds?: string[];
  assignedVillageIds?: string[];
  assignedMilitiaCategories?: string[];
  assignmentScope?: "all" | "village" | "category" | "village_category" | "users";
};
export type ExamWithAssignment = Exam & ExamAssignmentFields;

export const examRepository = {
  // --- EXAMS ---
  async getExams(): Promise<ExamWithAssignment[]> {
    const rows = await fetchAllPages(async (from,to) => {
      const { data, error } = await supabase.from("exams").select("*").order("created_at", { ascending: false }).order("id", { ascending: true }).range(from,to);
      if (error) throw new Error(`Failed to fetch exams: ${error.message}`);
      return data || [];
    });
    return rows.map(mapDbExam);
  },

  async getExamById(id: string): Promise<ExamWithAssignment | null> {
    const { data, error } = await supabase
      .from("exams")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      console.error("Error in examRepository.getExamById:", error);
      throw new Error(`Failed to fetch exam: ${error.message}`);
    }

    return data ? mapDbExam(data) : null;
  },

  async addExam(exam: ExamWithAssignment): Promise<ExamWithAssignment> {
    const dbExam = mapExamToDb(exam);
    let { error } = await supabase.from("exams").upsert([dbExam], { onConflict: "id", ignoreDuplicates: true });
    if (error && /operation_id|operation_fingerprint/.test(error.message) &&
        /column|schema cache|does not exist/i.test(error.message)) {
      const { operation_id: _op, operation_fingerprint: _fp, ...legacyExam } = dbExam;
      ({ error } = await supabase.from("exams").upsert([legacyExam], { onConflict: "id", ignoreDuplicates: true }));
    }
    if (error) throw new Error(`Failed to insert exam: ${error.message}`);
    const existing = await this.getExamById(exam.id);
    if (!existing) throw new Error("Failed to insert exam: unconfirmed");
    return existing;
  },

  async updateExam(
    id: string,
    updates: Partial<ExamWithAssignment>
  ): Promise<ExamWithAssignment> {
    const dbUpdates = mapPartialExamToDb(updates);
    const { data, error } = await supabase
      .from("exams")
      .update(dbUpdates)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("Error in examRepository.updateExam:", error);
      throw new Error(`Failed to update exam: ${error.message}`);
    }

    return mapDbExam(data);
  },

  // --- EXAM ATTEMPTS ---
  async getExamAttempts(): Promise<ExamAttempt[]> { return this.getExamAttemptsScoped({}); },
  async getExamAttemptsScoped(scope:{examId?:string;userId?:string;userIds?:string[];assessmentType?:string;statuses?:string[]}={}): Promise<ExamAttempt[]> {
    const rows=await fetchAllPages(async(from,to)=>{let q=supabase.from("exam_attempts").select("*").order("started_at",{ascending:false}).order("id",{ascending:true});if(scope.examId)q=q.eq("exam_id",scope.examId);if(scope.userId)q=q.eq("user_id",scope.userId);if(scope.userIds?.length)q=q.in("user_id",scope.userIds);if(scope.assessmentType)q=q.eq("assessment_type",scope.assessmentType);if(scope.statuses?.length)q=q.in("status",scope.statuses);const{data,error}=await q.range(from,to);if(error)throw new Error(`Failed to fetch exam attempts: ${error.message}`);return data||[];});
    return rows.map(mapDbExamAttempt);
  },
  async getExamAttemptsPage(scope:any,page=1,pageSize=50){const all=await this.getExamAttemptsScoped(scope);const p=Math.max(1,page),ps=Math.min(200,Math.max(1,pageSize));return{items:all.slice((p-1)*ps,p*ps),total:all.length,pagination:{page:p,pageSize:ps,total:all.length,totalPages:Math.max(1,Math.ceil(all.length/ps))},all};},

  async getExamAttemptById(id: string): Promise<ExamAttempt | null> {
    const { data, error } = await supabase
      .from("exam_attempts")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      console.error("Error in examRepository.getExamAttemptById:", error);
      throw new Error(`Failed to fetch exam attempt: ${error.message}`);
    }

    return data ? mapDbExamAttempt(data) : null;
  },

  async getExamAttemptsForUser(userId: string): Promise<ExamAttempt[]> { return this.getExamAttemptsScoped({userId}); },

  async addExamAttempt(attempt: ExamAttempt): Promise<ExamAttempt> {
    const dbAttempt = mapExamAttemptToDb(attempt);
    const { error } = await supabase.from("exam_attempts").upsert([dbAttempt], { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(`Failed to save exam attempt: ${error.message}`);
    const existing = await this.getExamAttemptById(attempt.id);
    if (!existing) throw new Error("Failed to save exam attempt: unconfirmed");
    if (existing.userId !== attempt.userId || existing.examId !== attempt.examId) throw Object.assign(new Error("Attempt id conflict"), { status: 409, code: "ATTEMPT_ID_CONFLICT" });
    return existing;
  },

  async submitExamAttempt(attempt:ExamAttempt):Promise<ExamAttempt|null>{const{data,error}=await supabase.from("exam_attempts").update(mapExamAttemptToDb(attempt)).eq("id",attempt.id).eq("user_id",attempt.userId).eq("status","in_progress").select().maybeSingle();if(error)throw new Error(`Failed to submit exam attempt: ${error.message}`);return data?mapDbExamAttempt(data):null;},
  // --- EXAM ANSWERS ---
  async getExamAnswers(): Promise<ExamAnswer[]> {
    const rows = await fetchAllPages(async (from,to) => {
      const { data, error } = await supabase.from("exam_answers").select("*").order("id",{ascending:true}).range(from,to);
      if (error) throw new Error(`Failed to fetch exam answers: ${error.message}`);
      return data || [];
    });
    return rows.map(mapDbExamAnswer);
  },

  async addExamAnswers(answers: ExamAnswer[]): Promise<ExamAnswer[]> {
    const dbAnswers = answers.map(mapExamAnswerToDb);
    const { data, error } = await supabase
      .from("exam_answers")
      .upsert(dbAnswers, { onConflict: "id", ignoreDuplicates: true })
      .select();

    if (error) {
      console.error("Error in examRepository.addExamAnswers:", error);
      throw new Error(`Failed to save exam answers: ${error.message}`);
    }

    return (data || []).map(mapDbExamAnswer);
  }
};

// --- MAPPERS ---
function mapDbExam(row: any): ExamWithAssignment {
  return {
    id: row.id,
    title: row.title,
    description: row.description || "",
    topicIds: Array.isArray(row.topic_ids) ? row.topic_ids : [],
    durationMinutes: row.duration_minutes,
    questionCount: row.question_count,
    startDate: row.start_date || "",
    endDate: row.end_date || "",
    passingScore: Number(row.passing_score),
    allowReview: row.allow_review,
    status: row.status as any,
    lifecycleStatus: row.lifecycle_status as any,
    createdBy: row.created_by || "", assessmentType: row.assessment_type || "official", approvedBy: row.approved_by || undefined, approvedAt: row.approved_at || undefined, publishedAt: row.published_at || undefined,
    assignedUserIds: Array.isArray(row.assigned_user_ids) ? row.assigned_user_ids : [],
    assignedVillageIds: Array.isArray(row.assigned_village_ids) ? row.assigned_village_ids : [],
    assignedMilitiaCategories: Array.isArray(row.assigned_militia_categories)
      ? row.assigned_militia_categories
      : [],
    assignmentScope: row.assignment_scope || undefined,
    operationId: row.operation_id || undefined,
    operationFingerprint: row.operation_fingerprint || undefined
  };
}

function mapExamToDb(exam: ExamWithAssignment): any {
  return {
    id: exam.id,
    title: exam.title,
    description: exam.description,
    topic_ids: exam.topicIds,
    duration_minutes: exam.durationMinutes,
    question_count: exam.questionCount,
    start_date: exam.startDate || null,
    end_date: exam.endDate || null,
    passing_score: exam.passingScore,
    allow_review: exam.allowReview,
    status: exam.status,
    lifecycle_status: exam.lifecycleStatus || "draft",
    created_by: exam.createdBy || null, assessment_type: exam.assessmentType || "official", approved_by: exam.approvedBy || null, approved_at: exam.approvedAt || null, published_at: exam.publishedAt || null,
    ...(exam.assignedUserIds?.length ? { assigned_user_ids: exam.assignedUserIds } : {}),
    ...(exam.assignedVillageIds?.length
      ? { assigned_village_ids: exam.assignedVillageIds }
      : {}),
    ...(exam.assignedMilitiaCategories?.length
      ? { assigned_militia_categories: exam.assignedMilitiaCategories }
      : {}),
    ...(exam.assignmentScope ? { assignment_scope: exam.assignmentScope } : {}),
    ...(exam.operationId ? { operation_id: exam.operationId } : {}),
    ...(exam.operationFingerprint ? { operation_fingerprint: exam.operationFingerprint } : {})
  };
}

function mapPartialExamToDb(updates: Partial<ExamWithAssignment>): any {
  const db: any = {};
  if (updates.title !== undefined) db.title = updates.title;
  if (updates.description !== undefined) db.description = updates.description;
  if (updates.topicIds !== undefined) db.topic_ids = updates.topicIds;
  if (updates.durationMinutes !== undefined) db.duration_minutes = updates.durationMinutes;
  if (updates.questionCount !== undefined) db.question_count = updates.questionCount;
  if (updates.startDate !== undefined) db.start_date = updates.startDate || null;
  if (updates.endDate !== undefined) db.end_date = updates.endDate || null;
  if (updates.passingScore !== undefined) db.passing_score = updates.passingScore;
  if (updates.allowReview !== undefined) db.allow_review = updates.allowReview;
  if (updates.status !== undefined) db.status = updates.status;
  if (updates.lifecycleStatus !== undefined) db.lifecycle_status = updates.lifecycleStatus;
  if (updates.assignedUserIds !== undefined) db.assigned_user_ids = updates.assignedUserIds;
  if (updates.assignedVillageIds !== undefined) {
    db.assigned_village_ids = updates.assignedVillageIds;
  }
  if (updates.assignedMilitiaCategories !== undefined) {
    db.assigned_militia_categories = updates.assignedMilitiaCategories;
  }
  if (updates.assignmentScope !== undefined) db.assignment_scope = updates.assignmentScope || null;
  if (updates.assessmentType !== undefined) db.assessment_type = updates.assessmentType;
  if (updates.approvedBy !== undefined) db.approved_by = updates.approvedBy || null;
  if (updates.approvedAt !== undefined) db.approved_at = updates.approvedAt || null;
  if (updates.publishedAt !== undefined) db.published_at = updates.publishedAt || null;
  return db;
}

function mapDbExamAttempt(row: any): ExamAttempt {
  return {
    id: row.id,
    examId: row.exam_id,
    userId: row.user_id,
    startedAt: row.started_at,
    submittedAt: row.submitted_at || undefined,
    score: row.score===null||row.score===undefined?NaN:Number(row.score),
    correctCount: row.correct_count ?? 0,
    wrongCount: row.wrong_count ?? 0,
    passed: row.passed,
    status: row.status as any,
    answers: row.answers || {}, assessmentType: row.assessment_type || "official", totalQuestions: row.total_questions || 0, gradedByBackend: !!row.graded_by_backend, classification: row.classification || undefined, questionIds:Array.isArray(row.question_ids)?row.question_ids:[], questionSnapshot:Array.isArray(row.question_snapshot)?row.question_snapshot:[], remediationAssignmentId:row.remediation_assignment_id||undefined, baselineAttemptId:row.baseline_attempt_id||undefined
  };
}

function mapExamAttemptToDb(attempt: ExamAttempt): any {
  return {
    id: attempt.id,
    exam_id: attempt.examId,
    user_id: attempt.userId,
    started_at: attempt.startedAt,
    submitted_at: attempt.submittedAt || null,
    score: attempt.score,
    correct_count: attempt.correctCount,
    wrong_count: attempt.wrongCount,
    passed: attempt.passed,
    status: attempt.status,
    answers: attempt.answers, assessment_type: attempt.assessmentType || "official", total_questions: attempt.totalQuestions || 0, graded_by_backend: !!attempt.gradedByBackend, classification: attempt.classification || null, question_ids:attempt.questionIds||[], question_snapshot:attempt.questionSnapshot||[], remediation_assignment_id:attempt.remediationAssignmentId||null, baseline_attempt_id:attempt.baselineAttemptId||null
  };
}

function mapDbExamAnswer(row: any): ExamAnswer {
  return {
    id: row.id,
    examAttemptId: row.exam_attempt_id,
    questionId: row.question_id,
    selectedAnswers: Array.isArray(row.selected_answers) ? row.selected_answers : [],
    isCorrect: row.is_correct,
    answeredAt: row.answered_at
  };
}

function mapExamAnswerToDb(ans: ExamAnswer): any {
  return {
    id: ans.id,
    exam_attempt_id: ans.examAttemptId,
    question_id: ans.questionId,
    selected_answers: ans.selectedAnswers,
    is_correct: ans.isCorrect,
    answered_at: ans.answeredAt
  };
}
