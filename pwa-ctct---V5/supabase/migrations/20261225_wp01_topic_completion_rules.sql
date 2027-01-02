-- WP-01: persist per-lesson completion requirements (default preserves current rule).
ALTER TABLE public.learning_topics ADD COLUMN IF NOT EXISTS reflection_required BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.learning_topics ADD COLUMN IF NOT EXISTS reflection_review_required BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.learning_topics ADD COLUMN IF NOT EXISTS quiz_required BOOLEAN NOT NULL DEFAULT true;
