package com.battlehub.ff;

import android.content.Context;
import android.util.Log;

import org.json.JSONObject;

/**
 * FcmVoipSender - Deprecated on client APK for security (CTO Phase 1).
 * Push/VoIP notifications must be dispatched via authenticated backend /api/sendPush
 * so Firebase Admin service account private keys never ship inside APK assets.
 */
public final class FcmVoipSender {

    private static final String TAG = "FcmVoipSender";

    private FcmVoipSender() {}

    public static boolean sendVoipPush(
            Context context,
            String recipientFcmToken,
            String callId,
            String callerName,
            String callerAvatar,
            boolean isVideo,
            boolean isCancel
    ) {
        Log.w(TAG, "Client-side direct FCM signing is disabled; route via /api/sendPush.");
        return false;
    }

    public static boolean sendDirectFcm(Context context, String recipientFcmToken, JSONObject messageBody) {
        Log.w(TAG, "Client-side direct FCM signing is disabled; route via /api/sendPush.");
        return false;
    }
}
