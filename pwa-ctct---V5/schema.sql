-- SPRINT 4A: Database Schema for Supabase PostgreSQL
-- Created on 2026-06-27

-- 1. Units Table
CREATE TABLE IF NOT EXISTS units (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    parent_unit_id UUID REFERENCES units(id) ON DELETE SET NULL,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. App-managed users table
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL CHECK (email = LOWER(email)),
    phone TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    unit_id UUID REFERENCES units(id) ON DELETE SET NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'instructor', 'political_officer', 'leader', 'admin')),
    account_status TEXT NOT NULL DEFAULT 'pending' CHECK (account_status IN ('pending', 'active', 'suspended', 'rejected')),
    must_change_password BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ
);

-- 3. Roles Table
CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    description TEXT
);

-- 4. Permissions Table
CREATE TABLE IF NOT EXISTS permissions (
    id SERIAL PRIMARY KEY,
    role_name TEXT REFERENCES roles(name) ON DELETE CASCADE,
    action TEXT NOT NULL,
    description TEXT
);

-- 5. Learning Topics Table
CREATE TABLE IF NOT EXISTS learning_topics (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    objective TEXT,
    content TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT 'document', -- document, video, pdf, slide
    estimated_minutes INTEGER NOT NULL DEFAULT 10,
    required BOOLEAN NOT NULL DEFAULT false,
    deadline TIMESTAMPTZ,
    difficulty TEXT DEFAULT 'Trung bình', -- Dễ, Trung bình, Khó
    tags JSONB DEFAULT '[]'::jsonb,
    references_data JSONB DEFAULT '[]'::jsonb, -- renamed from 'references' to avoid keyword conflicts
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    video_url TEXT,
    pdf_url TEXT,
    assigned_unit_ids JSONB DEFAULT '[]'::jsonb,
    assigned_user_ids JSONB DEFAULT '[]'::jsonb,
    reflection_required BOOLEAN NOT NULL DEFAULT true,
    reflection_review_required BOOLEAN NOT NULL DEFAULT true,
    quiz_required BOOLEAN NOT NULL DEFAULT true
);

-- 6. Learning Sections Table
CREATE TABLE IF NOT EXISTS learning_sections (
    id TEXT PRIMARY KEY,
    topic_id TEXT REFERENCES learning_topics(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    section_order INTEGER NOT NULL DEFAULT 0,
    required BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Learning Assignments Table
CREATE TABLE IF NOT EXISTS learning_assignments (
    id TEXT PRIMARY KEY,
    topic_id TEXT REFERENCES learning_topics(id) ON DELETE CASCADE,
    assigned_to_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    assigned_to_unit_id UUID REFERENCES units(id) ON DELETE CASCADE,
    assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
    required BOOLEAN NOT NULL DEFAULT true,
    deadline TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'pending', -- pending, completed, overdue
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Learning Progress Table
CREATE TABLE IF NOT EXISTS learning_progress (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    topic_id TEXT REFERENCES learning_topics(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'not_started', -- not_started, in_progress, completed, need_review
    progress_percent INTEGER NOT NULL DEFAULT 0,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    last_accessed_at TIMESTAMPTZ DEFAULT NOW(),
    need_review BOOLEAN NOT NULL DEFAULT false,
    score_impact NUMERIC DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, topic_id)
);

-- 9. Questions Table
CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    topic_id TEXT REFERENCES learning_topics(id) ON DELETE CASCADE,
    type TEXT NOT NULL, -- single, multiple, true_false, scenario
    question_text TEXT NOT NULL,
    options JSONB NOT NULL DEFAULT '[]'::jsonb,
    correct_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
    explanation TEXT,
    difficulty TEXT DEFAULT 'Trung bình',
    reference_info TEXT,
    tags JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. Quiz Attempts Table
CREATE TABLE IF NOT EXISTS quiz_attempts (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    quiz_type TEXT NOT NULL, -- topic, random, weak
    topic_id TEXT REFERENCES learning_topics(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    submitted_at TIMESTAMPTZ,
    score NUMERIC DEFAULT 0,
    correct_count INTEGER DEFAULT 0,
    wrong_count INTEGER DEFAULT 0,
    total_questions INTEGER DEFAULT 0,
    answers JSONB DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'in_progress', -- in_progress, submitted
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 11. Exams Table
CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    topic_ids JSONB DEFAULT '[]'::jsonb,
    duration_minutes INTEGER NOT NULL DEFAULT 45,
    question_count INTEGER NOT NULL DEFAULT 20,
    start_date TIMESTAMPTZ,
    end_date TIMESTAMPTZ,
    passing_score NUMERIC DEFAULT 5.0,
    allow_review BOOLEAN DEFAULT true,
    status TEXT NOT NULL DEFAULT 'active', -- active, inactive, expired
    lifecycle_status TEXT NOT NULL DEFAULT 'draft', -- draft, scheduled, published, archived
    operation_id TEXT, -- FIX-01 exam-create idempotency, scoped by created_by
    operation_fingerprint TEXT, -- SHA-256 of canonical create payload
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- FIX-01: one exam per (actor, create operation); retries converge.
CREATE UNIQUE INDEX IF NOT EXISTS exams_created_by_operation_uidx
    ON exams (created_by, operation_id) WHERE operation_id IS NOT NULL;

-- 12. Exam Attempts Table
CREATE TABLE IF NOT EXISTS exam_attempts (
    id TEXT PRIMARY KEY,
    exam_id TEXT REFERENCES exams(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    submitted_at TIMESTAMPTZ,
    score NUMERIC DEFAULT 0,
    correct_count INTEGER DEFAULT 0,
    wrong_count INTEGER DEFAULT 0,
    passed BOOLEAN DEFAULT false,
    status TEXT NOT NULL DEFAULT 'in_progress', -- in_progress, submitted, graded, reviewed, expired
    answers JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (exam_id, user_id)
);

-- 13. Exam Answers Table
CREATE TABLE IF NOT EXISTS exam_answers (
    id TEXT PRIMARY KEY,
    exam_attempt_id TEXT REFERENCES exam_attempts(id) ON DELETE CASCADE,
    question_id TEXT REFERENCES questions(id) ON DELETE CASCADE,
    selected_answers JSONB DEFAULT '[]'::jsonb,
    is_correct BOOLEAN DEFAULT false,
    answered_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 14. News Table
CREATE TABLE IF NOT EXISTS news (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    summary TEXT,
    content TEXT NOT NULL,
    image_url TEXT,
    visibility TEXT NOT NULL DEFAULT 'internal', -- public, internal
    status TEXT NOT NULL DEFAULT 'draft', -- draft, published
    author_id UUID REFERENCES users(id) ON DELETE SET NULL,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 15. Notifications Table
CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'info', -- info, warning, success, exam
    read BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 16. AI Chat Messages Table
CREATE TABLE IF NOT EXISTS ai_chat_messages (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    topic_id TEXT REFERENCES learning_topics(id) ON DELETE SET NULL,
    role TEXT NOT NULL, -- user, model
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    safety_level TEXT,
    reference_used TEXT
);

-- 17. Report Snapshots Table
CREATE TABLE IF NOT EXISTS report_snapshots (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    type TEXT NOT NULL, -- personal, instructor, unit, admin
    generated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    data JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 18. Audit Logs Table
CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    user_name TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- INDEXES (as requested)
CREATE INDEX IF NOT EXISTS idx_users_unit_id ON users(unit_id);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_account_status ON users(account_status);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users(created_at);

CREATE INDEX IF NOT EXISTS idx_units_parent_unit_id ON units(parent_unit_id);

CREATE INDEX IF NOT EXISTS idx_learning_topics_created_by ON learning_topics(created_by);
CREATE INDEX IF NOT EXISTS idx_learning_topics_category ON learning_topics(category);

CREATE INDEX IF NOT EXISTS idx_learning_sections_topic_id ON learning_sections(topic_id);

CREATE INDEX IF NOT EXISTS idx_learning_assignments_topic_id ON learning_assignments(topic_id);
CREATE INDEX IF NOT EXISTS idx_learning_assignments_user_id ON learning_assignments(assigned_to_user_id);
CREATE INDEX IF NOT EXISTS idx_learning_assignments_unit_id ON learning_assignments(assigned_to_unit_id);

CREATE INDEX IF NOT EXISTS idx_learning_progress_user_id ON learning_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_learning_progress_topic_id ON learning_progress(topic_id);

CREATE INDEX IF NOT EXISTS idx_questions_topic_id ON questions(topic_id);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_id ON quiz_attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_topic_id ON quiz_attempts(topic_id);

CREATE INDEX IF NOT EXISTS idx_exams_created_by ON exams(created_by);

CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_id ON exam_attempts(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_user_id ON exam_attempts(user_id);

CREATE INDEX IF NOT EXISTS idx_exam_answers_attempt_id ON exam_answers(exam_attempt_id);

CREATE INDEX IF NOT EXISTS idx_news_author_id ON news(author_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);

CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_user_id ON ai_chat_messages(user_id);

CREATE INDEX IF NOT EXISTS idx_report_snapshots_generated_by ON report_snapshots(generated_by);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);

-- ============================================================
-- GATE 6B: ROW LEVEL SECURITY IMPLEMENTATION
-- ============================================================
-- Purpose:
--   Add database-level defense-in-depth policies aligned with Gate 6A/6C/6D.
--
-- Important architecture note:
--   PTKV currently uses app-managed JWT auth in Express and a Supabase
--   service-role client in repositories. Supabase service-role requests bypass
--   RLS by design, so these policies protect direct Supabase client access
--   where auth.uid() maps to public.users.id. Express route guards remain the
--   authoritative runtime path for the current backend.
--
-- Rollback guidance for local/test only:
--   ALTER TABLE <table_name> DISABLE ROW LEVEL SECURITY;
--   DROP POLICY IF EXISTS <policy_name> ON <table_name>;
--   DROP FUNCTION IF EXISTS app_current_user_id();
--   DROP FUNCTION IF EXISTS app_current_user_role();
--   DROP FUNCTION IF EXISTS app_current_user_unit_id();
--   DROP FUNCTION IF EXISTS app_is_active_user();
--   DROP FUNCTION IF EXISTS app_has_role(TEXT[]);
--   DROP FUNCTION IF EXISTS app_is_admin();
--   DROP FUNCTION IF EXISTS app_is_admin_or_political_officer();
--   DROP FUNCTION IF EXISTS app_same_unit(UUID);
--   DROP FUNCTION IF EXISTS app_can_manage_topic(TEXT);
-- Production rollback must never be done without a backup, tested migration,
-- and explicit approval.

-- -----------------------------
-- RLS helper functions
-- -----------------------------

CREATE OR REPLACE FUNCTION app_current_user_id()
RETURNS UUID
LANGUAGE SQL
STABLE
AS $$
  SELECT auth.uid();
$$;

CREATE OR REPLACE FUNCTION app_current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.role
  FROM public.users u
  WHERE u.id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_current_user_unit_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.unit_id
  FROM public.users u
  WHERE u.id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_is_active_user()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.account_status = 'active'
      AND COALESCE(u.must_change_password, false) = false
  );
$$;

CREATE OR REPLACE FUNCTION app_has_role(roles TEXT[])
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT app_is_active_user()
    AND app_current_user_role() = ANY (roles);
$$;

CREATE OR REPLACE FUNCTION app_is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT app_has_role(ARRAY['admin']);
$$;

CREATE OR REPLACE FUNCTION app_is_admin_or_political_officer()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT app_has_role(ARRAY['admin', 'political_officer']);
$$;

CREATE OR REPLACE FUNCTION app_same_unit(target_unit_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT app_is_active_user()
    AND target_unit_id IS NOT NULL
    AND target_unit_id = app_current_user_unit_id();
$$;

CREATE OR REPLACE FUNCTION app_can_manage_topic(target_topic_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.learning_topics t
    WHERE t.id = target_topic_id
      AND (
        app_is_admin()
        OR (
          app_has_role(ARRAY['instructor'])
          AND (
            t.created_by = auth.uid()
            OR t.assigned_unit_ids ? COALESCE(app_current_user_unit_id()::TEXT, '')
          )
        )
      )
  );
$$;

-- -----------------------------
-- Enable RLS on all 18 tables
-- -----------------------------

ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE news ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- -----------------------------
-- units: active users can read unit lookup; admin manages units.
-- -----------------------------

DROP POLICY IF EXISTS units_select_active_users ON units;
CREATE POLICY units_select_active_users
ON units
FOR SELECT
USING (app_is_active_user());

DROP POLICY IF EXISTS units_manage_admin ON units;
CREATE POLICY units_manage_admin
ON units
FOR ALL
USING (app_is_admin())
WITH CHECK (app_is_admin());

-- -----------------------------
-- users: self/profile read, same-unit oversight read, admin management.
-- Direct self-update is intentionally restricted because RLS cannot safely
-- limit mutable columns without separate column privileges/triggers.
-- -----------------------------

DROP POLICY IF EXISTS users_select_self_or_scoped_roles ON users;
CREATE POLICY users_select_self_or_scoped_roles
ON users
FOR SELECT
USING (
  id = app_current_user_id()
  OR app_is_admin()
  OR (
    app_has_role(ARRAY['instructor', 'political_officer'])
    AND unit_id = app_current_user_unit_id()
  )
);

DROP POLICY IF EXISTS users_manage_admin ON users;
CREATE POLICY users_manage_admin
ON users
FOR ALL
USING (app_is_admin())
WITH CHECK (app_is_admin());

-- -----------------------------
-- roles / permissions: active users can read lookup data; admin manages.
-- -----------------------------

DROP POLICY IF EXISTS roles_select_active_users ON roles;
CREATE POLICY roles_select_active_users
ON roles
FOR SELECT
USING (app_is_active_user());

DROP POLICY IF EXISTS roles_manage_admin ON roles;
CREATE POLICY roles_manage_admin
ON roles
FOR ALL
USING (app_is_admin())
WITH CHECK (app_is_admin());

DROP POLICY IF EXISTS permissions_select_active_users ON permissions;
CREATE POLICY permissions_select_active_users
ON permissions
FOR SELECT
USING (app_is_active_user());

DROP POLICY IF EXISTS permissions_manage_admin ON permissions;
CREATE POLICY permissions_manage_admin
ON permissions
FOR ALL
USING (app_is_admin())
WITH CHECK (app_is_admin());

-- -----------------------------
-- learning_topics: active users read general/assigned topics; instructors
-- manage only created/assigned-unit topics; admin manages all.
-- -----------------------------

DROP POLICY IF EXISTS learning_topics_select_active_scope ON learning_topics;
CREATE POLICY learning_topics_select_active_scope
ON learning_topics
FOR SELECT
USING (
  app_is_admin()
  OR app_has_role(ARRAY['instructor', 'political_officer'])
  OR (
    app_is_active_user()
    AND (
      (COALESCE(jsonb_array_length(assigned_unit_ids), 0) = 0 AND COALESCE(jsonb_array_length(assigned_user_ids), 0) = 0)
      OR assigned_unit_ids ? COALESCE(app_current_user_unit_id()::TEXT, '')
      OR assigned_user_ids ? COALESCE(app_current_user_id()::TEXT, '')
    )
  )
);

DROP POLICY IF EXISTS learning_topics_insert_admin_or_instructor_scope ON learning_topics;
CREATE POLICY learning_topics_insert_admin_or_instructor_scope
ON learning_topics
FOR INSERT
WITH CHECK (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND created_by = app_current_user_id()
    AND (
      COALESCE(jsonb_array_length(assigned_unit_ids), 0) = 0
      OR assigned_unit_ids ? COALESCE(app_current_user_unit_id()::TEXT, '')
    )
  )
);

DROP POLICY IF EXISTS learning_topics_update_admin_or_instructor_scope ON learning_topics;
CREATE POLICY learning_topics_update_admin_or_instructor_scope
ON learning_topics
FOR UPDATE
USING (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND (
      created_by = app_current_user_id()
      OR assigned_unit_ids ? COALESCE(app_current_user_unit_id()::TEXT, '')
    )
  )
)
WITH CHECK (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND (
      created_by = app_current_user_id()
      OR assigned_unit_ids ? COALESCE(app_current_user_unit_id()::TEXT, '')
    )
  )
);

DROP POLICY IF EXISTS learning_topics_delete_admin_or_instructor_scope ON learning_topics;
CREATE POLICY learning_topics_delete_admin_or_instructor_scope
ON learning_topics
FOR DELETE
USING (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND (
      created_by = app_current_user_id()
      OR assigned_unit_ids ? COALESCE(app_current_user_unit_id()::TEXT, '')
    )
  )
);

-- -----------------------------
-- learning_sections: visibility follows parent topic.
-- -----------------------------

DROP POLICY IF EXISTS learning_sections_select_topic_scope ON learning_sections;
CREATE POLICY learning_sections_select_topic_scope
ON learning_sections
FOR SELECT
USING (
  EXISTS (
    SELECT 1
    FROM learning_topics t
    WHERE t.id = learning_sections.topic_id
  )
);

DROP POLICY IF EXISTS learning_sections_manage_topic_scope ON learning_sections;
CREATE POLICY learning_sections_manage_topic_scope
ON learning_sections
FOR ALL
USING (app_can_manage_topic(topic_id))
WITH CHECK (app_can_manage_topic(topic_id));

-- -----------------------------
-- learning_assignments: owner/unit visibility; instructor/admin scoped writes.
-- -----------------------------

DROP POLICY IF EXISTS learning_assignments_select_scope ON learning_assignments;
CREATE POLICY learning_assignments_select_scope
ON learning_assignments
FOR SELECT
USING (
  app_is_admin()
  OR assigned_to_user_id = app_current_user_id()
  OR assigned_to_unit_id = app_current_user_unit_id()
  OR assigned_by = app_current_user_id()
  OR (
    app_has_role(ARRAY['instructor', 'political_officer'])
    AND assigned_to_unit_id = app_current_user_unit_id()
  )
);

DROP POLICY IF EXISTS learning_assignments_manage_admin_or_instructor_scope ON learning_assignments;
CREATE POLICY learning_assignments_manage_admin_or_instructor_scope
ON learning_assignments
FOR ALL
USING (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND assigned_by = app_current_user_id()
    AND (
      assigned_to_unit_id = app_current_user_unit_id()
      OR assigned_to_user_id IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
    )
  )
)
WITH CHECK (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND assigned_by = app_current_user_id()
    AND (
      assigned_to_unit_id = app_current_user_unit_id()
      OR assigned_to_user_id IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
    )
  )
);

-- -----------------------------
-- learning_progress: owner writes; same-unit reporting reads.
-- -----------------------------

DROP POLICY IF EXISTS learning_progress_select_owner_or_scope ON learning_progress;
CREATE POLICY learning_progress_select_owner_or_scope
ON learning_progress
FOR SELECT
USING (
  user_id = app_current_user_id()
  OR app_is_admin()
  OR (
    app_has_role(ARRAY['instructor', 'political_officer'])
    AND user_id IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
  )
);

DROP POLICY IF EXISTS learning_progress_owner_insert_update ON learning_progress;
CREATE POLICY learning_progress_owner_insert_update
ON learning_progress
FOR ALL
USING (user_id = app_current_user_id())
WITH CHECK (user_id = app_current_user_id());

-- -----------------------------
-- questions: direct table access to correct_answers is restricted to content
-- managers. Learner answer redaction remains a backend DTO responsibility.
-- -----------------------------

DROP POLICY IF EXISTS questions_select_management_roles ON questions;
CREATE POLICY questions_select_management_roles
ON questions
FOR SELECT
USING (
  app_is_admin()
  OR app_has_role(ARRAY['instructor', 'political_officer'])
);

DROP POLICY IF EXISTS questions_manage_admin_or_instructor_topic_scope ON questions;
CREATE POLICY questions_manage_admin_or_instructor_topic_scope
ON questions
FOR ALL
USING (
  app_is_admin()
  OR app_can_manage_topic(topic_id)
)
WITH CHECK (
  app_is_admin()
  OR app_can_manage_topic(topic_id)
);

-- -----------------------------
-- quiz_attempts: owner access; unit/reporting read scope.
-- -----------------------------

DROP POLICY IF EXISTS quiz_attempts_select_owner_or_scope ON quiz_attempts;
CREATE POLICY quiz_attempts_select_owner_or_scope
ON quiz_attempts
FOR SELECT
USING (
  user_id = app_current_user_id()
  OR app_is_admin()
  OR (
    app_has_role(ARRAY['instructor', 'political_officer'])
    AND user_id IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
  )
);

DROP POLICY IF EXISTS quiz_attempts_owner_write ON quiz_attempts;
CREATE POLICY quiz_attempts_owner_write
ON quiz_attempts
FOR ALL
USING (user_id = app_current_user_id())
WITH CHECK (user_id = app_current_user_id());

-- -----------------------------
-- exams: active users read active/published exams; instructor/admin manage.
-- -----------------------------

DROP POLICY IF EXISTS exams_select_active_published_or_manager ON exams;
CREATE POLICY exams_select_active_published_or_manager
ON exams
FOR SELECT
USING (
  app_is_admin()
  OR app_has_role(ARRAY['instructor', 'political_officer'])
  OR (
    app_is_active_user()
    AND status = 'active'
    AND lifecycle_status = 'published'
  )
);

DROP POLICY IF EXISTS exams_manage_admin_or_instructor_scope ON exams;
CREATE POLICY exams_manage_admin_or_instructor_scope
ON exams
FOR ALL
USING (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND created_by = app_current_user_id()
  )
)
WITH CHECK (
  app_is_admin()
  OR (
    app_has_role(ARRAY['instructor'])
    AND created_by = app_current_user_id()
  )
);

-- -----------------------------
-- exam_attempts: only active members may write own attempts; scoped reads.
-- -----------------------------

DROP POLICY IF EXISTS exam_attempts_select_owner_or_scope ON exam_attempts;
CREATE POLICY exam_attempts_select_owner_or_scope
ON exam_attempts
FOR SELECT
USING (
  user_id = app_current_user_id()
  OR app_is_admin()
  OR (
    app_has_role(ARRAY['instructor', 'political_officer'])
    AND user_id IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
  )
);

DROP POLICY IF EXISTS exam_attempts_member_owner_write ON exam_attempts;
CREATE POLICY exam_attempts_member_owner_write
ON exam_attempts
FOR ALL
USING (
  app_has_role(ARRAY['member'])
  AND user_id = app_current_user_id()
)
WITH CHECK (
  app_has_role(ARRAY['member'])
  AND user_id = app_current_user_id()
);

-- -----------------------------
-- exam_answers: follows owning exam attempt.
-- -----------------------------

DROP POLICY IF EXISTS exam_answers_select_attempt_scope ON exam_answers;
CREATE POLICY exam_answers_select_attempt_scope
ON exam_answers
FOR SELECT
USING (
  EXISTS (
    SELECT 1
    FROM exam_attempts ea
    WHERE ea.id = exam_answers.exam_attempt_id
  )
);

DROP POLICY IF EXISTS exam_answers_member_owner_write ON exam_answers;
CREATE POLICY exam_answers_member_owner_write
ON exam_answers
FOR ALL
USING (
  EXISTS (
    SELECT 1
    FROM exam_attempts ea
    WHERE ea.id = exam_answers.exam_attempt_id
      AND ea.user_id = app_current_user_id()
      AND app_has_role(ARRAY['member'])
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM exam_attempts ea
    WHERE ea.id = exam_answers.exam_attempt_id
      AND ea.user_id = app_current_user_id()
      AND app_has_role(ARRAY['member'])
  )
);

-- -----------------------------
-- news: guests read published/public; active users read published internal;
-- admin/political officer manage and read draft/unpublished.
-- -----------------------------

DROP POLICY IF EXISTS news_select_visibility ON news;
CREATE POLICY news_select_visibility
ON news
FOR SELECT
USING (
  (status = 'published' AND visibility = 'public')
  OR (
    app_is_active_user()
    AND status = 'published'
    AND visibility IN ('public', 'internal')
  )
  OR app_is_admin_or_political_officer()
);

DROP POLICY IF EXISTS news_manage_admin_or_political_officer ON news;
CREATE POLICY news_manage_admin_or_political_officer
ON news
FOR ALL
USING (app_is_admin_or_political_officer())
WITH CHECK (app_is_admin_or_political_officer());

-- -----------------------------
-- notifications: owner-only.
-- -----------------------------

DROP POLICY IF EXISTS notifications_owner_access ON notifications;
CREATE POLICY notifications_owner_access
ON notifications
FOR ALL
USING (user_id = app_current_user_id())
WITH CHECK (user_id = app_current_user_id());

-- -----------------------------
-- ai_chat_messages: owner-only.
-- -----------------------------

DROP POLICY IF EXISTS ai_chat_messages_owner_access ON ai_chat_messages;
CREATE POLICY ai_chat_messages_owner_access
ON ai_chat_messages
FOR ALL
USING (user_id = app_current_user_id())
WITH CHECK (user_id = app_current_user_id());

-- -----------------------------
-- report_snapshots: personal/generated-by and role/unit scoped reporting.
-- -----------------------------

DROP POLICY IF EXISTS report_snapshots_select_scope ON report_snapshots;
CREATE POLICY report_snapshots_select_scope
ON report_snapshots
FOR SELECT
USING (
  generated_by = app_current_user_id()
  OR app_is_admin()
  OR (
    app_has_role(ARRAY['instructor', 'political_officer'])
    AND generated_by IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
  )
);

DROP POLICY IF EXISTS report_snapshots_manage_admin ON report_snapshots;
CREATE POLICY report_snapshots_manage_admin
ON report_snapshots
FOR ALL
USING (app_is_admin())
WITH CHECK (app_is_admin());

-- -----------------------------
-- audit_logs: admin/political officer read; backend inserts via service role.
-- -----------------------------

DROP POLICY IF EXISTS audit_logs_select_admin_or_political_officer ON audit_logs;
CREATE POLICY audit_logs_select_admin_or_political_officer
ON audit_logs
FOR SELECT
USING (app_is_admin_or_political_officer());

DROP POLICY IF EXISTS audit_logs_insert_admin_only ON audit_logs;
CREATE POLICY audit_logs_insert_admin_only
ON audit_logs
FOR INSERT
WITH CHECK (app_is_admin());

-- ============================================================
-- QUẢN LÝ DÂN QUÂN BAN CHQS XÃ YÊN THẾ (migration bổ sung, idempotent)
-- ============================================================
-- Chạy được nhiều lần trên DB đã có dữ liệu: chỉ thêm bảng/cột/index/policy,
-- không xóa hay ghi đè dữ liệu thật. Sao lưu DB trước khi chạy trên môi
-- trường thật; repo này không tự triển khai migration.
--
-- Danh mục thôn/bản: 12 mã ổn định YT01..YT12, đủ 12 tên thật do
-- Ban CHQS xã Yên Thế xác nhận ngày 23/12/2026; YT12 là Thôn Đồng Tâm.
-- Chạy lại migration sẽ thay tên chờ cũ của YT12 bằng Thôn Đồng Tâm,
-- nhưng không ghi đè tên thật đã được quản trị viên sửa sau đó.
--
-- Phạm vi quản lý dân quân (scope): admin/chính trị viên thuộc
-- Ban CHQS xã Yên Thế, hoặc tài khoản được cấp management_scopes chứa
-- 'militia_yen_the' / 'ban_chqs_yen_the'. Admin/chính trị viên/giảng viên
-- thuộc 3 phòng không tự có quyền xem chi tiết dân quân.
-- Lưu ý: backend Express dùng service-role nên bỏ qua RLS; các policy dưới
-- đây là lớp phòng thủ cho truy cập Supabase trực tiếp, còn kiểm tra scope
-- chính nằm ở server.ts (requireMilitiaScope + che chi tiết khi trả API).

-- -----------------------------
-- 19. Village catalog (12 thôn/bản)
-- -----------------------------

CREATE TABLE IF NOT EXISTS village_catalog (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
    sort_order INTEGER NOT NULL DEFAULT 999,
    is_placeholder_name BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO village_catalog (id, code, name, aliases, sort_order, is_placeholder_name) VALUES
    ('YT01', 'YT01', 'Thôn Đề Nắm', '["Thôn 01", "Bản 01", "Thôn/bản 1", "1", "Đề Nắm"]'::jsonb, 1, false),
    ('YT02', 'YT02', 'Thôn Hoàng Hoa Thám', '["Thôn 02", "Bản 02", "Thôn/bản 2", "2", "Hoàng Hoa Thám"]'::jsonb, 2, false),
    ('YT03', 'YT03', 'Thôn Phồn Xương', '["Thôn 03", "Bản 03", "Thôn/bản 3", "3", "Phồn Xương"]'::jsonb, 3, false),
    ('YT04', 'YT04', 'Thôn Tân Hiệp', '["Thôn 04", "Bản 04", "Thôn/bản 4", "4", "Tân Hiệp"]'::jsonb, 4, false),
    ('YT05', 'YT05', 'Bản Đồng Thép', '["Thôn 05", "Bản 05", "Thôn/bản 5", "5", "Đồng Thép"]'::jsonb, 5, false),
    ('YT06', 'YT06', 'Thôn Tam Hiệp', '["Thôn 06", "Bản 06", "Thôn/bản 6", "6", "Tam Hiệp"]'::jsonb, 6, false),
    ('YT07', 'YT07', 'Thôn Đồng Nhân', '["Thôn 07", "Bản 07", "Thôn/bản 7", "7", "Đồng Nhân"]'::jsonb, 7, false),
    ('YT08', 'YT08', 'Thôn Đồng Lạc', '["Thôn 08", "Bản 08", "Thôn/bản 8", "8", "Đồng Lạc"]'::jsonb, 8, false),
    ('YT09', 'YT09', 'Thôn Dầm Chúc', '["Thôn 09", "Bản 09", "Thôn/bản 9", "9", "Dầm Chúc"]'::jsonb, 9, false),
    ('YT10', 'YT10', 'Thôn Tân Sỏi', '["Thôn 10", "Bản 10", "Thôn/bản 10", "10", "Tân Sỏi"]'::jsonb, 10, false),
    ('YT11', 'YT11', 'Thôn Yên Cư', '["Thôn 11", "Bản 11", "Thôn/bản 11", "11", "Yên Cư"]'::jsonb, 11, false),
    ('YT12', 'YT12', 'Thôn Đồng Tâm', '["Thôn 12", "Bản 12", "Thôn/bản 12", "12", "Đồng Tâm"]'::jsonb, 12, false)
ON CONFLICT (id) DO UPDATE SET
    code = EXCLUDED.code,
    sort_order = EXCLUDED.sort_order,
    -- Chỉ thay tên chờ bằng tên thật; không ghi đè tên đã được bổ sung/sửa.
    name = CASE
        WHEN village_catalog.is_placeholder_name AND NOT EXCLUDED.is_placeholder_name
            THEN EXCLUDED.name
        ELSE village_catalog.name
    END,
    is_placeholder_name = CASE
        WHEN village_catalog.is_placeholder_name AND NOT EXCLUDED.is_placeholder_name
            THEN false
        ELSE village_catalog.is_placeholder_name
    END,
    aliases = CASE
        WHEN village_catalog.is_placeholder_name AND NOT EXCLUDED.is_placeholder_name
            THEN EXCLUDED.aliases
        ELSE village_catalog.aliases
    END;

-- -----------------------------
-- 20. Users: cột hồ sơ dân quân + phạm vi quản lý
-- -----------------------------

ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_year INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS village_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS village_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS militia_category TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS force_status TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS position TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_force_at DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS management_scopes JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS force_history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS organization_name TEXT;

-- Dân quân nhập hàng loạt có thể chưa có email (đăng nhập bằng
-- username/điện thoại): email được phép NULL, không bịa địa chỉ.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_village_id_fk') THEN
        ALTER TABLE users
            ADD CONSTRAINT users_village_id_fk
            FOREIGN KEY (village_id) REFERENCES village_catalog(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_username_format_check') THEN
        ALTER TABLE users
            ADD CONSTRAINT users_username_format_check
            CHECK (username IS NULL OR username ~ '^[a-z0-9][a-z0-9._-]{2,}$');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_birth_year_check') THEN
        ALTER TABLE users
            ADD CONSTRAINT users_birth_year_check
            CHECK (birth_year IS NULL OR (birth_year >= 1900 AND birth_year <= 2100));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_militia_category_check') THEN
        ALTER TABLE users
            ADD CONSTRAINT users_militia_category_check
            CHECK (militia_category IS NULL OR militia_category IN
                ('first_year', 'mobile', 'on_site', 'specialist', 'standing_militia', 'ban_chqs_standing'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_force_status_check') THEN
        ALTER TABLE users
            ADD CONSTRAINT users_force_status_check
            CHECK (force_status IS NULL OR force_status IN
                ('active', 'temporarily_absent', 'left_force'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_management_scopes_check') THEN
        ALTER TABLE users
            ADD CONSTRAINT users_management_scopes_check
            CHECK (jsonb_typeof(management_scopes) = 'array');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_force_history_check') THEN
        ALTER TABLE users
            ADD CONSTRAINT users_force_history_check
            CHECK (jsonb_typeof(force_history) = 'array');
    END IF;
END $$;

-- Tên đăng nhập/điện thoại/email không trùng (không phân biệt hoa thường
-- với username/email; bỏ qua NULL và chuỗi rỗng).
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
    ON users (LOWER(username)) WHERE username IS NOT NULL AND username <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique
    ON users (phone) WHERE phone IS NOT NULL AND phone <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique
    ON users (LOWER(email)) WHERE email IS NOT NULL AND email <> '';

CREATE INDEX IF NOT EXISTS idx_users_village_id ON users(village_id);
CREATE INDEX IF NOT EXISTS idx_users_militia_category ON users(militia_category);
CREATE INDEX IF NOT EXISTS idx_users_force_status ON users(force_status);
CREATE INDEX IF NOT EXISTS idx_users_village_category ON users(village_id, militia_category);
CREATE INDEX IF NOT EXISTS idx_users_management_scopes_gin
    ON users USING GIN (management_scopes);

-- Điền village_name theo danh mục cho hồ sơ đã có village_id;
-- dân quân chưa có trạng thái lực lượng mặc định đang phục vụ.
UPDATE users u
SET village_name = v.name
FROM village_catalog v
WHERE u.village_id = v.id
  AND (u.village_name IS NULL OR u.village_name = '');

UPDATE users
SET force_status = 'active'
WHERE force_status IS NULL
  AND (village_id IS NOT NULL OR militia_category IS NOT NULL);

-- -----------------------------
-- 21. Lịch sử biến động lực lượng
-- -----------------------------
-- Bản ghi chi tiết song song với users.force_history (jsonb) để truy vấn/
-- báo cáo; server ghi cả hai khi chuyển thôn/đối tượng/trạng thái.

CREATE TABLE IF NOT EXISTS militia_force_history (
    id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    from_village_id TEXT REFERENCES village_catalog(id) ON DELETE SET NULL,
    to_village_id TEXT REFERENCES village_catalog(id) ON DELETE SET NULL,
    from_category TEXT CHECK (from_category IS NULL OR from_category IN
        ('first_year', 'mobile', 'on_site', 'specialist', 'standing_militia', 'ban_chqs_standing')),
    to_category TEXT CHECK (to_category IS NULL OR to_category IN
        ('first_year', 'mobile', 'on_site', 'specialist', 'standing_militia', 'ban_chqs_standing')),
    from_status TEXT CHECK (from_status IS NULL OR from_status IN
        ('active', 'temporarily_absent', 'left_force')),
    to_status TEXT CHECK (to_status IS NULL OR to_status IN
        ('active', 'temporarily_absent', 'left_force')),
    note TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_militia_force_history_user_id
    ON militia_force_history(user_id);
CREATE INDEX IF NOT EXISTS idx_militia_force_history_changed_at
    ON militia_force_history(changed_at);

-- -----------------------------
-- 22. Giao học tập/kỳ thi theo thôn/đối tượng
-- -----------------------------

ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS assigned_village_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS assigned_militia_categories JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS assignment_scope TEXT;

ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS assigned_village_id TEXT;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS assigned_militia_category TEXT;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS assignment_scope TEXT;

ALTER TABLE exams ADD COLUMN IF NOT EXISTS assigned_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS assigned_village_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS assigned_militia_categories JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS assignment_scope TEXT;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'learning_topics_assignment_scope_check') THEN
        ALTER TABLE learning_topics
            ADD CONSTRAINT learning_topics_assignment_scope_check
            CHECK (assignment_scope IS NULL OR assignment_scope IN
                ('all', 'village', 'category', 'village_category', 'users'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'learning_assignments_village_fk') THEN
        ALTER TABLE learning_assignments
            ADD CONSTRAINT learning_assignments_village_fk
            FOREIGN KEY (assigned_village_id) REFERENCES village_catalog(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'learning_assignments_category_check') THEN
        ALTER TABLE learning_assignments
            ADD CONSTRAINT learning_assignments_category_check
            CHECK (assigned_militia_category IS NULL OR assigned_militia_category IN
                ('first_year', 'mobile', 'on_site', 'specialist', 'standing_militia', 'ban_chqs_standing'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'learning_assignments_scope_check') THEN
        ALTER TABLE learning_assignments
            ADD CONSTRAINT learning_assignments_scope_check
            CHECK (assignment_scope IS NULL OR assignment_scope IN
                ('all', 'village', 'category', 'village_category', 'users'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exams_assignment_scope_check') THEN
        ALTER TABLE exams
            ADD CONSTRAINT exams_assignment_scope_check
            CHECK (assignment_scope IS NULL OR assignment_scope IN
                ('all', 'village', 'category', 'village_category', 'users'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_learning_topics_assigned_villages_gin
    ON learning_topics USING GIN (assigned_village_ids);
CREATE INDEX IF NOT EXISTS idx_learning_topics_assigned_categories_gin
    ON learning_topics USING GIN (assigned_militia_categories);
CREATE INDEX IF NOT EXISTS idx_learning_assignments_village_id
    ON learning_assignments(assigned_village_id);
CREATE INDEX IF NOT EXISTS idx_learning_assignments_category
    ON learning_assignments(assigned_militia_category);
CREATE INDEX IF NOT EXISTS idx_exams_assigned_villages_gin
    ON exams USING GIN (assigned_village_ids);
CREATE INDEX IF NOT EXISTS idx_exams_assigned_categories_gin
    ON exams USING GIN (assigned_militia_categories);

-- -----------------------------
-- 23. RLS cho phạm vi dân quân
-- -----------------------------

CREATE OR REPLACE FUNCTION app_current_user_management_scopes()
RETURNS JSONB
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(u.management_scopes, '[]'::jsonb)
  FROM public.users u
  WHERE u.id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_current_user_village_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.village_id
  FROM public.users u
  WHERE u.id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_current_user_militia_category()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.militia_category
  FROM public.users u
  WHERE u.id = auth.uid()
  LIMIT 1;
$$;

-- Cùng quy tắc canManageMilitiaForce ở src/utils/militiaCatalog.ts:
-- admin/chính trị viên thuộc Ban CHQS xã Yên Thế hoặc được cấp scope.
CREATE OR REPLACE FUNCTION app_can_manage_militia_force()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    LEFT JOIN public.units un ON un.id = u.unit_id
    WHERE u.id = auth.uid()
      AND u.account_status = 'active'
      AND COALESCE(u.must_change_password, false) = false
      AND u.role IN ('admin', 'political_officer')
      AND (
        COALESCE(u.management_scopes, '[]'::jsonb) ?| ARRAY['militia_yen_the', 'ban_chqs_yen_the']
        OR un.name = 'Ban CHQS xã Yên Thế'
        OR u.organization_name = 'Ban CHQS xã Yên Thế'
      )
  );
$$;

ALTER TABLE village_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE militia_force_history ENABLE ROW LEVEL SECURITY;

-- Danh mục thôn: người dùng đang hoạt động đọc được; chỉ Ban CHQS scope sửa tên.
DROP POLICY IF EXISTS village_catalog_select_active_users ON village_catalog;
CREATE POLICY village_catalog_select_active_users
ON village_catalog
FOR SELECT
USING (app_is_active_user());

DROP POLICY IF EXISTS village_catalog_manage_militia_scope ON village_catalog;
CREATE POLICY village_catalog_manage_militia_scope
ON village_catalog
FOR ALL
USING (app_can_manage_militia_force())
WITH CHECK (app_can_manage_militia_force());

-- Lịch sử biến động: bản thân dân quân và Ban CHQS scope đọc; chỉ scope ghi.
DROP POLICY IF EXISTS militia_force_history_select_self_or_scope ON militia_force_history;
CREATE POLICY militia_force_history_select_self_or_scope
ON militia_force_history
FOR SELECT
USING (user_id = app_current_user_id() OR app_can_manage_militia_force());

DROP POLICY IF EXISTS militia_force_history_manage_militia_scope ON militia_force_history;
CREATE POLICY militia_force_history_manage_militia_scope
ON militia_force_history
FOR ALL
USING (app_can_manage_militia_force())
WITH CHECK (app_can_manage_militia_force());

-- users: hàng có chi tiết dân quân (thôn/đối tượng) chỉ hiện với bản thân
-- hoặc Ban CHQS scope. Admin/chính trị viên/giảng viên 3 phòng không đọc
-- trực tiếp được các hàng này qua Supabase; qua Express họ chỉ nhận bản
-- đã che chi tiết (xem presentUserForActor trong server.ts).
DROP POLICY IF EXISTS users_select_self_or_scoped_roles ON users;
CREATE POLICY users_select_self_or_scoped_roles
ON users
FOR SELECT
USING (
  id = app_current_user_id()
  OR (
    (village_id IS NULL AND militia_category IS NULL)
    AND (
      app_is_admin()
      OR (
        app_has_role(ARRAY['instructor', 'political_officer'])
        AND unit_id = app_current_user_unit_id()
      )
    )
  )
  OR app_can_manage_militia_force()
);

DROP POLICY IF EXISTS users_manage_admin ON users;
CREATE POLICY users_manage_admin
ON users
FOR ALL
USING (
  (app_is_admin() AND village_id IS NULL AND militia_category IS NULL)
  OR (
    app_can_manage_militia_force()
    AND (village_id IS NOT NULL OR militia_category IS NOT NULL)
  )
)
WITH CHECK (
  (app_is_admin() AND village_id IS NULL AND militia_category IS NULL)
  OR (
    app_can_manage_militia_force()
    AND (village_id IS NOT NULL OR militia_category IS NOT NULL)
  )
);

-- learning_topics: bổ sung hiển thị theo thôn/đối tượng được giao.
DROP POLICY IF EXISTS learning_topics_select_active_scope ON learning_topics;
CREATE POLICY learning_topics_select_active_scope
ON learning_topics
FOR SELECT
USING (
  app_is_admin()
  OR app_has_role(ARRAY['instructor', 'political_officer'])
  OR (
    app_is_active_user()
    AND (
      (
        COALESCE(jsonb_array_length(assigned_unit_ids), 0) = 0
        AND COALESCE(jsonb_array_length(assigned_user_ids), 0) = 0
        AND COALESCE(jsonb_array_length(assigned_village_ids), 0) = 0
        AND COALESCE(jsonb_array_length(assigned_militia_categories), 0) = 0
      )
      OR assigned_unit_ids ? COALESCE(app_current_user_unit_id()::TEXT, '')
      OR assigned_user_ids ? COALESCE(app_current_user_id()::TEXT, '')
      OR assigned_village_ids ? COALESCE(app_current_user_village_id(), '')
      OR assigned_militia_categories ? COALESCE(app_current_user_militia_category(), '')
    )
  )
);

-- learning_assignments: bản thân nhận theo người/thôn/đối tượng;
-- Ban CHQS scope quản lý bản ghi giao dân quân.
DROP POLICY IF EXISTS learning_assignments_select_scope ON learning_assignments;
CREATE POLICY learning_assignments_select_scope
ON learning_assignments
FOR SELECT
USING (
  app_can_manage_militia_force()
  OR assigned_to_user_id = app_current_user_id()
  OR assigned_to_unit_id = app_current_user_unit_id()
  OR assigned_by = app_current_user_id()
  OR (
    assignment_scope = 'village'
    AND assigned_village_id = app_current_user_village_id()
  )
  OR (
    assignment_scope = 'category'
    AND assigned_militia_category = app_current_user_militia_category()
  )
  OR (
    assignment_scope = 'village_category'
    AND assigned_village_id = app_current_user_village_id()
    AND assigned_militia_category = app_current_user_militia_category()
  )
  OR (
    app_has_role(ARRAY['instructor', 'political_officer'])
    AND assigned_to_unit_id = app_current_user_unit_id()
  )
);

DROP POLICY IF EXISTS learning_assignments_manage_admin_or_instructor_scope ON learning_assignments;
CREATE POLICY learning_assignments_manage_admin_or_instructor_scope
ON learning_assignments
FOR ALL
USING (
  (
    app_can_manage_militia_force()
    AND (assigned_village_id IS NOT NULL OR assigned_militia_category IS NOT NULL)
  )
  OR (
    app_is_admin()
    AND assigned_village_id IS NULL
    AND assigned_militia_category IS NULL
  )
  OR (
    app_has_role(ARRAY['instructor'])
    AND assigned_by = app_current_user_id()
    AND assigned_village_id IS NULL
    AND assigned_militia_category IS NULL
    AND (
      assigned_to_unit_id = app_current_user_unit_id()
      OR assigned_to_user_id IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
    )
  )
)
WITH CHECK (
  (
    app_can_manage_militia_force()
    AND (assigned_village_id IS NOT NULL OR assigned_militia_category IS NOT NULL)
  )
  OR (
    app_is_admin()
    AND assigned_village_id IS NULL
    AND assigned_militia_category IS NULL
  )
  OR (
    app_has_role(ARRAY['instructor'])
    AND assigned_by = app_current_user_id()
    AND assigned_village_id IS NULL
    AND assigned_militia_category IS NULL
    AND (
      assigned_to_unit_id = app_current_user_unit_id()
      OR assigned_to_user_id IN (SELECT u.id FROM users u WHERE u.unit_id = app_current_user_unit_id())
    )
  )
);


-- Bổ sung 2 nhóm thường trực cho cơ sở dữ liệu đã chạy schema cũ.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_militia_category_check;
ALTER TABLE users ADD CONSTRAINT users_militia_category_check
  CHECK (militia_category IS NULL OR militia_category IN
    ('first_year','mobile','on_site','specialist','standing_militia','ban_chqs_standing'));
ALTER TABLE learning_assignments DROP CONSTRAINT IF EXISTS learning_assignments_assigned_militia_category_check;
ALTER TABLE learning_assignments ADD CONSTRAINT learning_assignments_assigned_militia_category_check
  CHECK (assigned_militia_category IS NULL OR assigned_militia_category IN
    ('first_year','mobile','on_site','specialist','standing_militia','ban_chqs_standing'));

-- Phase 01 Remediation 03: official education-quality records.
-- Apply only to an isolated test database first; never run as a production
-- migration without a separate approved rollout. Express service-role access
-- is authorized in the API; RLS denies direct anon/authenticated access.
CREATE TABLE IF NOT EXISTS education_quality_records (
    id TEXT PRIMARY KEY,
    record_type TEXT NOT NULL CHECK (record_type IN ('reflection','remediation','assessment','effectiveness','recognition','plan','lesson','library','interactive','spaced_review','scenario','register','inspection','resolution_task')),
    learner_id TEXT,
    unit TEXT NOT NULL DEFAULT '',
    village_id TEXT,
    militia_category TEXT CHECK (militia_category IS NULL OR militia_category IN ('first_year','mobile','on_site','specialist','standing_militia','ban_chqs_standing')),
    created_by TEXT NOT NULL,
    assigned_to TEXT,
    status TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    migration_batch_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS education_quality_records_scope_idx
  ON education_quality_records (unit, record_type, learner_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS education_quality_records_migration_idx
  ON education_quality_records (migration_batch_id) WHERE migration_batch_id IS NOT NULL;
-- WP-03 REG-02: one register row per learner/unit/period (dedupe backstop
-- for concurrent creation across instances; API returns the existing row).
CREATE UNIQUE INDEX IF NOT EXISTS education_quality_register_period_uidx
  ON education_quality_records (unit, learner_id, (payload->>'period'))
  WHERE record_type = 'register' AND deleted_at IS NULL;
ALTER TABLE education_quality_records ENABLE ROW LEVEL SECURITY;
-- No permissive policy is created intentionally: browser clients must use
-- the authenticated Express API, which enforces role and unit scope.
ALTER TABLE users ADD COLUMN IF NOT EXISTS activation_status TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS handover_confirmed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS handover_confirmed_by TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS activation_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS activation_code_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS activation_code_salt TEXT;
ALTER TABLE education_quality_records ADD COLUMN IF NOT EXISTS imported BOOLEAN NOT NULL DEFAULT FALSE;
DO $$ BEGIN ALTER TABLE education_quality_records DROP CONSTRAINT IF EXISTS education_quality_records_record_type_check; ALTER TABLE education_quality_records ADD CONSTRAINT education_quality_records_record_type_check CHECK (record_type IN ('reflection','remediation','assessment','effectiveness','recognition','plan','lesson','library','interactive','spaced_review','scenario','register','inspection','resolution_task')); END $$;

ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS progress_percent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS participant_status TEXT;
UPDATE learning_assignments SET participant_status=CASE WHEN status='completed' OR COALESCE(progress_percent,0)>=100 THEN 'completed' WHEN COALESCE(progress_percent,0)>0 OR status='in_progress' THEN 'in_progress' ELSE 'not_started' END WHERE participant_status IS NULL;
ALTER TABLE learning_assignments ALTER COLUMN participant_status SET DEFAULT 'not_started';
ALTER TABLE learning_assignments ALTER COLUMN participant_status SET NOT NULL;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS progress_percent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS completion_source TEXT;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS decision_reason TEXT;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS decision_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS decision_at TIMESTAMPTZ;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS deferred_until TIMESTAMPTZ;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS note TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS learning_assignments_participant_active_uidx ON learning_assignments(topic_id,assigned_to_user_id) WHERE assigned_to_user_id IS NOT NULL AND participant_status NOT IN ('exempt','completed','equivalent');

-- Phase 03 assessment integrity (test/compatible migration; do not auto-apply Production)
ALTER TABLE questions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
-- WP-03 QB-01..04: question-bank record + lifecycle (status draft/approved/
-- published/retired; legacy 'active' rows read as published).
ALTER TABLE questions ADD COLUMN IF NOT EXISTS lesson_id TEXT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS lesson_title TEXT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS topic_title TEXT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS version_label TEXT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS assessment_types JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS bank_history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS created_by TEXT;
-- WP-03 EXAM-03: frozen question snapshot per attempt (backend grading).
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS question_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS assessment_type TEXT NOT NULL DEFAULT 'review';
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS graded_by_backend BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS classification TEXT;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS assessment_type TEXT NOT NULL DEFAULT 'official';
ALTER TABLE exams ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS assessment_type TEXT NOT NULL DEFAULT 'official';
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS total_questions INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS graded_by_backend BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS classification TEXT;

ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS question_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS remediation_assignment_id TEXT;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS baseline_attempt_id TEXT;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS source_attempt_id TEXT;
ALTER TABLE learning_assignments ADD COLUMN IF NOT EXISTS remediation BOOLEAN NOT NULL DEFAULT FALSE;

-- Phase 06 centralized political-education sessions (test/compatible; no auto Production migration)
CREATE TABLE IF NOT EXISTS centralized_sessions(id TEXT PRIMARY KEY,status TEXT NOT NULL,payload JSONB NOT NULL DEFAULT '{}'::jsonb,version INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS centralized_session_participants(id TEXT PRIMARY KEY,status TEXT NOT NULL,payload JSONB NOT NULL DEFAULT '{}'::jsonb,version INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE UNIQUE INDEX IF NOT EXISTS centralized_participant_uidx ON centralized_session_participants((payload->>'sessionId'),(payload->>'userId'));
ALTER TABLE centralized_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE centralized_session_participants ENABLE ROW LEVEL SECURITY;

-- Phase07 linked centralized evidence
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS assignment_id TEXT;
ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS session_id TEXT;
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_session_id ON quiz_attempts(session_id);
