package com.battlehub.ff;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.Nullable;

/**
 * CallForegroundService - Active Call Process Protection
 * 
 * 1. Keeps Android app alive in background during ongoing voice/video calls.
 * 2. Displays silent ongoing notification with live duration counter.
 * 3. Prevents overlapping incoming call notifications while active.
 * 4. Holds CPU Partial WakeLock and high-performance WiFi lock so audio streams cleanly for hours without dropouts.
 */
public class CallForegroundService extends Service {

    private static final String TAG = "CallForegroundService";
    public static volatile boolean isServiceRunning = false;

    private String callerName = "Player";
    private String callId = null;
    private long callStartTime = 0;
    private Handler durationHandler;
    private Runnable durationRunnable;

    private PowerManager.WakeLock cpuWakeLock = null;
    private WifiManager.WifiLock wifiLock = null;

    private synchronized void acquireWakeLocks() {
        try {
            if (cpuWakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    cpuWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BattleHub:ActiveCallCpuLock");
                    cpuWakeLock.setReferenceCounted(false);
                }
            }
            if (cpuWakeLock != null && !cpuWakeLock.isHeld()) {
                // Acquire for up to 4 hours (safety timeout) to support long continuous calls
                cpuWakeLock.acquire(4 * 60 * 60 * 1000L);
                Log.d(TAG, "🔒 CPU Partial WakeLock acquired for long-duration call");
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not acquire CPU WakeLock: " + e.getMessage());
        }

        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "BattleHub:ActiveCallWifiLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
                Log.d(TAG, "📶 WiFi high-perf lock acquired for active call");
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not acquire WiFi lock: " + e.getMessage());
        }
    }

    private synchronized void releaseWakeLocks() {
        try {
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) {
                cpuWakeLock.release();
                Log.d(TAG, "🔓 CPU Partial WakeLock released");
            }
            cpuWakeLock = null;
        } catch (Exception e) {
            Log.w(TAG, "Could not release CPU WakeLock: " + e.getMessage());
        }

        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
                Log.d(TAG, "📶 WiFi lock released");
            }
            wifiLock = null;
        } catch (Exception e) {
            Log.w(TAG, "Could not release WiFi lock: " + e.getMessage());
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        isServiceRunning = true;
        Log.d(TAG, "CallForegroundService onCreate");
        CallNotificationManager.createNotificationChannels(this);
        CallNotificationManager.cancelIncomingNotification(this);
        acquireWakeLocks();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        isServiceRunning = true;
        CallNotificationManager.cancelIncomingNotification(this);
        acquireWakeLocks();

        if (intent != null) {
            String name = intent.getStringExtra("caller_name");
            if (name != null && !name.trim().isEmpty()) {
                callerName = name.trim();
            }

            String id = intent.getStringExtra("call_id");
            if (id != null && !id.trim().isEmpty()) {
                callId = id.trim();
            }

            long passedStart = intent.getLongExtra("start_time", 0);
            if (passedStart > 0 && passedStart <= System.currentTimeMillis()) {
                if (callStartTime == 0 || passedStart < callStartTime) {
                    callStartTime = passedStart;
                }
            } else if (callStartTime == 0) {
                callStartTime = System.currentTimeMillis();
            }
        } else if (callStartTime == 0) {
            callStartTime = System.currentTimeMillis();
        }

        Notification notification = CallNotificationManager.buildActiveCallNotification(
                this, callerName, callStartTime, callId
        );

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startForeground(
                        CallNotificationManager.NOTIFICATION_ID_ACTIVE,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                );
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        CallNotificationManager.NOTIFICATION_ID_ACTIVE,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
                );
            } else {
                startForeground(CallNotificationManager.NOTIFICATION_ID_ACTIVE, notification);
            }
        } catch (Exception e) {
            try {
                startForeground(CallNotificationManager.NOTIFICATION_ID_ACTIVE, notification);
            } catch (Exception ex) {
                Log.e(TAG, "startForeground error: " + ex.getMessage());
            }
        }

        // WhatsApp Standard: setUsesChronometer(true) handles live 60fps timer updates on SystemUI!
        // No 1-second CPU loop handler needed, saving 100% background battery during calls.
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        isServiceRunning = false;
        super.onDestroy();
        Log.d(TAG, "CallForegroundService onDestroy — call ended");

        releaseWakeLocks();

        if (durationHandler != null && durationRunnable != null) {
            durationHandler.removeCallbacks(durationRunnable);
            durationHandler = null;
            durationRunnable = null;
        }

        CallNotificationManager.cancelAllCallNotifications(this);
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
