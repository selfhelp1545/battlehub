import { supabase } from '@/lib/supabaseClient';
import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeCall = registerPlugin('NativeCall');

// In-memory token cache to completely avoid DB roundtrips for repeated sends
const fcmTokenCache = new Map();

// Strict in-flight deduplication: Prevents sending identical push to same token within 10 seconds
const recentPushes = new Map();
function isDuplicatePush(token, dedupeKey) {
  if (!token || !dedupeKey) return false;
  const fullKey = `${token}_${dedupeKey}`;
  const now = Date.now();
  if (recentPushes.has(fullKey)) {
    const lastSent = recentPushes.get(fullKey);
    if (now - lastSent < 10000) {
      return true;
    }
  }
  recentPushes.set(fullKey, now);
  if (recentPushes.size > 200) {
    for (const [k, v] of recentPushes.entries()) {
      if (now - v > 15000) recentPushes.delete(k);
    }
  }
  return false;
}

export function cacheRecipientToken(userId, token) {
  if (userId && token) {
    fcmTokenCache.set(String(userId), String(token));
  }
}

/**
 * ⚡ Big-Tech Fast Endpoint Resolution:
 * On Native Android APK, immediately call production server first!
 * Prevents 3 sequential 100ms+ network timeouts on mobile devices.
 */
function getPushEndpoints() {
  const isNative = typeof window !== 'undefined' && Capacitor.isNativePlatform();
  const isLocalWeb = typeof window !== 'undefined' && (
    window.location.port === '5173' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  );

  if (isLocalWeb) {
    return [
      '/api/sendPush',
      'https://www.battlehubff.site/api/sendPush'
    ];
  }

  if (isNative) {
    return [
      'https://www.battlehubff.site/api/sendPush',
      '/api/sendPush'
    ];
  }

  return [
    '/api/sendPush',
    'https://www.battlehubff.site/api/sendPush'
  ];
}

/**
 * Dispatch payload to FCM backend with multi-tier failover
 */
async function dispatchPushToEndpoints(payload) {
  const { data: sessData } = await supabase.auth.getSession().catch(() => ({ data: null }));
  const token = sessData?.session?.access_token;
  if (!token) {
    console.warn('[PushService] Skipped push dispatch: no authenticated session');
    return false;
  }

  const endpoints = getPushEndpoints();
  let success = false;
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(payload)
      });
      if (response.ok) {
        const resData = await response.json().catch(() => ({}));
        if (resData.success) {
          success = true;
          break;
        }
      } else {
        const errText = await response.text().catch(() => '');
        console.warn(`[PushService] Endpoint ${endpoint} returned ${response.status}:`, errText);
      }
    } catch (e) {
      console.warn(`[PushService] Endpoint ${endpoint} network error:`, e?.message);
    }
  }
  return success;
}

/**
 * Helper to get FCM token with instant in-memory cache lookup
 */
export async function resolveFcmToken(recipientId, explicitToken = null) {
  if (explicitToken) {
    cacheRecipientToken(recipientId, explicitToken);
    return explicitToken;
  }
  const cleanId = String(recipientId || '').trim();
  if (!cleanId) return null;

  const cached = fcmTokenCache.get(cleanId);
  if (cached) return cached;

  try {
    const { data: userRecord } = await supabase
      .from('users')
      .select('fcm_token')
      .or(`id.eq.${cleanId},auth_id.eq.${cleanId}`)
      .maybeSingle();

    if (userRecord?.fcm_token) {
      cacheRecipientToken(cleanId, userRecord.fcm_token);
      return userRecord.fcm_token;
    }

    // Secondary fallback: lookup by IGN/name if recipientId was an IGN
    const { data: userByIgn } = await supabase
      .from('users')
      .select('fcm_token')
      .or(`ign.ilike.${cleanId},full_name.ilike.${cleanId}`)
      .limit(1)
      .maybeSingle();

    if (userByIgn?.fcm_token) {
      cacheRecipientToken(cleanId, userByIgn.fcm_token);
      return userByIgn.fcm_token;
    }
  } catch (err) {
    console.warn('[PushService] resolveFcmToken DB error:', err);
  }
  return null;
}

/**
 * Trigger full-screen WhatsApp-grade incoming call push notification
 * when recipient device is offline or screen locked
 */
export async function sendIncomingCallPush({ recipientId, recipientToken = null, callId, callerName, callerAvatar, isVideo = false }) {
  if (!recipientId || !callId) return false;

  try {
    const token = await resolveFcmToken(recipientId, recipientToken);
    if (!token) {
      console.warn('[PushService] Recipient has no fcm_token registered:', recipientId);
      return false;
    }

    console.log('[PushService] ⚡ Sending Call Push in parallel to token:', token.slice(0, 20) + '...');
    const resolvedCaller = String(callerName || 'Player');
    const callTypeStr = isVideo ? 'Video' : 'Audio';

    // 🚀 Fast-Path: On Native Android, dispatch directly via Native FCM v1 OAuth2 engine
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      try {
        console.log('[PushService] 🚀 Dispatching VoIP Push directly via Native FCM v1...');
        const nativeRes = await NativeCall.sendVoipPush({
          token,
          callId: String(callId),
          callerName: resolvedCaller,
          callerAvatar: String(callerAvatar || ''),
          isVideo: Boolean(isVideo),
          isCancel: false,
          recipientId: String(recipientId || '')
        });
        if (nativeRes?.success) {
          console.log('[PushService] ✅ Direct Native FCM v1 VoIP push successfully delivered to Google servers!');
          return true;
        }
      } catch (err) {
        console.warn('[PushService] Native sendVoipPush exception, falling back to endpoints:', err);
      }
    }

    return await dispatchPushToEndpoints({
      token,
      title: `${resolvedCaller} (${callTypeStr} Call)`,
      body: `Incoming ${callTypeStr} Call from ${resolvedCaller}...`,
      callId: String(callId),
      call_id: String(callId),
      callerName: resolvedCaller,
      caller_name: resolvedCaller,
      callerAvatar: String(callerAvatar || ''),
      caller_avatar: String(callerAvatar || ''),
      isVideo: Boolean(isVideo),
      is_video: Boolean(isVideo),
      type: 'incoming_call',
      data: {
        type: 'incoming_call',
        recipient_id: String(recipientId || ''),
        call_id: String(callId),
        caller_name: resolvedCaller,
        caller_avatar: String(callerAvatar || ''),
        is_video: String(Boolean(isVideo))
      }
    });
  } catch (e) {
    console.warn('[PushService] sendIncomingCallPush error:', e);
    return false;
  }
}

/**
 * Trigger cancel call push notification when caller cancels the call before callee answers
 */
export async function sendCancelCallPush({ recipientId, recipientToken = null, callId, callerName = '', callerAvatar = '', isVideo = false }) {
  if (!recipientId || !callId) return false;

  try {
    const token = await resolveFcmToken(recipientId, recipientToken);
    if (!token) return false;

    console.log('[PushService] ⚡ Sending Cancel Call Push for call:', callId, 'caller:', callerName);
    const resolvedCaller = String(callerName || 'Player');

    // 🚀 Fast-Path: On Native Android, dispatch directly via Native FCM v1 OAuth2 engine
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      try {
        console.log('[PushService] 🚀 Dispatching Cancel Push directly via Native FCM v1...');
        const nativeRes = await NativeCall.sendVoipPush({
          token,
          callId: String(callId),
          callerName: resolvedCaller,
          callerAvatar: String(callerAvatar || ''),
          isVideo: Boolean(isVideo),
          isCancel: true,
          recipientId: String(recipientId || '')
        });
        if (nativeRes?.success) {
          return true;
        }
      } catch (err) {
        console.warn('[PushService] Native sendCancelCallPush exception, falling back to endpoints:', err);
      }
    }

    return await dispatchPushToEndpoints({
      token,
      title: 'Call Ended',
      body: `${resolvedCaller} cancelled the call`,
      callId: String(callId),
      call_id: String(callId),
      callerName: resolvedCaller,
      caller_name: resolvedCaller,
      callerAvatar: String(callerAvatar || ''),
      caller_avatar: String(callerAvatar || ''),
      isVideo: Boolean(isVideo),
      is_video: Boolean(isVideo),
      isCancel: true,
      type: 'cancel_call',
      data: {
        type: 'cancel_call',
        recipient_id: String(recipientId || ''),
        call_id: String(callId),
        caller_name: resolvedCaller,
        caller_avatar: String(callerAvatar || ''),
        is_video: String(Boolean(isVideo))
      }
    });
  } catch (e) {
    console.warn('[PushService] sendCancelCallPush error:', e);
    return false;
  }
}

/**
 * Trigger WhatsApp-grade chat message push notification
 * with sender name and message body when recipient is offline or app closed
 */
export async function sendChatMessagePush({ recipientId, recipientToken = null, senderName, senderAvatar, messageText, chatId, messageId, senderId = '', groupName = '', isGroup = false, groupAvatar = '', isParty = false }) {
  if (!recipientId || !messageText) return false;

  try {
    const token = await resolveFcmToken(recipientId, recipientToken);
    if (!token) return false;

    const cleanBody = String(messageText).substring(0, 120);
    const cleanSender = String(senderName || 'Player');
    const cleanChatId = String(chatId || '');
    const cleanMsgId = String(messageId || '');
    const cleanAvatar = (senderAvatar && !String(senderAvatar).startsWith('data:')) ? String(senderAvatar) : '';
    const cleanSenderId = String(senderId || '');
    const cleanGroupAvatar = (groupAvatar && !String(groupAvatar).startsWith('data:')) ? String(groupAvatar) : '';

    // 🛡️ Deduplication Gate: If this identical push was already sent to this device token within 10s, DROP IT!
    const dedupeKey = cleanMsgId ? cleanMsgId : `${cleanChatId}_${cleanBody}`;
    if (isDuplicatePush(token, dedupeKey)) {
      console.log('[PushService] 🛡️ Suppressed duplicate chat push to same device token:', dedupeKey);
      return true;
    }

    console.log('[PushService] ⚡ Sending Chat Push to recipient:', recipientId);

    // 🚀 Fast-Path: On Native Android, dispatch directly via Native FCM v1 OAuth2 engine
    // Sends PURE DATA-ONLY message so Google Play Services delivers it directly to IncomingCallService.onMessageReceived()!
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      try {
        console.log('[PushService] 🚀 Dispatching Chat Push directly via Native FCM v1...');
        const nativeRes = await NativeCall.sendChatPush({
          token,
          recipientId: String(recipientId || ''),
          chatId: cleanChatId,
          messageId: cleanMsgId,
          senderName: cleanSender,
          senderAvatar: cleanAvatar,
          senderId: cleanSenderId,
          groupName: String(groupName || ''),
          isGroup: Boolean(isGroup || groupName),
          isParty: Boolean(isParty),
          groupAvatar: cleanGroupAvatar,
          body: cleanBody
        });
        if (nativeRes?.success) {
          console.log('[PushService] ✅ Direct Native FCM v1 chat push successfully delivered to Google servers!');
          return true;
        }
      } catch (err) {
        console.warn('[PushService] Native sendChatPush exception:', err);
      }
      return true; // Strict guard: On native Android, never double-dispatch to HTTP endpoints
    }

    return await dispatchPushToEndpoints({
      token,
      title: (isGroup && groupName) ? String(groupName) : String(senderName || 'New Message'),
      body: (isGroup && groupName) ? `${cleanSender}: ${cleanBody}` : cleanBody,
      chat_id: String(chatId || ''),
      message_id: String(messageId || ''),
      data: {
        type: 'chat_message',
        recipient_id: String(recipientId || ''),
        is_group: (isGroup || groupName) ? 'true' : 'false',
        is_party: isParty ? 'true' : 'false',
        group_name: String(groupName || ''),
        group_avatar: cleanGroupAvatar,
        group_dp: cleanGroupAvatar,
        chat_id: String(chatId || ''),
        message_id: String(messageId || ''),
        sender_name: String(senderName || ''),
        sender_avatar: cleanAvatar,
        sender_id: String(senderId || ''),
        body: cleanBody,
        message: cleanBody
      }
    });
  } catch (e) {
    console.warn('[PushService] sendChatMessagePush error:', e);
    return false;
  }
}

/**
 * WhatsApp-standard Force Logout Push
 * Informs old mobile device that account was logged in on a new phone
 */
export async function sendForceLogoutPush({ recipientToken, userId }) {
  if (!recipientToken) return false;
  try {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      try {
        const nativeRes = await NativeCall.sendForceLogoutPush({
          token: recipientToken,
          userId: String(userId || '')
        });
        if (nativeRes?.success) return true;
      } catch (err) {}
    }

    return await dispatchPushToEndpoints({
      token: recipientToken,
      type: 'force_logout',
      data: {
        type: 'force_logout',
        user_id: String(userId || ''),
        reason: 'new_device_login'
      }
    });
  } catch (e) {
    console.warn('sendForceLogoutPush error:', e);
    return false;
  }
}

/**
 * High-priority App & Tournament Notification Push
 * Triggers native system notification for room credentials, tournament updates, wallet credits, etc.
 */
export async function sendAppPushNotification({ recipientId, recipientToken = null, title, message, type = 'notification', actionUrl = '' }) {
  if (!recipientId && !recipientToken) return false;
  try {
    const token = await resolveFcmToken(recipientId, recipientToken);
    if (!token) {
      console.warn('[PushService] No FCM token found for recipient:', recipientId);
      return false;
    }

    const cleanTitle = String(title || 'BattleHub Notification');
    const cleanMessage = String(message || '');
    const cleanRecipient = String(recipientId || '');
    const cleanActionUrl = String(actionUrl || '');
    const cleanType = String(type || 'notification');

    // 🛡️ Deduplication Gate: Avoid sending identical notification within 10s
    const dedupeKey = `app_${cleanRecipient}_${cleanTitle}_${cleanMessage.slice(0, 30)}`;
    if (isDuplicatePush(token, dedupeKey)) {
      console.log('[PushService] 🛡️ Suppressed duplicate app notification push:', dedupeKey);
      return true;
    }

    console.log('[PushService] ⚡ Sending App Push Notification to recipient:', recipientId, cleanTitle);

    // 🚀 Fast-Path: On Native Android, dispatch directly via Native FCM v1 OAuth2 engine
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      try {
        const nativeRes = await NativeCall.sendNotificationPush({
          token,
          title: cleanTitle,
          message: cleanMessage,
          actionUrl: cleanActionUrl,
          recipientId: cleanRecipient
        });
        if (nativeRes?.success) {
          console.log('[PushService] ✅ Direct Native FCM v1 app notification delivered!');
          return true;
        }
      } catch (err) {
        console.warn('[PushService] Native sendNotificationPush exception, falling back to endpoints:', err);
      }
    }

    return await dispatchPushToEndpoints({
      token,
      title: cleanTitle,
      body: cleanMessage,
      type: cleanType,
      action_url: cleanActionUrl,
      recipient_id: cleanRecipient,
      data: {
        type: cleanType,
        title: cleanTitle,
        body: cleanMessage,
        message: cleanMessage,
        action_url: cleanActionUrl,
        recipient_id: cleanRecipient
      }
    });
  } catch (e) {
    console.warn('[PushService] sendAppPushNotification error:', e);
    return false;
  }
}

/**
 * 👥 High-priority Friend Request Push Notification
 */
export async function sendFriendRequestPush({ recipientId, recipientToken = null, senderName, senderAvatar = '', senderId = '' }) {
  if (!recipientId && !recipientToken) return false;
  try {
    const cleanSender = String(senderName || 'A player');
    return await sendAppPushNotification({
      recipientId,
      recipientToken,
      title: '👥 New Friend Request',
      message: `${cleanSender} sent you a friend request. Tap to view!`,
      type: 'friend_request',
      actionUrl: '/Profile?openDrawer=friends'
    });
  } catch (e) {
    console.warn('[PushService] sendFriendRequestPush error:', e);
    return false;
  }
}

/**
 * 🎉 Friend Request Accepted Push Notification
 */
export async function sendFriendAcceptedPush({ recipientId, recipientToken = null, senderName, senderAvatar = '', senderId = '' }) {
  if (!recipientId && !recipientToken) return false;
  try {
    const cleanSender = String(senderName || 'A friend');
    return await sendAppPushNotification({
      recipientId,
      recipientToken,
      title: '🎉 Friend Request Accepted',
      message: `${cleanSender} accepted your friend request! You can now chat and team up.`,
      type: 'friend_accepted',
      actionUrl: '/Profile?openDrawer=friends'
    });
  } catch (e) {
    console.warn('[PushService] sendFriendAcceptedPush error:', e);
    return false;
  }
}
