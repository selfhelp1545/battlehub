package com.battlehub.ff;



import android.content.Context;

import android.content.Intent;

import android.net.Uri;

import android.os.Build;

import android.os.Bundle;

import android.os.PowerManager;

import android.provider.Settings;

import android.util.Log;

import android.view.WindowManager;



import com.getcapacitor.BridgeActivity;



import okhttp3.MediaType;

import okhttp3.OkHttpClient;

import okhttp3.Request;

import okhttp3.RequestBody;

import okhttp3.Response;



import java.util.concurrent.TimeUnit;



/**

 * MainActivity - BattleHub App Entry Point

 * 

 * Standard WhatsApp Call Architecture:

 * 1. Capacitor WebView load karti hai

 * 2. NativeCallPlugin register karti hai (before super.onCreate)

 * 3. Lockscreen showWhenLocked & turnScreenOn support for incoming calls

 * 4. Notification se Answer dabane par pending call store & auto-accept

 * 5. Single unified call UI — direct into Active Call Screen (0ms latency!)

 */

public class MainActivity extends BridgeActivity {



    private static final String TAG = "MainActivity";

    public static volatile boolean isAppInForeground = false;

    public static volatile MainActivity currentInstance = null;



    private static final MediaType JSON = MediaType.parse("application/json; charset=utf-8");

    private static final OkHttpClient httpClient = new OkHttpClient.Builder()

            .connectTimeout(5, TimeUnit.SECONDS)

            .writeTimeout(5, TimeUnit.SECONDS)

            .readTimeout(5, TimeUnit.SECONDS)

            .build();



    @Override

    public void onAttachedToWindow() {

        super.onAttachedToWindow();

    }



    @Override

    public void onStart() {

        super.onStart();

        isAppInForeground = true;

    }



    @Override

    public void onResume() {

        super.onResume();

        isAppInForeground = true;

        fetchAndSyncFcmToken();

        // Check for pending call intent on resume in case activity was just unpaused

        handleCallIntent(getIntent());

    }



    @Override

    public void onPause() {

        super.onPause();

        isAppInForeground = false;

    }



    @Override

    public void onStop() {

        super.onStop();

        // Activity is completely hidden from view

        isAppInForeground = false;

    }



    @Override

    public void onDestroy() {

        setLockscreenCallActive(false);

        if (currentInstance == this) {

            currentInstance = null;

        }

        isAppInForeground = false;

        super.onDestroy();

    }



    /**

     * WhatsApp Standard Call Lockscreen Management:

     * MainActivity strictly respects system keyguard by default so user data is never exposed.

     * Lockscreen visibility is enabled dynamically ONLY during active answered calls,

     * and immediately cleared upon call termination!

     */

    public void setLockscreenCallActive(boolean active) {

        try {

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {

                setShowWhenLocked(active);

                setTurnScreenOn(active);

            }

            if (active) {

                getWindow().addFlags(

                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |

                        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |

                        WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON

                );

            } else {

                getWindow().clearFlags(

                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |

                        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |

                        WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON |

                        WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD

                );

            }

        } catch (Exception ignored) {}

    }



    @Override

    public void onCreate(Bundle savedInstanceState) {

        Intent startIntent = getIntent();

        boolean isCallLaunch = startIntent != null && (

                startIntent.getBooleanExtra("bypass_splash", false) ||

                "ACTION_ANSWER_CALL".equals(startIntent.getAction()) ||

                "ACTION_INCOMING_CALL".equals(startIntent.getAction()) ||

                startIntent.hasExtra("call_id")

        );



        currentInstance = this;

        if (isCallLaunch) {

            Log.d(TAG, "⚡ Call intent detected on startup — bypassing splash screen theme!");

            setTheme(R.style.AppTheme_NoActionBar);

            setLockscreenCallActive(true);

        }



        isAppInForeground = true;

        // Register custom native plugins BEFORE super.onCreate so Bridge initializes them

        registerPlugin(NativeCallPlugin.class);

        super.onCreate(savedInstanceState);



        if (isCallLaunch) {

            try {

                if (getBridge() != null && getBridge().getWebView() != null) {

                    getBridge().getWebView().post(() -> {

                        getBridge().eval("try { window.Capacitor?.Plugins?.SplashScreen?.hide(); } catch(e){};", null);

                    });

                }

            } catch (Exception ignored) {}

        }



        // Notification channels create karo

        CallNotificationManager.createNotificationChannels(this);



        // ⚡ Android 13+ Runtime Notification Permission Request

        requestNotificationPermission();



        // ⚡ One-Tap System Battery Optimization Exemption:

        // requestBatteryOptimizationExemption(); // REMOVED: Do not scare users with battery warning on login



        // ⚡ Startup FCM Token Fetch & Database Sync

        fetchAndSyncFcmToken();



        // Check karo ki kya notification se Answer ya Incoming dabake aaye hain

        handleCallIntent(getIntent());

    }



    private void requestNotificationPermission() {

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {

            if (androidx.core.content.ContextCompat.checkSelfPermission(

                    this, android.Manifest.permission.POST_NOTIFICATIONS

            ) != android.content.pm.PackageManager.PERMISSION_GRANTED) {

                Log.d(TAG, "Requesting POST_NOTIFICATIONS runtime permission for Android 13+");

                androidx.core.app.ActivityCompat.requestPermissions(

                        this,

                        new String[]{android.Manifest.permission.POST_NOTIFICATIONS},

                        1001

                );

            }

        }

    }



    private void fetchAndSyncFcmToken() {

        try {

            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {

                if (task.isSuccessful() && task.getResult() != null) {

                    final String token = task.getResult();

                    Log.d(TAG, "Native FCM token fetched successfully: " + token.substring(0, Math.min(token.length(), 25)) + "...");



                    android.content.SharedPreferences sessionPrefs = getSharedPreferences("bh_user_session", Context.MODE_PRIVATE);

                    sessionPrefs.edit().putString("fcm_token", token).apply();



                    // Inject token into WebView localStorage & window event

                    try {

                        if (getBridge() != null && getBridge().getWebView() != null) {

                            getBridge().getWebView().post(() -> {

                                getBridge().eval("try { window.localStorage.setItem('fcm_token', '" + token + "'); window.dispatchEvent(new CustomEvent('nativeFcmToken', { detail: '" + token + "' })); } catch(e){};", null);

                            });

                        }

                    } catch (Exception ignored) {}



                    // Automatically update Supabase users table if user_id is already known

                    String myUserId = sessionPrefs.getString("user_id", null);

                    if (myUserId != null && !myUserId.trim().isEmpty()) {

                        final String safeId = myUserId.trim();

                        new Thread(() -> {

                            try {

                                String url = SupabaseConfig.REST_USERS_URL + "?id=eq." + safeId;

                                RequestBody body = RequestBody.create("{\"fcm_token\":\"" + token + "\"}", JSON);

                                Request req = new Request.Builder()

                                        .url(url)

                                        .patch(body)

                                        .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)

                                        .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)

                                        .addHeader("Content-Type", "application/json")

                                        .build();

                                try (Response response = httpClient.newCall(req).execute()) {

                                    Log.d(TAG, "Startup FCM token synced to Supabase for " + safeId + ": " + response.code());

                                }

                            } catch (Exception err) {

                                Log.e(TAG, "Failed to sync startup token to Supabase: " + err.getMessage());

                            }

                        }).start();

                    }

                } else {

                    Log.w(TAG, "Failed to get FCM token: " + (task.getException() != null ? task.getException().getMessage() : "unknown"));

                }

            });

        } catch (Exception e) {

            Log.e(TAG, "fetchAndSyncFcmToken error: " + e.getMessage());

        }

    }



    private void requestBatteryOptimizationExemption() {

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {

            try {

                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);

                if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {

                    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);

                    intent.setData(Uri.parse("package:" + getPackageName()));

                    startActivity(intent);

                    Log.d(TAG, "Battery optimization exemption requested via native dialog");

                }

            } catch (Exception e) {

                Log.w(TAG, "Could not request battery exemption: " + e.getMessage());

            }

        }

    }



    @Override

    public void onNewIntent(Intent intent) {

        super.onNewIntent(intent);

        setIntent(intent);

        if (intent != null && intent.hasExtra("call_id") && "ACTION_ANSWER_CALL".equals(intent.getAction())) {

            setLockscreenCallActive(true);

        }



        if (intent != null && intent.getBooleanExtra("bypass_splash", false)) {

            try {

                if (getBridge() != null && getBridge().getWebView() != null) {

                    getBridge().getWebView().post(() -> {

                        getBridge().eval("try { window.Capacitor?.Plugins?.SplashScreen?.hide(); } catch(e){};", null);

                    });

                }

            } catch (Exception ignored) {}

        }



        handleCallIntent(intent);

    }



    /**

     * Intent me call data check karo

     * Agar ACTION_ANSWER_CALL hai toh:

     * 1. Supabase me call accepted mark karo native OkHttp se (caller stops ringing in 0ms!)

     * 2. Pending call store karo

     * 3. WebView ko auto-answer event bhejo taaki calling screen instant mount ho!

     */

    private void handleCallIntent(Intent intent) {

        if (intent == null) return;



        String action = intent.getAction();



        if ("ACTION_TEST_CHAT_NOTIF".equals(action)) {

            String name = intent.getStringExtra("name") != null ? intent.getStringExtra("name") : "SHIVAM";

            String body = intent.getStringExtra("body") != null ? intent.getStringExtra("body") : "Hello from BattleHub!";

            String chatId = intent.getStringExtra("chat_id") != null ? intent.getStringExtra("chat_id") : "direct_userA_userB";

            String chatKey = IncomingCallService.getCanonicalChatKey(chatId);

            IncomingCallService.saveChatMessage(this, chatKey, name, body);

            int notifId = IncomingCallService.getNotificationIdForChat(chatKey);

            androidx.core.app.NotificationCompat.Builder b = IncomingCallService.buildConversationNotification(

                    this, chatKey, chatId, name, null, "test_shivam_id", notifId, false

            );

            android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);

            if (nm != null) {

                nm.notify(notifId, b.build());

                Log.d(TAG, "Test chat notification posted for: " + name + " (body=" + body + ")");

            }

            intent.setAction(null);

            return;

        }



        if ("ACTION_TEST_MISSED_CALL".equals(action)) {

            String name = intent.getStringExtra("name") != null ? intent.getStringExtra("name") : "SHIVAM";

            String avatar = intent.getStringExtra("avatar");

            boolean isVideo = intent.getBooleanExtra("is_video", false);



            CallNotificationManager.clearMissedCallCount(this, name.toLowerCase().trim());

            CallNotificationManager.showMissedCallNotification(this, name, avatar, isVideo);



            intent.setAction(null);

            return;

        }



        if ("ACTION_INCOMING_CALL".equals(action) && intent.hasExtra("call_id")) {

            String callId = intent.getStringExtra("call_id");

            String callerName = intent.getStringExtra("caller_name");

            String callerAvatar = intent.getStringExtra("caller_avatar");

            boolean isVideo = intent.getBooleanExtra("is_video", false);



            Log.d(TAG, "📞 Incoming call screen requested by fullScreenIntent! CallId: " + callId + " Caller: " + callerName);

            // WhatsApp Standard: Store pending incoming call so cold-starting WebView never drops the event

            NativeCallPlugin.setPendingIncomingCall(callId, callerName, callerAvatar, isVideo);

            if (NativeCallPlugin.instance != null) {

                NativeCallPlugin.instance.notifyIncomingCall(callId, callerName, callerAvatar, isVideo);

            }

            try {

                if (getBridge() != null && getBridge().getWebView() != null) {

                    final String safeCaller = (callerName != null) ? callerName.replace("'", "\\'") : "Player";

                    final String safeAvatar = (callerAvatar != null) ? callerAvatar.replace("'", "\\'") : "";

                    getBridge().getWebView().post(() -> {

                        getBridge().eval("window.dispatchEvent(new CustomEvent('nativeIncomingCall', { detail: { callId: '" + callId + "', callerName: '" + safeCaller + "', callerAvatar: '" + safeAvatar + "', isVideo: " + isVideo + " } }));", null);

                    });

                }

            } catch (Exception ignored) {}

            intent.setAction(null);

            return;

        }



        if (("ACTION_ANSWER_CALL".equals(action) || "ACTION_OPEN_CALL".equals(action)) && intent.hasExtra("call_id")) {

            String callId = intent.getStringExtra("call_id");

            String callerName = intent.getStringExtra("caller_name");

            String callerAvatar = intent.getStringExtra("caller_avatar");

            boolean isVideo = intent.getBooleanExtra("is_video", false);



            long answerTimestamp = System.currentTimeMillis();

            Log.d(TAG, "📞 Call answered from notification (" + action + ")! CallId: " + callId + " Caller: " + callerName + " Time: " + answerTimestamp);



            // Incoming call notification cancel karo & stop ringtone

            CallNotificationManager.cancelIncomingNotification(this);



            // 1. Immediately mark accepted with authoritative updated_at in Supabase via Native OkHttp (0ms!)

            if (callId != null && !callId.isEmpty()) {

                new Thread(() -> {

                    try {

                        String url = SupabaseConfig.REST_CALLS_URL + "?id=eq." + callId;

                        String now = java.time.Instant.ofEpochMilli(answerTimestamp).toString();

                        RequestBody body = RequestBody.create("{\"status\":\"accepted\",\"updated_at\":\"" + now + "\"}", JSON);

                        Request request = new Request.Builder()

                                .url(url)

                                .patch(body)

                                .addHeader("apikey", SupabaseConfig.SUPABASE_ANON_KEY)

                                .addHeader("Authorization", "Bearer " + SupabaseConfig.SUPABASE_ANON_KEY)

                                .addHeader("Content-Type", "application/json")

                                .build();



                        try (Response response = httpClient.newCall(request).execute()) {

                            Log.d(TAG, "Native OkHttp accepted response: " + response.code());

                        }

                    } catch (Exception e) {

                        Log.e(TAG, "Native accept call error: " + e.getMessage());

                    }

                }).start();

            }



            // 2. Pending call data set karo with answerTimestamp

            NativeCallPlugin.setPendingCall(callId, callerName, callerAvatar, isVideo, answerTimestamp);



            // 3. WebView ko instant event bhejo agar pehle se loaded hai (0ms latency!)

            if (NativeCallPlugin.instance != null) {

                NativeCallPlugin.instance.notifyCallAnswered(callId, callerName, isVideo, answerTimestamp);

            }

            try {

                if (getBridge() != null && getBridge().getWebView() != null) {

                    final String safeCaller = (callerName != null) ? callerName.replace("'", "\\'") : "Player";

                    final String safeAvatar = (callerAvatar != null) ? callerAvatar.replace("'", "\\'") : "";

                    getBridge().getWebView().post(() -> {

                        getBridge().eval("try { window.localStorage.setItem('bh_pending_call', JSON.stringify({ callId: '" + callId + "', callerName: '" + safeCaller + "', callerAvatar: '" + safeAvatar + "', isVideo: " + isVideo + ", accepted_at: " + answerTimestamp + " })); } catch(e){}; window.dispatchEvent(new CustomEvent('nativeCallAnswered', { detail: { callId: '" + callId + "', callerName: '" + safeCaller + "', callerAvatar: '" + safeAvatar + "', isVideo: " + isVideo + ", accepted_at: " + answerTimestamp + " } }));", null);

                    });

                }

            } catch (Exception ignored) {}



            // Clear the action so it doesn't re-trigger on config changes

            intent.setAction(null);

        } else if ("ACTION_OPEN_CALL".equals(action)) {

            Log.d(TAG, "📞 Call notification opened by user — stopping native ringtone");

            CallNotificationManager.stopRingtone();

            intent.setAction(null);

        } else if (intent.hasExtra("ACTION_TYPE") && ("MISSED_CALL".equals(intent.getStringExtra("ACTION_TYPE")) || "CALLBACK".equals(intent.getStringExtra("ACTION_TYPE")))) {

            String actionType = intent.getStringExtra("ACTION_TYPE");

            String callerName = intent.getStringExtra("caller_name");

            boolean isVideo = intent.getBooleanExtra("is_video", false);

            final String safeCaller = (callerName != null) ? callerName.replace("'", "\\'") : "Player";



            if (callerName != null) {

                CallNotificationManager.clearMissedCallCount(this, callerName.toLowerCase().trim());

            }



            NativeCallPlugin.setPendingNav(actionType, callerName, isVideo);



            try {

                if (getBridge() != null && getBridge().getWebView() != null) {

                    final String eventName = "CALLBACK".equals(actionType) ? "bh_callback_user" : "bh_open_missed_chat";

                    getBridge().getWebView().post(() -> {

                        getBridge().eval("try { window.localStorage.setItem('bh_pending_nav', JSON.stringify({ action: '" + actionType + "', callerName: '" + safeCaller + "', isVideo: " + isVideo + " })); } catch(e){}; window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: { callerName: '" + safeCaller + "', isVideo: " + isVideo + " } }));", null);

                    });

                }

            } catch (Exception ignored) {}



            intent.removeExtra("ACTION_TYPE");

        }

    }

}

