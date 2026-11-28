package com.battlehub.ff;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Build;
import android.util.Log;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * CallActionReceiver - Notification Button Action Handler
 * 
 * 1. [Decline]: Instantly stops ringtone, dismisses notification, and updates Supabase to 'rejected'.
 *    App does not open (0ms native response).
 * 2. [End Call]: Dismisses active notification, stops foreground service, notifies WebView, and updates
 *    Supabase to 'ended' directly.
 */
public class CallActionReceiver extends BroadcastReceiver {

    private static final String TAG = "CallActionReceiver";
    private static final MediaType JSON = MediaType.parse("application/json; charset=utf-8");
    private static final OkHttpClient httpClient = new OkHttpClient.Builder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .writeTimeout(5, TimeUnit.SECONDS)
            .readTimeout(5, TimeUnit.SECONDS)
            .build();

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;

        Log.d(TAG, "Notification action received: " + action);

        switch (action) {
            case "ACTION_DECLINE_CALL":
                handleDecline(context, intent);
                break;

            case "ACTION_END_CALL":
                handleEndCall(context, intent);
                break;

            case "ACTION_DISMISS_CHAT":
                String chatKey = intent.getStringExtra("chat_key");
                if (chatKey != null) {
                    IncomingCallService.clearChatHistory(context, chatKey);
                }
                break;

            case "ACTION_MARK_CHAT_READ":
                handleMarkChatRead(context, intent);
                break;

            case "ACTION_REPLY_CHAT":
                handleReplyChat(context, intent);
                break;

            case "ACTION_DISMISS_MISSED_CALL":
                String callerKey = intent.getStringExtra("caller_key");
                if (callerKey != null) {
                    CallNotificationManager.clearMissedCallCount(context, callerKey);
                }
                break;

            case "ACTION_SHOW_MISSED_CALL":
                String caller = intent.getStringExtra("caller_name");
                String avatar = intent.getStringExtra("caller_avatar");
                boolean video = intent.getBooleanExtra("is_video", false);
                CallNotificationManager.showMissedCallNotification(context, caller, avatar, video);
                break;
        }
    }

    private void handleDecline(Context context, Intent intent) {
        String callId = intent.getStringExtra("call_id");

        // 1. Instantly stop ringtone & cancel notification (0ms!)
        CallNotificationManager.cancelIncomingNotification(context);

        // 2. Broadcast decline event to WebView listener
        Intent declineBroadcast = new Intent("ACTION_DECLINE_CALL_FROM_NOTIFICATION");
        declineBroadcast.setPackage(context.getPackageName());
        if (callId != null) declineBroadcast.putExtra("call_id", callId);
        context.sendBroadcast(declineBroadcast);

        // 3. Reject call in Supabase via reliable background OkHttp PATCH
        if (callId != null && !callId.trim().isEmpty()) {
            final String safeCallId = callId.trim();
            new Thread(() -> {
                try {
                    String url = SupabaseConfig.REST_CALLS_URL + "?id=eq." + safeCallId;
                    String now = java.time.Instant.now().toString();
                    RequestBody body = RequestBody.create("{\"status\":\"rejected\",\"updated_at\":\"" + now + "\"}", JSON);
                    Request request = new Request.Builder()
                            .url(url)
                            .patch(body)
                            .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                            .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                            .addHeader("Content-Type", "application/json")
                            .build();

                    try (Response response = httpClient.newCall(request).execute()) {
                        Log.d(TAG, "Supabase reject response: " + response.code());
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Failed to reject call in Supabase: " + e.getMessage());
                }
            }).start();
        }

        Log.d(TAG, "Call declined successfully: " + callId);
    }

    private void handleEndCall(Context context, Intent intent) {
        String callId = (intent != null) ? intent.getStringExtra("call_id") : null;

        // 1. Immediately dismiss notifications & stop background service
        CallForegroundService.isServiceRunning = false;
        CallNotificationManager.cancelAllCallNotifications(context);

        Intent stopService = new Intent(context, CallForegroundService.class);
        context.stopService(stopService);

        // 2. Explicit package targeted broadcast so Android 14+ guarantees delivery to WebView listener
        Intent endBroadcast = new Intent("ACTION_END_CALL_FROM_NOTIFICATION");
        endBroadcast.setPackage(context.getPackageName());
        context.sendBroadcast(endBroadcast);

        // 3. Update Supabase to ended directly from native thread
        if (callId != null && !callId.trim().isEmpty()) {
            final String safeCallId = callId.trim();
            new Thread(() -> {
                try {
                    String url = SupabaseConfig.REST_CALLS_URL + "?id=eq." + safeCallId;
                    String now = java.time.Instant.now().toString();
                    RequestBody body = RequestBody.create("{\"status\":\"ended\",\"updated_at\":\"" + now + "\"}", JSON);
                    Request request = new Request.Builder()
                            .url(url)
                            .patch(body)
                            .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                            .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                            .addHeader("Content-Type", "application/json")
                            .build();

                    try (Response response = httpClient.newCall(request).execute()) {
                        Log.d(TAG, "Supabase end call response: " + response.code());
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Failed to end call in Supabase: " + e.getMessage());
                }
            }).start();
        }

        Log.d(TAG, "Call ended from notification: " + callId);
    }

    private void handleMarkChatRead(Context context, Intent intent) {
        String chatKey = intent.getStringExtra("chat_key");
        String chatId = intent.getStringExtra("chat_id");
        int notifId = intent.getIntExtra("notif_id", -1);
        String senderName = intent.getStringExtra("sender_name");

        Log.d(TAG, "ACTION_MARK_CHAT_READ received for chatKey=" + chatKey + " chatId=" + chatId + " notifId=" + notifId + " sender=" + senderName);

        // 1. Immediately dismiss notification from status bar
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            if (notifId != -1) {
                manager.cancel(notifId);
            }
            if (chatKey != null) {
                manager.cancel(IncomingCallService.getNotificationIdForChat(chatKey));
            }
            // Dismiss summary if no other chat notifications remain
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    android.service.notification.StatusBarNotification[] activeNotifs = manager.getActiveNotifications();
                    boolean hasOtherChatNotifs = false;
                    if (activeNotifs != null) {
                        for (android.service.notification.StatusBarNotification sbn : activeNotifs) {
                            if (sbn.getId() != notifId && sbn.getId() != IncomingCallService.SUMMARY_NOTIFICATION_ID) {
                                if ("chat_messages".equals(sbn.getNotification().getChannelId())) {
                                    hasOtherChatNotifs = true;
                                    break;
                                }
                            }
                        }
                    }
                    if (!hasOtherChatNotifs) {
                        manager.cancel(IncomingCallService.SUMMARY_NOTIFICATION_ID);
                    }
                }
            } catch (Exception ignored) {}
        }

        // 2. Clear local notification history for this chat
        if (chatKey != null) {
            IncomingCallService.clearChatHistory(context, chatKey);
        }
        if (chatId != null && !chatId.equals(chatKey)) {
            IncomingCallService.clearChatHistory(context, chatId);
        }

        // 3. Mark messages as read in Supabase REST API (turns double ticks BLUE!)
        markMessagesAsReadInSupabase(chatId, chatKey, senderName);
    }

    private void markMessagesAsReadInSupabase(String chatId, String chatKey, String senderName) {
        new Thread(() -> {
            try {
                RequestBody body = RequestBody.create("{\"is_read\":true,\"delivery_status\":\"read\"}", JSON);
                List<String> urlsToUpdate = new ArrayList<>();

                String targetId = (chatId != null && !chatId.trim().isEmpty()) ? chatId.trim() : chatKey;

                if (targetId != null && targetId.startsWith("direct_")) {
                    String[] parts = targetId.replace("direct_", "").split("_");
                    if (parts.length == 2 && !parts[0].isEmpty() && !parts[1].isEmpty()) {
                        String var1 = "direct_" + parts[0] + "_" + parts[1];
                        String var2 = "direct_" + parts[1] + "_" + parts[0];
                        urlsToUpdate.add(SupabaseConfig.REST_MESSAGES_URL + "?group_id=in.(" + var1 + "," + var2 + ")&is_read=eq.false");
                    } else {
                        urlsToUpdate.add(SupabaseConfig.REST_MESSAGES_URL + "?group_id=eq." + targetId + "&is_read=eq.false");
                    }
                } else if (targetId != null && !targetId.trim().isEmpty() && !targetId.equalsIgnoreCase("general")) {
                    urlsToUpdate.add(SupabaseConfig.REST_MESSAGES_URL + "?group_id=eq." + targetId + "&is_read=eq.false");
                }

                // Note: Only update by conversation targetId (direct_X_Y or group_id).
                // Do NOT query blindly by senderName, ensuring other users' messages are never altered!

                for (String url : urlsToUpdate) {
                    try {
                        Request request = new Request.Builder()
                                .url(url)
                                .patch(body)
                                .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Content-Type", "application/json")
                                .build();

                        try (Response response = httpClient.newCall(request).execute()) {
                            Log.d(TAG, "Mark read Supabase response: " + response.code() + " for url: " + url);
                        }
                    } catch (Exception e) {
                        Log.e(TAG, "Error updating messages for url " + url + ": " + e.getMessage());
                    }
                }

                // Also update direct_chats unread_count to 0
                if (targetId != null && targetId.startsWith("direct_")) {
                    String[] parts = targetId.replace("direct_", "").split("_");
                    if (parts.length == 2 && !parts[0].isEmpty() && !parts[1].isEmpty()) {
                        String var1 = "direct_" + parts[0] + "_" + parts[1];
                        String var2 = "direct_" + parts[1] + "_" + parts[0];
                        String dcUrl = SupabaseConfig.REST_DIRECT_CHATS_URL + "?id=in.(" + var1 + "," + var2 + ")";
                        RequestBody dcBody = RequestBody.create("{\"unread_count\":0}", JSON);
                        Request dcRequest = new Request.Builder()
                                .url(dcUrl)
                                .patch(dcBody)
                                .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Content-Type", "application/json")
                                .build();
                        try (Response response = httpClient.newCall(dcRequest).execute()) {
                            Log.d(TAG, "direct_chats unread_count reset response: " + response.code());
                        } catch (Exception ignored) {}
                    }
                }
            } catch (Exception e) {
                Log.e(TAG, "Failed to mark messages as read: " + e.getMessage());
            }
        }).start();
    }

    /**
     * WhatsApp-standard Direct Inline Quick Reply:
     * Receives reply text from RemoteInput in the notification shade,
     * immediately records reply in local history, refreshes notification card
     * with consecutive reply capability retained, injects sender identity from session,
     * and sends message + FCM push in background WITHOUT launching the heavy app!
     */
    private void handleReplyChat(Context context, Intent intent) {
        android.os.Bundle remoteInput = androidx.core.app.RemoteInput.getResultsFromIntent(intent);
        if (remoteInput == null) return;

        CharSequence replyText = remoteInput.getCharSequence("key_text_reply");
        if (replyText == null || replyText.toString().trim().isEmpty()) return;

        final String text = replyText.toString().trim();
        final String chatKey = intent.getStringExtra("chat_key");
        final String chatId = intent.getStringExtra("chat_id");
        final int notifId = intent.getIntExtra("notif_id", -1);
        final String senderName = intent.getStringExtra("sender_name");
        final String groupName = intent.getStringExtra("group_name");
        final String senderAvatar = intent.getStringExtra("sender_avatar");
        final String senderId = intent.getStringExtra("sender_id");

        Log.d(TAG, "Direct inline reply received: '" + text + "' for chatKey=" + chatKey);

        final PendingResult asyncResult = goAsync();
        new Thread(() -> {
            try {
                // 1. Strict Monotonic Order: Save reply to local history with timestamp > incoming message!
                // Saved as "You" matching WhatsApp standard
                long replyTime = System.currentTimeMillis();
                List<IncomingCallService.StoredChatMessage> hist = IncomingCallService.getChatHistory(context, chatKey);
                if (!hist.isEmpty()) {
                    long lastMsgTime = hist.get(hist.size() - 1).timestamp;
                    if (replyTime <= lastMsgTime) {
                        replyTime = lastMsgTime + 1000L;
                    }
                }
                IncomingCallService.saveChatMessageWithTime(context, chatKey, "You", text, replyTime);

                // 2. Refresh notification in status bar with user's own profile photo & WhatsApp-style "You" sub-header!
                // Runs on background thread, so Glide loads user's avatar seamlessly!
                try {
                    androidx.core.app.NotificationCompat.Builder repliedBuilder = IncomingCallService.buildConversationNotification(
                            context, chatKey, chatId, senderName, groupName != null ? groupName : "", senderAvatar, senderId, notifId, true
                    );
                    NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                    if (manager != null) {
                        manager.notify(notifId, repliedBuilder.build());
                        Log.d(TAG, "Chat conversation notification refreshed with reply: " + text);
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Failed to refresh chat notification after reply: " + e.getMessage());
                }

                // 3. Mark incoming messages as read in Supabase (turns sender checkmarks BLUE!)
                markMessagesAsReadInSupabase(chatId, chatKey, senderName);
                String targetGroupId = (chatId != null && !chatId.isEmpty()) ? chatId : chatKey;
                String now = java.time.Instant.now().toString();
                String msgId = (java.util.UUID.randomUUID().toString()).replace("-", "").substring(0, 20);

                // Read logged-in user profile from SharedPreferences
                android.content.SharedPreferences sessionPrefs = context.getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);
                String myUserId = sessionPrefs.getString("user_id", "");
                String myUserIgn = sessionPrefs.getString("user_ign", "Player");
                String myUserName = sessionPrefs.getString("user_name", myUserIgn);
                String myAvatarUrl = sessionPrefs.getString("avatar_url", "");
                String myEmail = sessionPrefs.getString("email", "");

                org.json.JSONObject payload = new org.json.JSONObject();
                payload.put("id", msgId);
                payload.put("group_id", targetGroupId);
                payload.put("message", text);
                payload.put("message_type", "text");
                payload.put("delivery_status", "delivered");
                payload.put("is_read", false);
                payload.put("is_delivered", true);
                if (!myUserId.isEmpty()) payload.put("user_id", myUserId);
                if (!myUserIgn.isEmpty()) payload.put("user_ign", myUserIgn);
                if (!myUserName.isEmpty()) payload.put("username", myUserName);
                if (!myAvatarUrl.isEmpty()) payload.put("avatar_url", myAvatarUrl);
                if (!myEmail.isEmpty()) payload.put("sender_email", myEmail);

                RequestBody body = RequestBody.create(payload.toString(), JSON);
                Request request = new Request.Builder()
                        .url(SupabaseConfig.REST_MESSAGES_URL)
                        .post(body)
                        .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                        .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                        .addHeader("Content-Type", "application/json")
                        .addHeader("Prefer", "return=minimal")
                        .build();

                try (Response response = httpClient.newCall(request).execute()) {
                    Log.d(TAG, "Direct reply Supabase response: " + response.code());
                }

                // Also update direct_chats summary in Supabase so the room list has the latest reply
                if (targetGroupId != null && targetGroupId.startsWith("direct_")) {
                    try {
                        org.json.JSONObject dcPayload = new org.json.JSONObject();
                        dcPayload.put("id", targetGroupId);
                        org.json.JSONArray pArr = new org.json.JSONArray();
                        if (!myUserId.isEmpty()) pArr.put(myUserId);
                        if (senderId != null && !senderId.isEmpty()) pArr.put(senderId);
                        dcPayload.put("participants", pArr);
                        dcPayload.put("last_message", text.length() > 60 ? text.substring(0, 60) : text);
                        dcPayload.put("last_message_timestamp", now);
                        dcPayload.put("last_message_sender_id", myUserId);
                        dcPayload.put("last_sender_name", myUserIgn);

                        RequestBody dcBody = RequestBody.create(dcPayload.toString(), JSON);
                        Request dcReq = new Request.Builder()
                                .url(SupabaseConfig.REST_DIRECT_CHATS_URL + "?on_conflict=id")
                                .post(dcBody)
                                .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Content-Type", "application/json")
                                .addHeader("Prefer", "resolution=merge-duplicates")
                                .build();
                        try (Response dcRes = httpClient.newCall(dcReq).execute()) {
                            Log.d(TAG, "direct_chats summary upsert response: " + dcRes.code());
                        }
                    } catch (Exception ex) {
                        Log.e(TAG, "Failed to update direct_chats summary: " + ex.getMessage());
                    }
                }

                // Determine recipient ID for FCM Push (never notify self!)
                String recipientId = senderId;
                if (targetGroupId != null && targetGroupId.startsWith("direct_")) {
                    String[] parts = targetGroupId.replace("direct_", "").split("_");
                    if (parts.length == 2 && !parts[0].isEmpty() && !parts[1].isEmpty()) {
                        if (myUserId.isEmpty()) {
                            if (parts[0].equals(senderId)) {
                                recipientId = parts[0];
                                myUserId = parts[1];
                            } else if (parts[1].equals(senderId)) {
                                recipientId = parts[1];
                                myUserId = parts[0];
                            }
                        } else {
                            if (parts[0].equals(myUserId)) {
                                recipientId = parts[1];
                            } else {
                                recipientId = parts[0];
                            }
                        }
                    }
                }

                if (recipientId != null && !recipientId.isEmpty() && !recipientId.equals(myUserId)) {
                    sendPushNotificationToRecipient(context, recipientId, myUserId, myUserIgn, myAvatarUrl, text, targetGroupId, msgId);
                } else {
                    Log.d(TAG, "Skipping FCM push: recipientId is empty or matches self (myUserId=" + myUserId + ", recipientId=" + recipientId + ")");
                }
            } catch (Exception e) {
                Log.e(TAG, "Direct reply Supabase send error: " + e.getMessage());
            } finally {
                asyncResult.finish();
            }
        }).start();
    }

    private void sendPushNotificationToRecipient(Context context, String recipientId, String senderUserId, String senderIgn, String senderAvatar, String text, String chatId, String messageId) {
        try {
            // 1. Fetch recipient's FCM token from Supabase
            String tokenUrl = SupabaseConfig.REST_USERS_URL + "?id=eq." + recipientId + "&select=fcm_token";
            Request tokenReq = new Request.Builder()
                    .url(tokenUrl)
                    .get()
                    .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                    .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                    .build();

            String fcmToken = null;
            try (Response resp = httpClient.newCall(tokenReq).execute()) {
                if (resp.isSuccessful() && resp.body() != null) {
                    org.json.JSONArray users = new org.json.JSONArray(resp.body().string());
                    if (users.length() > 0) {
                        fcmToken = users.getJSONObject(0).optString("fcm_token", null);
                    }
                }
            }

            if (fcmToken != null && !fcmToken.trim().isEmpty() && !fcmToken.equals("null")) {
                // 2. Dispatch FCM push via native on-device FCM v1 engine (pure data-only!)
                // This guarantees delivery to IncomingCallService.onMessageReceived() for
                // WhatsApp MessagingStyle stacking, circular avatar, and inline quick reply!
                boolean sent = FcmVoipSender.sendChatMessagePush(
                        context,
                        fcmToken,
                        chatId != null ? chatId : "",
                        messageId != null ? messageId : "",
                        senderIgn != null ? senderIgn : "Player",
                        senderAvatar != null ? senderAvatar : "",
                        senderUserId != null ? senderUserId : "",
                        text
                );
                Log.d(TAG, "Reply push dispatched via native FCM v1 to recipient " + recipientId + " success: " + sent);
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to send reply push: " + e.getMessage());
        }
    }
}
