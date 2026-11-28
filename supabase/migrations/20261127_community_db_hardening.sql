-- ============================================================================
-- BattleHub Community Database Hardening Migration (Reversible & Additive)
-- Safe for production: preserves all existing community_posts & embedded data.
-- ============================================================================

-- 1. Extend community_posts cleanly without touching existing columns/data
ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS image_urls JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS comments_count BIGINT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS correct_answer_index INT;

-- Non-destructive backfill for existing posts
UPDATE public.community_posts
SET image_urls = jsonb_build_array(image_url)
WHERE image_url IS NOT NULL
  AND image_url <> ''
  AND (image_urls IS NULL OR jsonb_array_length(image_urls) = 0);

UPDATE public.community_posts
SET comments_count = COALESCE(jsonb_array_length(comments), 0)
WHERE comments IS NOT NULL
  AND COALESCE(comments_count, 0) = 0;

-- 2. Normalized comments table for scale (mirrors media_comments structure)
CREATE TABLE IF NOT EXISTS public.community_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  username TEXT,
  avatar_url TEXT,
  text TEXT NOT NULL,
  created_date TEXT,
  is_deleted BOOLEAN DEFAULT false,
  likes JSONB DEFAULT '[]'::jsonb,
  replies JSONB DEFAULT '[]'::jsonb,
  updated_date TEXT
);

-- Non-destructive copy of existing embedded JSONB comments into normalized table
INSERT INTO public.community_comments (id, post_id, user_id, username, avatar_url, text, created_date, is_deleted, likes, replies)
SELECT
  COALESCE(c->>'id', md5(p.id || ':' || ordinality::text)),
  p.id,
  COALESCE(c->>'userId', c->>'user_id', 'unknown'),
  COALESCE(c->>'username', 'Player'),
  COALESCE(c->>'avatar', c->>'avatar_url', ''),
  COALESCE(c->>'text', ''),
  COALESCE(c->>'created_date', p.created_date),
  false,
  COALESCE(c->'likes', '[]'::jsonb),
  COALESCE(c->'replies', '[]'::jsonb)
FROM public.community_posts p
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.comments, '[]'::jsonb)) WITH ORDINALITY AS t(c, ordinality)
ON CONFLICT (id) DO NOTHING;

-- 3. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_community_posts_pinned_created
  ON public.community_posts (is_pinned DESC NULLS LAST, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_community_posts_author_created
  ON public.community_posts (author_id, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_community_comments_post_active
  ON public.community_comments (post_id, is_deleted, created_date DESC);

-- 4. Atomic Concurrency-Safe JSONB RPCs (prevents lost likes, votes, and views)
CREATE OR REPLACE FUNCTION public.toggle_community_reaction(
  p_post_id TEXT,
  p_user_id TEXT,
  p_kind TEXT
)
RETURNS TABLE(likes JSONB, dislikes JSONB)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_likes JSONB;
  v_dislikes JSONB;
  v_exists BOOLEAN;
BEGIN
  IF p_post_id IS NULL OR p_user_id IS NULL OR p_kind NOT IN ('likes', 'dislikes') THEN
    RETURN;
  END IF;

  SELECT COALESCE(cp.likes, '[]'::jsonb), COALESCE(cp.dislikes, '[]'::jsonb)
  INTO v_likes, v_dislikes
  FROM public.community_posts cp
  WHERE cp.id = p_post_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_kind = 'likes' THEN
    v_exists := v_likes ? p_user_id;
    IF v_exists THEN
      v_likes := COALESCE((SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(v_likes) elem WHERE elem <> p_user_id), '[]'::jsonb);
    ELSE
      v_likes := v_likes || jsonb_build_array(p_user_id);
      v_dislikes := COALESCE((SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(v_dislikes) elem WHERE elem <> p_user_id), '[]'::jsonb);
    END IF;
  ELSE
    v_exists := v_dislikes ? p_user_id;
    IF v_exists THEN
      v_dislikes := COALESCE((SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(v_dislikes) elem WHERE elem <> p_user_id), '[]'::jsonb);
    ELSE
      v_dislikes := v_dislikes || jsonb_build_array(p_user_id);
      v_likes := COALESCE((SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(v_likes) elem WHERE elem <> p_user_id), '[]'::jsonb);
    END IF;
  END IF;

  UPDATE public.community_posts
  SET likes = v_likes, dislikes = v_dislikes, updated_date = NOW()::text
  WHERE id = p_post_id;

  RETURN QUERY SELECT v_likes, v_dislikes;
END;
$$;

CREATE OR REPLACE FUNCTION public.cast_community_vote(
  p_post_id TEXT,
  p_user_id TEXT,
  p_option_index INT,
  p_is_quiz BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_votes JSONB;
BEGIN
  IF p_post_id IS NULL OR p_user_id IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  SELECT COALESCE(cp.votes, '{}'::jsonb)
  INTO v_votes
  FROM public.community_posts cp
  WHERE cp.id = p_post_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN '{}'::jsonb;
  END IF;

  IF p_is_quiz AND (v_votes ? p_user_id) THEN
    RETURN v_votes;
  END IF;

  v_votes := v_votes || jsonb_build_object(p_user_id, p_option_index);

  UPDATE public.community_posts
  SET votes = v_votes, updated_date = NOW()::text
  WHERE id = p_post_id;

  RETURN v_votes;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_community_view(
  p_post_id TEXT,
  p_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_viewers JSONB;
BEGIN
  IF p_post_id IS NULL OR p_user_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(cp.viewers, '[]'::jsonb)
  INTO v_viewers
  FROM public.community_posts cp
  WHERE cp.id = p_post_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN '[]'::jsonb;
  END IF;

  IF NOT (v_viewers ? p_user_id) THEN
    v_viewers := v_viewers || jsonb_build_array(p_user_id);
    UPDATE public.community_posts
    SET viewers = v_viewers
    WHERE id = p_post_id;
  END IF;

  RETURN v_viewers;
END;
$$;

-- ============================================================================
-- Reversible Rollback Reference (does NOT drop community_posts data):
-- DROP FUNCTION IF EXISTS public.record_community_view(TEXT, TEXT);
-- DROP FUNCTION IF EXISTS public.cast_community_vote(TEXT, TEXT, INT, BOOLEAN);
-- DROP FUNCTION IF EXISTS public.toggle_community_reaction(TEXT, TEXT, TEXT);
-- DROP INDEX IF EXISTS idx_community_comments_post_active;
-- DROP INDEX IF EXISTS idx_community_posts_author_created;
-- DROP INDEX IF EXISTS idx_community_posts_pinned_created;
-- DROP TABLE IF EXISTS public.community_comments;
-- ============================================================================
