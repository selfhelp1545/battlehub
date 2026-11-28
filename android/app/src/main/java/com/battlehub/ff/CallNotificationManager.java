package com.battlehub.ff;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.graphics.drawable.IconCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * CallNotificationManager - BattleHub Production Calling Notifications
 * 
 * Strict WhatsApp Architecture:
 * 1. Single-active notification: An active call notification automatically cancels the incoming banner.
 * 2. Instant Bring-to-Front: Intents use REORDER_TO_FRONT and SINGLE_TOP so MainActivity opens in 0ms without reload.
 * 3. Dedicated ringtone engine: Continuously loops user's system default ringtone (with safe bundled fallback).
 * 4. High-priority Heads-up Banner: Posts in 0ms with CallStyle and action buttons [Answer] & [Decline].
 */
public final class CallNotificationManager {

    private static final String TAG = "CallNotifManager";
    public static final String CHANNEL_ID_INCOMING = "battlehub_incoming_calls_v11";
    public static final String CHANNEL_ID_ACTIVE = "battlehub_active_call";
    public static final String CHANNEL_ID_MISSED = "battlehub_missed_calls";
    public static final String CHANNEL_ID_APP_NOTIFICATIONS = "battlehub_app_notifications";
    public static final int NOTIFICATION_ID_INCOMING = 9001;
    public static final int NOTIFICATION_ID_ACTIVE = 9002;

    private static MediaPlayer ringtonePlayer = null;
    private static Ringtone systemRingtone = null;

    private CallNotificationManager() {}

    /**
     * Start user's default phone system ringtone looping with robust fallback
     */
    public static synchronized void startRingtone(Context context) {
        if ((ringtonePlayer != null && ringtonePlayer.isPlaying()) || (systemRingtone != null && systemRingtone.isPlaying())) {
            Log.d(TAG, "🔔 Ringtone already playing, skipping duplicate start");
            return;
        }
        stopRingtone();
        Context appContext = context.getApplicationContext();

        AudioManager audioManager = (AudioManager) appContext.getSystemService(Context.AUDIO_SERVICE);
        if (audioManager != null) {
            int ringerMode = audioManager.getRingerMode();
            if (ringerMode == AudioManager.RINGER_MODE_SILENT) {
                Log.d(TAG, "Phone is in SILENT mode, suppressing audible ringtone");
                return;
            }
        }

        // 1. Primary: System Default Ringtone via MediaPlayer
        Uri defaultUri = null;
        try {
            defaultUri = RingtoneManager.getActualDefaultRingtoneUri(appContext, RingtoneManager.TYPE_RINGTONE);
        } catch (Exception ignored) {}

        if (defaultUri == null) {
            try {
                defaultUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            } catch (Exception ignored) {}
        }
        if (defaultUri == null) {
            try {
                defaultUri = Settings.System.DEFAULT_RINGTONE_URI;
            } catch (Exception ignored) {}
        }

        if (defaultUri != null) {
            try {
                ringtonePlayer = new MediaPlayer();
                ringtonePlayer.setDataSource(appContext, defaultUri);
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .setLegacyStreamType(AudioManager.STREAM_RING)
                        .build();
                ringtonePlayer.setAudioAttributes(attrs);
                ringtonePlayer.setLooping(true);
                ringtonePlayer.prepare();
                ringtonePlayer.start();
                Log.d(TAG, "🔔 User default system ringtone started via MediaPlayer: " + defaultUri);
                return;
            } catch (Exception e) {
                Log.w(TAG, "MediaPlayer failed for default ringtone: " + e.getMessage());
                if (ringtonePlayer != null) {
                    try { ringtonePlayer.release(); } catch (Exception ignored) {}
                    ringtonePlayer = null;
                }
            }
        }

        // 2. Continuous Looping MediaPlayer with Bundled raw.ringtone (Guaranteed 100% infinite loop)
        try {
            ringtonePlayer = MediaPlayer.create(appContext, R.raw.ringtone);
            if (ringtonePlayer != null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .setLegacyStreamType(AudioManager.STREAM_RING)
                        .build();
                ringtonePlayer.setAudioAttributes(attrs);
                ringtonePlayer.setLooping(true);
                ringtonePlayer.start();
                Log.d(TAG, "🔔 Continuous looping ringtone started via MediaPlayer (R.raw.ringtone)");
                return;
            }
        } catch (Exception e) {
            Log.w(TAG, "MediaPlayer raw.ringtone failed: " + e.getMessage());
        }

        // 3. System Default Ringtone via RingtoneManager (Final safety fallback)
        if (defaultUri != null) {
            try {
                systemRingtone = RingtoneManager.getRingtone(appContext, defaultUri);
                if (systemRingtone != null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();
                    systemRingtone.setAudioAttributes(attrs);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        systemRingtone.setLooping(true);
                    }
                    systemRingtone.play();
                    Log.d(TAG, "🔔 User default ringtone started via RingtoneManager: " + defaultUri);
                }
            } catch (Exception e) {
                Log.e(TAG, "All ringtone options failed: " + e.getMessage());
                systemRingtone = null;
            }
        }
    }

    /**
     * Stop and release ringtone player
     */
    public static synchronized void stopRingtone() {
        try {
            if (ringtonePlayer != null) {
                if (ringtonePlayer.isPlaying()) {
                    ringtonePlayer.stop();
                }
                ringtonePlayer.release();
                ringtonePlayer = null;
                Log.d(TAG, "🔕 Ringtone MediaPlayer stopped");
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to stop ringtone MediaPlayer: " + e.getMessage());
            ringtonePlayer = null;
        }
        try {
            if (systemRingtone != null) {
                if (systemRingtone.isPlaying()) {
                    systemRingtone.stop();
                }
                systemRingtone = null;
                Log.d(TAG, "🔕 System ringtone stopped");
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to stop Ringtone: " + e.getMessage());
            systemRingtone = null;
        }
    }

    /**
     * Create required notification channels on app startup
     */
    public static void createNotificationChannels(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        try {
            manager.deleteNotificationChannel("battlehub_incoming_calls");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v2");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v3");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v4");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v5");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v6");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v7");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v8");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v9");
            manager.deleteNotificationChannel("battlehub_incoming_calls_v10");
        } catch (Exception ignored) {}

        // Channel 1: Incoming Calls (MAX importance -> Heads-up banner + vibration)
        NotificationChannel incomingChannel = new NotificationChannel(
                CHANNEL_ID_INCOMING,
                "BattleHub Incoming Calls",
                NotificationManager.IMPORTANCE_HIGH
        );
        incomingChannel.setDescription("Incoming voice and video call notifications");
        incomingChannel.enableVibration(true);
        incomingChannel.setVibrationPattern(new long[]{0, 1000, 500, 1000, 500, 1000});
        incomingChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        incomingChannel.setBypassDnd(true);
        incomingChannel.setSound(null, null); // Sound handled by dedicated MediaPlayer ringtone engine
        manager.createNotificationChannel(incomingChannel);

        // Channel 2: Active Call Ongoing (LOW importance -> Silent ongoing indicator)
        NotificationChannel activeChannel = new NotificationChannel(
                CHANNEL_ID_ACTIVE,
                "Active Call",
                NotificationManager.IMPORTANCE_LOW
        );
        activeChannel.setDescription("In-progress call status");
        activeChannel.enableVibration(false);
        activeChannel.setSound(null, null);
        activeChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(activeChannel);

        // Channel 3: Missed Calls (HIGH importance -> standard chime, no looping ringtone)
        NotificationChannel missedChannel = new NotificationChannel(
                CHANNEL_ID_MISSED,
                "BattleHub Missed Calls",
                NotificationManager.IMPORTANCE_HIGH
        );
        missedChannel.setDescription("Missed voice and video call notifications");
        missedChannel.enableVibration(true);
        missedChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(missedChannel);

        // Channel 4: Chat Messages (HIGH importance -> Conversations enabled)
        NotificationChannel chatChannel = new NotificationChannel(
                "chat_messages",
                "BattleHub Messages",
                NotificationManager.IMPORTANCE_HIGH
        );
        chatChannel.setDescription("BattleHub chat conversations");
        chatChannel.enableVibration(true);
        chatChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(chatChannel);

        // Channel 5: App & Tournament Notifications (HIGH importance -> Alerts, Credentials, Room IDs)
        NotificationChannel appNotifChannel = new NotificationChannel(
                CHANNEL_ID_APP_NOTIFICATIONS,
                "BattleHub Alerts & Updates",
                NotificationManager.IMPORTANCE_HIGH
        );
        appNotifChannel.setDescription("Tournament updates, room credentials, wallet, and system alerts");
        appNotifChannel.enableVibration(true);
        appNotifChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(appNotifChannel);
        // Suppress & completely mute any Google Play Services fallback channel
        NotificationChannel fallbackChannel = new NotificationChannel(
                "fcm_fallback_notification_channel",
                "Miscellaneous",
                NotificationManager.IMPORTANCE_NONE
        );
        fallbackChannel.setShowBadge(false);
        manager.createNotificationChannel(fallbackChannel);
    }

    /**
     * Display the heads-up incoming call alert banner and start ringtone
     */
    public static void showIncomingCallNotification(
            Context context,
            String callId,
            String callerName,
            String callerAvatar,
            boolean isVideo
    ) {
        startRingtone(context);

        // 1. WhatsApp Standard: Post alert banner instantly in 0ms with placeholder avatar and badge!
        Notification notification = buildIncomingCallNotification(context, callId, callerName, null, isVideo);
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(NOTIFICATION_ID_INCOMING, notification);
            Log.d(TAG, "Incoming call notification posted instantly (0ms) for: " + callerName + " (" + callId + ")");
        }

        // 2. Asynchronously load avatar in background so network latency never blocks call ringing
        if (callerAvatar != null && !callerAvatar.trim().isEmpty() && manager != null) {
            new Thread(() -> {
                try {
                    Bitmap rawAvatar = IncomingCallService.getCircularAvatar(context, callerAvatar, callerName);
                    if (rawAvatar != null) {
                        Notification updatedNotification = buildIncomingCallNotification(context, callId, callerName, callerAvatar, isVideo);
                        manager.notify(NOTIFICATION_ID_INCOMING, updatedNotification);
                        Log.d(TAG, "Incoming call notification avatar updated asynchronously for: " + callerName);
                    }
                } catch (Exception ignored) {}
            }).start();
        }
    }

    /**
     * Build the WhatsApp-style incoming call heads-up notification
     */
    public static Notification buildIncomingCallNotification(
            Context context,
            String callId,
            String callerName,
            String callerAvatar,
            boolean isVideo
    ) {
        // Tapping notification or lockscreen fullScreenIntent opens native IncomingCallActivity in 50ms!
        Intent openIntent = new Intent(context, IncomingCallActivity.class);
        openIntent.setAction("ACTION_INCOMING_CALL");
        openIntent.putExtra("call_id", callId);
        openIntent.putExtra("caller_name", callerName);
        openIntent.putExtra("caller_avatar", callerAvatar);
        openIntent.putExtra("is_video", isVideo);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);

        PendingIntent openPendingIntent = PendingIntent.getActivity(
                context,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        Intent answerIntent = new Intent(context, MainActivity.class);
        answerIntent.setAction("ACTION_ANSWER_CALL");
        answerIntent.putExtra("call_id", callId);
        answerIntent.putExtra("caller_name", callerName);
        answerIntent.putExtra("caller_avatar", callerAvatar);
        answerIntent.putExtra("is_video", isVideo);
        answerIntent.putExtra("bypass_splash", true);
        answerIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);

        PendingIntent answerPendingIntent = PendingIntent.getActivity(
                context,
                1,
                answerIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        Intent declineIntent = new Intent(context, CallActionReceiver.class);
        declineIntent.setAction("ACTION_DECLINE_CALL");
        declineIntent.putExtra("call_id", callId);

        PendingIntent declinePendingIntent = PendingIntent.getBroadcast(
                context,
                2,
                declineIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        String callType = isVideo ? "Video" : "Audio";
        Bitmap rawAvatar = (callerAvatar != null && !callerAvatar.trim().isEmpty())
                ? IncomingCallService.getCircularAvatar(context, callerAvatar, callerName)
                : IncomingCallService.createInitialAvatar(callerName);
        Bitmap largeIcon = IncomingCallService.createAvatarWithAppBadge(context, rawAvatar);

        Person callerPerson = new Person.Builder()
                .setName(callerName)
                .setIcon(IconCompat.createWithBitmap(rawAvatar))
                .setImportant(true)
                .build();

        NotificationCompat.CallStyle callStyle = NotificationCompat.CallStyle.forIncomingCall(
                callerPerson,
                declinePendingIntent,
                answerPendingIntent
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID_INCOMING)
                .setSmallIcon(R.drawable.ic_call_accept)
                .setColor(0xFFFF5500)
                .setLargeIcon(largeIcon)
                .setContentTitle(callerName)
                .setContentText("Incoming " + callType + " Call...")
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setOnlyAlertOnce(true)
                .setSound(null)
                .setStyle(callStyle)
                .setContentIntent(openPendingIntent)
                .setTimeoutAfter(35000); // 35s auto dismiss if caller abandoned

        // WhatsApp Standard: Only use full-screen intent when device is locked or screen is off!
        // When device is unlocked and active, show high-priority heads-up banner without abruptly interrupting or auto-opening the app.
        try {
            android.os.PowerManager pm = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
            android.app.KeyguardManager km = (android.app.KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            boolean isScreenLocked = km != null && km.isKeyguardLocked();
            boolean isScreenOff = pm != null && !pm.isInteractive();
            if (isScreenLocked || isScreenOff) {
                builder.setFullScreenIntent(openPendingIntent, true);
            }
        } catch (Exception ignored) {
            builder.setFullScreenIntent(openPendingIntent, true);
        }

        Notification notif = builder.build();
        notif.flags |= Notification.FLAG_INSISTENT;
        return notif;
    }

    /**
     * Build the persistent active call notification with live elapsed duration via native Chronometer
     */
    public static Notification buildActiveCallNotification(
            Context context,
            String callerName,
            long startTimeMs,
            String callId
    ) {
        cancelIncomingNotification(context);

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);

        PendingIntent tapPendingIntent = PendingIntent.getActivity(
                context,
                3,
                tapIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent endIntent = new Intent(context, CallActionReceiver.class);
        endIntent.setAction("ACTION_END_CALL");
        if (callId != null && !callId.isEmpty()) {
            endIntent.putExtra("call_id", callId);
        }

        PendingIntent endPendingIntent = PendingIntent.getBroadcast(
                context,
                4,
                endIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        long effectiveWhen = startTimeMs > 0 ? startTimeMs : System.currentTimeMillis();

        return new NotificationCompat.Builder(context, CHANNEL_ID_ACTIVE)
                .setSmallIcon(android.R.drawable.stat_sys_phone_call)
                .setContentTitle("Call with " + (callerName != null ? callerName : "Player"))
                .setContentText("Call in progress")
                .setUsesChronometer(true)
                .setWhen(effectiveWhen)
                .setShowWhen(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setContentIntent(tapPendingIntent)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "End Call", endPendingIntent)
                .build();
    }

    public static Notification buildActiveCallNotification(
            Context context,
            String callerName,
            String duration,
            String callId
    ) {
        return buildActiveCallNotification(context, callerName, System.currentTimeMillis(), callId);
    }

    public static Notification buildActiveCallNotification(Context context, String callerName, String duration) {
        return buildActiveCallNotification(context, callerName, System.currentTimeMillis(), null);
    }

    /**
     * Cancel incoming notification and stop ringtone
     */
    public static void cancelIncomingNotification(Context context) {
        stopRingtone();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.cancel(NOTIFICATION_ID_INCOMING);
        }
    }

    /**
     * Cancel incoming notification banner only, without stopping ringtone
     */
    public static void cancelIncomingBannerOnly(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.cancel(NOTIFICATION_ID_INCOMING);
        }
        Log.d(TAG, "Incoming banner cancelled (ringtone continues)");
    }

    private static final String PREFS_MISSED_CALLS = "bh_missed_calls_v2";
    private static final String KEY_PREFIX_CALLS = "calls_";

    public static class StoredMissedCall {
        public long timestamp;
        public boolean isVideo;

        public StoredMissedCall(long timestamp, boolean isVideo) {
            this.timestamp = timestamp;
            this.isVideo = isVideo;
        }
    }

    public static synchronized List<StoredMissedCall> getMissedCallsHistory(Context context, String callerKey) {
        List<StoredMissedCall> list = new ArrayList<>();
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_MISSED_CALLS, Context.MODE_PRIVATE);
            String rawJson = prefs.getString(KEY_PREFIX_CALLS + callerKey, null);
            if (rawJson != null && !rawJson.isEmpty()) {
                JSONArray arr = new JSONArray(rawJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.getJSONObject(i);
                    list.add(new StoredMissedCall(
                            obj.optLong("time", System.currentTimeMillis()),
                            obj.optBoolean("isVideo", false)
                    ));
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Error reading missed calls: " + e.getMessage());
        }
        return list;
    }

    public static synchronized List<StoredMissedCall> recordMissedCall(Context context, String callerKey, boolean isVideo) {
        List<StoredMissedCall> list = getMissedCallsHistory(context, callerKey);
        list.add(new StoredMissedCall(System.currentTimeMillis(), isVideo));
        while (list.size() > 10) {
            list.remove(0);
        }
        try {
            JSONArray arr = new JSONArray();
            for (StoredMissedCall c : list) {
                JSONObject obj = new JSONObject();
                obj.put("time", c.timestamp);
                obj.put("isVideo", c.isVideo);
                arr.put(obj);
            }
            SharedPreferences prefs = context.getSharedPreferences(PREFS_MISSED_CALLS, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_PREFIX_CALLS + callerKey, arr.toString()).apply();
        } catch (Exception e) {
            Log.e(TAG, "Error saving missed call: " + e.getMessage());
        }
        return list;
    }

    public static synchronized void clearMissedCallCount(Context context, String callerKey) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_MISSED_CALLS, Context.MODE_PRIVATE);
            prefs.edit().remove(KEY_PREFIX_CALLS + callerKey).apply();
            Log.d(TAG, "Cleared missed call history for: " + callerKey);
        } catch (Exception ignored) {}
    }

    /**
     * Display standard WhatsApp-grade Expandable Missed Call notification with caller avatar & full history breakdown
     */
    public static void showMissedCallNotification(
            Context context,
            String callerName,
            String callerAvatar,
            boolean isVideo
    ) {
        cancelIncomingNotification(context);

        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        createNotificationChannels(context);

        String title = (callerName != null && !callerName.trim().isEmpty()) ? callerName.trim() : "Player";
        String callerKey = title.toLowerCase().trim();

        List<StoredMissedCall> list = recordMissedCall(context, callerKey, isVideo);
        int total = list.size();

        int countAudio = 0;
        int countVideo = 0;
        for (StoredMissedCall c : list) {
            if (c.isVideo) {
                countVideo++;
            } else {
                countAudio++;
            }
        }

        String missedText;
        if (total <= 1) {
            missedText = isVideo ? "Missed video call" : "Missed voice call";
        } else if (countVideo == 0) {
            missedText = total + " missed voice calls";
        } else if (countAudio == 0) {
            missedText = total + " missed video calls";
        } else {
            missedText = total + " missed calls (" + countAudio + " voice, " + countVideo + " video)";
        }

        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.putExtra("ACTION_TYPE", "MISSED_CALL");
        intent.putExtra("caller_name", title);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);

        int notifId = 30000 + (Math.abs(callerKey.hashCode()) % 10000);

        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                notifId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent deleteIntent = new Intent(context, CallActionReceiver.class);
        deleteIntent.setAction("ACTION_DISMISS_MISSED_CALL");
        deleteIntent.putExtra("caller_key", callerKey);

        PendingIntent deletePendingIntent = PendingIntent.getBroadcast(
                context,
                notifId + 1,
                deleteIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        boolean lastIsVideo = (list != null && !list.isEmpty()) ? list.get(list.size() - 1).isVideo : isVideo;
        Intent callBackIntent = new Intent(context, MainActivity.class);
        callBackIntent.setAction(Intent.ACTION_VIEW);
        callBackIntent.putExtra("ACTION_TYPE", "CALLBACK");
        callBackIntent.putExtra("caller_name", title);
        callBackIntent.putExtra("is_video", lastIsVideo);
        callBackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent callBackPendingIntent = PendingIntent.getActivity(
                context,
                notifId + 3,
                callBackIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent msgIntent = new Intent(context, MainActivity.class);
        msgIntent.setAction(Intent.ACTION_VIEW);
        msgIntent.putExtra("ACTION_TYPE", "MISSED_CALL");
        msgIntent.putExtra("caller_name", title);
        msgIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent msgPendingIntent = PendingIntent.getActivity(
                context,
                notifId + 2,
                msgIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Bitmap circularAvatar = IncomingCallService.getCircularAvatar(context, callerAvatar, title);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID_MISSED)
                .setSmallIcon(R.drawable.ic_stat_missed_call)
                .setColor(0xFFFF5500)
                .setLargeIcon(circularAvatar)
                .setContentTitle(title)
                .setContentText(missedText)
                .setNumber(total)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MISSED_CALL)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setContentIntent(pendingIntent)
                .setDeleteIntent(deletePendingIntent)
                .addAction(R.drawable.ic_call_accept, "Call back", callBackPendingIntent)
                .addAction(android.R.drawable.sym_action_chat, "Message", msgPendingIntent);

        if (total > 1) {
            NotificationCompat.InboxStyle inboxStyle = new NotificationCompat.InboxStyle();
            SimpleDateFormat sdf = new SimpleDateFormat("h:mm a", Locale.getDefault());
            for (StoredMissedCall c : list) {
                String timeStr = sdf.format(new Date(c.timestamp));
                inboxStyle.addLine((c.isVideo ? "📹 Video call, " : "📞 Voice call, ") + timeStr);
            }
            inboxStyle.setSummaryText(total + " missed calls");
            builder.setStyle(inboxStyle);
        }

        manager.notify(notifId, builder.build());
        Log.d(TAG, "📢 Missed call notification posted for: " + title + " (" + missedText + ")");
    }

    /**
     * Cancel active ongoing call notification
     */
    public static void cancelActiveNotification(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.cancel(NOTIFICATION_ID_ACTIVE);
        }
    }

    /**
     * Force dismiss all call-related notifications
     */
    public static void cancelAllCallNotifications(Context context) {
        cancelIncomingNotification(context);
        cancelActiveNotification(context);
    }
}
