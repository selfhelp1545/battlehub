import { clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import { isUserOnline as checkPresenceIsOnline } from "./presenceManager"

export function cn(...inputs) {
  return twMerge(clsx(inputs))
} 

export const isIframe = typeof window !== 'undefined' ? window.self !== window.top : false;

/**
 * Accurately determines if a user is currently online in real-time.
 * Checks live WebSocket presence (0ms latency), explicit In Match status,
 * and rapid offline transitions on minimize/tab-switch.
 */
export function isUserOnline(user) {
  return checkPresenceIsOnline(user);
}

/**
 * WhatsApp-grade display name resolver.
 * Eliminates generic 'Player' / 'User' placeholder leaks across the entire app.
 */
export function getUserDisplayName(user) {
  if (!user) return 'User';

  const isPlaceholder = (val) => {
    if (!val || typeof val !== 'string') return true;
    const clean = val.trim().toLowerCase();
    return !clean || clean === 'player' || clean === 'user' || clean === 'unknown' || clean === 'unknown player' || clean.startsWith('player #') || clean.startsWith('player#') || clean.startsWith('user #') || clean.startsWith('user#');
  };

  // 1. Valid custom in-game name (IGN)
  if (!isPlaceholder(user.ign)) {
    return user.ign.trim();
  }

  // 2. Valid full name
  if (!isPlaceholder(user.full_name)) {
    return user.full_name.trim();
  }

  // 3. Valid username
  if (!isPlaceholder(user.username)) {
    return user.username.trim();
  }

  // 4. Friend relationship fallback if passed
  if (!isPlaceholder(user.friend_ign)) return user.friend_ign.trim();
  if (!isPlaceholder(user.friend_name)) return user.friend_name.trim();
  if (!isPlaceholder(user.user_ign)) return user.user_ign.trim();
  if (!isPlaceholder(user.user_name)) return user.user_name.trim();

  // 5. Intelligent email handle extraction (e.g. support@workden.online -> Support, newi79144@gmail.com -> Newi79144)
  if (user.email && typeof user.email === 'string' && user.email.includes('@') && user.email !== 'null') {
    const handle = user.email.split('@')[0].trim();
    if (handle) {
      return handle.charAt(0).toUpperCase() + handle.slice(1);
    }
  }

  // 6. Unique UID identifier (e.g. Player #BH732886)
  const uid = user.unique_id || user.ff_uid || user.game_uid;
  if (uid && String(uid).trim()) {
    const cleanUid = String(uid).trim();
    return `Player #${cleanUid.toUpperCase().startsWith('BH') ? cleanUid.toUpperCase() : cleanUid}`;
  }

  return user.ign || user.full_name || 'Player';
}

/**
 * BattleHub standard UID resolver & formatter.
 * Guarantees every user displays a clean, consistent BattleHub UID with 9 numeric digits:
 * e.g. 'BH104829143', 'BH840237794', 'BH123456789'.
 * Pure numeric 9 digits after 'BH' — gaming-native format matching BGMI/Free Fire standards.
 *
 * @param {object|string} user - User object or raw ID string
 * @returns {string} Formatted BattleHub UID (e.g. 'BH123456789')
 */
export function getDisplayUid(user) {
  if (!user) return '-';

  let raw = '';
  if (typeof user === 'string' || typeof user === 'number') {
    raw = String(user).trim();
  } else if (typeof user === 'object') {
    raw = String(user.unique_id || user.user_unique_id || user.id || user.auth_id || user.uid || user.user_id || user.friend_id || '').trim();
  }

  if (!raw || raw === 'null' || raw === 'undefined' || raw === '-') return '-';

  // 1. If already has exact 9 numeric digits after BH (e.g. BH123456789)
  const exact9Match = raw.match(/^BH(\d{9})$/i);
  if (exact9Match) {
    return `BH${exact9Match[1]}`;
  }

  // 2. If already pure 9 numeric digits without BH (e.g. '123456789')
  if (/^\d{9}$/.test(raw)) {
    return `BH${raw}`;
  }

  // 3. Deterministic 9-digit FNV-1a hash generator
  // Maps any database UUID, ObjectId, hex, or email to a permanent, unchangeable 9-digit number
  let h1 = 0x811c9dc5;
  let h2 = 0x41c64e6d;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x5bd1e995);
  }
  const combined = Math.abs((h1 ^ h2) >>> 0);
  const num = 100000000 + (combined % 900000000);
  return `BH${num}`;
}

export const formatUserUid = getDisplayUid;

/**
 * Safely resolves a user's uploaded avatar URL.
 * Checks all common avatar fields across auth and DB schemas.
 * Returns null if no valid image URL exists.
 */
export function getUserAvatarUrl(user) {
  if (!user) return null;
  const url = user.avatar_url || user.photo_url || user.avatar || user.profile_picture || user.dp || user.photoURL || user.user_metadata?.avatar_url || user.user_metadata?.picture;
  if (typeof url === 'string' && url.trim().length > 0) {
    const clean = url.trim();
    if (clean.includes('disnbfcxycwanprgcjer')) return null;
    if (clean !== 'null' && clean !== 'undefined' && clean !== '""' && (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('data:') || clean.startsWith('/'))) {
      return clean;
    }
  }
  return null;
}

/**
 * Resolves all known ID aliases for a user (Firebase UID, MongoDB ObjectId, Supabase UUID, linked_ids).
 * Ensures social graph, chats, wallets, and tournament queries find all user data regardless of which ID is primary.
 */
export function getAllUserIds(...args) {
  const ids = new Set();
  
  const collect = (val) => {
    if (!val) return;
    if (typeof val === 'string' || typeof val === 'number') {
      const s = String(val).trim();
      if (s && s !== 'null' && s !== 'undefined') ids.add(s);
    } else if (typeof val === 'object') {
      if (val.id) collect(val.id);
      if (val.auth_id) collect(val.auth_id);
      if (val.uid) collect(val.uid);
      if (val.user_id) collect(val.user_id);
      if (val.unique_id) collect(val.unique_id);
      if (val.ff_uid) collect(val.ff_uid);
      if (val.game_uid) collect(val.game_uid);
      if (Array.isArray(val.linked_ids)) val.linked_ids.forEach(collect);
      if (Array.isArray(val.aliases)) val.aliases.forEach(collect);
    }
  };

  args.forEach(arg => collect(arg));

  // Platform Twin-Account Resolvers (Dual Mongo/Firebase/Supabase ID clusters)
  const isShopEcdiv = ids.has('68ee96b7cabd2c2d7af587d1') || 
                      ids.has('UU2CSKxa59ScOl9A2aSm5GsDMEX2') || 
                      args.some(a => typeof a === 'object' && a?.email?.toLowerCase() === 'shopecdiv@gmail.com');
  if (isShopEcdiv) {
    ids.add('68ee96b7cabd2c2d7af587d1');
    ids.add('UU2CSKxa59ScOl9A2aSm5GsDMEX2');
    ids.add('bdb3044b-692f-4563-9007-cfb134194875');
  }

  const isHelpBattleHub = ids.has('693adf326b6b8ff4e69eacdb') || 
                          ids.has('aqZAa68KpHNaytSytnFMEy5UG3E2') || 
                          args.some(a => typeof a === 'object' && a?.email?.toLowerCase() === 'helpbattlehub@gmail.com');
  if (isHelpBattleHub) {
    ids.add('693adf326b6b8ff4e69eacdb');
    ids.add('aqZAa68KpHNaytSytnFMEy5UG3E2');
    ids.add('73c1fa86-3a72-466a-97bb-20d2a8427498');
    ids.add('9f0552a5-3d22-45ec-85f8-677c628e22f0');
  }

  return Array.from(ids).filter(Boolean);
}

export const CANONICAL_USER_ID_MAP = {
  'aqZAa68KpHNaytSytnFMEy5UG3E2': '693adf326b6b8ff4e69eacdb',
  '9f0552a5-3d22-45ec-85f8-677c628e22f0': '693adf326b6b8ff4e69eacdb',
  'UU2CSKxa59ScOl9A2aSm5GsDMEX2': '68ee96b7cabd2c2d7af587d1',
  'bdb3044b-692f-4563-9007-cfb134194875': '68ee96b7cabd2c2d7af587d1',
  'SDOX40WIdhgEB7r41PLYdJC5MfR2': '69b976b2a0ae7ccfa8a3d38a'
};

export function getCanonicalUserId(userIdOrObj) {
  if (!userIdOrObj) return null;
  const rawId = typeof userIdOrObj === 'object' 
    ? (userIdOrObj.id || userIdOrObj.user_id || userIdOrObj.uid || userIdOrObj.friendId)
    : String(userIdOrObj);
  if (!rawId) return null;
  return CANONICAL_USER_ID_MAP[rawId] || rawId;
}

/**
 * Produces a deterministic canonical key for a direct chat between two users.
 * Guarantees both sides talk to the exact same database room.
 */
export function getCanonicalDirectChatKey(userIdA, userIdB) {
  if (!userIdA || !userIdB) return null;
  const canA = getCanonicalUserId(userIdA);
  const canB = getCanonicalUserId(userIdB);
  if (String(canA) === String(canB)) return `direct_${canA}_${canA}`;
  const sorted = [String(canA), String(canB)].sort();
  return `direct_${sorted[0]}_${sorted[1]}`;
}

/**
 * Accurately determines if an incoming message belongs to the currently active conversation.
 * Prevents duplicate sounds, echoes, and intrusive toast popups when the user is already looking at the chat.
 */
export function isSameChatConversation(activeChatId, incomingGroupId, activeParticipants = null, messageSenderId = null) {
  if (!activeChatId || !incomingGroupId) return false;
  if (activeChatId === incomingGroupId) return true;

  const cleanA = String(activeChatId).replace(/^group_/, '');
  const cleanB = String(incomingGroupId).replace(/^group_/, '');
  if (cleanA === cleanB) return true;

  if (cleanA.startsWith('direct_') && cleanB.startsWith('direct_')) {
    const rawPartsA = cleanA.replace(/^direct_/, '').split('_');
    const rawPartsB = cleanB.replace(/^direct_/, '').split('_');
    const canPartsA = rawPartsA.map(getCanonicalUserId).sort().join('_');
    const canPartsB = rawPartsB.map(getCanonicalUserId).sort().join('_');
    if (canPartsA === canPartsB) return true;

    // Direct multi-alias cluster verification
    if (rawPartsA.length >= 2 && rawPartsB.length >= 2) {
      const setA1 = new Set(getAllUserIds(rawPartsA[0]));
      const setA2 = new Set(getAllUserIds(rawPartsA[1]));
      const b0 = rawPartsB[0];
      const b1 = rawPartsB[1];
      if ((setA1.has(b0) && setA2.has(b1)) || (setA1.has(b1) && setA2.has(b0))) {
        return true;
      }
    }
  }

  if (activeParticipants && messageSenderId) {
    const canSender = getCanonicalUserId(messageSenderId);
    if (activeParticipants.has(messageSenderId) || (canSender && activeParticipants.has(canSender))) {
      return true;
    }
  }

  return false;
}

