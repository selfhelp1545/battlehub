import { supabase } from '@/lib/supabaseClient';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

// In-memory set of user IDs (both user.id and user.auth_id) currently active in the app
const globalPresenceUserIds = new Set();
// Map of user IDs to last seen ISO timestamp
const globalLastSeenMap = new Map();
// Set of registered listener callbacks for reactive UI re-renders
const listeners = new Set();

let presenceChannel = null;
let currentTrackingUser = null;
let isCurrentlyOnline = false;
let heartbeatInterval = null;
let appStatePluginListener = null;
let isLifecycleBound = false;

/**
 * Notify all registered React hooks and window event listeners
 */
function notifyListeners() {
  const currentSet = new Set(globalPresenceUserIds);
  listeners.forEach(cb => {
    try {
      cb(currentSet);
    } catch (e) {
      console.warn('[presenceManager] Callback error:', e);
    }
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bh_presence_change', {
      detail: {
        onlineUserIds: currentSet,
        lastSeenMap: globalLastSeenMap
      }
    }));
  }
}

/**
 * Register a listener callback to receive presence updates
 */
export function subscribeToPresence(cb) {
  if (typeof cb !== 'function') return () => {};
  listeners.add(cb);
  // Send initial snapshot immediately
  cb(new Set(globalPresenceUserIds));
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Get current snapshot of all online user IDs
 */
export function getPresenceUserIds() {
  return new Set(globalPresenceUserIds);
}

/**
 * Get total number of unique users currently active online
 */
export function getOnlineCount() {
  return globalPresenceUserIds.size;
}

/**
 * Get last seen ISO string for a user
 */
export function getLastSeen(userOrId) {
  if (!userOrId) return null;
  const uid = typeof userOrId === 'object' ? String(userOrId.id || userOrId.auth_id || '') : String(userOrId);
  return globalLastSeenMap.get(uid) || (typeof userOrId === 'object' ? userOrId.last_active : null);
}

/**
 * Real-time Online check for any user or user ID.
 * Returns true if the user is actively connected via WebSocket presence,
 * or explicitly In Match, or matches the active heartbeat window.
 */
export function isUserOnline(userOrId) {
  if (!userOrId) return false;

  // 1. Direct ID passed (string or number)
  if (typeof userOrId === 'string' || typeof userOrId === 'number') {
    const sId = String(userOrId);
    return globalPresenceUserIds.has(sId);
  }

  // 2. User object passed
  const u = userOrId;
  const uid = u.id ? String(u.id) : null;
  const authId = u.auth_id ? String(u.auth_id) : null;

  // A. Check sub-second WebSocket presence (Highest Priority - 0ms instant)
  if ((uid && globalPresenceUserIds.has(uid)) || (authId && globalPresenceUserIds.has(authId))) {
    return true;
  }

  // B. Explicit 'In Match' status
  if (u.activity_status === 'In Match') return true;

  // C. Explicit 'Offline' status -> definitely false
  if (u.activity_status === 'Offline') return false;

  // D. Fallback check: only if DB explicitly marks 'Online' AND last_active is within 45s
  if (u.activity_status === 'Online' || u.is_online === true) {
    if (!u.last_active) return true;
    const diff = Date.now() - new Date(u.last_active).getTime();
    return !isNaN(diff) && diff < 45 * 1000;
  }

  return false;
}

/**
 * Update Supabase database with activity status & timestamp
 * Uses standard PostgREST and keepalive fetch for guaranteed background dispatch
 */
function sendUserStatusUpdate(uid, authId, status, timestamp) {
  const supaUrl = import.meta.env?.VITE_SUPABASE_URL || 'https://ldyipboiekatotlhmyxh.supabase.co';
  const supaKey = import.meta.env?.VITE_SUPABASE_ANON_KEY || 'sb_publishable_grMOqvhxYEaHzoW4GGt7PQ_0PPSB2Ao';

  const lookupConditions = [];
  if (uid) lookupConditions.push(`id.eq.${uid}`);
  if (authId && authId !== uid) lookupConditions.push(`auth_id.eq.${authId}`);
  if (lookupConditions.length === 0) return;

  const updateBody = {
    activity_status: status,
    last_active: timestamp
  };

  // 1. Supabase JS Client Update
  try {
    supabase.from('users')
      .update(updateBody)
      .or(lookupConditions.join(','))
      .then(() => {})
      .catch(() => {});
  } catch (e) {}

  // 2. Browser keepalive fetch guarantee (survives tab close / minimize unload)
  try {
    if (typeof fetch !== 'undefined') {
      fetch(`${supaUrl}/rest/v1/users?or=(${lookupConditions.join(',')})`, {
        method: 'PATCH',
        headers: {
          'apikey': supaKey,
          'Authorization': `Bearer ${supaKey}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify(updateBody),
        keepalive: true
      }).catch(() => {});
    }
  } catch (e) {}
}

/**
 * Mark current user as ONLINE (when app is active, focused, or restored)
 */
export async function markUserOnline() {
  if (!currentTrackingUser) return;
  isCurrentlyOnline = true;

  const uid = currentTrackingUser.id ? String(currentTrackingUser.id) : null;
  const authId = currentTrackingUser.auth_id ? String(currentTrackingUser.auth_id) : null;
  const now = new Date().toISOString();

  // Optimistically mark locally
  if (uid) globalPresenceUserIds.add(uid);
  if (authId) globalPresenceUserIds.add(authId);
  notifyListeners();

  // Track in Supabase WebSocket Presence
  if (presenceChannel) {
    try {
      await presenceChannel.track({
        userId: uid,
        authId: authId || uid,
        ign: currentTrackingUser.ign || currentTrackingUser.full_name || 'Player',
        online_at: now
      });
    } catch (e) {
      console.warn('[presenceManager] track error:', e);
    }
  }

  // Persist to Supabase Database
  sendUserStatusUpdate(uid, authId, 'Online', now);
}

/**
 * Mark current user as OFFLINE (when app is minimized, tab hidden, or exited)
 */
export async function markUserOffline() {
  if (!currentTrackingUser) return;
  isCurrentlyOnline = false;

  const uid = currentTrackingUser.id ? String(currentTrackingUser.id) : null;
  const authId = currentTrackingUser.auth_id ? String(currentTrackingUser.auth_id) : null;
  const now = new Date().toISOString();

  // Optimistically remove locally
  if (uid) {
    globalPresenceUserIds.delete(uid);
    globalLastSeenMap.set(uid, now);
  }
  if (authId) {
    globalPresenceUserIds.delete(authId);
    globalLastSeenMap.set(authId, now);
  }
  notifyListeners();

  // Untrack from Supabase WebSocket Presence
  if (presenceChannel) {
    try {
      await presenceChannel.untrack();
    } catch (e) {
      console.warn('[presenceManager] untrack error:', e);
    }
  }

  // Persist to Supabase Database
  sendUserStatusUpdate(uid, authId, 'Offline', now);
}

/**
 * Initialize Presence Tracker for the logged-in user
 */
export function initPresenceTracker(user) {
  if (!user?.id) return;
  currentTrackingUser = user;

  const myKey = String(user.id);

  // If channel already active for this user, just ensure online
  if (presenceChannel) {
    markUserOnline();
    return;
  }

  // Create or join global presence channel
  presenceChannel = supabase.channel('global_battlehub_presence', {
    config: {
      presence: {
        key: myKey
      }
    }
  });

  // 1. Sync full presence state from server
  presenceChannel.on('presence', { event: 'sync' }, () => {
    try {
      const state = presenceChannel.presenceState();
      globalPresenceUserIds.clear();

      Object.values(state).forEach(presences => {
        if (Array.isArray(presences)) {
          presences.forEach(p => {
            if (p?.userId) globalPresenceUserIds.add(String(p.userId));
            if (p?.authId) globalPresenceUserIds.add(String(p.authId));
          });
        }
      });

      // Always ensure self is counted if we are online
      if (isCurrentlyOnline) {
        if (user.id) globalPresenceUserIds.add(String(user.id));
        if (user.auth_id) globalPresenceUserIds.add(String(user.auth_id));
      }

      notifyListeners();
    } catch (e) {
      console.warn('[presenceManager] presence sync error:', e);
    }
  });

  // 2. Handle when another user joins
  presenceChannel.on('presence', { event: 'join' }, ({ key, newPresences }) => {
    try {
      if (Array.isArray(newPresences)) {
        newPresences.forEach(p => {
          if (p?.userId) globalPresenceUserIds.add(String(p.userId));
          if (p?.authId) globalPresenceUserIds.add(String(p.authId));
        });
      } else if (key) {
        globalPresenceUserIds.add(String(key));
      }
      notifyListeners();
    } catch (e) {}
  });

  // 3. Handle when another user leaves (minimized, closed, or disconnected)
  presenceChannel.on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
    try {
      const now = new Date().toISOString();
      if (Array.isArray(leftPresences)) {
        leftPresences.forEach(p => {
          if (p?.userId) {
            globalPresenceUserIds.delete(String(p.userId));
            globalLastSeenMap.set(String(p.userId), now);
          }
          if (p?.authId) {
            globalPresenceUserIds.delete(String(p.authId));
            globalLastSeenMap.set(String(p.authId), now);
          }
        });
      } else if (key) {
        globalPresenceUserIds.delete(String(key));
        globalLastSeenMap.set(String(key), now);
      }
      notifyListeners();
    } catch (e) {}
  });

  // 4. Listen to Postgres table changes on users for database updates
  presenceChannel.on('postgres_changes', {
    event: 'UPDATE',
    schema: 'public',
    table: 'users'
  }, (payload) => {
    try {
      if (payload?.new) {
        const u = payload.new;
        const uid = String(u.id);
        const authId = u.auth_id ? String(u.auth_id) : null;
        const now = u.last_active || new Date().toISOString();

        if (u.activity_status === 'Offline') {
          globalPresenceUserIds.delete(uid);
          if (authId) globalPresenceUserIds.delete(authId);
          globalLastSeenMap.set(uid, now);
          if (authId) globalLastSeenMap.set(authId, now);
        } else if (u.activity_status === 'Online') {
          globalPresenceUserIds.add(uid);
          if (authId) globalPresenceUserIds.add(authId);
        }
        notifyListeners();
      }
    } catch (e) {}
  });

  // Subscribe channel
  presenceChannel.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      // Only track if document is currently visible
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        await markUserOnline();
      }
    }
  });

  // 30-second heartbeat to refresh status while the user keeps the app active
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      markUserOnline();
    }
  }, 30000);

  // Bind browser & Capacitor minimize/restore lifecycle listeners
  bindLifecycleListeners();
}

/**
 * Bind page visibility, blur/focus, unload, and Capacitor native events
 */
function bindLifecycleListeners() {
  if (isLifecycleBound || typeof window === 'undefined') return;
  isLifecycleBound = true;

  // 1. Web visibility change: triggers IMMEDIATELY when minimizing window, switching tabs, or locking screen
  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      markUserOnline();
    } else if (document.visibilityState === 'hidden') {
      markUserOffline();
    }
  };

  // 2. Page navigation, tab close, or window unload
  const handleUnload = () => {
    markUserOffline();
  };

  // 3. Window focus
  const handleFocus = () => {
    if (document.visibilityState === 'visible') {
      markUserOnline();
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', handleUnload);
  window.addEventListener('beforeunload', handleUnload);
  window.addEventListener('focus', handleFocus);

  // 4. Capacitor Android / iOS native backgrounding listener
  try {
    const isNative = Capacitor?.isNativePlatform?.() || (typeof window !== 'undefined' && window?.Capacitor?.isNativePlatform?.());
    if (isNative) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          markUserOnline();
        } else {
          markUserOffline();
        }
      }).then(l => {
        appStatePluginListener = l;
      }).catch(() => {});
    }
  } catch (e) {}
}

/**
 * Clean up presence tracker upon logout
 */
export function cleanupPresenceTracker() {
  markUserOffline();
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
  if (presenceChannel) {
    try {
      presenceChannel.untrack().catch(() => {});
      supabase.removeChannel(presenceChannel);
    } catch (e) {}
    presenceChannel = null;
  }
  currentTrackingUser = null;
  isCurrentlyOnline = false;
}
