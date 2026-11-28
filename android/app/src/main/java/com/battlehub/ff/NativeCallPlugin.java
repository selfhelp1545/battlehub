package com.battlehub.ff;



import android.content.BroadcastReceiver;

import android.content.Context;

import android.content.Intent;

import android.content.IntentFilter;

import android.os.Build;

import android.util.Log;



import com.getcapacitor.JSObject;

import com.getcapacitor.Plugin;

import com.getcapacitor.PluginCall;

import com.getcapacitor.PluginMethod;

import com.getcapacitor.annotation.CapacitorPlugin;



/**

 * NativeCallPlugin - Capacitor Bridge (Native Android ↔ React WebView)

 * 

 * Ye plugin 2 taraf se communication karata hai:

 * 

 * 1. WebView → Native:

 *    - startForegroundService()  → Call active hone par foreground service start

 *    - stopForegroundService()   → Call end hone par foreground service stop

 *    - getPendingCall()          → Check karo ki notification se koi call answer hui?

 *    - clearPendingCall()        → Pending call data clear karo

 * 

 * 2. Native → WebView:

 *    - "callAnsweredFromNative" event → Jab user notification/lock screen se Answer dabaye

 *    - "callEndedFromNotification" event → Jab user notification se End Call dabaye

 * 

 * React me use aise hoga:

 *   import { registerPlugin } from '@capacitor/core';

 *   const NativeCall = registerPlugin('NativeCall');

 *   const pending = await NativeCall.getPendingCall();

 *   await NativeCall.startForegroundService({ callerName: 'ProGamer99' });

 */

@CapacitorPlugin(name = "NativeCall")

public class NativeCallPlugin extends Plugin {



    private static final String TAG = "NativeCallPlugin";



    // Pending call data — jab user notification se "Answer" dabaye

    // Ye data MainActivity ke intent se aata hai

    private static String pendingCallId = null;

    private static String pendingCallerName = null;

    private static String pendingCallerAvatar = null;

    private static boolean pendingIsVideo = false;

    private static long pendingAcceptedAt = 0;

    private static boolean hasPendingCall = false;

    public static volatile NativeCallPlugin instance = null;



    // Pending INCOMING call data — jab app closed/killed state se notification click ya fullScreenIntent se open ho

    private static String pendingIncomingCallId = null;

    private static String pendingIncomingCallerName = null;

    private static String pendingIncomingCallerAvatar = null;

    private static boolean pendingIncomingIsVideo = false;

    private static boolean hasPendingIncomingCall = false;



    public static void setPendingIncomingCall(String callId, String callerName, String callerAvatar, boolean isVideo) {

        pendingIncomingCallId = callId;

        pendingIncomingCallerName = callerName;

        pendingIncomingCallerAvatar = callerAvatar;

        pendingIncomingIsVideo = isVideo;

        hasPendingIncomingCall = true;

        Log.d(TAG, "Pending incoming call set: " + callId + " from " + callerName + " isVideo=" + isVideo);

    }



    // Broadcast receiver — jab notification se "End Call" dabaye

    private BroadcastReceiver endCallReceiver;



    @Override

    public void load() {

        Log.d(TAG, "NativeCallPlugin loaded");

        instance = this;



        // Notification channels create karo on app start

        CallNotificationManager.createNotificationChannels(getContext());



        // Listen for "End Call" broadcast from notification

        registerEndCallReceiver();

    }



    private static String pendingNavAction = null;

    private static String pendingNavCaller = null;

    private static boolean pendingNavIsVideo = false;



    public static void setPendingNav(String action, String caller, boolean isVideo) {

        pendingNavAction = action;

        pendingNavCaller = caller;

        pendingNavIsVideo = isVideo;

        Log.d(TAG, "Pending nav set: action=" + action + " caller=" + caller + " isVideo=" + isVideo);

    }



    @PluginMethod

    public void notifyForceLogout() {

        Log.w(TAG, "Broadcasting forceLogoutEvent to WebView");

        notifyListeners("forceLogoutEvent", new JSObject());

        try {

            if (getBridge() != null && getBridge().getWebView() != null) {

                getBridge().getWebView().post(() -> {

                    getBridge().eval("window.dispatchEvent(new CustomEvent('nativeForceLogout', { detail: { reason: 'new_device_login' } }));", null);

                });

            }

        } catch (Exception e) {

            Log.e(TAG, "Error evaluating force logout in WebView: " + e.getMessage());

        }

    }



    @PluginMethod

    public void sendForceLogoutPush(PluginCall call) {

        String token = call.getString("token");

        String userId = call.getString("userId");

        if (token == null || token.trim().isEmpty()) {

            call.reject("Token is required");

            return;

        }

        new Thread(() -> {

            boolean sent = FcmVoipSender.sendForceLogoutPush(getContext(), token, userId);

            JSObject res = new JSObject();

            res.put("success", sent);

            call.resolve(res);

        }).start();

    }



    public void getPendingNav(PluginCall call) {

        JSObject ret = new JSObject();

        ret.put("hasNav", pendingNavAction != null);

        ret.put("action", pendingNavAction);

        ret.put("callerName", pendingNavCaller);

        ret.put("isVideo", pendingNavIsVideo);

        // ATOMIC RESET: Consume once so it CANNOT re-fire on refresh!
        pendingNavAction = null;
        pendingNavCaller = null;
        pendingNavIsVideo = false;

        call.resolve(ret);

    }



    @PluginMethod

    public void clearPendingNav(PluginCall call) {

        pendingNavAction = null;

        pendingNavCaller = null;

        pendingNavIsVideo = false;

        call.resolve();

    }



    // =================== PENDING CALL (Notification → WebView) ===================



    /**

     * Static method — MainActivity se call karo jab user notification se Answer dabaye

     * Ye data store karega aur WebView se getPendingCall() call hone par return karega

     */

    public static void setPendingCall(String callId, String callerName, String callerAvatar, boolean isVideo) {

        setPendingCall(callId, callerName, callerAvatar, isVideo, System.currentTimeMillis());

    }



    public static void setPendingCall(String callId, String callerName, String callerAvatar, boolean isVideo, long acceptedAt) {

        pendingCallId = callId;

        pendingCallerName = callerName;

        pendingCallerAvatar = callerAvatar;

        pendingIsVideo = isVideo;

        pendingAcceptedAt = acceptedAt;

        hasPendingCall = true;

        Log.d(TAG, "Pending call set: " + callId + " from " + callerName + " acceptedAt=" + acceptedAt);

    }



    /**

     * WebView se call hogi — "Kya koi pending call hai?"

     * Agar user ne notification se Answer dabaya tha, toh call data return hoga

     */

    @PluginMethod

    public void getPendingCall(PluginCall call) {

        JSObject result = new JSObject();

        result.put("hasPendingCall", hasPendingCall);

        result.put("callId", pendingCallId);

        result.put("callerName", pendingCallerName);

        result.put("callerAvatar", pendingCallerAvatar);

        result.put("isVideo", pendingIsVideo);

        result.put("accepted_at", pendingAcceptedAt);

        result.put("acceptedAt", pendingAcceptedAt);



        Log.d(TAG, "getPendingCall: hasPending=" + hasPendingCall + " callId=" + pendingCallId + " acceptedAt=" + pendingAcceptedAt);

        // ATOMIC RESET: Consume once so it CANNOT re-fire on refresh!
        hasPendingCall = false;
        pendingCallId = null;
        pendingCallerName = null;
        pendingCallerAvatar = null;
        pendingIsVideo = false;
        pendingAcceptedAt = 0;

        call.resolve(result);

    }



    /**

     * WebView se call hogi — "Pending call data clear karo"

     * (Jab call accept ho chuki ho aur WebRTC connect ho chuki ho)

     */

    @PluginMethod

    public void clearPendingCall(PluginCall call) {

        hasPendingCall = false;

        pendingCallId = null;

        pendingCallerName = null;

        pendingCallerAvatar = null;

        pendingIsVideo = false;

        pendingAcceptedAt = 0;



        Log.d(TAG, "Pending call cleared");

        call.resolve();

    }



    /**

     * WebView se call hogi jab app load ho — "Kya koi incoming call pending hai jisko dikhana hai?"

     */

    @PluginMethod

    public void getPendingIncomingCall(PluginCall call) {

        JSObject ret = new JSObject();

        ret.put("hasPendingIncomingCall", hasPendingIncomingCall);

        ret.put("callId", pendingIncomingCallId);

        ret.put("callerName", pendingIncomingCallerName);

        ret.put("callerAvatar", pendingIncomingCallerAvatar);

        ret.put("isVideo", pendingIncomingIsVideo);

        Log.d(TAG, "getPendingIncomingCall: hasPending=" + hasPendingIncomingCall + " callId=" + pendingIncomingCallId);

        // ATOMIC RESET: Consume once so it CANNOT re-fire on refresh!
        hasPendingIncomingCall = false;
        pendingIncomingCallId = null;
        pendingIncomingCallerName = null;
        pendingIncomingCallerAvatar = null;
        pendingIncomingIsVideo = false;

        call.resolve(ret);

    }



    /**

     * WebView incoming call modal dikhane ke baad pending state clear karegi

     */

    @PluginMethod

    public void clearPendingIncomingCall(PluginCall call) {

        hasPendingIncomingCall = false;

        pendingIncomingCallId = null;

        pendingIncomingCallerName = null;

        pendingIncomingCallerAvatar = null;

        pendingIncomingIsVideo = false;

        Log.d(TAG, "Pending incoming call cleared");

        call.resolve();

    }



    /**

     * Direct Native FCM v1 VoIP Dispatcher

     * Generates Google OAuth2 token on-device and posts directly to FCM v1 messages:send

     */

    @PluginMethod

    public void sendVoipPush(PluginCall call) {

        String token = call.getString("token");

        String callId = call.getString("callId");

        String callerName = call.getString("callerName", "Player");

        String callerAvatar = call.getString("callerAvatar", "");

        boolean isVideo = call.getBoolean("isVideo", false);

        boolean isCancel = call.getBoolean("isCancel", false);



        new Thread(() -> {

            boolean success = FcmVoipSender.sendVoipCallPush(

                    getContext(),

                    token,

                    callId,

                    callerName,

                    callerAvatar,

                    isVideo,

                    isCancel

            );

            JSObject ret = new JSObject();

            ret.put("success", success);

            call.resolve(ret);

        }).start();

    }



    /**

     * Direct Native FCM v1 Chat Message Dispatcher

     * Generates Google OAuth2 token on-device and posts PURE DATA-ONLY message directly to FCM v1 messages:send

     * Guarantees delivery to IncomingCallService.onMessageReceived() for WhatsApp MessagingStyle stacking!

     */

    @PluginMethod

    public void sendChatPush(PluginCall call) {

        String token = call.getString("token");

        String chatId = call.getString("chatId", "");

        String messageId = call.getString("messageId", "");

        String senderName = call.getString("senderName", "Player");

        String senderAvatar = call.getString("senderAvatar", "");

        String senderId = call.getString("senderId", "");

        String body = call.getString("body", "");



        new Thread(() -> {

            boolean success = FcmVoipSender.sendChatMessagePush(

                    getContext(),

                    token,

                    chatId,

                    messageId,

                    senderName,

                    senderAvatar,

                    senderId,

                    body

            );

            JSObject ret = new JSObject();

            ret.put("success", success);

            call.resolve(ret);

        }).start();

    }



    // =================== FOREGROUND SERVICE & PROXIMITY SENSOR (WebView → Native) ===================



    private static android.os.PowerManager.WakeLock proximityWakeLock = null;



    private synchronized void acquireProximityLock() {

        try {

            if (proximityWakeLock == null) {

                android.os.PowerManager pm = (android.os.PowerManager) getContext().getSystemService(Context.POWER_SERVICE);

                if (pm != null && pm.isWakeLockLevelSupported(android.os.PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {

                    proximityWakeLock = pm.newWakeLock(android.os.PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "BattleHub:ProximityLock");

                }

            }

            if (proximityWakeLock != null && !proximityWakeLock.isHeld()) {

                proximityWakeLock.acquire();

                Log.d(TAG, "Proximity screen-off wake lock acquired (ear detection ON)");

            }

        } catch (Exception e) {

            Log.w(TAG, "Could not acquire proximity lock: " + e.getMessage());

        }

    }



    private synchronized void releaseProximityLock() {

        try {

            if (proximityWakeLock != null && proximityWakeLock.isHeld()) {

                proximityWakeLock.release();

                Log.d(TAG, "Proximity screen-off wake lock released (ear detection OFF)");

            }

        } catch (Exception e) {

            Log.w(TAG, "Could not release proximity lock: " + e.getMessage());

        }

    }



    /**

     * Call connect hone par foreground service start karo

     * Ye app ko background me kill hone se bachayega

     */

    @PluginMethod

    public void startForegroundService(PluginCall call) {

        String callerName = call.getString("callerName", "User");

        String callId = call.getString("callId", null);

        long startTime = call.hasOption("startTime") ? call.getLong("startTime") : System.currentTimeMillis();

        boolean isVideo = call.getBoolean("isVideo", false);



        Intent serviceIntent = new Intent(getContext(), CallForegroundService.class);

        serviceIntent.putExtra("caller_name", callerName);

        if (callId != null) serviceIntent.putExtra("call_id", callId);

        serviceIntent.putExtra("start_time", startTime);



        try {

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {

                getContext().startForegroundService(serviceIntent);

            } else {

                getContext().startService(serviceIntent);

            }

            Log.d(TAG, "Foreground service started for: " + callerName + " (callId=" + callId + ")");



            // WhatsApp Standard: Route audio to MODE_IN_COMMUNICATION (enables hardware AEC & earpiece/speaker routing)

            try {

                android.media.AudioManager audioManager = (android.media.AudioManager) 

                        getContext().getSystemService(Context.AUDIO_SERVICE);

                if (audioManager != null) {

                    audioManager.setMode(android.media.AudioManager.MODE_IN_COMMUNICATION);

                    audioManager.setSpeakerphoneOn(isVideo);

                    Log.d(TAG, "Native audio routed to MODE_IN_COMMUNICATION, speakerphone=" + isVideo);

                }

            } catch (Exception ignored) {}



            // WhatsApp Standard: For voice calls, activate proximity sensor so screen turns off near ear

            if (!isVideo) {

                acquireProximityLock();

            } else {

                releaseProximityLock();

            }



            call.resolve();

        } catch (Exception e) {

            Log.e(TAG, "Failed to start foreground service: " + e.getMessage());

            call.reject("Failed to start foreground service: " + e.getMessage());

        }

    }



    /**

     * Set Android Audio Mode to MODE_IN_COMMUNICATION (VoIP call)

     */

    @PluginMethod

    public void setAudioModeToCommunication(PluginCall call) {

        boolean speakerphoneOn = call.getBoolean("speakerphoneOn", false);

        try {

            android.media.AudioManager audioManager = (android.media.AudioManager) 

                    getContext().getSystemService(Context.AUDIO_SERVICE);

            if (audioManager != null) {

                audioManager.setMode(android.media.AudioManager.MODE_IN_COMMUNICATION);

                audioManager.setSpeakerphoneOn(speakerphoneOn);

                Log.d(TAG, "Native audio set to MODE_IN_COMMUNICATION, speakerphone=" + speakerphoneOn);

            }

            if (speakerphoneOn) {

                releaseProximityLock();

            } else {

                acquireProximityLock();

            }

            call.resolve();

        } catch (Exception e) {

            Log.e(TAG, "Error setting communication mode: " + e.getMessage());

            call.reject("Error setting communication mode: " + e.getMessage());

        }

    }



    /**

     * Reset Android Audio Mode back to MODE_NORMAL (normal media/phone idle)

     */

    @PluginMethod

    public void setAudioModeToNormal(PluginCall call) {

        try {

            android.media.AudioManager audioManager = (android.media.AudioManager) 

                    getContext().getSystemService(Context.AUDIO_SERVICE);

            if (audioManager != null) {

                audioManager.setMode(android.media.AudioManager.MODE_NORMAL);

                audioManager.setSpeakerphoneOn(false);

                Log.d(TAG, "Native audio reset to MODE_NORMAL");

            }

            releaseProximityLock();

            call.resolve();

        } catch (Exception e) {

            Log.e(TAG, "Error resetting audio mode: " + e.getMessage());

            call.reject("Error resetting audio mode: " + e.getMessage());

        }

    }



    /**

     * Native Android Speakerphone routing (earpiece vs speaker)

     */

    @PluginMethod

    public void setSpeakerphoneOn(PluginCall call) {

        boolean enabled = call.getBoolean("enabled", false);

        try {

            android.media.AudioManager audioManager = (android.media.AudioManager) 

                    getContext().getSystemService(Context.AUDIO_SERVICE);

            if (audioManager != null) {

                audioManager.setMode(android.media.AudioManager.MODE_IN_COMMUNICATION);

                audioManager.setSpeakerphoneOn(enabled);

                Log.d(TAG, "Native speakerphone set to: " + enabled);

            }

            // WhatsApp Standard: If speakerphone is on -> user looks at screen (release proximity)

            // If earpiece mode -> user holds to ear (acquire proximity to turn screen off)

            if (enabled) {

                releaseProximityLock();

            } else {

                acquireProximityLock();

            }

            call.resolve();

        } catch (Exception e) {

            Log.e(TAG, "Error setting native speakerphone: " + e.getMessage());

            call.reject("Error setting speakerphone: " + e.getMessage());

        }

    }



    /**

     * Call end hone par foreground service stop karo

     */

    @PluginMethod

    public void stopForegroundService(PluginCall call) {

        CallForegroundService.isServiceRunning = false;

        Intent serviceIntent = new Intent(getContext(), CallForegroundService.class);

        getContext().stopService(serviceIntent);



        releaseProximityLock();



        // WhatsApp Standard: Restore audio routing back to normal

        try {

            android.media.AudioManager audioManager = (android.media.AudioManager) 

                    getContext().getSystemService(Context.AUDIO_SERVICE);

            if (audioManager != null) {

                audioManager.setMode(android.media.AudioManager.MODE_NORMAL);

                audioManager.setSpeakerphoneOn(false);

                Log.d(TAG, "Native audio mode restored to MODE_NORMAL on stopForegroundService");

            }

        } catch (Exception ignored) {}



        CallNotificationManager.cancelActiveNotification(getContext());

        CallNotificationManager.cancelIncomingNotification(getContext());



        if (MainActivity.currentInstance != null) {

            MainActivity.currentInstance.setLockscreenCallActive(false);

        }



        Log.d(TAG, "Foreground service stopped");

        call.resolve();

    }



    /**

     * Dismiss incoming call notification banner (stops ringing sound)

     * NOTE: This must NOT stop CallForegroundService!

     */

    @PluginMethod

    public void cancelCallNotification(PluginCall call) {

        CallNotificationManager.cancelIncomingNotification(getContext());

        Log.d(TAG, "Incoming ringing call notification cancelled");

        call.resolve();

    }



    /**

     * Show native incoming call heads-up notification (used when app is minimized during ringing)

     */

    @PluginMethod

    public void showIncomingCallNotification(PluginCall call) {

        String callId = call.getString("callId");

        String callerName = call.getString("callerName", "Player");

        String callerAvatar = call.getString("callerAvatar", "");

        boolean isVideo = call.getBoolean("isVideo", false);



        if (callId != null && !callId.isEmpty()) {

            CallNotificationManager.showIncomingCallNotification(getContext(), callId, callerName, callerAvatar, isVideo);

            Log.d(TAG, "Native incoming notification shown for: " + callerName + " (" + callId + ")");

        }

        call.resolve();

    }



    /**

     * Show WhatsApp-grade missed call notification with circular avatar

     */

    @PluginMethod

    public void showMissedCallNotification(PluginCall call) {

        String callerName = call.getString("callerName", "Player");

        String callerAvatar = call.getString("callerAvatar", "");

        boolean isVideo = call.getBoolean("isVideo", false);

        CallNotificationManager.showMissedCallNotification(getContext(), callerName, callerAvatar, isVideo);

        call.resolve();

    }



    /**

     * Clear missed call notifications & counter for a contact

     */

    @PluginMethod

    public void clearMissedCalls(PluginCall call) {

        String callerName = call.getString("callerName", null);

        if (callerName != null && !callerName.trim().isEmpty()) {

            String key = callerName.toLowerCase().trim();

            CallNotificationManager.clearMissedCallCount(getContext(), key);

            int notifId = 30000 + (Math.abs(key.hashCode()) % 10000);

            android.app.NotificationManager manager = (android.app.NotificationManager) 

                    getContext().getSystemService(Context.NOTIFICATION_SERVICE);

            if (manager != null) {

                manager.cancel(notifId);

            }

        }

        call.resolve();

    }



    /**

     * Clear active chat notifications for this conversation

     */

    @PluginMethod

    public void clearChatNotification(PluginCall call) {

        String chatId = call.getString("chatId");

        if (chatId != null && !chatId.isEmpty()) {

            IncomingCallService.clearChatHistory(getContext(), chatId);

            if (chatId.startsWith("direct_")) {

                String raw = chatId.substring("direct_".length());

                String[] parts = raw.split("_");

                if (parts.length == 2 && !parts[0].isEmpty() && !parts[1].isEmpty()) {

                    IncomingCallService.clearChatHistory(getContext(), "direct_" + parts[1] + "_" + parts[0]);

                }

            }

        }

        call.resolve();

    }



    /**

     * Sync logged-in user profile to native SharedPreferences for background notification replies

     */

    @PluginMethod

    public void syncUserSession(PluginCall call) {

        try {

            String userId = call.getString("userId", "");

            String userIgn = call.getString("userIgn", "");

            String userName = call.getString("userName", "");

            String avatarUrl = call.getString("avatarUrl", "");

            String email = call.getString("email", "");



            android.content.SharedPreferences prefs = getContext().getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);

            prefs.edit()

                    .putString("user_id", userId)

                    .putString("user_ign", userIgn)

                    .putString("user_name", userName)

                    .putString("avatar_url", avatarUrl)

                    .putString("email", email)

                    .apply();



            Log.d(TAG, "Native bh_user_session updated for: " + userIgn + " (id=" + userId + ")");



            // ⚡ WhatsApp Standard: Immediately fetch FCM token and sync to Supabase users table

            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {

                if (task.isSuccessful() && task.getResult() != null && userId != null && !userId.trim().isEmpty()) {

                    final String token = task.getResult();

                    prefs.edit().putString("fcm_token", token).apply();

                    final String safeId = userId.trim();

                    new Thread(() -> {

                        try {

                            String url = SupabaseConfig.REST_USERS_URL + "?id=eq." + safeId;

                            okhttp3.RequestBody body = okhttp3.RequestBody.create(

                                    "{\"fcm_token\":\"" + token + "\"}",

                                    okhttp3.MediaType.parse("application/json; charset=utf-8")

                            );

                            okhttp3.Request req = new okhttp3.Request.Builder()

                                    .url(url)

                                    .patch(body)

                                    .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)

                                    .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)

                                    .addHeader("Content-Type", "application/json")

                                    .build();

                            try (okhttp3.Response response = new okhttp3.OkHttpClient().newCall(req).execute()) {

                                Log.d(TAG, "Native FCM token synced to Supabase on syncUserSession for " + safeId + ": " + response.code());

                            }

                        } catch (Exception e) {

                            Log.e(TAG, "syncUserSession FCM update error: " + e.getMessage());

                        }

                    }).start();

                }

            });



            call.resolve();

        } catch (Exception e) {

            Log.e(TAG, "syncUserSession error: " + e.getMessage());

            call.reject(e.getMessage());

        }

    }



    /**

     * Directly fetch current FCM token from Google Play Services and return to WebView

     */

    @PluginMethod

    public void getFcmToken(PluginCall call) {

        try {

            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {

                JSObject res = new JSObject();

                if (task.isSuccessful() && task.getResult() != null) {

                    res.put("token", task.getResult());

                    res.put("success", true);

                } else {

                    res.put("token", null);

                    res.put("success", false);

                }

                call.resolve(res);

            });

        } catch (Exception e) {

            JSObject res = new JSObject();

            res.put("token", null);

            res.put("success", false);

            res.put("error", e.getMessage());

            call.resolve(res);

        }

    }



    /**

     * Directly sync FCM token to Supabase for a given user ID

     */

    @PluginMethod

    public void syncFcmTokenToDatabase(PluginCall call) {

        String userId = call.getString("userId", null);

        String explicitToken = call.getString("token", null);



        if (userId == null || userId.trim().isEmpty()) {

            call.reject("userId is required");

            return;

        }



        final String safeId = userId.trim();



        if (explicitToken != null && !explicitToken.trim().isEmpty()) {

            final String token = explicitToken.trim();

            new Thread(() -> {

                try {

                    String url = SupabaseConfig.REST_USERS_URL + "?id=eq." + safeId;

                    okhttp3.RequestBody body = okhttp3.RequestBody.create(

                            "{\"fcm_token\":\"" + token + "\"}",

                            okhttp3.MediaType.parse("application/json; charset=utf-8")

                    );

                    okhttp3.Request req = new okhttp3.Request.Builder()

                            .url(url)

                            .patch(body)

                            .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)

                            .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)

                            .addHeader("Content-Type", "application/json")

                            .build();

                    try (okhttp3.Response response = new okhttp3.OkHttpClient().newCall(req).execute()) {

                        Log.d(TAG, "syncFcmTokenToDatabase explicit token synced for " + safeId + ": " + response.code());

                    }

                } catch (Exception ignored) {}

            }).start();

            JSObject res = new JSObject();

            res.put("success", true);

            call.resolve(res);

            return;

        }



        com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {

            if (task.isSuccessful() && task.getResult() != null) {

                final String token = task.getResult();

                new Thread(() -> {

                    try {

                        String url = SupabaseConfig.REST_USERS_URL + "?id=eq." + safeId;

                        okhttp3.RequestBody body = okhttp3.RequestBody.create(

                                "{\"fcm_token\":\"" + token + "\"}",

                                okhttp3.MediaType.parse("application/json; charset=utf-8")

                        );

                        okhttp3.Request req = new okhttp3.Request.Builder()

                                .url(url)

                                .patch(body)

                                .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)

                                .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)

                                .addHeader("Content-Type", "application/json")

                                .build();

                        try (okhttp3.Response response = new okhttp3.OkHttpClient().newCall(req).execute()) {

                            Log.d(TAG, "syncFcmTokenToDatabase fetched token synced for " + safeId + ": " + response.code());

                        }

                    } catch (Exception ignored) {}

                }).start();

                JSObject res = new JSObject();

                res.put("success", true);

                res.put("token", token);

                call.resolve(res);

            } else {

                call.reject("Failed to get FCM token");

            }

        });

    }



    /**

     * Clear ALL notifications from the notification shade (used on logout)

     */

    @PluginMethod

    public void cancelAllNotifications(PluginCall call) {

        try {

            CallNotificationManager.cancelAllCallNotifications(getContext());

            android.app.NotificationManager manager = (android.app.NotificationManager) 

                    getContext().getSystemService(Context.NOTIFICATION_SERVICE);

            if (manager != null) {

                manager.cancelAll();

            }

            android.content.SharedPreferences prefs = getContext().getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);

            prefs.edit().clear().apply();

        } catch (Exception ignored) {}

        call.resolve();

    }



    // =================== NOTIFICATION → WEBVIEW EVENTS ===================



    /**

     * Notification se "End Call" dabaye toh WebView ko batao

     * CallContext.jsx me listener lagega jo call end karega

     */

    private void registerEndCallReceiver() {

        endCallReceiver = new BroadcastReceiver() {

            @Override

            public void onReceive(Context context, Intent intent) {

                Log.d(TAG, "End call broadcast received — notifying WebView");

                notifyListeners("callEndedFromNotification", new JSObject());

            }

        };



        IntentFilter filter = new IntentFilter("ACTION_END_CALL_FROM_NOTIFICATION");

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {

            getContext().registerReceiver(endCallReceiver, filter, Context.RECEIVER_NOT_EXPORTED);

        } else {

            getContext().registerReceiver(endCallReceiver, filter);

        }

    }



    /**

     * WebView ko event bhejo ki call answer hui native se

     * (Ye MainActivity se trigger hota hai)

     */

    public void notifyCallAnswered(String callId, String callerName, boolean isVideo) {

        notifyCallAnswered(callId, callerName, isVideo, System.currentTimeMillis());

    }



    public void notifyCallAnswered(String callId, String callerName, boolean isVideo, long acceptedAt) {

        JSObject data = new JSObject();

        data.put("callId", callId);

        data.put("callerName", callerName);

        data.put("isVideo", isVideo);

        data.put("accepted_at", acceptedAt);

        data.put("acceptedAt", acceptedAt);

        notifyListeners("callAnsweredFromNative", data);

        Log.d(TAG, "Notified WebView: callAnsweredFromNative with acceptedAt=" + acceptedAt);

    }



    /**

     * WebView ko event bhejo ki incoming call aayi hai (jab app foreground me ho)

     */

    public void notifyIncomingCall(String callId, String callerName, String callerAvatar, boolean isVideo) {

        JSObject data = new JSObject();

        data.put("callId", callId);

        data.put("callerName", callerName);

        data.put("callerAvatar", callerAvatar);

        data.put("isVideo", isVideo);

        notifyListeners("nativeIncomingCall", data);

        Log.d(TAG, "Notified WebView: nativeIncomingCall for " + callerName + " (" + callId + ")");

    }



    @PluginMethod

    public void getDeviceInfo(PluginCall call) {

        JSObject ret = new JSObject();

        String mfg = Build.MANUFACTURER != null ? Build.MANUFACTURER.toLowerCase() : "";

        ret.put("manufacturer", mfg);

        ret.put("model", Build.MODEL != null ? Build.MODEL : "");

        ret.put("sdkInt", Build.VERSION.SDK_INT);

        boolean isSpecialOEM = mfg.contains("xiaomi") || mfg.contains("redmi") || mfg.contains("poco")

                || mfg.contains("oppo") || mfg.contains("realme") || mfg.contains("vivo")

                || mfg.contains("iqoo") || mfg.contains("huawei") || mfg.contains("honor");

        ret.put("isSpecialOEM", isSpecialOEM);

        call.resolve(ret);

    }



    @PluginMethod

    public void openAutoStartSettings(PluginCall call) {

        Context context = getContext();

        String mfg = Build.MANUFACTURER != null ? Build.MANUFACTURER.toLowerCase() : "";

        boolean launched = false;

        try {

            Intent intent = new Intent();

            if (mfg.contains("xiaomi") || mfg.contains("redmi") || mfg.contains("poco")) {

                intent.setComponent(new android.content.ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"));

            } else if (mfg.contains("oppo") || mfg.contains("realme")) {

                intent.setComponent(new android.content.ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"));

            } else if (mfg.contains("vivo") || mfg.contains("iqoo")) {

                intent.setComponent(new android.content.ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"));

            } else if (mfg.contains("huawei") || mfg.contains("honor")) {

                intent.setComponent(new android.content.ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"));

            } else if (mfg.contains("samsung")) {

                intent.setComponent(new android.content.ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"));

            }



            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            context.startActivity(intent);

            launched = true;

        } catch (Exception e) {

            Log.w(TAG, "OEM specific autostart intent failed: " + e.getMessage());

        }



        if (!launched) {

            try {

                Intent fallback = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);

                fallback.setData(android.net.Uri.parse("package:" + context.getPackageName()));

                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

                context.startActivity(fallback);

                launched = true;

            } catch (Exception ex) {

                Log.e(TAG, "Fallback settings intent failed: " + ex.getMessage());

            }

        }



        JSObject res = new JSObject();

        res.put("success", launched);

        call.resolve(res);

    }



    @Override

    protected void handleOnDestroy() {

        if (instance == this) {

            instance = null;

        }

        if (endCallReceiver != null) {

            try { getContext().unregisterReceiver(endCallReceiver); } catch (Exception ignored) {}

        }

    }

}

