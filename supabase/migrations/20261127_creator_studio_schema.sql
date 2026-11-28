-- ============================================================================
-- BattleHub Creator Studio & Channel Production Schema Upgrade (Additive)
-- Zero data deletion: safely adds missing columns, backfills aliases,
-- adds fast query indexes, and refreshes PostgREST schema cache.
-- ============================================================================

-- 1. public.channels upgrades (align live DB with EditChannelModal + Studio queries)
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS handle text;
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS description text DEFAULT '';
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS updated_date text;

-- Backfill user_id from owner_id on existing channels without touching owner_id
UPDATE public.channels
SET user_id = owner_id
WHERE user_id IS NULL AND owner_id IS NOT NULL;

-- Backfill clean @handle where missing (deduplicated with short id suffix if needed)
WITH ranked_handles AS (
  SELECT
    id,
    '@' || COALESCE(NULLIF(regexp_replace(lower(COALESCE(name, 'creator')), '[^a-z0-9_]', '', 'g'), ''), 'creator') AS base_handle,
    ROW_NUMBER() OVER (
      PARTITION BY '@' || COALESCE(NULLIF(regexp_replace(lower(COALESCE(name, 'creator')), '[^a-z0-9_]', '', 'g'), ''), 'creator')
      ORDER BY created_date ASC NULLS LAST, id ASC
    ) AS rn
  FROM public.channels
  WHERE handle IS NULL OR handle = ''
)
UPDATE public.channels c
SET handle = CASE
  WHEN r.rn = 1 THEN r.base_handle
  ELSE r.base_handle || '_' || right(regexp_replace(c.id, '[^a-zA-Z0-9]', '', 'g'), 4)
END
FROM ranked_handles r
WHERE c.id = r.id;

CREATE INDEX IF NOT EXISTS idx_channels_owner_id ON public.channels (owner_id);
CREATE INDEX IF NOT EXISTS idx_channels_user_id ON public.channels (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_channels_handle_lower
  ON public.channels (lower(handle))
  WHERE handle IS NOT NULL AND handle <> '';

-- 2. public.media_posts upgrades (ensure studio analytics & moderation fields + indexes)
ALTER TABLE public.media_posts ADD COLUMN IF NOT EXISTS channel_id text;
ALTER TABLE public.media_posts ADD COLUMN IF NOT EXISTS watch_time numeric DEFAULT 0;
ALTER TABLE public.media_posts ADD COLUMN IF NOT EXISTS shares integer DEFAULT 0;
ALTER TABLE public.media_posts ADD COLUMN IF NOT EXISTS ban_reason text;
ALTER TABLE public.media_posts ADD COLUMN IF NOT EXISTS visibility_settings jsonb DEFAULT '{"public":true}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_media_posts_user_created ON public.media_posts (user_id, created_date DESC);
CREATE INDEX IF NOT EXISTS idx_media_posts_author_created ON public.media_posts (author_id, created_date DESC);
CREATE INDEX IF NOT EXISTS idx_media_posts_status_created ON public.media_posts (status, created_date DESC);

NOTIFY pgrst, 'reload schema';
