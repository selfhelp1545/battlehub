import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { applyCors, requireSupabaseUser } from './_authGuard.js';

let adminInitialized = false;

async function getAdminMessaging() {
  const { initializeApp, cert, getApps } = await import('firebase-admin/app');
  const { getMessaging } = await import('firebase-admin/messaging');

  if (!getApps().length) {
    let serviceAccount = null;

    // 1. Try Vercel environment variable (Production deployment)
    const envServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (envServiceAccount) {
      try {
        serviceAccount = typeof envServiceAccount === 'string' ? JSON.parse(envServiceAccount) : envServiceAccount;
      } catch (e) {
        console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT env:', e.message);
      }
    }

    // 2. Try local serviceAccountKey.json file (Local development / fallback)
    if (!serviceAccount) {
      const keyPath = resolve(process.cwd(), 'serviceAccountKey.json');
      if (existsSync(keyPath)) {
        try {
          serviceAccount = JSON.parse(readFileSync(keyPath, 'utf8'));
        } catch (e) {
          console.error('Failed to read serviceAccountKey.json:', e.message);
        }
      }
    }

    if (serviceAccount) {
      initializeApp({ credential: cert(serviceAccount) });
      adminInitialized = true;
    }
  } else {
    adminInitialized = true;
  }
  return adminInitialized ? getMessaging() : null;
}

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await requireSupabaseUser(req, res);
  if (!caller) return;

  const { token, title, body, data, callId, callerName, callerAvatar, isVideo } = req.body || {};

  if (!token) {
    return res.status(400).json({ error: 'Missing token' });
  }

  try {
    const messaging = await getAdminMessaging();
    if (!messaging) {
      return res.status(200).json({ success: true, message: 'FCM mocked (no serviceAccount found)' });
    }

    let payload;
    const isCancelRequest = Boolean(
      req.body.isCancel || 
      req.body.type === 'cancel_call' || 
      (data && (data.isCancel || data.type === 'cancel_call'))
    );
    const resolvedCallId = callId || req.body.call_id || (data && (data.callId || data.call_id));
    const resolvedCallerName = callerName || req.body.caller_name || (data && (data.callerName || data.caller_name)) || 'Player';
    const resolvedCallerAvatar = callerAvatar || req.body.caller_avatar || (data && (data.callerAvatar || data.caller_avatar)) || '';
    const resolvedIsVideo = Boolean(isVideo ?? req.body.is_video ?? (data && (data.isVideo ?? data.is_video)));

    const isForceLogout = Boolean(
      req.body.type === 'force_logout' ||
      (data && data.type === 'force_logout')
    );

    if (isForceLogout) {
      // WhatsApp Standard: Force logout push to old mobile device
      payload = {
        token,
        data: {
          type: 'force_logout',
          user_id: String(req.body.user_id || (data && data.user_id) || ''),
          reason: 'new_device_login',
          message: 'Your account was logged in on another mobile device'
        },
        android: {
          priority: 'high',
          ttl: 30000
        }
      };
    } else if (resolvedCallId && isCancelRequest) {
      // Cancel incoming call push - immediately dismisses heads-up notification and stops ringtone on callee device
      payload = {
        token,
        data: {
          type: 'cancel_call',
          call_id: String(resolvedCallId),
          caller_name: String(resolvedCallerName),
          caller_avatar: String(resolvedCallerAvatar),
          is_video: String(resolvedIsVideo)
        },
        android: {
          priority: 'high',
          ttl: 10000 // 10s TTL for cancel
        }
      };
    } else if (resolvedCallId) {
      // Incoming VoIP Call push notification (HIGH priority data-only message - wakes device from Doze & triggers IncomingCallService)
      payload = {
        token,
        data: {
          type: 'incoming_call',
          call_id: String(resolvedCallId),
          caller_name: String(resolvedCallerName),
          caller_avatar: String(resolvedCallerAvatar),
          is_video: String(resolvedIsVideo)
        },
        android: {
          priority: 'high',
          ttl: 30000
        }
      };
    } else if (
      req.body.type === 'notification' ||
      req.body.type === 'system_notification' ||
      (data && (data.type === 'notification' || data.type === 'system_notification'))
    ) {
      // Standard App & Tournament Notification (Room ID, Tournaments, Wallet, Admin announcements)
      const cleanData = {};
      if (data && typeof data === 'object') {
        for (const [k, v] of Object.entries(data)) {
          cleanData[k] = String(v ?? '');
        }
      }
      cleanData.type = 'notification';
      cleanData.title = String(title || cleanData.title || 'BattleHub Notification');
      cleanData.body = String(body || cleanData.body || cleanData.message || '');
      cleanData.message = cleanData.body;
      if (req.body.action_url || req.body.link) {
        cleanData.action_url = String(req.body.action_url || req.body.link);
      }
      if (req.body.recipient_id) {
        cleanData.recipient_id = String(req.body.recipient_id);
      }

      payload = {
        token,
        data: cleanData,
        android: {
          priority: 'high',
          notification: {
            title: cleanData.title,
            body: cleanData.body,
            icon: 'ic_stat_battlehub',
            color: '#FF5500',
            channelId: 'battlehub_app_notifications'
          }
        }
      };
    } else {
      // High-priority DATA-ONLY chat message: Allows IncomingCallService to perform
      // WhatsApp-grade message stacking, inbox summary, circular avatar & BH badge
      const cleanData = {};
      if (data && typeof data === 'object') {
        for (const [k, v] of Object.entries(data)) {
          cleanData[k] = String(v ?? '');
        }
      }
      if (!cleanData.sender_name && title) cleanData.sender_name = String(title);
      if (!cleanData.body && body) cleanData.body = String(body);
      if (!cleanData.type) cleanData.type = 'chat_message';
      if (!cleanData.chat_id && (req.body.chat_id || req.body.chatId)) {
        cleanData.chat_id = String(req.body.chat_id || req.body.chatId);
      }
      if (!cleanData.message_id && (req.body.message_id || req.body.messageId)) {
        cleanData.message_id = String(req.body.message_id || req.body.messageId);
      }
      if (req.body.isParty || req.body.is_party || cleanData.is_party === 'true') {
        cleanData.is_party = 'true';
      }

      payload = {
        token,
        data: cleanData,
        android: {
          priority: 'high'
        }
      };
    }

    const response = await messaging.send(payload);
    return res.status(200).json({ success: true, response });
  } catch (error) {
    console.error('Error sending push message:', error);
    return res.status(500).json({ error: 'Error sending push message', details: error.message });
  }
}
