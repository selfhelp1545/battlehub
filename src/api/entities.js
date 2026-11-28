import { auth } from './firebaseClient';
import { 
  db,
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  addDoc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy, 
  limit,
  increment
} from '@/lib/supabaseAdapter';
import { onAuthStateChanged } from 'firebase/auth';
import { cacheGet, cacheSet, cacheGetOrFetch, cacheInvalidate, cacheInvalidateCollection, cacheInvalidateAll } from '@/lib/cache';
import seedTournaments from '@/data/seedTournaments.json';

// Helper to recursively remove undefined fields so Firestore doesn't reject writes
function cleanUndefined(obj) {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) {
    return obj.map(item => typeof item === 'object' ? cleanUndefined(item) : item);
  }
  if (typeof obj === 'object') {
    const cleaned = {};
    for (const [key, val] of Object.entries(obj)) {
      if (val !== undefined) {
        cleaned[key] = typeof val === 'object' ? cleanUndefined(val) : val;
      }
    }
    return cleaned;
  }
  return obj;
}

const SUPABASE_TABLES = {
  'users': 'users',
  'tournaments': 'tournaments',
  'registrations': 'registrations',
  'diamonds': 'wallets',
  'wallets': 'wallets',
  // Matches & Stages
  'matches': 'tournament_matches',
  'match': 'tournament_matches',
  'tournament_matches': 'tournament_matches',
  'tournament_match': 'tournament_matches',
  'tournament_matchs': 'tournament_matches',
  // Chats & Messages
  'group_chat_messages': 'group_chat_messages',
  'chat_messages': 'chat_messages',
  'direct_chats': 'direct_chats',
  'direct_messages': 'direct_messages',
  'tournament_chats': 'tournament_chats',
  'global_chats': 'global_chats',
  'channels': 'channels',
  // Social
  'friendships': 'friendships',
  'followers': 'followers',
  'parties': 'parties',
  'party_invites': 'party_invites',
  'squads': 'squads',
  'squad_requests': 'squad_requests',
  'notifications': 'notifications',
  'active_users': 'active_users',
  'lfg_requests': 'lfg_requests',
  'team_invites': 'team_invites',
  'team_profiles': 'team_profiles',
  // Media & Videos
  'media_posts': 'media_posts',
  'media': 'media_posts',
  // Support & Problem Reports
  'announcements': 'announcements',
  'support_tickets': 'support_tickets',
  'support_contacts': 'support_contacts',
  'reports': 'reports',
  'app_problem_reports': 'reports',
  'app_problem_report': 'reports',
  'faqs': 'faqs',
  'faq': 'faqs',
  // Wallet, Redeem & Payments
  'redeem_requests': 'redeem_requests',
  'payment_requests': 'payment_requests',
  'payment_qrs': 'payment_qrs',
  'redeem_codes': 'redeem_codes',
  'referrals': 'referrals',
  // Tournaments & Leaderboards
  'tournament_leaderboards': 'tournament_leaderboards',
  'past_tournaments': 'past_tournaments',
  'ratings': 'ratings',
  'banners': 'banners',
  'video_banners': 'banners',
  'app_settings': 'app_settings',
  'task_submissions': 'task_submissions',
  'admin_tasks': 'admin_tasks',
  'ban_records': 'ban_records',
  'legal_contents': 'legal_contents',
  'about_us_contents': 'about_us_contents',
  'message_templates': 'message_templates'
};

export class FirestoreEntity {
  constructor(collectionName) {
    this.collectionName = collectionName;
  }

  // list(orderByField, limitCount)
  async list(orderField = null, limitCount = 50) {
    const table = SUPABASE_TABLES[this.collectionName] || this.collectionName;
    const cacheKey = `list_${this.collectionName}_${orderField}_${limitCount}`;
    const ttl = (this.collectionName === 'tournaments' || this.collectionName === 'banners' || this.collectionName === 'app_settings' || this.collectionName === 'faqs' || this.collectionName === 'announcements')
      ? 5 * 60 * 1000 // 5 min TTL for static public feeds
      : 60 * 1000;    // 1 min TTL for dynamic data

    return cacheGetOrFetch(cacheKey, async () => {
      try {
        const { supabase, supabaseAdmin } = await import('@/lib/supabaseClient');
        const dbClient = (table === 'tournaments' && supabaseAdmin) ? supabaseAdmin : supabase;
        let q = supabase.from(table).select('*');
        if (orderField) {
          const desc = orderField.startsWith('-');
          const field = desc ? orderField.substring(1) : orderField;
          q = q.order(field, { ascending: !desc, nullsFirst: false });
        }
        if (limitCount) q = q.limit(limitCount);
        const { data, error } = await q;
        if (!error && data && data.length > 0) {
          return data;
        }
      } catch (err) {
        console.error('Supabase list error:', err);
      }

      let finalRes = [];
      try {
        const colRef = collection(db, table);
        const queryConstraints = [];
        if (orderField) {
          let field = orderField;
          let desc = false;
          if (orderField.startsWith('-')) {
            field = orderField.substring(1);
            desc = true;
          }
          queryConstraints.push(orderBy(field, desc ? 'desc' : 'asc'));
        }
        if (limitCount) {
          queryConstraints.push(limit(limitCount));
        }
        const q = query(colRef, ...queryConstraints);
        const snap = await getDocs(q);
        finalRes = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      } catch (e) {
        console.warn(`[FirestoreEntity.list] Direct query failed:`, e);
      }

      if ((!finalRes || finalRes.length === 0) && this.collectionName === 'tournaments') {
        let seed = [...seedTournaments];
        if (orderField) {
          let field = orderField.startsWith('-') ? orderField.substring(1) : orderField;
          let desc = orderField.startsWith('-');
          seed.sort((a, b) => {
            let valA = a[field] ?? '';
            let valB = b[field] ?? '';
            if (desc) return String(valB).localeCompare(String(valA));
            return String(valA).localeCompare(String(valB));
          });
        }
        finalRes = seed.slice(0, limitCount || 50);
      }

      return finalRes || [];
    }, ttl);
  }

  // filter(conditions, orderByField, limitCount)
  async filter(conditions = {}, orderField = null, limitCount = 50) {
    const table = SUPABASE_TABLES[this.collectionName] || this.collectionName;
    const conditionKey = Object.entries(conditions).map(([k,v]) => `${k}:${v}`).join('|');
    const cacheKey = `filter_${this.collectionName}_${conditionKey}_${orderField}_${limitCount}`;
    const ttl = (this.collectionName === 'tournaments' || this.collectionName === 'banners' || this.collectionName === 'app_settings' || this.collectionName === 'faqs' || this.collectionName === 'announcements')
      ? 5 * 60 * 1000 // 5 min TTL
      : 60 * 1000;    // 1 min TTL

    return cacheGetOrFetch(cacheKey, async () => {

    try {
      const { supabase } = await import('@/lib/supabaseClient');
      let q = supabase.from(table).select('*');
      
      for (const [key, val] of Object.entries(conditions)) {
        if (val !== undefined && val !== null) {
          q = q.eq(key, val);
        }
      }

      if (orderField) {
        const desc = orderField.startsWith('-');
        const field = desc ? orderField.substring(1) : orderField;
        q = q.order(field, { ascending: !desc, nullsFirst: false });
      }
      if (limitCount) q = q.limit(limitCount);
      
      const { data, error } = await q;
      if (!error && data) {
        if (data.length > 0) cacheSet(cacheKey, data, ttl);
        return data;
      }
    } catch (err) {
      console.error('Supabase filter error:', err);
    }

    let finalRes = [];
    try {
      if (conditions.id !== undefined && conditions.id !== null) {
        const docId = conditions.id;
        const docData = await this.get(docId);
        if (!docData) return [];
        for (const [key, val] of Object.entries(conditions)) {
          if (key !== 'id' && val !== undefined && val !== null) {
            if (docData[key] !== val) return [];
          }
        }
        return [docData];
      }

      const colRef = collection(db, table);
      const queryConstraints = [];
      for (const [key, val] of Object.entries(conditions)) {
        if (val !== undefined && val !== null) {
          queryConstraints.push(where(key, "==", val));
        }
      }
      if (orderField) {
        let field = orderField;
        let desc = false;
        if (orderField.startsWith('-')) {
          field = orderField.substring(1);
          desc = true;
        }
        queryConstraints.push(orderBy(field, desc ? 'desc' : 'asc'));
      }
      if (limitCount) {
        queryConstraints.push(limit(limitCount));
      }
      const q = query(colRef, ...queryConstraints);
      const snap = await getDocs(q);
      finalRes = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    } catch (e) {
      console.warn(`[FirestoreEntity.filter] Direct query failed:`, e);
    }

    if ((!finalRes || finalRes.length === 0) && this.collectionName === 'tournaments') {
      let seed = [...seedTournaments];
      seed = seed.filter(item => {
        for (const [key, val] of Object.entries(conditions)) {
          if (val !== undefined && val !== null && String(item[key]) !== String(val)) {
            return false;
          }
        }
        return true;
      });
      if (orderField) {
        let field = orderField.startsWith('-') ? orderField.substring(1) : orderField;
        let desc = orderField.startsWith('-');
        seed.sort((a, b) => {
          let valA = a[field] ?? '';
          let valB = b[field] ?? '';
          if (desc) return String(valB).localeCompare(String(valA));
          return String(valA).localeCompare(String(valB));
        });
      }
      finalRes = seed.slice(0, limitCount || 50);
    }

    return finalRes || [];
    }, ttl);
  }

  // get(id)
  async get(id) {
    if (!id) return null;

    const cacheKey = `get_${this.collectionName}_${id}`;
    const table = SUPABASE_TABLES[this.collectionName] || this.collectionName;

    return cacheGetOrFetch(cacheKey, async () => {
      try {
        const { supabase } = await import('@/lib/supabaseClient');
        const { data, error } = await supabase.from(table).select('*').eq('id', id).single();
        if (!error && data) {
          return data;
        }
      } catch (err) {
        console.error('Supabase get error:', err);
      }

      try {
        const docRef = doc(db, table, id);
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          return { ...snap.data(), id: snap.id };
        }
      } catch (err) {
        console.warn('Doc get error:', err);
      }

      if (this.collectionName === 'tournaments') {
        const found = seedTournaments.find(t => String(t.id) === String(id) || String(t.tournament_id) === String(id));
        if (found) {
          return found;
        }
      }
      return null;
    }, 2 * 60 * 1000);
  }

  // create(data)
  async create(data) {
    try {
      const docData = {
        ...data,
        created_date: data.created_date || new Date().toISOString()
      };
      const cleanedData = cleanUndefined(docData);

      const table = SUPABASE_TABLES[this.collectionName] || this.collectionName;
      try {
        const { supabase, supabaseAdmin } = await import('@/lib/supabaseClient');
        const dbClient = (table === 'tournaments' && supabaseAdmin) ? supabaseAdmin : supabase;
        let insertPayload = { ...cleanedData };
        if (!insertPayload.id) {
          insertPayload.id = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
            : 'id_' + Date.now() + Math.random().toString(36).slice(2, 8);
        }
        if (table === 'group_chat_messages') {
          const allowed = new Set([
            'id', 'group_id', 'user_id', 'username', 'user_ign', 'avatar_url',
            'message', 'message_type', 'is_deleted', 'promotional_image',
            'action_button', 'created_at', 'deleted_by', 'cleared_by',
            'reply_to_id', 'reply_to_text', 'reply_to_user', 'reply_to_type',
            'reactions', 'delivery_status', 'delivered_to', 'read_by',
            'media_metadata', 'is_pinned', 'sender_email', 'sender_role',
            'is_read', 'is_delivered'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          if (!filtered.created_at && insertPayload.created_date) {
            filtered.created_at = insertPayload.created_date;
          }
          insertPayload = filtered;
        } else if (table === 'registrations') {
          const allowed = new Set([
            'id', 'tournament_id', 'tournament_title', 'team_name', 'team_leader_id',
            'team_leader_ign', 'team_leader_uid', 'team_members', 'slot_number',
            'group_number', 'status', 'payment_status', 'total_kills', 'total_points',
            'placement_points', 'wins', 'is_qualified', 'stage', 'match_results',
            'created_date', 'user_id', 'is_dummy', 'stage_scores', 'updated_date'
          ]);
          if (insertPayload.slot_number == null && (insertPayload.time_slot || insertPayload.slot)) {
            const parsed = parseInt(String(insertPayload.time_slot || insertPayload.slot).replace(/\D/g, ''), 10);
            if (!isNaN(parsed) && parsed > 0) insertPayload.slot_number = parsed;
          }
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'tournament_registrations') {
          const allowed = new Set([
            'id', 'tournament_id', 'user_id', 'in_game_name', 'registered_at',
            'isended', 'viewport', 'uid', 'ign', 'hours', 'islive', 'minutes',
            'seconds', 'in_game_id', 'team_name'
          ]);
          if (!insertPayload.registered_at) {
            insertPayload.registered_at = insertPayload.created_date || new Date().toISOString();
          }
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'reports') {
          const allowed = new Set([
            'id', 'type', 'reporter_id', 'reporter_ign', 'group_id', 'reason',
            'description', 'evidence_urls', 'created_date', 'admin_notes',
            'updated_date', 'status', 'target_id', 'reported_user_id', 'reported_ign',
            'created_at'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          if (!filtered.created_at && insertPayload.created_date) {
            filtered.created_at = insertPayload.created_date;
          }
          insertPayload = filtered;
        } else if (table === 'team_invites') {
          const allowed = new Set([
            'id', 'created_by', 'parent_invite_id', 'squad_slot', 'tournament_mode',
            'sender_id', 'team_name', 'is_sample', 'recipient_ign', 'tournament_id',
            'expires_at', 'sender_unique_id', 'recipient_unique_id', 'tournament_title',
            'created_by_id', 'created_date', 'updated_date', 'sender_ign', 'recipient_id',
            'status'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'tournament_matches') {
          const allowed = new Set([
            'id', 'tournament_id', 'match_number', 'round_name', 'room_id',
            'room_password', 'status', 'created_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'user_groups') {
          const allowed = new Set([
            'id', 'name', 'description', 'privacy', 'dp', 'invite_code',
            'admin_id', 'settings_edit_info', 'settings_send_messages',
            'created_at', 'created_date', 'settings_approve_new',
            'members', 'updated_date', 'admins', 'banner', 'ban_until',
            'banned_at', 'ban_reason', 'banned_by', 'is_banned',
            'settings_add_members', 'pending_members'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          if (!filtered.created_at && insertPayload.created_date) {
            filtered.created_at = insertPayload.created_date;
          }
          insertPayload = filtered;
        } else if (table === 'channels') {
          const allowed = new Set([
            'id', 'name', 'handle', 'description', 'owner_id', 'user_id',
            'logo_url', 'banner_url', 'is_verified', 'subscribers_count',
            'created_date', 'updated_date'
          ]);
          if (!insertPayload.owner_id && insertPayload.user_id) {
            insertPayload.owner_id = insertPayload.user_id;
          }
          if (!insertPayload.user_id && insertPayload.owner_id) {
            insertPayload.user_id = insertPayload.owner_id;
          }
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'media_posts') {
          if (!insertPayload.author_id && insertPayload.user_id) {
            insertPayload.author_id = insertPayload.user_id;
          }
          if (insertPayload.comments_enabled !== undefined && insertPayload.comments_disabled === undefined) {
            insertPayload.comments_disabled = !insertPayload.comments_enabled;
          }
          delete insertPayload.comments_enabled;
          if (insertPayload.timestamp) {
            delete insertPayload.timestamp;
          }
        } else if (table === 'parties') {
          if (insertPayload.created_at && !insertPayload.created_date) {
            insertPayload.created_date = insertPayload.created_at;
          }
          delete insertPayload.created_at;
          const allowed = new Set([
            'id', 'leader_id', 'status', 'members', 'settings', 'created_date',
            'name', 'join_code', 'voice_states', 'activities', 'updated_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'party_invites') {
          if (insertPayload.created_at && !insertPayload.created_date) {
            insertPayload.created_date = insertPayload.created_at;
          }
          delete insertPayload.created_at;
          const allowed = new Set([
            'id', 'created_date', 'updated_date', 'status', 'party_id',
            'sender_id', 'recipient_id', 'sender_name', 'timestamp'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'squads') {
          if (insertPayload.created_at && !insertPayload.created_date) {
            insertPayload.created_date = insertPayload.created_at;
          }
          delete insertPayload.created_at;
          const allowed = new Set([
            'id', 'name', 'logo_url', 'leader_id', 'leader_uid',
            'join_code', 'max_players', 'members', 'created_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'squad_requests') {
          if (insertPayload.created_at && !insertPayload.created_date) {
            insertPayload.created_date = insertPayload.created_at;
          }
          delete insertPayload.created_at;
          const allowed = new Set([
            'id', 'created_date', 'updated_date', 'status', 'squad_id',
            'requester_uid', 'requester_ign', 'squad_name'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'community_posts') {
          const allowed = new Set([
            'id', 'author_id', 'author_name', 'author_avatar', 'text', 'type',
            'comments', 'created_date', 'dislikes', 'likes', 'viewers',
            'updated_date', 'is_pinned', 'image_url', 'options', 'votes'
          ]);
          if (insertPayload.correct_answer_index !== undefined && Array.isArray(insertPayload.options)) {
            insertPayload.options = insertPayload.options.map((opt, idx) => ({
              ...opt,
              is_correct: idx === insertPayload.correct_answer_index
            }));
          }
          if (Array.isArray(insertPayload.image_urls) && insertPayload.image_urls.length > 0) {
            if (!insertPayload.image_url) {
              insertPayload.image_url = insertPayload.image_urls[0];
            }
            if ((insertPayload.type === 'image' || !insertPayload.type) && (!Array.isArray(insertPayload.options) || insertPayload.options.length === 0)) {
              insertPayload.options = insertPayload.image_urls;
            }
          }
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        } else if (table === 'notifications') {
          if (!insertPayload.user_id && insertPayload.recipient_id) {
            insertPayload.user_id = insertPayload.recipient_id;
          }
          if (!insertPayload.user_id && insertPayload.target_user_id) {
            insertPayload.user_id = insertPayload.target_user_id;
          }
          if (insertPayload.link && !insertPayload.action_url) {
            insertPayload.action_url = insertPayload.link;
          }
          if (insertPayload.read !== undefined && insertPayload.is_read === undefined) {
            insertPayload.is_read = Boolean(insertPayload.read);
          }
          const allowed = new Set([
            'id', 'user_id', 'title', 'message', 'type', 'is_read', 'action_url', 'created_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(insertPayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          insertPayload = filtered;
        }
        let { data: newDoc, error } = await dbClient.from(table).insert([insertPayload]).select().single();
        if (error && table === 'community_posts') {
          const fallbackPayload = { ...insertPayload };
          delete fallbackPayload.image_urls;
          delete fallbackPayload.comments_count;
          delete fallbackPayload.correct_answer_index;
          const retry = await dbClient.from(table).insert([fallbackPayload]).select().single();
          newDoc = retry.data;
          error = retry.error;
        }
        if (!error && newDoc) {
          cacheInvalidateCollection(this.collectionName);
          if (table !== this.collectionName) cacheInvalidateCollection(table);

          // 🔔 Instant Push Notification for any created notification
          if (this.collectionName === 'notifications') {
            const targetRecipient = cleanedData.recipient_id || cleanedData.user_id || cleanedData.target_user_id;
            if (targetRecipient) {
              import('@/lib/pushNotificationService')
                .then(({ sendAppPushNotification }) => {
                  sendAppPushNotification({
                    recipientId: targetRecipient,
                    title: cleanedData.title || 'BattleHub Notification',
                    message: cleanedData.message || cleanedData.body || '',
                    type: cleanedData.type || 'notification',
                    actionUrl: cleanedData.action_url || cleanedData.link || ''
                  }).catch(err => console.warn('[AutoPush] Failed:', err));
                })
                .catch(() => {});
            }
          }

          return { id: newDoc.id, ...newDoc };
        } else {
          console.warn(`Supabase create failed for ${table}, falling back to adapter:`, error);
          if (table === 'group_chat_messages' || table === 'global_chat_messages') {
            throw error || new Error(`Supabase insert failed for ${table}`);
          }
        }
      } catch (err) {
        console.error('Supabase create error:', err);
        if (table === 'group_chat_messages' || table === 'global_chat_messages') {
          throw err;
        }
      }

      const colRef = collection(db, table);
      const docRef = await addDoc(colRef, cleanedData);
      cacheInvalidateCollection(this.collectionName);
      if (table !== this.collectionName) cacheInvalidateCollection(table);

      // Automatically send a push notification to the user's device
      if (this.collectionName === 'notifications') {
        const targetRecipient = cleanedData.recipient_id || cleanedData.user_id || cleanedData.target_user_id;
        if (targetRecipient) {
          import('@/lib/pushNotificationService')
            .then(({ sendAppPushNotification }) => {
              sendAppPushNotification({
                recipientId: targetRecipient,
                title: cleanedData.title || 'BattleHub Notification',
                message: cleanedData.message || cleanedData.body || '',
                type: cleanedData.type || 'notification',
                actionUrl: cleanedData.action_url || cleanedData.link || ''
              }).catch(err => console.warn('[AutoPush Fallback] Failed:', err));
            })
            .catch(() => {});
        }
      }

      return { id: docRef.id, ...cleanedData };
    } catch (e) {
      console.error(`Error creating ${this.collectionName}:`, e);
      throw e;
    }
  }

  // update(id, data)
  async update(id, data) {
    try {
      if (!id) throw new Error("Document ID is required for update");
      const updateData = {
        ...data,
        updated_date: new Date().toISOString()
      };
      const cleanedData = cleanUndefined(updateData);

      const table = SUPABASE_TABLES[this.collectionName] || this.collectionName;
      try {
        const { supabase } = await import('@/lib/supabaseClient');
        let updatePayload = { ...cleanedData };
        if (table === 'group_chat_messages') {
          const allowed = new Set([
            'id', 'group_id', 'user_id', 'username', 'user_ign', 'avatar_url',
            'message', 'message_type', 'is_deleted', 'promotional_image',
            'action_button', 'created_at', 'deleted_by', 'cleared_by',
            'reply_to_id', 'reply_to_text', 'reply_to_user', 'reply_to_type',
            'reactions', 'delivery_status', 'delivered_to', 'read_by',
            'media_metadata', 'is_pinned', 'sender_email', 'sender_role',
            'is_read', 'is_delivered'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'registrations') {
          const allowed = new Set([
            'id', 'tournament_id', 'tournament_title', 'team_name', 'team_leader_id',
            'team_leader_ign', 'team_leader_uid', 'team_members', 'slot_number',
            'group_number', 'status', 'payment_status', 'total_kills', 'total_points',
            'placement_points', 'wins', 'is_qualified', 'stage', 'match_results',
            'created_date', 'user_id', 'is_dummy', 'stage_scores', 'updated_date'
          ]);
          if (updatePayload.slot_number == null && (updatePayload.time_slot || updatePayload.slot)) {
            const parsed = parseInt(String(updatePayload.time_slot || updatePayload.slot).replace(/\D/g, ''), 10);
            if (!isNaN(parsed) && parsed > 0) updatePayload.slot_number = parsed;
          }
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'tournament_registrations') {
          const allowed = new Set([
            'id', 'tournament_id', 'user_id', 'in_game_name', 'registered_at',
            'isended', 'viewport', 'uid', 'ign', 'hours', 'islive', 'minutes',
            'seconds', 'in_game_id', 'team_name'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'reports') {
          const allowed = new Set([
            'id', 'type', 'reporter_id', 'reporter_ign', 'group_id', 'reason',
            'description', 'evidence_urls', 'created_date', 'admin_notes',
            'updated_date', 'status', 'target_id', 'reported_user_id', 'reported_ign',
            'created_at'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'team_invites') {
          const allowed = new Set([
            'id', 'created_by', 'parent_invite_id', 'squad_slot', 'tournament_mode',
            'sender_id', 'team_name', 'is_sample', 'recipient_ign', 'tournament_id',
            'expires_at', 'sender_unique_id', 'recipient_unique_id', 'tournament_title',
            'created_by_id', 'created_date', 'updated_date', 'sender_ign', 'recipient_id',
            'status'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'tournament_matches') {
          const allowed = new Set([
            'id', 'tournament_id', 'match_number', 'round_name', 'room_id',
            'room_password', 'status', 'created_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'community_posts') {
          const allowed = new Set([
            'id', 'author_id', 'author_name', 'author_avatar', 'text', 'type',
            'comments', 'created_date', 'dislikes', 'likes', 'viewers',
            'updated_date', 'is_pinned', 'image_url', 'options', 'votes'
          ]);
          if (Array.isArray(updatePayload.image_urls) && updatePayload.image_urls.length > 0) {
            if (!updatePayload.image_url) {
              updatePayload.image_url = updatePayload.image_urls[0];
            }
            if ((updatePayload.type === 'image' || !updatePayload.type) && (!Array.isArray(updatePayload.options) || updatePayload.options.length === 0)) {
              updatePayload.options = updatePayload.image_urls;
            }
          }
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'users') {
          if (updatePayload.game_id && !updatePayload.game_uid) {
            updatePayload.game_uid = updatePayload.game_id;
          }
          if (updatePayload.game_id && !updatePayload.ff_uid) {
            updatePayload.ff_uid = updatePayload.game_id;
          }
          if (updatePayload.game_uid && !updatePayload.ff_uid) {
            updatePayload.ff_uid = updatePayload.game_uid;
          }
          if (updatePayload.mobile_number && !updatePayload.phone) {
            updatePayload.phone = updatePayload.mobile_number;
          }
          if (updatePayload.name && !updatePayload.full_name) {
            updatePayload.full_name = updatePayload.name;
          }
          if (updatePayload.username && !updatePayload.ign) {
            updatePayload.ign = updatePayload.username;
          }

          const allowed = new Set([
            'id', 'ign', 'full_name', 'email', 'avatar_url', 'role', 'phone',
            'bio', 'game_uid', 'level', 'xp', 'is_banned', 'total_matches',
            'total_wins', 'total_kills', 'created_date', 'auth_id',
            'activity_status', 'last_active', 'unique_id', 'blocked_users',
            'ff_uid', 'fcm_token', 'banner_url'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'channels') {
          const allowed = new Set([
            'name', 'handle', 'description', 'owner_id', 'user_id',
            'logo_url', 'banner_url', 'is_verified', 'subscribers_count', 'updated_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'media_posts') {
          if (updatePayload.comments_enabled !== undefined && updatePayload.comments_disabled === undefined) {
            updatePayload.comments_disabled = !updatePayload.comments_enabled;
          }
          delete updatePayload.comments_enabled;
          delete updatePayload.timestamp;
          const allowed = new Set([
            'title', 'description', 'tags', 'thumbnail_url', 'status',
            'comments_disabled', 'visibility_settings', 'views', 'likes',
            'likes_count', 'dislikes', 'saves', 'viewers', 'shares',
            'watch_time', 'comments_count', 'is_pinned', 'is_featured',
            'ban_reason', 'channel_id', 'updated_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'parties') {
          if (updatePayload.created_at) delete updatePayload.created_at;
          const allowed = new Set([
            'id', 'leader_id', 'status', 'members', 'settings', 'created_date',
            'name', 'join_code', 'voice_states', 'activities', 'updated_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'party_invites') {
          if (updatePayload.created_at) delete updatePayload.created_at;
          const allowed = new Set([
            'id', 'created_date', 'updated_date', 'status', 'party_id',
            'sender_id', 'recipient_id', 'sender_name', 'timestamp'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'squads') {
          if (updatePayload.created_at) delete updatePayload.created_at;
          const allowed = new Set([
            'id', 'name', 'logo_url', 'leader_id', 'leader_uid',
            'join_code', 'max_players', 'members', 'created_date'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        } else if (table === 'squad_requests') {
          if (updatePayload.created_at) delete updatePayload.created_at;
          const allowed = new Set([
            'id', 'created_date', 'updated_date', 'status', 'squad_id',
            'requester_uid', 'requester_ign', 'squad_name'
          ]);
          const filtered = {};
          for (const [k, v] of Object.entries(updatePayload)) {
            if (allowed.has(k)) filtered[k] = v;
          }
          updatePayload = filtered;
        }
        let queryBuilder = supabase.from(table).update(updatePayload);
        if (table === 'users') {
          queryBuilder = queryBuilder.or(`id.eq.${id},auth_id.eq.${id}`);
        } else {
          queryBuilder = queryBuilder.eq('id', id);
        }
        let { data: updatedDocs, error } = await queryBuilder.select();
        if (error && table === 'community_posts') {
          const fallbackPayload = { ...updatePayload };
          delete fallbackPayload.image_urls;
          delete fallbackPayload.comments_count;
          delete fallbackPayload.correct_answer_index;
          const retry = await supabase.from(table).update(fallbackPayload).eq('id', id).select();
          updatedDocs = retry.data;
          error = retry.error;
        }
        const updatedDoc = (updatedDocs && updatedDocs.length > 0) ? updatedDocs[0] : null;
        if (!error && updatedDoc) {
          cacheInvalidateCollection(this.collectionName);
          if (table !== this.collectionName) cacheInvalidateCollection(table);
          cacheInvalidate(`get_${this.collectionName}_${id}`);
          return { id, ...updatedDoc };
        } else {
          console.warn(`Supabase update failed for ${table}, falling back to adapter:`, error);
        }
      } catch (err) {
        console.error('Supabase update error:', err);
      }

      const docRef = doc(db, table, id);
      await updateDoc(docRef, cleanedData);
      cacheInvalidateCollection(this.collectionName);
      if (table !== this.collectionName) cacheInvalidateCollection(table);
      cacheInvalidate(`get_${this.collectionName}_${id}`);
      return { id, ...cleanedData };
    } catch (e) {
      console.error(`Error updating ${this.collectionName}:`, e);
      throw e;
    }
  }

  // delete(id)
  async delete(id) {
    try {
      if (!id) throw new Error("Document ID is required for delete");

      const table = SUPABASE_TABLES[this.collectionName] || this.collectionName;
      try {
        const { supabase } = await import('@/lib/supabaseClient');
        const { error } = await supabase.from(table).delete().eq('id', id);
        if (!error) {
          cacheInvalidateCollection(this.collectionName);
          if (table !== this.collectionName) cacheInvalidateCollection(table);
          cacheInvalidate(`get_${this.collectionName}_${id}`);
          return true;
        } else {
          console.warn(`Supabase delete failed for ${table}, falling back to adapter:`, error);
        }
      } catch (err) {
        console.error('Supabase delete error:', err);
      }

      const docRef = doc(db, table, id);
      await deleteDoc(docRef);
      cacheInvalidateCollection(this.collectionName);
      if (table !== this.collectionName) cacheInvalidateCollection(table);
      cacheInvalidate(`get_${this.collectionName}_${id}`);
      return true;
    } catch (e) {
      console.error(`Error deleting ${this.collectionName}:`, e);
      throw e;
    }
  }
}

export const calculateLevelFromXP = (xp = 0) => {
  if (isNaN(xp) || xp < 0) return 1;
  return Math.floor(Math.sqrt(xp / 100)) + 1;
};

export const getXPForLevel = (level = 1) => {
  return Math.pow(level - 1, 2) * 100;
};

let _cachedMe = null;
let _cachedMeExpiry = 0;
const ME_CACHE_TTL = 30000;
export const invalidateMeCache = () => {
  _cachedMe = null;
  _cachedMeExpiry = 0;
};

class UserEntityClass extends FirestoreEntity {
  constructor() {
    super('users');
  }

  // Phase 8: Intercept updates to store PII safely in users_private
  async update(id, data) {
    const sensitiveKeys = ['password'];
    const publicData = { ...data };
    const privateData = {};
    let hasPrivate = false;

    for (const key of sensitiveKeys) {
      if (publicData[key] !== undefined) {
        privateData[key] = publicData[key];
        delete publicData[key];
        hasPrivate = true;
      }
    }

    if (hasPrivate) {
      try {
        const privateDocRef = doc(db, 'users_private', id);
        await setDoc(privateDocRef, privateData, { merge: true });
      } catch (e) {
        console.error("Could not save to users_private:", e);
      }
    }

    // Save extra metadata (banner_url, game, social_links) to Supabase Auth user metadata
    try {
      const { supabase } = await import('@/lib/supabaseClient');
      const metaUpdates = {};
      if (data.banner_url !== undefined) metaUpdates.banner_url = data.banner_url;
      if (data.game !== undefined) metaUpdates.game = data.game;
      if (data.social_link_1 !== undefined) metaUpdates.social_link_1 = data.social_link_1;
      if (data.social_link_2 !== undefined) metaUpdates.social_link_2 = data.social_link_2;
      if (data.game_id !== undefined) metaUpdates.game_id = data.game_id;
      if (data.full_name !== undefined) metaUpdates.full_name = data.full_name;
      if (data.avatar_url !== undefined) metaUpdates.avatar_url = data.avatar_url;

      if (Object.keys(metaUpdates).length > 0) {
        await supabase.auth.updateUser({ data: metaUpdates });
      }
    } catch (metaErr) {
      console.warn("Could not sync auth metadata:", metaErr);
    }

    // Pass the cleaned public data up to the normal FirestoreEntity update
    return super.update(id, publicData);
  }

  async addXP(userId, amount) {
    if (!userId || amount <= 0) return;
    try {
      const docRef = doc(db, 'users', userId);
      await updateDoc(docRef, { xp: increment(amount) });
    } catch(e) {
      console.error("Error adding XP:", e);
    }
  }

  async me(forceRefresh = false) {
    if (!forceRefresh && _cachedMe && Date.now() < _cachedMeExpiry) {
      return _cachedMe;
    }
    try {
      const { supabase } = await import('@/lib/supabaseClient');
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        const cleanEmail = session.user.email?.toLowerCase();
        const authId = session.user.id;

        const { data: supaUsers } = await supabase
          .from('users')
          .select('*')
          .or(`auth_id.eq.${authId},email.ilike.${cleanEmail}`)
          .limit(1);

        if (supaUsers && supaUsers.length > 0) {
          let profile = supaUsers[0];
          if (!profile.auth_id) {
            await supabase.from('users').update({ auth_id: authId }).eq('id', profile.id);
            profile.auth_id = authId;
          }
          if (profile.email === 'shopecdiv@gmail.com' && profile.role !== 'admin') {
            profile.role = 'admin';
            await supabase.from('users').update({ role: 'admin' }).eq('id', profile.id);
          }
          const meta = session?.user?.user_metadata || {};
          const localBanner = typeof localStorage !== 'undefined' ? (localStorage.getItem(`bh_banner_${profile.id}`) || localStorage.getItem('bh_banner_current')) : null;
          profile = {
            ...profile,
            banner_url: profile.banner_url || meta.banner_url || localBanner || '',
            social_link_1: profile.social_link_1 || meta.social_link_1 || '',
            social_link_2: profile.social_link_2 || meta.social_link_2 || '',
            game: profile.game || meta.game || 'FF',
            game_id: profile.game_uid || profile.ff_uid || profile.game_id || meta.game_id || ''
          };
          _cachedMe = profile;
          _cachedMeExpiry = Date.now() + ME_CACHE_TTL;
          return profile;
        }
      }
    } catch (supaErr) {
      console.warn('[UserEntity.me] Supabase session check error:', supaErr);
    }

    return new Promise((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
        unsubscribe();
        if (firebaseUser) {
          try {
            let profile = await this.get(firebaseUser.uid);
            
            if (profile) {
              // Phase 8: Fetch Private PII (Phone/Email)
              try {
                const privateDocRef = doc(db, 'users_private', firebaseUser.uid);
                const privateSnap = await getDoc(privateDocRef);
                if (privateSnap.exists()) {
                  profile = { ...profile, ...privateSnap.data() };
                }
              } catch(e) { console.error("Could not fetch private PII:", e); }

              if (profile.email === 'shopecdiv@gmail.com' && profile.role !== 'admin') {
                profile.role = 'admin';
                await this.update(firebaseUser.uid, { role: 'admin' });
              }
              resolve(profile);
            } else {
              const emailDocRef = doc(db, 'users', firebaseUser.email.toLowerCase());
              const emailSnap = await getDoc(emailDocRef);
              if (emailSnap.exists()) {
                const profileData = { ...emailSnap.data(), id: firebaseUser.uid };
                const userDocRef = doc(db, 'users', firebaseUser.uid);
                await setDoc(userDocRef, profileData, { merge: true });
                
                // Migrate diamonds
                try {
                  const dSnap = await getDocs(query(collection(db, 'diamonds'), where("user_id", "==", firebaseUser.email.toLowerCase())));
                  for (const dDoc of dSnap.docs) {
                    await updateDoc(dDoc.ref, { user_id: firebaseUser.uid });
                  }
                } catch (dErr) {
                  console.error("Error migrating diamonds in entities:", dErr);
                }

                await deleteDoc(emailDocRef);
                resolve(profileData);
              } else {
                const defaultProfile = {
                  id: firebaseUser.uid,
                  email: firebaseUser.email,
                  role: firebaseUser.email === 'shopecdiv@gmail.com' ? 'admin' : 'user',
                  created_date: new Date().toISOString()
                };
                const docRef = doc(db, 'users', firebaseUser.uid);
                await setDoc(docRef, defaultProfile, { merge: true });
                resolve(defaultProfile);
              }
            }
          } catch (e) {
            reject(e);
          }
        } else {
          resolve(null);
        }
      });
    });
  }

  async updateMe(data) {
    invalidateMeCache();
    try {
      const { supabase } = await import('@/lib/supabaseClient');
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        const cleanEmail = session.user.email?.toLowerCase();
        const authId = session.user.id;

        const { data: supaUsers } = await supabase
          .from('users')
          .select('id')
          .or(`auth_id.eq.${authId},email.ilike.${cleanEmail}`)
          .limit(1);

        const targetId = supaUsers?.[0]?.id || authId;
        return this.update(targetId, data);
      }
    } catch (e) {
      console.warn('[UserEntity.updateMe] Supabase update error:', e);
    }

    const firebaseUser = auth.currentUser;
    if (firebaseUser) {
      return this.update(firebaseUser.uid, data);
    }

    console.warn("[UserEntity] No authenticated user found for update.");
    return { id: 'mock-admin-id', ...data };
  }

  // Compatibility alias for callers using User.updateMyUserData()
  async updateMyUserData(data) {
    return this.updateMe(data);
  }

  async logout() {
    invalidateMeCache();
    if (auth.currentUser) {
      try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { activity_status: 'Offline', fcm_token: null });
      } catch (err) {
        console.error("Failed to set offline status:", err);
      }
    }
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('fcm_token');
        localStorage.removeItem('bh_mobile_active_token');
        localStorage.removeItem('bh_fcm_token');
      }
    } catch (_) {}
    return auth.signOut();
  }

  redirectToLogin() {
    window.location.href = '/auth/login';
  }
}

// Export specific entities as instantiations of the FirestoreEntity class
export const AIKnowledge = new FirestoreEntity('ai_knowledge');
export const Tournament = new FirestoreEntity('tournaments');
export const AIChat = new FirestoreEntity('ai_chats');
export const TournamentLeaderboard = new FirestoreEntity('tournament_leaderboards');
export const Registration = new FirestoreEntity('registrations');
export const Diamond = new FirestoreEntity('diamonds');
export const Notification = new FirestoreEntity('notifications');
export const Report = new FirestoreEntity('reports');
export const BanRecord = new FirestoreEntity('ban_records');
export const PastTournament = new FirestoreEntity('past_tournaments');
export const Banner = new FirestoreEntity('banners');
export const VideoBanner = new FirestoreEntity('video_banners');
export const DashboardNotice = new FirestoreEntity('dashboard_notices');
export const AppNotice = new FirestoreEntity('app_notices');
export const RedeemRequest = new FirestoreEntity('redeem_requests');
export const PaymentRequest = new FirestoreEntity('payment_requests');
export const Referral = new FirestoreEntity('referrals');
export const TeamProfile = new FirestoreEntity('team_profiles');
export const TournamentChat = new FirestoreEntity('tournament_chats');
export const PaymentQR = new FirestoreEntity('payment_qrs');
export const DiscountCode = new FirestoreEntity('discount_codes');
export const AppSettings = new FirestoreEntity('app_settings');
export const AboutUsContent = new FirestoreEntity('about_us_contents');
export const WinnerNotice = new FirestoreEntity('winner_notices');
export const ActiveUser = new FirestoreEntity('active_users');
export const ChatSettings = new FirestoreEntity('chat_settings');
export const Match = new FirestoreEntity('matches');
export const Rating = new FirestoreEntity('ratings');
export const AppProblemReport = new FirestoreEntity('app_problem_reports');
export const SupportTicket = new FirestoreEntity('support_tickets');
export const SupportContact = new FirestoreEntity('support_contacts');
export const RedeemCode = new FirestoreEntity('redeem_codes');
export const AdminTask = new FirestoreEntity('admin_tasks');
export const TaskSubmission = new FirestoreEntity('task_submissions');
export const MediaPost = new FirestoreEntity('media_posts');
export const MediaComment = new FirestoreEntity('media_comments');

// Social System Entities
export const Friendship = new FirestoreEntity('friendships');
export const Follower = new FirestoreEntity('followers');
export const Party = new FirestoreEntity('parties');
export const PartyInvite = new FirestoreEntity('party_invites');
export const DirectMessage = new FirestoreEntity('direct_messages');
export const Reputation = new FirestoreEntity('reputations');
export const ReputationLog = new FirestoreEntity('reputation_logs');
export const ProfileLike = new FirestoreEntity('profile_likes');
export const UserAchievement = new FirestoreEntity('user_achievements');
export const Channel = new FirestoreEntity('channels');
export const SocialStat = new FirestoreEntity('social_stats');
export const PlayerMatchHistory = new FirestoreEntity('player_match_history');
export const LfgRequest = new FirestoreEntity('lfg_requests');


export const User = new UserEntityClass();

// Additional entities used across the app
export const GlobalChat = new FirestoreEntity('global_chats');
export const CommunityPost = new FirestoreEntity('community_posts');
export const PlayerMessage = new FirestoreEntity('player_messages');
export const LegalContent = new FirestoreEntity('legal_contents');
export const FAQ = new FirestoreEntity('faqs');
export const Squad = new FirestoreEntity('squads');
export const SquadRequest = new FirestoreEntity('squad_requests');
export const LeaderboardEntry = new FirestoreEntity('leaderboard_entries');
export const MessageTemplate = new FirestoreEntity('message_templates');
export const PhotoLibrary = new FirestoreEntity('photo_library');
export const TeamInvite = new FirestoreEntity('team_invites');

// Group Chat Entities
export const UserGroup = new FirestoreEntity('user_groups');
export const GroupChatMessage = new FirestoreEntity('group_chat_messages');

// Store Entities
export const Product = new FirestoreEntity('products');
export const UserPurchase = new FirestoreEntity('user_purchases');
export const UserOrder = new FirestoreEntity('user_orders');
export const UserAddress = new FirestoreEntity('user_addresses');
export const UserWishlist = new FirestoreEntity('user_wishlists');
export const SellRequest = new FirestoreEntity('sell_requests');
export const StoreBanner = new FirestoreEntity('store_banners');
export const ProductReview = new FirestoreEntity('product_reviews');

export const Announcement = new FirestoreEntity('announcements');
export const TournamentMatch = new FirestoreEntity('tournament_matches');
export const GameMap = new FirestoreEntity('game_maps');
export const Blog = new FirestoreEntity('blogs');
export const GiftMail = new FirestoreEntity('gift_mails');

// Mock query object just in case
export const Query = {
  equal: (field, value) => ({ field, op: '==', value })
};
export const WebsiteVideo = new FirestoreEntity('website_videos');
export const WebsiteLogo = new FirestoreEntity('website_logos');