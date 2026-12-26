import { supabase } from "../supabaseClient";
import { Question, QuizAttempt, QuestionType } from "../../types";
import { fetchAllPages } from "../../utils/learningParticipation";

export const quizRepository = {
  // --- QUESTIONS ---
  async getQuestions(): Promise<Question[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("questions").select("*").order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch questions: ${error.message}`); return data||[]; }, 17);
    return rows.map(mapDbQuestion);
  },

  async getQuestionsByTopic(topicId: string): Promise<Question[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("questions").select("*").eq("topic_id",topicId).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch questions for topic: ${error.message}`); return data||[]; }, 17);
    return rows.map(mapDbQuestion);
  },

  async addQuestion(question: Question): Promise<Question> {
    const { error } = await supabase.from("questions").upsert([mapQuestionToDb(question)], { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(`Failed to insert question: ${error.message}`);
    const { data, error: readError } = await supabase.from("questions").select("*").eq("id", question.id).maybeSingle();
    if (readError || !data) throw new Error("Failed to insert question: unconfirmed");
    return mapDbQuestion(data);
  },

  async updateQuestion(id: string, updates: Partial<Question>): Promise<Question> {
    const { data, error } = await supabase
      .from("questions")
      .update(mapPartialQuestionToDb(updates))
      .eq("id", id)
      .select()
      .single();

    if (error) throw new Error(`Failed to update question: ${error.message}`);
    return mapDbQuestion(data);
  },

  // --- QUIZ ATTEMPTS ---
  async getQuizAttempts(): Promise<QuizAttempt[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("quiz_attempts").select("*").order("started_at",{ascending:false}).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch quiz attempts: ${error.message}`); return data||[]; });
    return rows.map(mapDbQuizAttempt);
  },

  async getQuizAttemptById(id: string): Promise<QuizAttempt | null> {
    const { data, error } = await supabase
      .from("quiz_attempts")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      console.error("Error in quizRepository.getQuizAttemptById:", error);
      throw new Error(`Failed to fetch quiz attempt: ${error.message}`);
    }

    return data ? mapDbQuizAttempt(data) : null;
  },

  async getQuizAttemptsForUser(userId: string): Promise<QuizAttempt[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("quiz_attempts").select("*").eq("user_id",userId).order("started_at",{ascending:false}).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch user quiz attempts: ${error.message}`); return data||[]; }, 17);
    return rows.map(mapDbQuizAttempt);
  },

  async getQuizAttemptsForUserTopic(userId: string, topicId: string): Promise<QuizAttempt[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("quiz_attempts").select("*").eq("user_id",userId).eq("topic_id",topicId).order("started_at",{ascending:false}).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch user topic quiz attempts: ${error.message}`); return data||[]; }, 17);
    return rows.map(mapDbQuizAttempt);
  },

  async addQuizAttempt(attempt: QuizAttempt): Promise<QuizAttempt> {
    const dbAttempt = mapQuizAttemptToDb(attempt);
    const existing = await this.getQuizAttemptById(attempt.id);
    if (existing && existing.userId !== attempt.userId) throw Object.assign(new Error("Attempt id conflict"), { status: 409, code: "ATTEMPT_ID_CONFLICT" });
    if (existing?.status === "submitted") return existing;
    if (!existing) {
      const { error } = await supabase.from("quiz_attempts").insert([dbAttempt]);
      if (error) {
        const raced = await this.getQuizAttemptById(attempt.id);
        if (!raced) throw new Error(`Failed to save quiz attempt: ${error.message}`);
        if (raced.userId !== attempt.userId) throw Object.assign(new Error("Attempt id conflict"), { status: 409, code: "ATTEMPT_ID_CONFLICT" });
        if (raced.status === "submitted") return raced;
      } else {
        const saved = await this.getQuizAttemptById(attempt.id);
        if (!saved) throw new Error("Failed to save quiz attempt: unconfirmed");
        return saved;
      }
    }
    // Start creates an in_progress row; submit must update that same row.
    // ignoreDuplicates here previously left score/status at 0/in_progress.
    const { data, error } = await supabase.from("quiz_attempts").update(dbAttempt).eq("id", attempt.id).eq("user_id", attempt.userId).neq("status", "submitted").select("*").maybeSingle();
    if (error) throw new Error(`Failed to save quiz attempt: ${error.message}`);
    if (data) return mapDbQuizAttempt(data);
    const saved = await this.getQuizAttemptById(attempt.id);
    if (!saved) throw new Error("Failed to save quiz attempt: unconfirmed");
    if (saved.userId !== attempt.userId) throw Object.assign(new Error("Attempt id conflict"), { status: 409, code: "ATTEMPT_ID_CONFLICT" });
    return saved;
  }
};

// --- MAPPERS ---
function mapDbQuestion(row: any): Question {
  return {
    id: row.id,
    topicId: row.topic_id,
    type: row.type as QuestionType,
    questionText: row.question_text,
    options: Array.isArray(row.options) ? row.options : [],
    correctAnswers: Array.isArray(row.correct_answers) ? row.correct_answers : [],
    explanation: row.explanation || "",
    difficulty: row.difficulty as any,
    reference: row.reference_info || "",
    tags: Array.isArray(row.tags) ? row.tags : []
  };
}

function mapQuestionToDb(question: Question): any {
  return {
    id: question.id,
    topic_id: question.topicId,
    type: question.type,
    question_text: question.questionText,
    options: question.options,
    correct_answers: question.correctAnswers,
    explanation: question.explanation,
    difficulty: question.difficulty,
    reference_info: question.reference,
    tags: question.tags
  };
}

function mapPartialQuestionToDb(updates: Partial<Question>): any {
  const db: any = { updated_at: new Date().toISOString() };
  if (updates.topicId !== undefined) db.topic_id = updates.topicId;
  if (updates.type !== undefined) db.type = updates.type;
  if (updates.questionText !== undefined) db.question_text = updates.questionText;
  if (updates.options !== undefined) db.options = updates.options;
  if (updates.correctAnswers !== undefined) db.correct_answers = updates.correctAnswers;
  if (updates.explanation !== undefined) db.explanation = updates.explanation;
  if (updates.difficulty !== undefined) db.difficulty = updates.difficulty;
  if (updates.reference !== undefined) db.reference_info = updates.reference;
  if (updates.tags !== undefined) db.tags = updates.tags;
  return db;
}

function mapDbQuizAttempt(row: any): QuizAttempt {
  return {
    id: row.id,
    userId: row.user_id,
    quizType: row.quiz_type as any,
    topicId: row.topic_id || undefined,
    startedAt: row.started_at,
    submittedAt: row.submitted_at || undefined,
    score: row.score===null||row.score===undefined?NaN:Number(row.score),
    correctCount: row.correct_count,
    wrongCount: row.wrong_count,
    totalQuestions: row.total_questions,
    answers: row.answers || {},
    status: row.status as any, assessmentType: row.assessment_type || "review", gradedByBackend: !!row.graded_by_backend, classification: row.classification || undefined, assignmentId: row.assignment_id || undefined, sessionId: row.session_id || undefined
  };
}

function mapQuizAttemptToDb(attempt: QuizAttempt): any {
  return {
    id: attempt.id,
    user_id: attempt.userId,
    quiz_type: attempt.quizType,
    topic_id: attempt.topicId || null,
    started_at: attempt.startedAt,
    submitted_at: attempt.submittedAt || null,
    score: attempt.score,
    correct_count: attempt.correctCount,
    wrong_count: attempt.wrongCount,
    total_questions: attempt.totalQuestions,
    answers: attempt.answers,
    status: attempt.status, assessment_type: attempt.assessmentType || "review", graded_by_backend: !!attempt.gradedByBackend, classification: attempt.classification || null, assignment_id: attempt.assignmentId || null, session_id: attempt.sessionId || null
  };
}
