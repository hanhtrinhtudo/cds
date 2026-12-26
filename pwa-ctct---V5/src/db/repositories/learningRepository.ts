import { supabase } from "../supabaseClient";
import { fetchAllPages } from "../../utils/learningParticipation";
import { LearningTopic, LearningSection, LearningAssignment, LearningProgress, LearningStatus, TopicCategory } from "../../types";

export const learningRepository = {
  // --- TOPICS ---
  async getTopics(): Promise<LearningTopic[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("learning_topics").select("*").order("created_at",{ascending:false}).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch topics: ${error.message}`); return data||[]; });
    return rows.map(mapDbTopic);
  },

  async getTopicById(id: string): Promise<LearningTopic | null> {
    const { data, error } = await supabase
      .from("learning_topics")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      console.error("Error in learningRepository.getTopicById:", error);
      throw new Error(`Failed to fetch topic: ${error.message}`);
    }

    return data ? mapDbTopic(data) : null;
  },

  async addTopic(topic: LearningTopic): Promise<LearningTopic> {
    const dbTopic = mapTopicToDb(topic);
    const { error } = await supabase.from("learning_topics").upsert([dbTopic], { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(`Failed to insert topic: ${error.message}`);
    const existing = await this.getTopicById(topic.id);
    if (!existing) throw new Error("Failed to insert topic: unconfirmed");
    return existing;
  },

  async updateTopic(id: string, updates: Partial<LearningTopic>): Promise<LearningTopic> {
    const dbUpdates = mapPartialTopicToDb(updates);
    const { data, error } = await supabase
      .from("learning_topics")
      .update(dbUpdates)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("Error in learningRepository.updateTopic:", error);
      throw new Error(`Failed to update topic: ${error.message}`);
    }

    return mapDbTopic(data);
  },

  // --- SECTIONS ---
  async getSectionsByTopicId(topicId: string): Promise<LearningSection[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("learning_sections").select("*").eq("topic_id",topicId).order("section_order",{ascending:true}).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch sections: ${error.message}`); return data||[]; });
    return rows.map(mapDbSection);
  },

  async addSections(sections: LearningSection[]): Promise<LearningSection[]> {
    const dbSections = sections.map(mapSectionToDb);
    const { data, error } = await supabase
      .from("learning_sections")
      .upsert(dbSections, { onConflict: "id", ignoreDuplicates: true })
      .select();

    if (error) {
      console.error("Error in learningRepository.addSections:", error);
      throw new Error(`Failed to insert sections: ${error.message}`);
    }

    return (data || []).map(mapDbSection);
  },

  // --- ASSIGNMENTS ---
  async getAssignments(): Promise<LearningAssignment[]> {
    const rows=await fetchAllPages(async(from,to)=>{const {data,error}=await supabase.from("learning_assignments").select("*").order("created_at",{ascending:false}).order("id",{ascending:true}).range(from,to);if(error)throw new Error(`Failed to fetch assignments: ${error.message}`);return data||[];});
    return rows.map(mapDbAssignment);
  },

  async getAssignmentsForUser(
    userId: string,
    unitId: string,
    villageId?: string,
    militiaCategory?: string
  ): Promise<LearningAssignment[]> {
    const q = (v:string) => `"${String(v).replace(/["\\]/g, "")}"`;
    const conditions = [
      `assigned_to_user_id.eq.${q(userId)}`,
      ...(unitId ? [`assigned_to_unit_id.eq.${q(unitId)}`] : []),
      ...(villageId ? [`assigned_village_id.eq.${q(villageId)}`] : []),
      ...(militiaCategory ? [`assigned_militia_category.eq.${q(militiaCategory)}`] : [])
    ];
    const data=await fetchAllPages(async(from,to)=>{const {data,error}=await supabase.from("learning_assignments").select("*").or(conditions.join(",")).order("created_at",{ascending:false}).order("id",{ascending:true}).range(from,to);if(error)throw new Error(`Failed to fetch user assignments: ${error.message}`);return data||[];});
    // Lọc lại phía máy chủ: bản ghi theo thôn+đối tượng chỉ khớp khi cả hai
    // cùng đúng; bản ghi đã resolve theo từng người dùng luôn khớp theo userId.
    return (data || [])
      .map(mapDbAssignment)
      .filter(assignment => {
        if (assignment.assignedToUserId) return assignment.assignedToUserId === userId;
        if (assignment.assignmentScope === "all") return true;
        if (assignment.assignmentScope === "village_category") {
          return (
            !!villageId &&
            !!militiaCategory &&
            assignment.assignedVillageId === villageId &&
            assignment.assignedMilitiaCategory === militiaCategory
          );
        }
        if (assignment.assignmentScope === "village") {
          return !!villageId && assignment.assignedVillageId === villageId;
        }
        if (assignment.assignmentScope === "category") {
          return !!militiaCategory && assignment.assignedMilitiaCategory === militiaCategory;
        }
        return !!unitId && assignment.assignedToUnitId === unitId;
      });
  },

  async updateAssignment(id: string, updates: Partial<LearningAssignment>, expectedVersion?: number): Promise<LearningAssignment> {
    let q=supabase.from("learning_assignments").update({...mapPartialAssignmentToDb(updates),...(expectedVersion!==undefined?{version:expectedVersion+1}:{})}).eq("id", id);
    if(expectedVersion!==undefined)q=q.eq("version",expectedVersion);
    const { data, error } = await q.select().maybeSingle();
    if (error) throw new Error(`Failed to update assignment: ${error.message}`);
    if(!data)throw Object.assign(new Error("Assignment version conflict"),{status:409,code:"VERSION_CONFLICT"});
    return mapDbAssignment(data);
  },
  async addAssignment(assignment: LearningAssignment): Promise<LearningAssignment> {
    const dbAssignment = mapAssignmentToDb(assignment);
    const { error } = await supabase.from("learning_assignments").upsert([dbAssignment], { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(`Failed to insert assignment: ${error.message}`);
    const { data, error: readError } = await supabase.from("learning_assignments").select("*").eq("id", assignment.id).maybeSingle();
    if (readError || !data) throw new Error("Failed to insert assignment: unconfirmed");
    const existing = mapDbAssignment(data);
    if (existing.topicId !== assignment.topicId || (existing.assignedToUserId||"") !== (assignment.assignedToUserId||"")) throw Object.assign(new Error("Assignment id conflict"), { status: 409, code: "ASSIGNMENT_ID_CONFLICT" });
    return existing;
  },

  // --- PROGRESS ---
  async getAllProgress(): Promise<LearningProgress[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("learning_progress").select("*").order("updated_at",{ascending:false}).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch all progress: ${error.message}`); return data||[]; });
    return rows.map(mapDbProgress);
  },

  async getProgressForUser(userId: string): Promise<LearningProgress[]> {
    const rows = await fetchAllPages(async (from,to)=>{ const {data,error}=await supabase.from("learning_progress").select("*").eq("user_id",userId).order("last_accessed_at",{ascending:false}).order("id",{ascending:true}).range(from,to); if(error) throw new Error(`Failed to fetch user progress: ${error.message}`); return data||[]; });
    return rows.map(mapDbProgress);
  },

  async updateProgress(
    userId: string,
    topicId: string,
    percent: number,
    status: LearningStatus,
    needReview: boolean,
    completedAt?: string
  ): Promise<LearningProgress> {
    const progressId = `prog_${userId}_${topicId}`;
    const now = new Date().toISOString();

    const progressValues: any = {
      id: progressId,
      user_id: userId,
      topic_id: topicId,
      progress_percent: Math.min(100, Math.max(0, Number(percent)||0)),
      status: status,
      need_review: needReview,
      last_accessed_at: now,
      updated_at: now
    };

    if (status === LearningStatus.COMPLETED) {
      progressValues.completed_at = completedAt || now;
    } else {
      progressValues.completed_at = null;
    }

    const { data, error } = await supabase
      .from("learning_progress")
      .upsert(progressValues, { onConflict: "user_id,topic_id" })
      .select()
      .single();

    if (error) {
      console.error("Error in learningRepository.updateProgress:", error);
      throw new Error(`Failed to upsert progress: ${error.message}`);
    }

    return mapDbProgress(data);
  }
};

// --- MAPPERS ---
function mapDbTopic(row: any): LearningTopic {
  return {
    id: row.id,
    title: row.title,
    category: row.category as TopicCategory,
    description: row.description || "",
    objective: row.objective || "",
    content: row.content,
    contentType: row.content_type as any,
    estimatedMinutes: row.estimated_minutes,
    required: row.required,
    deadline: row.deadline || undefined,
    difficulty: row.difficulty as any,
    tags: Array.isArray(row.tags) ? row.tags : [],
    references: Array.isArray(row.references_data) ? row.references_data : [],
    createdBy: row.created_by || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    videoUrl: row.video_url || undefined,
    pdfUrl: row.pdf_url || undefined,
    assignedUnitIds: Array.isArray(row.assigned_unit_ids) ? row.assigned_unit_ids : [],
    assignedUserIds: Array.isArray(row.assigned_user_ids) ? row.assigned_user_ids : [],
    assignedVillageIds: Array.isArray(row.assigned_village_ids) ? row.assigned_village_ids : [],
    assignedMilitiaCategories: Array.isArray(row.assigned_militia_categories)
      ? row.assigned_militia_categories
      : [],
    assignmentScope: row.assignment_scope || undefined,
    reflectionRequired: row.reflection_required !== false,
    reflectionReviewRequired: row.reflection_review_required !== false,
    quizRequired: row.quiz_required !== false
  };
}

function mapTopicToDb(topic: LearningTopic): any {
  return {
    id: topic.id,
    title: topic.title,
    category: topic.category,
    description: topic.description,
    objective: topic.objective,
    content: topic.content,
    content_type: topic.contentType,
    estimated_minutes: topic.estimatedMinutes,
    required: topic.required,
    deadline: topic.deadline || null,
    difficulty: topic.difficulty,
    tags: topic.tags,
    references_data: topic.references,
    created_by: topic.createdBy || null,
    created_at: topic.createdAt,
    updated_at: topic.updatedAt,
    video_url: topic.videoUrl || null,
    pdf_url: topic.pdfUrl || null,
    assigned_unit_ids: topic.assignedUnitIds || [],
    assigned_user_ids: topic.assignedUserIds || [],
    ...(topic.assignedVillageIds?.length
      ? { assigned_village_ids: topic.assignedVillageIds }
      : {}),
    ...(topic.assignedMilitiaCategories?.length
      ? { assigned_militia_categories: topic.assignedMilitiaCategories }
      : {}),
    ...(topic.assignmentScope ? { assignment_scope: topic.assignmentScope } : {}),
    reflection_required: topic.reflectionRequired !== false,
    reflection_review_required: topic.reflectionReviewRequired !== false,
    quiz_required: topic.quizRequired !== false
  };
}

function mapPartialTopicToDb(updates: Partial<LearningTopic>): any {
  const db: any = {};
  if (updates.title !== undefined) db.title = updates.title;
  if (updates.category !== undefined) db.category = updates.category;
  if (updates.description !== undefined) db.description = updates.description;
  if (updates.objective !== undefined) db.objective = updates.objective;
  if (updates.content !== undefined) db.content = updates.content;
  if (updates.contentType !== undefined) db.content_type = updates.contentType;
  if (updates.estimatedMinutes !== undefined) db.estimated_minutes = updates.estimatedMinutes;
  if (updates.required !== undefined) db.required = updates.required;
  if (updates.deadline !== undefined) db.deadline = updates.deadline || null;
  if (updates.difficulty !== undefined) db.difficulty = updates.difficulty;
  if (updates.tags !== undefined) db.tags = updates.tags;
  if (updates.references !== undefined) db.references_data = updates.references;
  if (updates.updatedAt !== undefined) db.updated_at = updates.updatedAt;
  if (updates.videoUrl !== undefined) db.video_url = updates.videoUrl || null;
  if (updates.pdfUrl !== undefined) db.pdf_url = updates.pdfUrl || null;
  if (updates.assignedUnitIds !== undefined) db.assigned_unit_ids = updates.assignedUnitIds;
  if (updates.assignedUserIds !== undefined) db.assigned_user_ids = updates.assignedUserIds;
  if (updates.assignedVillageIds !== undefined) {
    db.assigned_village_ids = updates.assignedVillageIds;
  }
  if (updates.assignedMilitiaCategories !== undefined) {
    db.assigned_militia_categories = updates.assignedMilitiaCategories;
  }
  if (updates.assignmentScope !== undefined) db.assignment_scope = updates.assignmentScope || null;
  if (updates.reflectionRequired !== undefined) db.reflection_required = updates.reflectionRequired !== false;
  if (updates.reflectionReviewRequired !== undefined) db.reflection_review_required = updates.reflectionReviewRequired !== false;
  if (updates.quizRequired !== undefined) db.quiz_required = updates.quizRequired !== false;
  return db;
}

function mapDbSection(row: any): LearningSection {
  return {
    id: row.id,
    topicId: row.topic_id,
    title: row.title,
    content: row.content,
    order: row.section_order,
    required: row.required
  };
}

function mapSectionToDb(sec: LearningSection): any {
  return {
    id: sec.id,
    topic_id: sec.topicId,
    title: sec.title,
    content: sec.content,
    section_order: sec.order,
    required: sec.required
  };
}

function mapDbAssignment(row: any): LearningAssignment {
  return {
    id: row.id,
    topicId: row.topic_id,
    assignedToUserId: row.assigned_to_user_id || undefined,
    assignedToUnitId: row.assigned_to_unit_id || undefined,
    assignedVillageId: row.assigned_village_id || undefined,
    assignedMilitiaCategory: row.assigned_militia_category || undefined,
    assignmentScope: row.assignment_scope || undefined,
    assignedBy: row.assigned_by || "",
    required: row.required,
    deadline: row.deadline || undefined,
    status: row.status as any,
    participantStatus: row.participant_status && row.participant_status!=="not_started" ? row.participant_status : (row.status==="completed"?"completed":Number(row.progress_percent)>0||row.status==="in_progress"?"in_progress":"not_started"), version:Number(row.version||1),
    progressPercent: Number(row.progress_percent||0), completedAt: row.completed_at||undefined,
    completionSource: row.completion_source||undefined, decisionReason: row.decision_reason||undefined,
    decisionBy: row.decision_by||undefined, decisionAt: row.decision_at||undefined,
    deferredUntil: row.deferred_until||undefined, history: Array.isArray(row.history)?row.history:[],
    note: row.note||undefined, sourceAttemptId:row.source_attempt_id||undefined, remediation:!!row.remediation, createdAt: row.created_at, updatedAt: row.updated_at||undefined
  };
}

function mapAssignmentToDb(assign: LearningAssignment): any {
  return {
    id: assign.id,
    topic_id: assign.topicId,
    assigned_to_user_id: assign.assignedToUserId || null,
    assigned_to_unit_id: assign.assignedToUnitId || null,
    ...(assign.assignedVillageId ? { assigned_village_id: assign.assignedVillageId } : {}),
    ...(assign.assignedMilitiaCategory
      ? { assigned_militia_category: assign.assignedMilitiaCategory }
      : {}),
    ...(assign.assignmentScope ? { assignment_scope: assign.assignmentScope } : {}),
    assigned_by: assign.assignedBy || null,
    required: assign.required,
    deadline: assign.deadline || null,
    status: assign.status,
    participant_status: assign.participantStatus||"not_started", progress_percent: assign.progressPercent||0,
    completed_at: assign.completedAt||null, completion_source: assign.completionSource||null,
    decision_reason: assign.decisionReason||null, decision_by: assign.decisionBy||null,
    decision_at: assign.decisionAt||null, deferred_until: assign.deferredUntil||null,
    history: assign.history||[], note: assign.note||null, source_attempt_id:assign.sourceAttemptId||null, remediation:!!assign.remediation, version: assign.version||1,
    created_at: assign.createdAt, updated_at: assign.updatedAt||assign.createdAt
  };
}

function mapDbProgress(row: any): LearningProgress {
  return {
    id: row.id,
    userId: row.user_id,
    topicId: row.topic_id,
    status: row.status as LearningStatus,
    progressPercent: row.progress_percent,
    startedAt: row.started_at,
    completedAt: row.completed_at || undefined,
    lastAccessedAt: row.last_accessed_at,
    needReview: row.need_review,
    scoreImpact: row.score_impact ? Number(row.score_impact) : undefined
  };
}

function mapPartialAssignmentToDb(u: Partial<LearningAssignment>): any {
  const d:any={updated_at:new Date().toISOString()};
  const map:any={status:"status",participantStatus:"participant_status",progressPercent:"progress_percent",completedAt:"completed_at",completionSource:"completion_source",decisionReason:"decision_reason",decisionBy:"decision_by",decisionAt:"decision_at",deferredUntil:"deferred_until",history:"history",deadline:"deadline",required:"required",note:"note",sourceAttemptId:"source_attempt_id",remediation:"remediation"};
  for(const k of Object.keys(map)) if((u as any)[k]!==undefined)d[map[k]]=(u as any)[k]??null;
  return d;
}
