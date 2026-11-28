package com.battlehub.ff;

/**
 * SupabaseConfig - Centralized Backend Constants for Native Android
 */
public final class SupabaseConfig {
    public static final String SUPABASE_URL = "https://ldyipboiekatotlhmyxh.supabase.co";
    public static final String SUPABASE_ANON_KEY = "sb_publishable_grMOqvhxYEaHzoW4GGt7PQ_0PPSB2Ao";
    public static final String REST_CALLS_URL = SUPABASE_URL + "/rest/v1/calls";
    public static final String REST_MESSAGES_URL = SUPABASE_URL + "/rest/v1/group_chat_messages";
    public static final String REST_DIRECT_CHATS_URL = SUPABASE_URL + "/rest/v1/direct_chats";
    public static final String REST_USERS_URL = SUPABASE_URL + "/rest/v1/users";

    private SupabaseConfig() {}
}
