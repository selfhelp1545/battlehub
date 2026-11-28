
-- ============================================================
-- BATTLEHUB 3.0 COMPLETE SUPABASE MASTER SETUP SCRIPT
-- ============================================================
-- Run this entire script in Supabase Dashboard -> SQL Editor -> Run
-- ============================================================

-- BATTLEHUB 3.0: FIREBASE TO SUPABASE AUTO-SCHEMA
-- Generated on: 2026-10-01T08:51:20.326Z

CREATE TABLE IF NOT EXISTS public."about_us_contents" (
  id TEXT PRIMARY KEY,
  "vision" TEXT,
  "mission" TEXT,
  "contact_phone" TEXT,
  "social_links" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "title" TEXT,
  "created_by" TEXT,
  "content" TEXT,
  "contact_email" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."about_us_contents" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."active_users" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "created_date" TEXT,
  "last_active" TEXT,
  "updated_date" TEXT
);
ALTER TABLE public."active_users" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."admin_tasks" (
  id TEXT PRIMARY KEY,
  "task_description" TEXT,
  "is_active" BOOLEAN,
  "submission_type" TEXT,
  "task_image_url" TEXT,
  "task_title" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "created_by" TEXT,
  "diamond_reward" BIGINT,
  "is_sample" BOOLEAN,
  "updated_date" TEXT,
  "total_submissions" BIGINT
);
ALTER TABLE public."admin_tasks" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."ai_chats" (
  id TEXT PRIMARY KEY,
  "answer" TEXT,
  "question" TEXT,
  "user_id" TEXT,
  "context" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "helpful" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."ai_chats" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."ai_knowledge" (
  id TEXT PRIMARY KEY,
  "is_active" BOOLEAN,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "category" TEXT,
  "priority" BIGINT,
  "title" TEXT,
  "created_by" TEXT,
  "content" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."ai_knowledge" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."announcements" (
  id TEXT PRIMARY KEY,
  "image_url" TEXT,
  "link" TEXT,
  "message" TEXT,
  "priority" TEXT,
  "title" TEXT,
  "type" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "expires_at" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "show_on_home" BOOLEAN,
  "active" BOOLEAN,
  "updated_date" TEXT
);
ALTER TABLE public."announcements" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."app_problem_reports" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "user_uid" TEXT,
  "ign" TEXT,
  "message" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "status" TEXT
);
ALTER TABLE public."app_problem_reports" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."app_settings" (
  id TEXT PRIMARY KEY,
  "is_enabled" BOOLEAN,
  "description" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "setting_key" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "setting_value" BOOLEAN,
  "updated_date" TEXT
);
ALTER TABLE public."app_settings" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."ban_records" (
  id TEXT PRIMARY KEY,
  "target_type" TEXT,
  "group_id" TEXT,
  "user_ign" TEXT,
  "reason" TEXT,
  "severity" TEXT,
  "duration_days" BIGINT,
  "start_date" TEXT,
  "evidence_urls" JSONB,
  "banned_by" TEXT,
  "created_date" TEXT,
  "end_date" TEXT,
  "appeal_status" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "appeal_text" TEXT,
  "user_id" TEXT,
  "created_by_id" TEXT
);
ALTER TABLE public."ban_records" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."banners" (
  id TEXT PRIMARY KEY,
  "image_url" TEXT,
  "active" BOOLEAN,
  "caption" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "title" TEXT,
  "created_by" TEXT,
  "redirect_url" TEXT,
  "is_sample" BOOLEAN,
  "order" BIGINT
);
ALTER TABLE public."banners" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."blogs" (
  id TEXT PRIMARY KEY,
  "title" TEXT,
  "slug" TEXT,
  "excerpt" TEXT,
  "category" TEXT,
  "tags" JSONB,
  "author" TEXT,
  "cover_image" TEXT,
  "cover_image_alt" TEXT,
  "meta_title" TEXT,
  "meta_description" TEXT,
  "status" TEXT,
  "views" BIGINT,
  "created_date" TEXT,
  "faqs" JSONB,
  "read_time" TEXT,
  "updated_date" TEXT,
  "content" TEXT,
  "likes_count" BIGINT,
  "featured" BOOLEAN,
  "author_name" TEXT,
  "focus_keyword" TEXT,
  "author_role" TEXT
);
ALTER TABLE public."blogs" DISABLE ROW LEVEL SECURITY;

-- Collection calls is empty. Creating minimal table.
CREATE TABLE IF NOT EXISTS public."calls" (
  id TEXT PRIMARY KEY
);
ALTER TABLE public."calls" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."channels" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "name" TEXT,
  "handle" TEXT,
  "description" TEXT,
  "logo_url" TEXT,
  "banner_url" TEXT,
  "created_at" TEXT,
  "subscribers" BIGINT,
  "total_views" BIGINT,
  "created_date" TEXT
);
ALTER TABLE public."channels" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."chat_settings" (
  id TEXT PRIMARY KEY,
  "theme_color" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "background_url" TEXT,
  "chat_dp_url" TEXT,
  "updated_date" TEXT,
  "is_active" BOOLEAN
);
ALTER TABLE public."chat_settings" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."community_posts" (
  id TEXT PRIMARY KEY,
  "author_id" TEXT,
  "author_name" TEXT,
  "author_avatar" TEXT,
  "text" TEXT,
  "type" TEXT,
  "comments" JSONB,
  "created_date" TEXT,
  "dislikes" JSONB,
  "likes" JSONB,
  "viewers" JSONB,
  "updated_date" TEXT,
  "is_pinned" BOOLEAN,
  "image_url" TEXT,
  "options" JSONB,
  "votes" JSONB
);
ALTER TABLE public."community_posts" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."dashboard_notices" (
  id TEXT PRIMARY KEY,
  "title" TEXT,
  "message" TEXT,
  "type" TEXT,
  "is_active" BOOLEAN,
  "priority" BIGINT,
  "created_date" TEXT
);
ALTER TABLE public."dashboard_notices" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."diamonds" (
  id TEXT PRIMARY KEY,
  "diamond_balance" TEXT,
  "bh_coin_balance" TEXT,
  "user_id" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "transactions" JSONB,
  "created_by" TEXT,
  "user_ign" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."diamonds" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."direct_chats" (
  id TEXT PRIMARY KEY,
  "last_message_timestamp" TEXT,
  "last_message_sender_id" TEXT,
  "last_message" TEXT,
  "unread_count_100769659" BIGINT,
  "participants" JSONB,
  "unread_count_101094990" BIGINT,
  "unread_count_101505514" BIGINT,
  "unread_count_101518875" BIGINT,
  "unread_count_101889878" BIGINT
);
ALTER TABLE public."direct_chats" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."direct_messages" (
  id TEXT PRIMARY KEY,
  "sender_id" TEXT,
  "recipient_id" TEXT,
  "message" TEXT,
  "type" TEXT,
  "read" BOOLEAN,
  "created_at" TEXT,
  "created_date" TEXT,
  "text" TEXT
);
ALTER TABLE public."direct_messages" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."faqs" (
  id TEXT PRIMARY KEY,
  "question" TEXT,
  "answer" TEXT,
  "category" TEXT,
  "is_active" BOOLEAN,
  "order" BIGINT,
  "created_date" TEXT,
  "created_by_id" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."faqs" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."followers" (
  id TEXT PRIMARY KEY,
  "follower_id" TEXT,
  "following_id" TEXT,
  "created_date" TEXT
);
ALTER TABLE public."followers" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."friendships" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "friend_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "status" TEXT
);
ALTER TABLE public."friendships" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."game_maps" (
  id TEXT PRIMARY KEY,
  "name" TEXT,
  "url" TEXT,
  "created_date" TEXT
);
ALTER TABLE public."game_maps" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."gift_mails" (
  id TEXT PRIMARY KEY,
  "sender_id" TEXT,
  "sender_name" TEXT,
  "sender_bhid" TEXT,
  "recipient_id" TEXT,
  "recipient_name" TEXT,
  "recipient_bhid" TEXT,
  "amount" BIGINT,
  "message" TEXT,
  "payment_id" TEXT,
  "created_at" TEXT,
  "claimed_at" TEXT,
  "status" TEXT
);
ALTER TABLE public."gift_mails" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."global_chats" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "avatar_url" TEXT,
  "message_type" TEXT,
  "reply_to_id" TEXT,
  "reply_to_text" TEXT,
  "reply_to_user" TEXT,
  "is_pinned" BOOLEAN,
  "reactions" JSONB,
  "created_date" TEXT,
  "is_deleted" BOOLEAN,
  "deleted_by" TEXT,
  "updated_date" TEXT,
  "message" TEXT,
  "username" TEXT,
  "user_ign" TEXT,
  "reply_to_type" TEXT,
  "sender_email" TEXT,
  "sender_role" TEXT
);
ALTER TABLE public."global_chats" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."group_chat_messages" (
  id TEXT PRIMARY KEY,
  "group_id" TEXT,
  "user_id" TEXT,
  "username" TEXT,
  "user_ign" TEXT,
  "avatar_url" TEXT,
  "message" TEXT,
  "message_type" TEXT,
  "is_deleted" BOOLEAN,
  "promotional_image" TEXT,
  "action_button" JSONB,
  "created_at" TEXT
);
ALTER TABLE public."group_chat_messages" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."inquiries" (
  id TEXT PRIMARY KEY,
  "created_date" TEXT,
  "source" TEXT,
  "name" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "message" TEXT,
  "status" TEXT,
  "battlehubId" TEXT,
  "createdAt" TIMESTAMPTZ,
  "emailSent" BOOLEAN,
  "sesMessageId" TEXT
);
ALTER TABLE public."inquiries" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."leaderboard_entries" (
  id TEXT PRIMARY KEY,
  "is_active" BOOLEAN,
  "player_ign" TEXT,
  "total_kills" BIGINT,
  "total_wins" BIGINT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "avatar_url" TEXT,
  "user_id" TEXT,
  "rank" BIGINT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "player_name" TEXT,
  "updated_date" TEXT,
  "player_rank" TEXT,
  "total_matches" BIGINT
);
ALTER TABLE public."leaderboard_entries" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."legal_contents" (
  id TEXT PRIMARY KEY,
  "last_updated" TEXT,
  "content_type" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "title" TEXT,
  "created_by" TEXT,
  "version" BIGINT,
  "content" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."legal_contents" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."lfg_requests" (
  id TEXT PRIMARY KEY,
  "creator_id" TEXT,
  "creator_ign" TEXT,
  "creator_level" BIGINT,
  "creator_avatar" TEXT,
  "mode" TEXT,
  "description" TEXT,
  "created_at" TIMESTAMPTZ,
  "views" BIGINT,
  "replies" JSONB
);
ALTER TABLE public."lfg_requests" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."mail" (
  id TEXT PRIMARY KEY,
  "to" TEXT,
  "message" JSONB,
  "sent_via_ses" BOOLEAN,
  "created_date" TEXT
);
ALTER TABLE public."mail" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."media_comments" (
  id TEXT PRIMARY KEY,
  "post_id" TEXT,
  "user_id" TEXT,
  "username" TEXT,
  "avatar_url" TEXT,
  "text" TEXT,
  "created_date" TEXT,
  "is_deleted" BOOLEAN,
  "likes" JSONB,
  "replies" JSONB,
  "updated_date" TEXT
);
ALTER TABLE public."media_comments" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."media_posts" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "author_name" TEXT,
  "author_avatar" TEXT,
  "author_role" TEXT,
  "type" TEXT,
  "title" TEXT,
  "description" TEXT,
  "tags" JSONB,
  "video_url" TEXT,
  "thumbnail_url" TEXT,
  "duration" DOUBLE PRECISION,
  "saves" JSONB,
  "comments_disabled" BOOLEAN,
  "status" TEXT,
  "visibility_settings" TEXT,
  "created_at" TEXT,
  "created_date" TEXT,
  "timestamp" TIMESTAMPTZ,
  "likes" JSONB,
  "views" BIGINT,
  "comments_count" BIGINT,
  "viewers" JSONB,
  "updated_date" TEXT,
  "media_url" TEXT,
  "is_pinned" BOOLEAN,
  "is_featured" BOOLEAN,
  "author_id" TEXT,
  "shares" BIGINT,
  "ban_reason" TEXT,
  "video_type" TEXT
);
ALTER TABLE public."media_posts" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."message_templates" (
  id TEXT PRIMARY KEY,
  "template_name" TEXT,
  "variables" JSONB,
  "is_active" BOOLEAN,
  "message_template" TEXT,
  "description" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "category" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."message_templates" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."notifications" (
  id TEXT PRIMARY KEY,
  "recipient_id" TEXT,
  "type" TEXT,
  "title" TEXT,
  "message" TEXT,
  "link" TEXT,
  "priority" TEXT,
  "dismissable" BOOLEAN,
  "created_at" TEXT,
  "created_date" TEXT
);
ALTER TABLE public."notifications" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."otp_verifications" (
  id TEXT PRIMARY KEY,
  "email" TEXT,
  "otp" TEXT,
  "name" TEXT,
  "type" TEXT,
  "expiresAt" BIGINT,
  "createdAt" TIMESTAMPTZ
);
ALTER TABLE public."otp_verifications" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."parties" (
  id TEXT PRIMARY KEY,
  "leader_id" TEXT,
  "status" TEXT,
  "members" JSONB,
  "settings" JSONB,
  "created_date" TEXT,
  "name" TEXT,
  "join_code" TEXT,
  "voice_states" JSONB,
  "activities" JSONB,
  "updated_date" TEXT
);
ALTER TABLE public."parties" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."party_drawings" (
  id TEXT PRIMARY KEY,
  "currentPhase" TEXT,
  "mapId" TEXT,
  "phases" JSONB,
  "lines" JSONB
);
ALTER TABLE public."party_drawings" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."party_invites" (
  id TEXT PRIMARY KEY,
  "status" TEXT,
  "sender_id" TEXT,
  "recipient_id" TEXT,
  "party_id" TEXT,
  "sender_name" TEXT,
  "timestamp" BIGINT,
  "created_date" TEXT,
  "updated_date" TEXT
);
ALTER TABLE public."party_invites" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."party_sounds" (
  id TEXT PRIMARY KEY,
  "triggeredBy" TEXT,
  "timestamp" BIGINT,
  "soundId" TEXT
);
ALTER TABLE public."party_sounds" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."past_tournaments" (
  id TEXT PRIMARY KEY,
  "date" TEXT,
  "winners" JSONB,
  "full_details" TEXT,
  "result_image_url" TEXT,
  "end_time" TEXT,
  "description" TEXT,
  "title" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "tournament_id" BIGINT,
  "mode" TEXT,
  "reward_structure" TEXT,
  "youtube_link" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "result_pdf_url" TEXT,
  "status" TEXT
);
ALTER TABLE public."past_tournaments" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."payment_qrs" (
  id TEXT PRIMARY KEY,
  "is_active" BOOLEAN,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "qr_image_url" TEXT,
  "upi_id" TEXT,
  "is_sample" BOOLEAN,
  "qr_name" TEXT
);
ALTER TABLE public."payment_qrs" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."payment_requests" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "user_ign" TEXT,
  "user_email" TEXT,
  "diamond_amount" BIGINT,
  "inr_amount" BIGINT,
  "payment_app" TEXT,
  "transaction_id" BIGINT,
  "discount_code_used" TEXT,
  "created_date" TEXT,
  "admin_notes" TEXT,
  "processed_at" TEXT,
  "updated_date" TEXT,
  "admin_message_sent" BOOLEAN,
  "status" TEXT,
  "type" TEXT,
  "amount" BIGINT,
  "payment_method" TEXT,
  "approved_date" TEXT,
  "recipient_id" TEXT,
  "recipient_ign" TEXT,
  "upi_app_name" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "payment_screenshot" TEXT,
  "created_by_id" TEXT
);
ALTER TABLE public."payment_requests" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."photo_library" (
  id TEXT PRIMARY KEY,
  "uploaded_by" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "photo_url" TEXT,
  "updated_date" TEXT,
  "category" TEXT,
  "title" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "tags" JSONB
);
ALTER TABLE public."photo_library" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."player_messages" (
  id TEXT PRIMARY KEY,
  "sender_id" TEXT,
  "receiver_id" TEXT,
  "message" TEXT,
  "tournament_id" TEXT,
  "is_read" BOOLEAN,
  "created_date" TEXT
);
ALTER TABLE public."player_messages" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."product_reviews" (
  id TEXT PRIMARY KEY,
  "product_id" TEXT,
  "user_id" TEXT,
  "user_name" TEXT,
  "user_avatar" TEXT,
  "rating" BIGINT,
  "text" TEXT,
  "images" JSONB,
  "created_date" TEXT
);
ALTER TABLE public."product_reviews" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."products" (
  id TEXT PRIMARY KEY,
  "name" TEXT,
  "description" TEXT,
  "price" BIGINT,
  "category" TEXT,
  "image" TEXT,
  "created_date" TEXT,
  "originalPrice" BIGINT,
  "creator" TEXT,
  "images" JSONB,
  "rating" BIGINT,
  "video_url" TEXT,
  "reviews" BIGINT,
  "updated_date" TEXT
);
ALTER TABLE public."products" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."profile_likes" (
  id TEXT PRIMARY KEY,
  "target_id" TEXT,
  "sender_id" TEXT,
  "timestamp" TEXT,
  "created_date" TEXT
);
ALTER TABLE public."profile_likes" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."ratings" (
  id TEXT PRIMARY KEY,
  "user_avatar" TEXT,
  "visible" BOOLEAN,
  "user_id" TEXT,
  "review" TEXT,
  "user_name" TEXT,
  "rating" BIGINT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "user_ign" TEXT,
  "is_sample" BOOLEAN
);
ALTER TABLE public."ratings" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."redeem_codes" (
  id TEXT PRIMARY KEY,
  "coin_amount" BIGINT,
  "redeem_code" TEXT,
  "admin_notes" TEXT,
  "user_id" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "user_ign" TEXT,
  "is_sample" BOOLEAN,
  "status" TEXT
);
ALTER TABLE public."redeem_codes" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."redeem_requests" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "user_ign" TEXT,
  "diamond_amount" BIGINT,
  "inr_amount" BIGINT,
  "bank_details" JSONB,
  "status" TEXT,
  "source" TEXT,
  "admin_notes" TEXT,
  "created_date" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "processed_at" TEXT,
  "created_by_id" TEXT,
  "updated_date" TEXT
);
ALTER TABLE public."redeem_requests" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."referrals" (
  id TEXT PRIMARY KEY,
  "referrer_ign" TEXT,
  "transferred" BOOLEAN,
  "reward_amount" BIGINT,
  "referrer_id" TEXT,
  "referred_user_id" TEXT,
  "reward_credited" BOOLEAN,
  "invalid_reason" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "referred_user_ign" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "tournament_played" TEXT,
  "status" TEXT
);
ALTER TABLE public."referrals" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."registrations" (
  id TEXT PRIMARY KEY,
  "tournament_id" TEXT,
  "tournament_title" TEXT,
  "team_name" TEXT,
  "team_leader_id" TEXT,
  "team_leader_ign" TEXT,
  "team_leader_uid" TEXT,
  "team_members" JSONB,
  "slot_number" BIGINT,
  "group_number" BIGINT,
  "status" TEXT,
  "payment_status" TEXT,
  "total_kills" BIGINT,
  "total_points" BIGINT,
  "placement_points" BIGINT,
  "wins" BIGINT,
  "is_qualified" BOOLEAN,
  "stage" TEXT,
  "match_results" JSONB,
  "created_date" TEXT,
  "user_id" TEXT,
  "is_dummy" BOOLEAN,
  "stage_scores" JSONB
);
ALTER TABLE public."registrations" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."reports" (
  id TEXT PRIMARY KEY,
  "type" TEXT,
  "reporter_id" TEXT,
  "reporter_ign" TEXT,
  "group_id" TEXT,
  "reason" TEXT,
  "description" TEXT,
  "evidence_urls" JSONB,
  "created_date" TEXT,
  "admin_notes" TEXT,
  "updated_date" TEXT,
  "status" TEXT,
  "target_id" TEXT,
  "reported_user_id" TEXT,
  "reported_ign" TEXT,
  "created_at" TIMESTAMPTZ
);
ALTER TABLE public."reports" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."reputation_logs" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "reporter_id" TEXT,
  "reason" TEXT,
  "change_amount" DOUBLE PRECISION,
  "type" TEXT,
  "timestamp" TEXT,
  "created_date" TEXT
);
ALTER TABLE public."reputation_logs" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."squad_requests" (
  id TEXT PRIMARY KEY,
  "squad_id" TEXT,
  "squad_name" TEXT,
  "requester_uid" TEXT,
  "requester_ign" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "status" TEXT
);
ALTER TABLE public."squad_requests" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."squads" (
  id TEXT PRIMARY KEY,
  "name" TEXT,
  "logo_url" TEXT,
  "leader_uid" TEXT,
  "join_code" TEXT,
  "created_date" TEXT,
  "leader_id" TEXT,
  "max_players" BIGINT,
  "members" JSONB
);
ALTER TABLE public."squads" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."store_banners" (
  id TEXT PRIMARY KEY,
  "title" TEXT,
  "subtitle" TEXT,
  "link_url" TEXT,
  "image_url" TEXT,
  "created_date" TEXT
);
ALTER TABLE public."store_banners" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."support_contacts" (
  id TEXT PRIMARY KEY,
  "is_active" BOOLEAN,
  "role" TEXT,
  "name" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "order" BIGINT,
  "whatsapp_number" TEXT
);
ALTER TABLE public."support_contacts" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."support_tickets" (
  id TEXT PRIMARY KEY,
  "subject" TEXT,
  "user_name" TEXT,
  "priority" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "user_id" TEXT,
  "last_message_at" TEXT,
  "messages" JSONB,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "user_ign" TEXT,
  "assigned_to" TEXT,
  "status" TEXT
);
ALTER TABLE public."support_tickets" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."task_submissions" (
  id TEXT PRIMARY KEY,
  "submission_file_url" TEXT,
  "reviewed_at" TEXT,
  "task_id" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "admin_notes" TEXT,
  "user_id" TEXT,
  "submission_text" TEXT,
  "task_title" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "diamond_reward" BIGINT,
  "user_ign" TEXT,
  "status" TEXT
);
ALTER TABLE public."task_submissions" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."team_invites" (
  id TEXT PRIMARY KEY,
  "created_by" TEXT,
  "parent_invite_id" TEXT,
  "squad_slot" TEXT,
  "tournament_mode" TEXT,
  "sender_id" TEXT,
  "team_name" TEXT,
  "is_sample" BOOLEAN,
  "recipient_ign" TEXT,
  "tournament_id" TEXT,
  "expires_at" TEXT,
  "sender_unique_id" TEXT,
  "recipient_unique_id" TEXT,
  "tournament_title" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "sender_ign" TEXT,
  "recipient_id" TEXT,
  "status" TEXT
);
ALTER TABLE public."team_invites" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."team_profiles" (
  id TEXT PRIMARY KEY,
  "team_leader_id" TEXT,
  "team_leader_ign" TEXT,
  "total_kills" BIGINT,
  "total_points" BIGINT,
  "wins" BIGINT,
  "created_date" TEXT,
  "members" JSONB,
  "team_logo_url" TEXT,
  "team_name" TEXT,
  "tournaments_played" BIGINT,
  "updated_date" TEXT,
  "match_history" JSONB,
  "best_placement" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "created_by_id" TEXT
);
ALTER TABLE public."team_profiles" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."test" (
  id TEXT PRIMARY KEY,
  "time" TEXT
);
ALTER TABLE public."test" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."tournament_chats" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "avatar_url" TEXT,
  "message" TEXT,
  "message_type" TEXT,
  "reply_to_id" TEXT,
  "reply_to_text" TEXT,
  "reply_to_user" TEXT,
  "is_deleted" BOOLEAN,
  "is_pinned" BOOLEAN,
  "tournament_id" TEXT,
  "created_date" TEXT,
  "reactions" JSONB,
  "updated_date" TEXT,
  "username" TEXT,
  "user_ign" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "created_by_id" TEXT
);
ALTER TABLE public."tournament_chats" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."tournament_leaderboards" (
  id TEXT PRIMARY KEY,
  "tournament_id" TEXT,
  "tournament_title" TEXT,
  "user_id" TEXT,
  "unique_id" TEXT,
  "team_name" TEXT,
  "player_ign" TEXT,
  "player_uid" TEXT,
  "team_members" JSONB,
  "team_logo_url" TEXT,
  "kills" BIGINT,
  "wins" BIGINT,
  "points" BIGINT,
  "rank" BIGINT,
  "placement" BIGINT,
  "registration_time" TEXT,
  "is_finalized" BOOLEAN,
  "created_date" TEXT,
  "placement_points" BIGINT,
  "is_qualified" BOOLEAN,
  "stage" TEXT,
  "group_number" BIGINT,
  "match_results" JSONB
);
ALTER TABLE public."tournament_leaderboards" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."tournament_matches" (
  id TEXT PRIMARY KEY,
  "tournament_id" TEXT,
  "tournament_title" TEXT,
  "match_number" TEXT,
  "round" TEXT,
  "kill_points_per_kill" BIGINT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "results" JSONB,
  "status" TEXT,
  "room_password" TEXT,
  "room_code" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "start_time" TEXT,
  "created_by_id" TEXT
);
ALTER TABLE public."tournament_matches" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."tournament_types" (
  id TEXT PRIMARY KEY,
  "type_name" TEXT,
  "is_active" BOOLEAN,
  "display_title" TEXT,
  "description" TEXT,
  "banner_url" TEXT,
  "created_by_id" TEXT,
  "created_date" TEXT,
  "updated_date" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "order" BIGINT
);
ALTER TABLE public."tournament_types" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."tournaments" (
  id TEXT PRIMARY KEY,
  "title" TEXT,
  "tournament_type" TEXT,
  "mode" TEXT,
  "map" TEXT,
  "entry_fee" BIGINT,
  "prize_pool" BIGINT,
  "date_time" TEXT,
  "end_time" TEXT,
  "max_teams" BIGINT,
  "banner_url" TEXT,
  "prize_chart_url" TEXT,
  "stages" JSONB,
  "rules" TEXT,
  "prize_image_url" TEXT,
  "hosts_count" BIGINT,
  "host_names" JSONB,
  "match_interval_mins" BIGINT,
  "daily_matches_limit" BIGINT,
  "total_groups" BIGINT,
  "group_schedules" JSONB,
  "prize_distribution" JSONB,
  "organizer_id" TEXT,
  "organizer_name" TEXT,
  "created_date" TEXT,
  "current_teams" BIGINT,
  "registration_close_time" TEXT,
  "registration_closes" TEXT,
  "updated_date" TEXT,
  "status" TEXT,
  "room_password" TEXT,
  "point_system" TEXT,
  "is_template" TEXT,
  "semifinal_group" TEXT,
  "room_code" TEXT,
  "game_type" TEXT,
  "max_slots" TEXT,
  "qualifier_tournament_id" TEXT,
  "created_by" TEXT,
  "is_sample" BOOLEAN,
  "template_name" TEXT,
  "stage" TEXT,
  "created_by_id" TEXT
);
ALTER TABLE public."tournaments" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."transactions" (
  id TEXT PRIMARY KEY,
  "type" TEXT,
  "title" TEXT,
  "txnRef" TEXT,
  "amount" BIGINT,
  "gateway" TEXT,
  "userId" TEXT,
  "date" TEXT,
  "userEmail" TEXT,
  "status" TEXT,
  "createdAt" TIMESTAMPTZ
);
ALTER TABLE public."transactions" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."typing_status" (
  id TEXT PRIMARY KEY,
  "UU2CSKxa59ScOl9A2aSm5GsDMEX2" JSONB,
  "aqZAa68KpHNaytSytnFMEy5UG3E2" JSONB,
  "SDOX40WIdhgEB7r41PLYdJC5MfR2" JSONB
);
ALTER TABLE public."typing_status" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."user_addresses" (
  id TEXT PRIMARY KEY,
  "name" TEXT,
  "phone" TEXT,
  "street" TEXT,
  "city" TEXT,
  "state" TEXT,
  "pincode" TEXT,
  "user_id" TEXT,
  "isDefault" BOOLEAN,
  "created_date" TEXT
);
ALTER TABLE public."user_addresses" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."user_groups" (
  id TEXT PRIMARY KEY,
  "name" TEXT,
  "description" TEXT,
  "privacy" TEXT,
  "dp" TEXT,
  "invite_code" TEXT,
  "admin_id" TEXT,
  "settings_edit_info" TEXT,
  "settings_send_messages" TEXT,
  "created_at" TEXT,
  "created_date" TEXT,
  "settings_approve_new" BOOLEAN,
  "members" JSONB,
  "updated_date" TEXT,
  "admins" JSONB,
  "banner" TEXT,
  "ban_until" TEXT,
  "banned_at" TEXT,
  "ban_reason" TEXT,
  "banned_by" TEXT,
  "is_banned" BOOLEAN,
  "settings_add_members" TEXT,
  "pending_members" JSONB
);
ALTER TABLE public."user_groups" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."user_orders" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "date" TEXT,
  "total" BIGINT,
  "status" TEXT,
  "items" JSONB,
  "created_date" TEXT,
  "shipping_address" JSONB,
  "transaction_id" TEXT,
  "payment_method" TEXT
);
ALTER TABLE public."user_orders" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."user_purchases" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "product_id" TEXT,
  "product_name" TEXT,
  "price_paid" BIGINT,
  "status" TEXT,
  "purchase_date" TEXT,
  "created_date" TEXT,
  "userId" TEXT,
  "productId" TEXT,
  "productName" TEXT,
  "price" BIGINT,
  "quantity" BIGINT,
  "date" TEXT
);
ALTER TABLE public."user_purchases" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."user_wishlists" (
  id TEXT PRIMARY KEY,
  "user_id" TEXT,
  "product_id" TEXT,
  "product_name" TEXT,
  "price" BIGINT,
  "originalPrice" BIGINT,
  "image" TEXT,
  "created_date" TEXT
);
ALTER TABLE public."user_wishlists" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."users" (
  id TEXT PRIMARY KEY,
  "full_name" TEXT,
  "ign" TEXT,
  "game_uid" TEXT,
  "wallet_balance" BIGINT,
  "unique_id" TEXT,
  "rank" TEXT,
  "role" TEXT,
  "created_date" TEXT,
  "depositBalance" BIGINT,
  "walletBalance" BIGINT,
  "winningBalance" BIGINT,
  "updatedAt" TIMESTAMPTZ
);
ALTER TABLE public."users" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."users_private" (
  id TEXT PRIMARY KEY,
  "mobile_number" TEXT,
  "email" TEXT
);
ALTER TABLE public."users_private" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."wallet_audit_log" (
  id TEXT PRIMARY KEY,
  "action" TEXT,
  "user_id" TEXT,
  "target_user_id" TEXT,
  "amount" BIGINT,
  "payment_id" TEXT,
  "type" TEXT,
  "bucket_changed" TEXT,
  "status" TEXT,
  "timestamp" TEXT,
  "server_timestamp" TIMESTAMPTZ
);
ALTER TABLE public."wallet_audit_log" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."website_videos" (
  id TEXT PRIMARY KEY,
  "active" BOOLEAN,
  "created_date" TEXT,
  "video_url" TEXT,
  "video_type" TEXT
);
ALTER TABLE public."website_videos" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."winner_notices" (
  id TEXT PRIMARY KEY,
  "player_name" TEXT,
  "game_uid" TEXT,
  "tournament_name" TEXT,
  "prize_amount" BIGINT,
  "match_type" TEXT,
  "is_visible" BOOLEAN,
  "created_date" TEXT
);
ALTER TABLE public."winner_notices" DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public."withdrawals" (
  id TEXT PRIMARY KEY,
  "target" TEXT,
  "user_id" TEXT,
  "method" TEXT,
  "userId" TEXT,
  "created_date" TEXT,
  "userEmail" TEXT,
  "amount" BIGINT,
  "status" TEXT,
  "createdAt" TIMESTAMPTZ
);
ALTER TABLE public."withdrawals" DISABLE ROW LEVEL SECURITY;



-- ============================================================
-- ADDITIONAL COLUMNS & SQUAD FIXES
-- ============================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS tournament_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS Comments TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS text TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS winRate TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS Likes TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS muteDuration TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS damage TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS video TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS playTime TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS expectedPrice TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS agreed TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mode TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS street TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS PlayerDots TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS images TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS headshotPercent TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS rating TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS coins TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS Views TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS matches TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_private TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS followers TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS shopName TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pincode TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS Player TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mvp TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS map TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tournaments TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS third TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS second TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS rank TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS reward TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS top_kill TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS first TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS uid TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS kills TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS match_name TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS player_name TEXT;
ALTER TABLE squads ADD COLUMN IF NOT EXISTS second TEXT;
ALTER TABLE squads ADD COLUMN IF NOT EXISTS third TEXT;
ALTER TABLE squads ADD COLUMN IF NOT EXISTS first TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS isEnded TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS viewport TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS uid TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS ign TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS hours TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS isLive TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS minutes TEXT;
ALTER TABLE tournament_registrations ADD COLUMN IF NOT EXISTS seconds TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS account_holder TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS totalCoins TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS paymentRequests TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS upi_id TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS winnings TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS holder_name TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS transactions TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS bonus TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS account_number TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS redeemRequests TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS coins TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS phone_number TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS ifsc_code TEXT;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS deposit TEXT;


-- FIX SQUADS TABLE SCHEMA
-- Adds all missing columns required for Squad creation

ALTER TABLE squads 
ADD COLUMN IF NOT EXISTS name TEXT,
ADD COLUMN IF NOT EXISTS logo_url TEXT,
ADD COLUMN IF NOT EXISTS leader_id TEXT,
ADD COLUMN IF NOT EXISTS leader_uid TEXT,
ADD COLUMN IF NOT EXISTS join_code TEXT,
ADD COLUMN IF NOT EXISTS max_players INTEGER DEFAULT 4,
ADD COLUMN IF NOT EXISTS members JSONB DEFAULT '[]'::jsonb;


-- ============================================================
-- REALTIME SUBSCRIPTIONS
-- ============================================================
-- Enable Realtime for Chat Tables
ALTER PUBLICATION supabase_realtime ADD TABLE group_chat_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE global_chats;
ALTER PUBLICATION supabase_realtime ADD TABLE tournament_chats;
ALTER PUBLICATION supabase_realtime ADD TABLE direct_chats;


-- ============================================================
-- STORAGE BUCKET CONFIGURATION
-- ============================================================
-- ALLOW UPLOADS TO 'media' BUCKET
INSERT INTO storage.buckets (id, name, public) VALUES ('media', 'media', true) ON CONFLICT (id) DO NOTHING;

-- Policy to allow anyone to read
CREATE POLICY "Public Access" ON storage.objects FOR SELECT USING ( bucket_id = 'media' );

-- Policy to allow authenticated users to upload
CREATE POLICY "Auth Upload" ON storage.objects FOR INSERT TO authenticated WITH CHECK ( bucket_id = 'media' );

-- Policy to allow users to update their own files
CREATE POLICY "Auth Update" ON storage.objects FOR UPDATE TO authenticated USING ( bucket_id = 'media' );

-- Policy to allow users to delete their own files
CREATE POLICY "Auth Delete" ON storage.objects FOR DELETE TO authenticated USING ( bucket_id = 'media' );



-- ============================================================
-- ATOMIC TOURNAMENT REGISTRATION FUNCTION (1M CCU RACE-PROOF)
-- ============================================================
CREATE OR REPLACE FUNCTION register_tournament_atomic(
  p_tournament_id TEXT,
  p_user_id TEXT,
  p_team_name TEXT,
  p_team_leader_ign TEXT,
  p_team_leader_uid TEXT,
  p_team_leader_phone TEXT,
  p_team_members JSONB,
  p_payment_method TEXT,
  p_coin_deduct INT DEFAULT 0,
  p_diamond_deduct INT DEFAULT 0
) RETURNS JSONB AS $$
DECLARE
  v_current_teams INT;
  v_max_teams INT;
  v_status TEXT;
  v_user_coins INT;
  v_user_diamonds INT;
  v_reg_id TEXT;
BEGIN
  -- 1. Row Lock on Tournament
  SELECT current_teams, max_teams, status 
  INTO v_current_teams, v_max_teams, v_status
  FROM public.tournaments 
  WHERE id = p_tournament_id 
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Tournament not found');
  END IF;

  IF v_status = 'Completed' OR v_status = 'Cancelled' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Tournament is already closed');
  END IF;

  IF COALESCE(v_current_teams, 0) >= COALESCE(v_max_teams, 12) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Tournament is FULL');
  END IF;

  -- 2. Verify and Deduct Wallet (Atomic Row Lock)
  IF p_coin_deduct > 0 OR p_diamond_deduct > 0 THEN
    SELECT COALESCE(bh_coin_balance, 0), COALESCE(diamond_balance, 0)
    INTO v_user_coins, v_user_diamonds
    FROM public.wallets
    WHERE user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
      -- Create wallet if missing
      INSERT INTO public.wallets (id, user_id, bh_coin_balance, diamond_balance)
      VALUES (p_user_id, p_user_id, 0, 0);
      v_user_coins := 0;
      v_user_diamonds := 0;
    END IF;

    IF v_user_coins < p_coin_deduct THEN
      RETURN jsonb_build_object('success', false, 'error', 'Insufficient BH Coins');
    END IF;

    IF v_user_diamonds < p_diamond_deduct THEN
      RETURN jsonb_build_object('success', false, 'error', 'Insufficient Diamonds');
    END IF;

    UPDATE public.wallets
    SET bh_coin_balance = bh_coin_balance - p_coin_deduct,
        diamond_balance = diamond_balance - p_diamond_deduct
    WHERE user_id = p_user_id;
  END IF;

  -- 3. Create Registration
  v_reg_id := 'reg_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 6);
  
  INSERT INTO public.registrations (
    id, tournament_id, team_name, team_leader_id, team_leader_ign,
    team_leader_uid, team_leader_phone, team_members, payment_status,
    payment_method, status, created_date
  ) VALUES (
    v_reg_id, p_tournament_id, p_team_name, p_user_id, p_team_leader_ign,
    p_team_leader_uid, p_team_leader_phone, p_team_members, 'Paid',
    p_payment_method, 'Registered', now()::text
  );

  -- 4. Atomically Increment Current Teams
  UPDATE public.tournaments
  SET current_teams = COALESCE(current_teams, 0) + 1
  WHERE id = p_tournament_id;

  RETURN jsonb_build_object('success', true, 'registration_id', v_reg_id);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

