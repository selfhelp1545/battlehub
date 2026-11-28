package com.battlehub.ff;

import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Looper;
import android.util.LruCache;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;

import com.bumptech.glide.Glide;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * IncomingCallService - Firebase Cloud Messaging Handler
 * 
 * Standard WhatsApp / Telegram Architecture:
 * 1. Handles high-priority incoming call alerts (direct to heads-up banner & MainActivity)
 * 2. Handles chat notifications with WhatsApp-grade message stacking, persistent history,
 *    circular sender profile avatar, and small BattleHub logo badge via NotificationCompat.MessagingStyle!
 */
public class IncomingCallService extends FirebaseMessagingService {

    private static final LruCache<String, Bitmap> avatarCache = new LruCache<>(40);
    private static final LruCache<String, Boolean> recentProcessedMessageIds = new LruCache<>(100);

    private static final String TAG = "IncomingCallService";
    private static final String PREFS_CHAT_NOTIFS = "bh_chat_notifications_v2";
    private static final String KEY_PREFIX_HISTORY = "history_";
    public static final String CHAT_GROUP_KEY = "com.battlehub.ff.CHAT_MESSAGES";
    public static final int SUMMARY_NOTIFICATION_ID = 19999;

    private static final MediaType JSON = MediaType.parse("application/json; charset=utf-8");
    private static final OkHttpClient httpClient = new OkHttpClient.Builder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .writeTimeout(5, TimeUnit.SECONDS)
            .readTimeout(5, TimeUnit.SECONDS)
            .build();

    public static class StoredChatMessage {
        public String text;
        public long timestamp;
        public String senderName;

        public StoredChatMessage(String text, long timestamp, String senderName) {
            this.text = text;
            this.timestamp = timestamp;
            this.senderName = senderName;
        }
    }

    /**
     * Compute canonical persistent conversation key so direct chats between User A and User B
     * always resolve to the exact same key and notification ID regardless of sender order!
     */
    public static String getCanonicalChatKey(String chatKey) {
        if (chatKey != null && chatKey.startsWith("direct_")) {
            String[] parts = chatKey.replace("direct_", "").split("_");
            if (parts.length == 2 && !parts[0].isEmpty() && !parts[1].isEmpty()) {
                if (parts[0].compareTo(parts[1]) > 0) {
                    return "direct_" + parts[1] + "_" + parts[0];
                } else {
                    return "direct_" + parts[0] + "_" + parts[1];
                }
            }
        }
        return chatKey != null ? chatKey : "general";
    }

    /**
     * Retrieve persisted message history for a conversation from SharedPreferences
     */
    public static synchronized List<StoredChatMessage> getChatHistory(Context context, String chatKey) {
        final String canonicalKey = getCanonicalChatKey(chatKey);
        List<StoredChatMessage> list = new ArrayList<>();
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_CHAT_NOTIFS, Context.MODE_PRIVATE);
            String rawJson = prefs.getString(KEY_PREFIX_HISTORY + canonicalKey, null);
            if (rawJson != null && !rawJson.isEmpty()) {
                JSONArray arr = new JSONArray(rawJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.getJSONObject(i);
                    list.add(new StoredChatMessage(
                            obj.optString("text", ""),
                            obj.optLong("time", System.currentTimeMillis()),
                            obj.optString("sender", "")
                    ));
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Error reading chat history: " + e.getMessage());
        }
        return list;
    }

    /**
     * Save a new incoming message to SharedPreferences history (keeps up to 15 recent messages)
     */
    public static synchronized void saveChatMessage(Context context, String chatKey, String senderName, String messageText) {
        saveChatMessageWithTime(context, chatKey, senderName, messageText, System.currentTimeMillis());
    }

    /**
     * Save a new chat message to SharedPreferences with strict monotonic timestamp ordering guarantee.
     * Prevents clock skew bugs where subsequent replies appear before earlier incoming messages!
     */
    public static synchronized void saveChatMessageWithTime(Context context, String chatKey, String senderName, String messageText, long timestamp) {
        final String canonicalKey = getCanonicalChatKey(chatKey);
        try {
            String cleanSender = (senderName != null && !senderName.trim().isEmpty()) ? senderName.trim() : "Player";
            String cleanText = (messageText != null) ? messageText.trim() : "";
            if (cleanText.toLowerCase().startsWith(cleanSender.toLowerCase() + ":")) {
                cleanText = cleanText.substring(cleanSender.length() + 1).trim();
            }

            List<StoredChatMessage> history = getChatHistory(context, canonicalKey);
            // Strict monotonic ordering & robust deduplication against duplicate pushes
            if (!history.isEmpty()) {
                // Deduplicate: check if identical message text from same sender exists anywhere in recent history within 45 seconds!
                for (int i = history.size() - 1; i >= Math.max(0, history.size() - 6); i--) {
                    StoredChatMessage m = history.get(i);
                    if (m != null) {
                        String existingText = (m.text != null) ? m.text.trim() : "";
                        if (existingText.toLowerCase().startsWith(cleanSender.toLowerCase() + ":")) {
                            existingText = existingText.substring(cleanSender.length() + 1).trim();
                        }
                        String cleanMText = existingText.replaceFirst("^[A-Za-z0-9_\\s]+:\\s*", "").trim();
                        String cleanIncoming = cleanText.replaceFirst("^[A-Za-z0-9_\\s]+:\\s*", "").trim();
                        boolean textMatches = cleanMText.equalsIgnoreCase(cleanIncoming);
                        if (textMatches && Math.abs(timestamp - m.timestamp) < 45000L) {
                            Log.d(TAG, "Suppressed duplicate chat notification message in history: " + cleanText);
                            return;
                        }
                    }
                }
                StoredChatMessage last = history.get(history.size() - 1);
                long lastTime = last.timestamp;
                if (timestamp <= lastTime) {
                    timestamp = lastTime + 500L;
                }
            }
            history.add(new StoredChatMessage(cleanText, timestamp, cleanSender));
            while (history.size() > 15) {
                history.remove(0);
            }
            JSONArray arr = new JSONArray();
            for (StoredChatMessage m : history) {
                JSONObject obj = new JSONObject();
                obj.put("text", m.text);
                obj.put("time", m.timestamp);
                obj.put("sender", m.senderName);
                arr.put(obj);
            }
            SharedPreferences prefs = context.getSharedPreferences(PREFS_CHAT_NOTIFS, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_PREFIX_HISTORY + canonicalKey, arr.toString()).apply();
        } catch (Exception e) {
            Log.e(TAG, "Error saving chat message: " + e.getMessage());
        }
    }

    /**
     * Clear persisted chat history and cancel the active notification for this conversation
     */
    public static synchronized void clearChatHistory(Context context, String chatKey) {
        final String canonicalKey = getCanonicalChatKey(chatKey);
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_CHAT_NOTIFS, Context.MODE_PRIVATE);
            prefs.edit().remove(KEY_PREFIX_HISTORY + canonicalKey).apply();
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                int notifId = getNotificationIdForChat(canonicalKey);
                manager.cancel(notifId);
            }
        } catch (Exception e) {
            Log.e(TAG, "Error clearing chat history: " + e.getMessage());
        }
    }

    public static int getNotificationIdForChat(String chatKey) {
        String canonicalKey = getCanonicalChatKey(chatKey);
        return 20000 + (Math.abs(canonicalKey.hashCode()) % 70000);
    }

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        Log.d(TAG, "New FCM token generated: " + token);

        try {
            // 1. Forward token to Capacitor PushNotifications plugin
            com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin.onNewToken(token);
        } catch (Exception e) {
            Log.w(TAG, "Could not notify PushNotificationsPlugin: " + e.getMessage());
        }

        try {
            // 2. Cache token in native SharedPreferences
            SharedPreferences sessionPrefs = getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);
            sessionPrefs.edit().putString("fcm_token", token).apply();

            // 3. Directly sync new token to Supabase users table if user is logged in
            String myUserId = sessionPrefs.getString("user_id", null);
            if (myUserId != null && !myUserId.trim().isEmpty()) {
                final String safeId = myUserId.trim();
                new Thread(() -> {
                    try {
                        String url = SupabaseConfig.REST_USERS_URL + "?id=eq." + safeId;
                        JSONObject bodyObj = new JSONObject();
                        bodyObj.put("fcm_token", token);
                        RequestBody body = RequestBody.create(bodyObj.toString(), JSON);
                        Request request = new Request.Builder()
                                .url(url)
                                .patch(body)
                                .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                                .addHeader("Content-Type", "application/json")
                                .build();
                        try (Response response = httpClient.newCall(request).execute()) {
                            Log.d(TAG, "FCM token synced to Supabase for user " + safeId + ": " + response.code());
                        }
                    } catch (Exception err) {
                        Log.e(TAG, "Failed to sync FCM token to Supabase: " + err.getMessage());
                    }
                }).start();
            }
        } catch (Exception e) {
            Log.e(TAG, "Error in onNewToken: " + e.getMessage());
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Log.d(TAG, "FCM message received from: " + remoteMessage.getFrom());

        Map<String, String> data = remoteMessage.getData();
        String type = (data != null) ? data.get("type") : null;

        // 0. WhatsApp Standard: Single Mobile Device Enforcement
        // If this account was logged into another mobile phone, instantly force-logout this device!
        if ("force_logout".equals(type) || "device_logout".equals(type)) {
            Log.w(TAG, "🚨 FORCE LOGOUT: Account logged in on another mobile phone!");
            handleForceLogout();
            return;
        }

        // 0B. Security Guard: If user is logged out of this device, suppress ALL incoming calls and chats!
        SharedPreferences sessionPrefs = getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);
        String myUserId = sessionPrefs.getString("user_id", "");
        if (myUserId == null || myUserId.trim().isEmpty()) {
            Log.w(TAG, "🚫 Suppressed FCM push: No active user session on this phone (User is logged out). Type: " + type);
            return;
        }

        // Check target recipient ID if present in payload (both calls and direct chats)
        String targetRecipientId = (data != null) ? data.get("recipient_id") : null;
        if (targetRecipientId != null && !targetRecipientId.trim().isEmpty()) {
            // If recipient_id does not match the active logged-in user on this device, drop it!
            if (!targetRecipientId.equals(myUserId)) {
                Log.w(TAG, "🚫 Suppressed FCM push: Recipient mismatch (target=" + targetRecipientId + ", active=" + myUserId + ")");
                return;
            }
        }

        // 1. Caller cancelled call — dismiss ringing notification immediately & post Missed Call notification
        if ("cancel_call".equals(type) || "call_cancelled".equals(type)) {
            Log.d(TAG, "🔕 Caller cancelled incoming call — dismissing ringing notification immediately");
            CallNotificationManager.cancelIncomingNotification(this);

            if (CallForegroundService.isServiceRunning) {
                Log.d(TAG, "Call is active in foreground service, skipping missed call notification");
                return;
            }

            String callerName = data != null ? data.get("caller_name") : null;
            String callerAvatar = data != null ? data.get("caller_avatar") : null;
            boolean isVideo = data != null && "true".equalsIgnoreCase(data.get("is_video"));
            if (callerName == null || callerName.trim().isEmpty()) {
                callerName = "Player";
            }

            CallNotificationManager.showMissedCallNotification(this, callerName, callerAvatar, isVideo);
            return;
        }

        // 2. WhatsApp standard: If a call is already active, suppress overlapping incoming call
        if (CallForegroundService.isServiceRunning) {
            Log.d(TAG, "Call is already active in CallForegroundService! Skipping overlapping incoming call.");
            return;
        }

        // 3. Routing: Calls vs App/System Notifications vs Chat Messages
        if ("incoming_call".equals(type)) {
            // Continues below to handle incoming call
        } else if ("notification".equals(type) || "system_notification".equals(type) || "match_update".equals(type) ||
                   (data != null && data.containsKey("notification_id")) ||
                   (data != null && !data.containsKey("chat_id") && !data.containsKey("message_id") && (data.containsKey("title") || data.containsKey("action_url")))) {
            handleSystemNotification(remoteMessage);
            return;
        } else {
            handleChatMessage(remoteMessage);
            return;
        }

        String callId = data.get("call_id");
        String callerName = data.get("caller_name");
        String callerAvatar = data.get("caller_avatar");
        boolean isVideo = "true".equals(data.get("is_video"));

        if (callId == null || callId.isEmpty()) {
            Log.e(TAG, "Call ID missing in FCM data!");
            return;
        }

        if (callerName == null || callerName.isEmpty()) {
            callerName = "Unknown Player";
        }

        Log.d(TAG, "📞 INCOMING CALL! From: " + callerName + " | Video: " + isVideo + " | CallId: " + callId);

        // Guaranteed WhatsApp Standard: Ring device, show heads-up banner if background/locked, or in-app modal if foreground!
        CallNotificationManager.createNotificationChannels(this);
        CallNotificationManager.startRingtone(this);

        // Acknowledge caller in 0ms: Update calls.status to 'ringing' so caller UI accurately displays green 'Ringing ...'
        final String safeCallId = callId;
        new Thread(() -> {
            try {
                String url = SupabaseConfig.REST_CALLS_URL + "?id=eq." + safeCallId;
                RequestBody body = RequestBody.create("{\"status\":\"ringing\",\"updated_at\":\"" + java.time.Instant.now().toString() + "\"}", JSON);
                Request req = new Request.Builder()
                        .url(url)
                        .patch(body)
                        .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                        .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)
                        .addHeader("Content-Type", "application/json")
                        .build();
                try (Response res = httpClient.newCall(req).execute()) {
                    Log.d(TAG, "Ringing ACK Supabase status: " + res.code());
                }
            } catch (Exception e) {
                Log.e(TAG, "Failed to send ringing ACK: " + e.getMessage());
            }
        }).start();

        boolean inForeground = MainActivity.isAppInForeground || isAppInForeground(this);
        Log.d(TAG, "Incoming call received, isAppInForeground=" + inForeground);

        if (!inForeground) {
            wakeUpScreen();
            showIncomingCallNotification(callId, callerName, callerAvatar, isVideo);
        } else {
            Log.d(TAG, "App is in foreground -> showing in-app UI only, suppressing top notification banner");
        }

        // Also notify in-app WebView if active
        if (NativeCallPlugin.instance != null) {
            NativeCallPlugin.instance.notifyIncomingCall(callId, callerName, callerAvatar, isVideo);
        }


    }

    private void wakeUpScreen() {
        try {
            PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (powerManager != null && !powerManager.isInteractive()) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock wakeLock = powerManager.newWakeLock(
                        PowerManager.SCREEN_BRIGHT_WAKE_LOCK |
                        PowerManager.ACQUIRE_CAUSES_WAKEUP |
                        PowerManager.ON_AFTER_RELEASE,
                        "BattleHub:IncomingCallWake"
                );
                wakeLock.acquire(15000);
                Log.d(TAG, "Screen woke up for incoming call (SCREEN_BRIGHT_WAKE_LOCK)");
            }
        } catch (Exception e) {
            Log.e(TAG, "Bright wakelock failed, trying partial wakelock: " + e.getMessage());
            try {
                PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (powerManager != null) {
                    PowerManager.WakeLock wakeLock = powerManager.newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                            "BattleHub:IncomingCallWakePartial"
                    );
                    wakeLock.acquire(15000);
                    Log.d(TAG, "Screen woke up with partial wakelock");
                }
            } catch (Exception ex) {
                Log.e(TAG, "Partial wakelock failed: " + ex.getMessage());
            }
        }
    }

    private void handleSystemNotification(RemoteMessage remoteMessage) {
        try {
            CallNotificationManager.createNotificationChannels(this);

            String title = "BattleHub Update";
            String body = "";
            String actionUrl = "";

            if (remoteMessage.getNotification() != null) {
                if (remoteMessage.getNotification().getTitle() != null) {
                    title = remoteMessage.getNotification().getTitle();
                }
                if (remoteMessage.getNotification().getBody() != null) {
                    body = remoteMessage.getNotification().getBody();
                }
            }

            Map<String, String> data = remoteMessage.getData();
            if (data != null) {
                if (data.containsKey("title") && data.get("title") != null && !data.get("title").trim().isEmpty()) {
                    title = data.get("title").trim();
                }
                if (data.containsKey("body") && data.get("body") != null && !data.get("body").trim().isEmpty()) {
                    body = data.get("body").trim();
                } else if (data.containsKey("message") && data.get("message") != null && !data.get("message").trim().isEmpty()) {
                    body = data.get("message").trim();
                }
                if (data.containsKey("action_url") && data.get("action_url") != null) {
                    actionUrl = data.get("action_url").trim();
                } else if (data.containsKey("link") && data.get("link") != null) {
                    actionUrl = data.get("link").trim();
                }
            }

            if (body.isEmpty()) return;

            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.setAction(Intent.ACTION_VIEW);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (actionUrl != null && !actionUrl.isEmpty()) {
                openIntent.putExtra("action_url", actionUrl);
                if (actionUrl.startsWith("http://") || actionUrl.startsWith("https://") || actionUrl.startsWith("battlehub://")) {
                    openIntent.setData(Uri.parse(actionUrl));
                }
            }

            int notifId = (int) (System.currentTimeMillis() % 100000) + 10000;
            PendingIntent pendingIntent = PendingIntent.getActivity(
                    this,
                    notifId,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
            );

            android.graphics.Bitmap largeIcon = android.graphics.BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher_round);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CallNotificationManager.CHANNEL_ID_APP_NOTIFICATIONS)
                    .setSmallIcon(R.drawable.ic_stat_battlehub)
                    .setColor(0xFFFF5500)
                    .setLargeIcon(largeIcon)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body).setBigContentTitle(title))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_EVENT)
                    .setAutoCancel(true)
                    .setDefaults(NotificationCompat.DEFAULT_ALL)
                    .setContentIntent(pendingIntent);

            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify(notifId, builder.build());
                Log.d(TAG, "✅ App Notification displayed: " + title);
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to display system notification: " + e.getMessage(), e);
        }
    }

    private void handleForceLogout() {
        try {
            // 1. Wipe local native session
            SharedPreferences sessionPrefs = getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);
            sessionPrefs.edit().clear().apply();

            // 2. Dismiss all call & chat notifications
            CallNotificationManager.cancelAllCallNotifications(this);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancelAll();
            }

            // 3. Post a persistent security notification informing user they were logged out
            CallNotificationManager.createNotificationChannels(this);
            NotificationCompat.Builder alertBuilder = new NotificationCompat.Builder(this, CallNotificationManager.CHANNEL_ID_MISSED)
                    .setSmallIcon(R.drawable.ic_stat_battlehub)
                    .setColor(0xFFFF5500)
                    .setContentTitle("BattleHub Security Alert")
                    .setContentText("You were logged out because your account was logged in on another device.")
                    .setStyle(new NotificationCompat.BigTextStyle()
                            .bigText("You have been logged out of BattleHub because this account was just logged in on another mobile phone."))
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_HIGH);

            if (nm != null) {
                nm.notify(99001, alertBuilder.build());
            }

            // 4. Dispatch instant logout event to WebView / React App
            if (NativeCallPlugin.instance != null) {
                NativeCallPlugin.instance.notifyForceLogout();
            }
        } catch (Exception e) {
            Log.e(TAG, "Error during handleForceLogout: " + e.getMessage());
        }
    }

    private void showIncomingCallNotification(String callId, String callerName, String callerAvatar, boolean isVideo) {
        CallNotificationManager.showIncomingCallNotification(this, callId, callerName, callerAvatar, isVideo);
    }

    public static Bitmap createInitialAvatar(String name) {
        int size = 160;
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);

        Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgPaint.setColor(0xFF1E293B); // Dark slate
        canvas.drawCircle(size / 2f, size / 2f, size / 2f, bgPaint);

        Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(5f);
        strokePaint.setColor(0xFF00E5FF); // BattleHub Cyan
        canvas.drawCircle(size / 2f, size / 2f, (size / 2f) - 3f, strokePaint);

        Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        textPaint.setColor(0xFFFFFFFF);
        textPaint.setTextSize(68f);
        textPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        textPaint.setTextAlign(Paint.Align.CENTER);

        String letter = "U";
        if (name != null && !name.trim().isEmpty()) {
            letter = String.valueOf(name.trim().charAt(0)).toUpperCase();
        }

        float yPos = (size / 2f) - ((textPaint.descent() + textPaint.ascent()) / 2f);
        canvas.drawText(letter, size / 2f, yPos, textPaint);

        return bitmap;
    }

    public static Bitmap getCircularAvatar(Context context, String avatarUrl, String displayName) {
        String cacheKey = (avatarUrl != null && !avatarUrl.trim().isEmpty()) ? avatarUrl.trim() : ("init_" + displayName);
        synchronized (avatarCache) {
            Bitmap cached = avatarCache.get(cacheKey);
            if (cached != null && !cached.isRecycled()) {
                return cached;
            }
        }

        if (avatarUrl != null && !avatarUrl.trim().isEmpty()) {
            try {
                if (Looper.myLooper() != Looper.getMainLooper()) {
                    Bitmap bmp = null;
                    if (avatarUrl.contains("base64,")) {
                        String base64Part = avatarUrl.substring(avatarUrl.indexOf("base64,") + 7);
                        byte[] decodedBytes = android.util.Base64.decode(base64Part, android.util.Base64.DEFAULT);
                        Bitmap raw = android.graphics.BitmapFactory.decodeByteArray(decodedBytes, 0, decodedBytes.length);
                        if (raw != null) {
                            int size = Math.min(raw.getWidth(), raw.getHeight());
                            Bitmap square = Bitmap.createBitmap(raw, (raw.getWidth() - size) / 2, (raw.getHeight() - size) / 2, size, size);
                            Bitmap circle = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                            Canvas c = new Canvas(circle);
                            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                            p.setShader(new android.graphics.BitmapShader(square, android.graphics.Shader.TileMode.CLAMP, android.graphics.Shader.TileMode.CLAMP));
                            c.drawCircle(size / 2f, size / 2f, size / 2f, p);
                            bmp = circle;
                        }
                    } else {
                        bmp = Glide.with(context.getApplicationContext())
                                .asBitmap()
                                .load(avatarUrl.trim())
                                .circleCrop()
                                .submit(160, 160)
                                .get(2, java.util.concurrent.TimeUnit.SECONDS);
                    }
                    if (bmp != null) {
                        synchronized (avatarCache) {
                            avatarCache.put(cacheKey, bmp);
                        }
                        return bmp;
                    }
                }
            } catch (Exception ignored) {}
        }

        Bitmap initial = createInitialAvatar(displayName);
        if (initial != null) {
            synchronized (avatarCache) {
                avatarCache.put(cacheKey, initial);
            }
        }
        return initial;
    }

    /**
     * WhatsApp-style Avatar with embedded App Logo Badge:
     * Takes sender circular avatar and composites the BattleHub round icon
     * at the bottom-right corner with a clean circular boundary ring,
     * exactly matching WhatsApp's signature notification avatar badge!
     */
    public static Bitmap createAvatarWithAppBadge(Context context, Bitmap avatarBmp) {
        if (avatarBmp == null) return null;
        try {
            int width = avatarBmp.getWidth();
            int height = avatarBmp.getHeight();
            Bitmap result = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(result);

            // 1. Draw base circular sender avatar
            canvas.drawBitmap(avatarBmp, 0, 0, null);

            // 2. Prepare badge dimensions (38% of avatar diameter)
            int badgeSize = (int) (width * 0.38f);
            int badgePadding = 2;
            int badgeX = width - badgeSize - badgePadding;
            int badgeY = height - badgeSize - badgePadding;
            float badgeCenterX = badgeX + badgeSize / 2f;
            float badgeCenterY = badgeY + badgeSize / 2f;
            float badgeRadius = badgeSize / 2f;

            // 3. Draw dark slate boundary ring to cleanly separate badge from avatar
            Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            ringPaint.setColor(0xFF1E293B);
            ringPaint.setStyle(Paint.Style.FILL);
            canvas.drawCircle(badgeCenterX, badgeCenterY, badgeRadius + 3f, ringPaint);

            // 4. Draw BattleHub launcher round icon inside the badge circle
            android.graphics.drawable.Drawable badgeDrawable = androidx.core.content.ContextCompat.getDrawable(context, R.mipmap.ic_launcher_round);
            if (badgeDrawable == null) {
                badgeDrawable = androidx.core.content.ContextCompat.getDrawable(context, R.mipmap.ic_launcher);
            }

            if (badgeDrawable != null) {
                badgeDrawable.setBounds(badgeX, badgeY, badgeX + badgeSize, badgeY + badgeSize);
                badgeDrawable.draw(canvas);
            } else {
                Paint orangePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                orangePaint.setColor(0xFFFF5722);
                canvas.drawCircle(badgeCenterX, badgeCenterY, badgeRadius, orangePaint);

                Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                textPaint.setColor(0xFFFFFFFF);
                textPaint.setTextSize(badgeSize * 0.45f);
                textPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
                textPaint.setTextAlign(Paint.Align.CENTER);
                float textY = badgeCenterY - ((textPaint.descent() + textPaint.ascent()) / 2f);
                canvas.drawText("BH", badgeCenterX, textY, textPaint);
            }

            return result;
        } catch (Exception e) {
            Log.e(TAG, "createAvatarWithAppBadge error: " + e.getMessage());
            return avatarBmp;
        }
    }

    /**
     * WhatsApp / Telegram-grade chat message notification with persistent stacking & sender avatar
     * Displays sender profile picture as large circular icon, BattleHub logo badge, and stacks
     * all messages from that contact into ONE expandable conversation card via NotificationCompat.MessagingStyle!
     */
    private void handleChatMessage(RemoteMessage remoteMessage) {
        String title = "New Message";
        String body = "";
        String chatId = "";
        String senderAvatar = "";
        String messageId = "";
        String senderId = "";
        String groupName = "";
        String groupAvatar = "";
        boolean isGroup = false;

        if (remoteMessage.getNotification() != null) {
            if (remoteMessage.getNotification().getTitle() != null) {
                title = remoteMessage.getNotification().getTitle();
            }
            if (remoteMessage.getNotification().getBody() != null) {
                body = remoteMessage.getNotification().getBody();
            }
        }

        Map<String, String> data = remoteMessage.getData();
        if (data != null) {
            if (data.containsKey("sender_name") && data.get("sender_name") != null && !data.get("sender_name").isEmpty()) {
                title = data.get("sender_name");
            }
            if (data.containsKey("group_name") && data.get("group_name") != null && !data.get("group_name").isEmpty()) {
                groupName = data.get("group_name").trim();
                isGroup = true;
            }
            if (data.containsKey("is_group") && "true".equalsIgnoreCase(data.get("is_group"))) {
                isGroup = true;
            }
            if (data.containsKey("group_avatar") && data.get("group_avatar") != null) {
                groupAvatar = data.get("group_avatar").trim();
            } else if (data.containsKey("group_dp") && data.get("group_dp") != null) {
                groupAvatar = data.get("group_dp").trim();
            }
            if (data.containsKey("body") && data.get("body") != null) {
                body = data.get("body");
            }
            if (data.containsKey("chat_id") && data.get("chat_id") != null) {
                chatId = data.get("chat_id");
            }
            if (data.containsKey("sender_avatar") && data.get("sender_avatar") != null) {
                senderAvatar = data.get("sender_avatar");
            }
            if (data.containsKey("message_id") && data.get("message_id") != null) {
                messageId = data.get("message_id");
            }
            if (data.containsKey("sender_id") && data.get("sender_id") != null) {
                senderId = data.get("sender_id");
            } else if (data.containsKey("user_id") && data.get("user_id") != null) {
                senderId = data.get("user_id");
            }
        }

        if (body.isEmpty()) return;

        // Clean body: normalize away any prepended "Sender: " to ensure clean message text & airtight deduplication
        String normBody = body.trim().replaceFirst("^[A-Za-z0-9_\\s]+:\\s*", "").trim();
        body = normBody;
        if (body.isEmpty()) return;

        // Deduplicate: If this identical messageId was already processed, drop duplicate push!
        if (messageId != null && !messageId.trim().isEmpty()) {
            synchronized (recentProcessedMessageIds) {
                if (recentProcessedMessageIds.get(messageId.trim()) != null) {
                    Log.d(TAG, "Suppressed duplicate FCM notification: messageId=" + messageId);
                    return;
                }
                recentProcessedMessageIds.put(messageId.trim(), true);
            }
        }

        // Content Deduplication Gate: If identical message for this chat was processed recently, drop duplicate!
        final String contentDedupeKey = (chatId != null && !chatId.isEmpty() ? chatId : "general") + "_" + normBody;
        synchronized (recentProcessedMessageIds) {
            if (recentProcessedMessageIds.get(contentDedupeKey) != null) {
                Log.d(TAG, "Suppressed duplicate FCM notification by content key: " + contentDedupeKey);
                return;
            }
            recentProcessedMessageIds.put(contentDedupeKey, true);
        }

        // Clean title if sender_name had "(GroupName)" accidentally appended
        if (title.contains(" (") && title.endsWith(")")) {
            int pIdx = title.lastIndexOf(" (");
            if (groupName.isEmpty()) {
                groupName = title.substring(pIdx + 2, title.length() - 1).trim();
            }
            title = title.substring(0, pIdx).trim();
            isGroup = true;
        }

        if (chatId != null && !chatId.isEmpty() && !chatId.startsWith("direct_")) {
            isGroup = true;
        }

        // Self-notification suppression: Never notify user of their own messages!
        android.content.SharedPreferences sessionPrefs = getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);
        String myUserId = sessionPrefs.getString("user_id", "");
        String myUserIgn = sessionPrefs.getString("user_ign", "");
        if (myUserId.isEmpty()) {
            Log.w(TAG, "Suppressed chat notification: No user logged in on device");
            return;
        }
        String targetRecId = data.get("recipient_id");
        if (targetRecId != null && !targetRecId.trim().isEmpty() && !targetRecId.equals(myUserId)) {
            Log.w(TAG, "Suppressed chat notification: Recipient mismatch (target=" + targetRecId + ", active=" + myUserId + ")");
            return;
        }
        if (!myUserId.isEmpty() && (myUserId.equals(senderId) || myUserId.equals(data.get("user_id")))) {
            Log.d(TAG, "Suppressed chat notification: message was sent by self (user_id=" + myUserId + ")");
            return;
        }
        if (!myUserIgn.isEmpty() && myUserIgn.equalsIgnoreCase(title)) {
            Log.d(TAG, "Suppressed chat notification: message sender matches self (ign=" + myUserIgn + ")");
            return;
        }

        // Compute canonical persistent conversation key
        String chatKey = getCanonicalChatKey((!chatId.isEmpty()) ? chatId : (title != null ? title.toLowerCase().trim() : "general"));

        // WhatsApp Delivery Standard: The message has arrived on the recipient's phone via FCM!
        // Immediately notify Supabase backend so sender sees the Double Grey Tick (✓✓)!
        markMessageDeliveredInSupabase(chatId, chatKey, title, messageId);

        // WhatsApp standard: If app is currently open in foreground,
        // in-app chat UI displays messages in real-time!
        // Suppress OS heads-up notification banner so user doesn't get interrupted while using the app.
        if (isAppInForeground(this)) {
            Log.d(TAG, "App is in foreground / open — suppressing OS chat notification banner");
            return;
        }

        try {
            // 1. Save to persistent SharedPreferences history (survives background service termination!)
            saveChatMessage(this, chatKey, title, body);

            int notifId = getNotificationIdForChat(chatKey);
            NotificationCompat.Builder builder = buildConversationNotification(
                    this, chatKey, chatId, title, groupName, groupAvatar, senderAvatar, senderId, notifId, false
            );

            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                // Cancel any generic notification automatically created by Google Play Services & purge fallback channel
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        manager.deleteNotificationChannel("fcm_fallback_notification_channel");
                    } catch (Exception ignored) {}
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        android.service.notification.StatusBarNotification[] activeNotifs = manager.getActiveNotifications();
                        if (activeNotifs != null) {
                            for (android.service.notification.StatusBarNotification sbn : activeNotifs) {
                                if (sbn != null && sbn.getNotification() != null) {
                                    String chId = sbn.getNotification().getChannelId();
                                    if ("fcm_fallback_notification_channel".equals(chId) || "miscellaneous".equalsIgnoreCase(chId)) {
                                        manager.cancel(sbn.getTag(), sbn.getId());
                                        Log.d(TAG, "Dismissed duplicate Google Play Services fallback notification: id=" + sbn.getId());
                                    }
                                }
                            }
                        }
                    } catch (Exception ignored) {}
                }

                manager.notify(notifId, builder.build());
                Log.d(TAG, "Chat conversation notification posted for: " + title + " (chatKey: " + chatKey + ")");

                // Dismiss any legacy summary card so each conversation stands cleanly on its own
                try {
                    manager.cancel(SUMMARY_NOTIFICATION_ID);
                } catch (Exception ignored) {}
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to display chat notification: " + e.getMessage());
        }
    }

    /**
     * Unified WhatsApp-standard Conversation Notification Builder:
     * Generates bit-identical notification specs for both initial incoming messages
     * and consecutive direct inline replies from the notification shade!
     */
    public static NotificationCompat.Builder buildConversationNotification(
            Context context,
            String chatKey,
            String chatId,
            String senderName,
            String groupName,
            String senderAvatar,
            String senderId,
            int notifId,
            boolean isReplyUpdate
    ) {
        return buildConversationNotification(context, chatKey, chatId, senderName, groupName, "", senderAvatar, senderId, notifId, isReplyUpdate);
    }

    public static NotificationCompat.Builder buildConversationNotification(
            Context context,
            String chatKey,
            String chatId,
            String senderName,
            String groupName,
            String groupAvatar,
            String senderAvatar,
            String senderId,
            int notifId,
            boolean isReplyUpdate
    ) {
        CallNotificationManager.createNotificationChannels(context);

        List<StoredChatMessage> history = getChatHistory(context, chatKey);
        String displayName = (senderName != null && !senderName.trim().isEmpty()) ? senderName.trim() : "Player";

        // Sanitize: strip out "(GroupName)" from displayName if present
        if (displayName.contains(" (") && displayName.endsWith(")")) {
            int pIdx = displayName.lastIndexOf(" (");
            if (groupName == null || groupName.isEmpty()) {
                groupName = displayName.substring(pIdx + 2, displayName.length() - 1).trim();
            }
            displayName = displayName.substring(0, pIdx).trim();
        }

        boolean isGroup = chatKey.startsWith("group_") ||
                (chatId != null && !chatId.startsWith("direct_") && !chatId.isEmpty()) ||
                (groupName != null && !groupName.isEmpty());

        String conversationTitle = (groupName != null && !groupName.trim().isEmpty())
                ? groupName.trim()
                : (isGroup ? "Group Chat" : null);

        // Build user Person (representing the local user) with profile avatar
        SharedPreferences userPrefs = context.getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);
        String myUserId = userPrefs.getString("user_id", "user_self");
        String myAvatarUrl = userPrefs.getString("avatar_url", null);
        String myName = userPrefs.getString("user_ign", "");
        if (myName == null || myName.trim().isEmpty()) {
            myName = userPrefs.getString("user_name", "You");
        }

        Bitmap myAvatarBitmap = getCircularAvatar(context, myAvatarUrl, myName);
        Person.Builder userPersonBuilder = new Person.Builder()
                .setName("You")
                .setKey("user_self");
        if (myAvatarBitmap != null) {
            userPersonBuilder.setIcon(IconCompat.createWithBitmap(myAvatarBitmap));
        }
        Person userPerson = userPersonBuilder.build();

        // Build sender Person with pure circular avatar
        Bitmap rawAvatar = getCircularAvatar(context, senderAvatar, displayName);

        Person.Builder personBuilder = new Person.Builder()
                .setName(displayName)
                .setKey(chatKey);
        if (rawAvatar != null) {
            personBuilder.setIcon(IconCompat.createWithBitmap(rawAvatar));
        }
        Person senderPerson = personBuilder.build();

        // WhatsApp-standard Dynamic Conversation Shortcut (Android 11+ / API 30+)
        String shortcutId = "chat_" + chatKey;
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setAction(Intent.ACTION_VIEW);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (chatId != null && !chatId.isEmpty()) {
            openIntent.putExtra("chat_id", chatId);
            if (chatKey.toLowerCase().contains("party") || (conversationTitle != null && conversationTitle.toLowerCase().contains("party"))) {
                openIntent.setData(Uri.parse("battlehub://app/Profile?openDrawer=party"));
            } else {
                openIntent.setData(Uri.parse("battlehub://app/Profile?openDrawer=message&chatId=" + Uri.encode(chatId)));
            }
        }
        openIntent.putExtra("sender_name", displayName);

        Intent homeIntent = new Intent(context, MainActivity.class);
        homeIntent.setAction(Intent.ACTION_VIEW);
        homeIntent.setData(Uri.parse("battlehub://app/Home"));

        try {
            ShortcutInfoCompat.Builder scBuilder = new ShortcutInfoCompat.Builder(context, shortcutId)
                    .setShortLabel(isGroup && conversationTitle != null ? conversationTitle : displayName)
                    .setLongLabel(isGroup && conversationTitle != null ? conversationTitle : displayName)
                    .setLongLived(true)
                    .setPerson(senderPerson)
                    .setIntents(new Intent[]{homeIntent, openIntent});

            if (rawAvatar != null) {
                scBuilder.setIcon(IconCompat.createWithBitmap(rawAvatar));
            }
            ShortcutManagerCompat.pushDynamicShortcut(context, scBuilder.build());
        } catch (Exception scEx) {
            Log.w(TAG, "Failed to push dynamic shortcut: " + scEx.getMessage());
        }

        // WhatsApp-standard MessagingStyle: When a reply exists or in a group, enable multi-author layout
        NotificationCompat.MessagingStyle messagingStyle = new NotificationCompat.MessagingStyle(userPerson);
        if (isGroup && conversationTitle != null) {
            messagingStyle.setConversationTitle(conversationTitle);
            messagingStyle.setGroupConversation(true);
        } else {
            messagingStyle.setConversationTitle(null);
            messagingStyle.setGroupConversation(false);
        }

        for (StoredChatMessage item : history) {
            Person author;
            if ("Me".equals(item.senderName) || "You".equals(item.senderName) || (myUserId != null && myUserId.equals(item.senderName))) {
                author = userPerson;
            } else if (isGroup && item.senderName != null && !item.senderName.trim().isEmpty() && !item.senderName.equalsIgnoreCase(conversationTitle)) {
                Bitmap memberAvatar = getCircularAvatar(context, null, item.senderName);
                Person.Builder memberBuilder = new Person.Builder()
                        .setName(item.senderName.trim());
                if (memberAvatar != null) {
                    memberBuilder.setIcon(IconCompat.createWithBitmap(memberAvatar));
                }
                author = memberBuilder.build();
            } else {
                author = senderPerson;
            }
            messagingStyle.addMessage(item.text, item.timestamp, author);
        }

        String replyTarget = (isGroup && conversationTitle != null) ? conversationTitle : displayName;
        String summaryText = history.size() > 1 ? (history.size() + " messages") : (history.isEmpty() ? replyTarget : history.get(history.size() - 1).text);

        // RemoteInput for Inline Quick Reply directly in notification
        String KEY_TEXT_REPLY = "key_text_reply";
        androidx.core.app.RemoteInput remoteInput = new androidx.core.app.RemoteInput.Builder(KEY_TEXT_REPLY)
                .setLabel("Reply to " + replyTarget + "...")
                .build();

        Intent replyIntent = new Intent(context, CallActionReceiver.class);
        replyIntent.setAction("ACTION_REPLY_CHAT");
        replyIntent.putExtra("chat_key", chatKey);
        replyIntent.putExtra("chat_id", chatId);
        replyIntent.putExtra("notif_id", notifId);
        replyIntent.putExtra("sender_name", displayName);
        replyIntent.putExtra("group_name", conversationTitle != null ? conversationTitle : "");
        replyIntent.putExtra("is_group", isGroup);
        replyIntent.putExtra("sender_avatar", senderAvatar);
        if (senderId != null && !senderId.isEmpty()) {
            replyIntent.putExtra("sender_id", senderId);
        }

        PendingIntent replyPendingIntent = PendingIntent.getBroadcast(
                context,
                notifId + 3,
                replyIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0)
        );

        NotificationCompat.Action replyAction = new NotificationCompat.Action.Builder(
                android.R.drawable.ic_menu_send,
                "Reply",
                replyPendingIntent
        ).addRemoteInput(remoteInput).build();

        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                notifId,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent deleteIntent = new Intent(context, CallActionReceiver.class);
        deleteIntent.setAction("ACTION_DISMISS_CHAT");
        deleteIntent.putExtra("chat_key", chatKey);
        deleteIntent.putExtra("chat_id", chatId);
        deleteIntent.putExtra("notif_id", notifId);
        PendingIntent deletePendingIntent = PendingIntent.getBroadcast(
                context,
                notifId + 1,
                deleteIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent markReadIntent = new Intent(context, CallActionReceiver.class);
        markReadIntent.setAction("ACTION_MARK_CHAT_READ");
        markReadIntent.putExtra("chat_key", chatKey);
        markReadIntent.putExtra("chat_id", chatId);
        markReadIntent.putExtra("notif_id", notifId);
        markReadIntent.putExtra("sender_name", displayName);
        PendingIntent markReadPendingIntent = PendingIntent.getBroadcast(
                context,
                notifId + 2,
                markReadIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String notificationTitle = (isGroup && conversationTitle != null) ? conversationTitle : displayName;

        Bitmap groupAvatarBmp = isGroup ? getCircularAvatar(context, groupAvatar, conversationTitle != null ? conversationTitle : "Group") : null;
        Bitmap notificationIcon = (isGroup && groupAvatarBmp != null) ? groupAvatarBmp : rawAvatar;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, "chat_messages")
                .setSmallIcon(R.drawable.ic_stat_battlehub)
                .setColor(0xFFFF5500)
                .setLargeIcon(notificationIcon)
                .setStyle(messagingStyle)
                .setShortcutId(shortcutId)
                .addPerson(senderPerson)
                .setContentTitle(notificationTitle)
                .setContentText(summaryText)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                // Pure Conversation notification (WhatsApp standard)
                .setContentIntent(pendingIntent)
                .setDeleteIntent(deletePendingIntent)
                .setNumber(history.size())
                .addAction(replyAction)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Mark as read", markReadPendingIntent);

        if (isReplyUpdate) {
            builder.setOnlyAlertOnce(true);
        } else {
            builder.setDefaults(NotificationCompat.DEFAULT_ALL);
        }

        return builder;
    }

    public static NotificationCompat.Builder buildConversationNotification(
            Context context,
            String chatKey,
            String chatId,
            String senderName,
            String senderAvatar,
            String senderId,
            int notifId,
            boolean isReplyUpdate
    ) {
        return buildConversationNotification(context, chatKey, chatId, senderName, "", senderAvatar, senderId, notifId, isReplyUpdate);
    }

    public static boolean isAppInForeground(Context context) {
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                // Screen is OFF! The user cannot see the app, so we must alert via OS notification
                Log.d(TAG, "isAppInForeground: false (Screen is OFF)");
                return false;
            }
            android.app.KeyguardManager km = (android.app.KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked()) {
                // Phone is LOCKED! The app is obscured by lockscreen
                Log.d(TAG, "isAppInForeground: false (Keyguard is LOCKED)");
                return false;
            }
        } catch (Exception ignored) {}

        // Strictly check if MainActivity is actually visible and resumed on screen.
        // DO NOT inspect ActivityManager process importance because this FCM service itself
        // runs at IMPORTANCE_FOREGROUND, which would falsely report true when app is closed!
        return MainActivity.isAppInForeground;
    }

    /**
     * WhatsApp Delivery Receipt Standard:
     * When a push message packet arrives on the phone, immediately send a delivery ACK to Supabase.
     * This turns the sender's checkmark from Single Grey Tick (✓) to Double Grey Tick (✓✓)!
     */
    private void markMessageDeliveredInSupabase(String chatId, String chatKey, String senderName, String messageId) {
        new Thread(() -> {
            try {
                RequestBody body = RequestBody.create("{\"is_delivered\":true,\"delivery_status\":\"delivered\"}", JSON);
                List<String> urlsToUpdate = new ArrayList<>();

                if (messageId != null && !messageId.trim().isEmpty()) {
                    urlsToUpdate.add(SupabaseConfig.REST_MESSAGES_URL + "?id=eq." + messageId.trim() + "&is_read=eq.false&is_delivered=eq.false");
                }

                String targetId = (chatId != null && !chatId.trim().isEmpty()) ? chatId.trim() : chatKey;

                if (targetId != null && targetId.startsWith("direct_")) {
                    String[] parts = targetId.replace("direct_", "").split("_");
                    if (parts.length == 2 && !parts[0].isEmpty() && !parts[1].isEmpty()) {
                        String var1 = "direct_" + parts[0] + "_" + parts[1];
                        String var2 = "direct_" + parts[1] + "_" + parts[0];
                        urlsToUpdate.add(SupabaseConfig.REST_MESSAGES_URL + "?group_id=in.(" + var1 + "," + var2 + ")&is_read=eq.false&is_delivered=eq.false");
                    } else {
                        urlsToUpdate.add(SupabaseConfig.REST_MESSAGES_URL + "?group_id=eq." + targetId + "&is_read=eq.false&is_delivered=eq.false");
                    }
                } else if (targetId != null && !targetId.trim().isEmpty() && !targetId.equalsIgnoreCase("general")) {
                    urlsToUpdate.add(SupabaseConfig.REST_MESSAGES_URL + "?group_id=eq." + targetId + "&is_read=eq.false&is_delivered=eq.false");
                }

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
                            Log.d(TAG, "Delivery ACK Supabase response: " + response.code() + " for url: " + url);
                        }
                    } catch (Exception e) {
                        Log.e(TAG, "Delivery ACK error for " + url + ": " + e.getMessage());
                    }
                }
            } catch (Exception e) {
                Log.e(TAG, "Failed to send delivery ACK: " + e.getMessage());
            }
        }).start();
    }
}