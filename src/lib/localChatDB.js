/**
 * LocalChatDB - WhatsApp / Telegram style Local Storage Engine for BattleHub
 * Uses native IndexedDB with in-memory fallback for ultra-fast 0ms local reads and offline writes.
 */

const DB_NAME = 'battlehub_offline_store';
const DB_VERSION = 1;

export const getPersistedDeletedIds = () => {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem('bh_deleted_message_ids_v1');
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
};

export const recordDeletedMessageIds = (ids) => {
  if (typeof window === 'undefined' || !ids) return;
  try {
    const idList = Array.isArray(ids) ? ids : [ids];
    const currentSet = getPersistedDeletedIds();
    let changed = false;
    idList.forEach(id => {
      if (!id) return;
      const s = String(id);
      const norm = s.replace('_alias', '');
      if (!currentSet.has(s)) { currentSet.add(s); changed = true; }
      if (!currentSet.has(norm)) { currentSet.add(norm); changed = true; }
      if (!currentSet.has(`${norm}_alias`)) { currentSet.add(`${norm}_alias`); changed = true; }
    });
    if (changed) {
      const trimmed = Array.from(currentSet).slice(-1000);
      localStorage.setItem('bh_deleted_message_ids_v1', JSON.stringify(trimmed));
    }
  } catch {}
};

export const getPersistedDeletedForEveryoneIds = () => {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem('bh_deleted_everyone_ids_v1');
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
};

export const recordDeletedForEveryoneIds = (ids) => {
  if (typeof window === 'undefined' || !ids) return;
  try {
    const idList = Array.isArray(ids) ? ids : [ids];
    const currentSet = getPersistedDeletedForEveryoneIds();
    let changed = false;
    idList.forEach(id => {
      if (!id) return;
      const s = String(id);
      const norm = s.replace('_alias', '');
      if (!currentSet.has(s)) { currentSet.add(s); changed = true; }
      if (!currentSet.has(norm)) { currentSet.add(norm); changed = true; }
      if (!currentSet.has(`${norm}_alias`)) { currentSet.add(`${norm}_alias`); changed = true; }
    });
    if (changed) {
      const trimmed = Array.from(currentSet).slice(-1000);
      localStorage.setItem('bh_deleted_everyone_ids_v1', JSON.stringify(trimmed));
    }
  } catch {}
};

export const normalizeMessageTombstone = (m) => {
  if (!m || !m.id) return m;
  const sId = String(m.id);
  const norm = sId.replace('_alias', '');
  const everyoneSet = getPersistedDeletedForEveryoneIds();
  const isDeletedEveryone = m.is_deleted === true || everyoneSet.has(sId) || everyoneSet.has(norm) || everyoneSet.has(`${norm}_alias`);
  if (isDeletedEveryone) {
    const isAdmin = m.deleted_by === 'admin';
    return {
      ...m,
      is_deleted: true,
      deleted_by: m.deleted_by || 'user',
      message: isAdmin ? '🚫 Removed by admin' : '🚫 This message was deleted',
      message_type: 'text',
      reactions: {},
      is_pinned: false
    };
  }
  return m;
};

export const isMessageVisibleForUser = (m, userIds = []) => {
  if (!m || !m.id) return false;
  const sId = String(m.id);
  const norm = sId.replace('_alias', '');
  const everyoneSet = getPersistedDeletedForEveryoneIds();
  const isDelEveryone = m.is_deleted === true || everyoneSet.has(sId) || everyoneSet.has(norm) || everyoneSet.has(`${norm}_alias`);
  const deletedSet = getPersistedDeletedIds();
  if (!isDelEveryone && (deletedSet.has(sId) || deletedSet.has(norm) || deletedSet.has(`${norm}_alias`))) return false;

  const idArr = Array.isArray(userIds)
    ? userIds.filter(Boolean).map(String)
    : (userIds ? [String(userIds)] : []);

  if (idArr.length > 0) {
    const idSet = new Set(idArr);
    const checkMatch = (val) => {
      if (!val) return false;
      if (Array.isArray(val)) return val.some(x => idSet.has(String(x)));
      if (typeof val === 'string') {
        if (idSet.has(val)) return true;
        try {
          const parsed = JSON.parse(val);
          if (Array.isArray(parsed)) return parsed.some(x => idSet.has(String(x)));
        } catch {}
        if (val.includes(',')) return val.split(',').some(x => idSet.has(x.trim()));
      }
      return false;
    };
    if (checkMatch(m.cleared_by) || checkMatch(m.deleted_for)) return false;
  }
  return true;
};

class LocalChatDatabase {
  constructor() {
    this.db = null;
    this.initPromise = null;
    this.memoryStore = {
      chats: new Map(),
      messages: new Map()
    };
    this.isIndexedDBAvailable = typeof window !== 'undefined' && 'indexedDB' in window;
  }

  async init() {
    if (!this.isIndexedDBAvailable) return null;
    if (this.db) return this.db;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise((resolve) => {
      try {
        const request = window.indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
          const db = event.target.result;

          // 1. Chats Store (Direct Chats & Groups List)
          if (!db.objectStoreNames.contains('chats')) {
            const chatStore = db.createObjectStore('chats', { keyPath: 'id' });
            chatStore.createIndex('last_message_timestamp', 'last_message_timestamp', { unique: false });
            chatStore.createIndex('unread_count', 'unread_count', { unique: false });
          }

          // 2. Messages Store (All Chat Bubbles)
          if (!db.objectStoreNames.contains('messages')) {
            const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
            msgStore.createIndex('group_id', 'group_id', { unique: false });
            msgStore.createIndex('created_at', 'created_at', { unique: false });
            msgStore.createIndex('group_and_time', ['group_id', 'created_at'], { unique: false });
          }
        };

        request.onsuccess = (event) => {
          this.db = event.target.result;
          resolve(this.db);
          setTimeout(() => this.prewarmRecentChatsLocalStorage(20), 80);
        };

        request.onerror = (event) => {
          console.warn('[LocalChatDB] IndexedDB open error, using memory fallback:', event.target.error);
          this.db = null;
          resolve(null);
        };
      } catch (e) {
        console.warn('[LocalChatDB] IndexedDB initialization exception:', e);
        this.db = null;
        resolve(null);
      }
    });

    return this.initPromise;
  }

  /**
   * Get messages for a chat group/direct chat.
   * Supports either a single groupId string or an Array of groupIds.
   * Supports filtering out messages deleted by or for currentUserId.
   * Returns messages sorted by created_at ascending.
   */
  async getMessages(groupId, limit = 50, currentUserId = null) {
    if (!groupId || (Array.isArray(groupId) && groupId.length === 0)) return [];

    const userIds = Array.isArray(currentUserId)
      ? currentUserId.filter(Boolean).map(String)
      : (currentUserId ? [String(currentUserId)] : []);

    const isMessageVisible = (m) => isMessageVisibleForUser(m, userIds);

    // Support array of groupIds (e.g. directKeys across aliases)
    if (Array.isArray(groupId)) {
      const keys = Array.from(new Set(groupId.filter(Boolean)));
      if (keys.length === 1) {
        return this.getMessages(keys[0], limit, currentUserId);
      }
      const allResults = await Promise.all(keys.map(k => this.getMessages(k, limit, currentUserId)));
      const seen = new Set();
      const merged = [];
      allResults.flat().forEach(m => {
        if (!m || !m.id) return;
        if (!isMessageVisible(m)) return;
        const norm = String(m.id).replace('_alias', '');
        if (!seen.has(norm)) {
          seen.add(norm);
          merged.push(normalizeMessageTombstone(m));
        }
      });
      merged.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
      return merged.slice(-limit);
    }

    const db = await this.init();

    if (!db) {
      // In-memory fallback
      const all = Array.from(this.memoryStore.messages.values())
        .filter(m => (m.group_id === groupId || m.tournament_id === groupId) && isMessageVisible(m))
        .map(normalizeMessageTombstone)
        .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
      return all.slice(-limit);
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('messages', 'readonly');
        const store = tx.objectStore('messages');
        const index = store.index('group_id');
        const req = index.getAll(groupId);

        req.onsuccess = () => {
          const rawItems = (req.result || []).filter(isMessageVisible).map(normalizeMessageTombstone);
          const serverItems = rawItems.filter(m => m.id && !String(m.id).startsWith('temp_') && !String(m.id).startsWith('opt_') && !String(m.id).startsWith('upload_'));
          const nowMs = Date.now();
          const items = rawItems.filter(m => {
            const isTemp = m.id && (String(m.id).startsWith('temp_') || String(m.id).startsWith('opt_') || String(m.id).startsWith('upload_'));
            if (isTemp) {
              const mTime = new Date(m.created_at || m.created_date || 0).getTime();
              if (mTime > 0 && nowMs - mTime > 7200000) {
                this.deleteMessage(m.id).catch(() => {});
                return false;
              }
              const hasMatchingServer = serverItems.some(s => {
                const sTime = new Date(s.created_at || s.created_date || 0).getTime();
                const senderMatch = !m.user_id || !s.user_id || m.user_id === s.user_id;
                return senderMatch && s.message === m.message && (mTime === 0 || sTime === 0 || Math.abs(sTime - mTime) < 600000);
              });
              if (hasMatchingServer) {
                this.deleteMessage(m.id).catch(() => {});
                return false;
              }
            }
            return true;
          });
          items.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
          resolve(items.slice(-limit));
        };

        req.onerror = () => {
          resolve([]);
        };
      } catch (e) {
        console.warn('[LocalChatDB] getMessages error:', e);
        resolve([]);
      }
    });
  }

  /**
   * Synchronous Frame-0 message retrieval (Memory Store + LocalStorage).
   * Returns immediately without awaiting IndexedDB or Network.
   */
  getSynchronousMessages(groupId, limit = 35, currentUserId = null) {
    if (!groupId || (Array.isArray(groupId) && groupId.length === 0)) return [];
    const userIds = Array.isArray(currentUserId)
      ? currentUserId.filter(Boolean).map(String)
      : (currentUserId ? [String(currentUserId)] : []);
    const isMessageVisible = (m) => isMessageVisibleForUser(m, userIds);

    const keys = Array.isArray(groupId) ? Array.from(new Set(groupId.filter(Boolean))) : [groupId];
    const seen = new Set();
    const result = [];

    // 1. Fast check in-memory Map
    for (const k of keys) {
      for (const [id, m] of this.memoryStore.messages.entries()) {
        if ((m.group_id === k || m.tournament_id === k) && isMessageVisible(m)) {
          const norm = String(m.id).replace('_alias', '');
          if (!seen.has(norm)) {
            seen.add(norm);
            result.push(normalizeMessageTombstone(m));
          }
        }
      }
    }

    // 2. Fast check synchronous localStorage & sessionStorage
    if (result.length < 5 && typeof localStorage !== 'undefined') {
      for (const k of keys) {
        try {
          const raw = localStorage.getItem(`chat_cache_${k}`) || sessionStorage.getItem(`chat_cache_${k}`) || localStorage.getItem(`bh_recent_messages_${k}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed.forEach(m => {
                if (m && m.id && isMessageVisible(m)) {
                  const norm = String(m.id).replace('_alias', '');
                  if (!seen.has(norm)) {
                    seen.add(norm);
                    result.push(normalizeMessageTombstone(m));
                  }
                }
              });
            }
          }
        } catch {}
      }
    }

    if (result.length > 0) {
      result.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
      return result.slice(-limit);
    }
    return [];
  }

  /**
   * Pre-warm top groups from IndexedDB into memory and localStorage.
   * Runs silently in the background on app boot or after DB init.
   */
  async prewarmRecentChatsLocalStorage(limitChats = 20) {
    const db = await this.init();
    if (!db) return;
    try {
      const tx = db.transaction('messages', 'readonly');
      const store = tx.objectStore('messages');
      const req = store.getAll();
      req.onsuccess = () => {
        const all = req.result || [];
        if (all.length === 0) return;
        const groupMap = new Map();
        all.forEach(m => {
          if (!m || !m.id) return;
          const gid = m.group_id || m.tournament_id;
          if (!gid) return;
          if (!groupMap.has(gid)) groupMap.set(gid, []);
          groupMap.get(gid).push(normalizeMessageTombstone(m));
        });

        // Sort groups by latest message
        const sortedGroups = Array.from(groupMap.entries()).sort((a, b) => {
          const listA = a[1];
          const listB = b[1];
          const lastA = listA[listA.length - 1];
          const lastB = listB[listB.length - 1];
          return new Date(lastB?.created_at || 0) - new Date(lastA?.created_at || 0);
        }).slice(0, limitChats);

        sortedGroups.forEach(([gid, msgs]) => {
          msgs.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
          const trimmed = msgs.slice(-35);
          // Populate in-memory store
          trimmed.forEach(m => this.memoryStore.messages.set(String(m.id), m));
          // Populate synchronous localStorage
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(`chat_cache_${gid}`, JSON.stringify(trimmed));
            }
          } catch {}
        });
      };
    } catch (e) {
      console.warn('[LocalChatDB] prewarmRecentChatsLocalStorage error:', e);
    }
  }

  /**
   * Bulk save messages to local storage.
   */
  async saveMessages(messages) {
    if (!Array.isArray(messages) || messages.length === 0) return;

    // 1. Immediately update in-memory store & synchronous localStorage for 0ms Frame-0 availability
    const groupMap = new Map();
    messages.forEach(m => {
      if (m && m.id) {
        const norm = normalizeMessageTombstone(m);
        const sId = String(norm.id);
        this.memoryStore.messages.set(sId, norm);

        const gid = norm.group_id || norm.tournament_id;
        if (gid) {
          if (!groupMap.has(gid)) groupMap.set(gid, []);
          groupMap.get(gid).push(norm);
        }
      }
    });

    // Synchronously mirror latest messages to localStorage for 0ms instant display upon chat open
    if (typeof localStorage !== 'undefined' && groupMap.size > 0) {
      groupMap.forEach((msgs, gid) => {
        try {
          let existing = [];
          const raw = localStorage.getItem(`chat_cache_${gid}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) existing = parsed;
          }
          const serverMsgs = msgs.filter(m => m.id && !String(m.id).startsWith('temp_') && !String(m.id).startsWith('opt_'));
          existing = existing.filter(ex => {
            const isTemp = ex.id && (String(ex.id).startsWith('temp_') || String(ex.id).startsWith('opt_'));
            if (isTemp) {
              const matchesServer = serverMsgs.some(sm => sm.message === ex.message);
              if (matchesServer) {
                this.deleteMessage(ex.id).catch(() => {});
                return false;
              }
            }
            return true;
          });
          const idSet = new Set();
          const combined = [];
          [...existing, ...msgs].forEach(item => {
            if (!item || !item.id) return;
            const normKey = String(item.id).replace('_alias', '');
            if (!idSet.has(normKey)) {
              idSet.add(normKey);
              combined.push(item);
            }
          });
          combined.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
          const trimmed = combined.slice(-35);
          const serialized = JSON.stringify(trimmed);
          localStorage.setItem(`chat_cache_${gid}`, serialized);
          sessionStorage.setItem(`chat_cache_${gid}`, serialized);
        } catch {}
      });
    }

    const db = await this.init();

    if (!db) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('messages', 'readwrite');
        const store = tx.objectStore('messages');

        messages.forEach(m => {
          if (m && m.id) {
            // Clean reactive or cyclic objects and normalize deleted tombstones
            const norm = normalizeMessageTombstone(m);
            const item = { ...norm, id: String(norm.id) };
            store.put(item);
          }
        });

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        console.warn('[LocalChatDB] saveMessages error:', e);
        resolve(false);
      }
    });
  }

  /**
   * Save a single message.
   */
  async saveMessage(msg) {
    if (!msg || !msg.id) return;
    return this.saveMessages([msg]);
  }

  /**
   * Get latest message timestamp for a chat room (used for Delta Synchronization).
   */
  async getLatestMessageTimestamp(groupId) {
    const msgs = await this.getMessages(groupId, 5);
    if (!msgs || msgs.length === 0) return null;
    const last = msgs[msgs.length - 1];
    return last?.created_at || last?.created_date || null;
  }

  /**
   * Update message status (e.g. 'pending' -> 'sent' -> 'delivered' -> 'read' -> 'failed')
   */
  async updateMessageStatus(messageId, status, newServerId = null) {
    if (!messageId) return;

    const updateStatusFields = (obj) => {
      if (!obj) return;
      obj.delivery_status = status;
      if (status === 'failed') {
        obj.isFailed = true;
        obj.isPending = false;
      } else if (status === 'pending') {
        obj.isFailed = false;
        obj.isPending = true;
      } else if (status === 'sent' || status === 'delivered' || status === 'read') {
        obj.isFailed = false;
        obj.isPending = false;
      }
    };

    // 1. Immediately update in-memory store
    const existing = this.memoryStore.messages.get(String(messageId));
    if (existing) {
      updateStatusFields(existing);
      if (newServerId && newServerId !== messageId) {
        this.memoryStore.messages.delete(String(messageId));
        existing.id = String(newServerId);
        this.memoryStore.messages.set(String(newServerId), existing);
      }
    }

    // 2. Mirror update to synchronous localStorage cache
    if (typeof localStorage !== 'undefined') {
      try {
        const gid = existing?.group_id || existing?.tournament_id;
        if (gid) {
          const cacheKey = `chat_cache_${gid}`;
          const raw = localStorage.getItem(cacheKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              let modified = false;
              const next = parsed.map(m => {
                if (m && (m.id === messageId || String(m.id).replace('_alias', '') === String(messageId).replace('_alias', ''))) {
                  modified = true;
                  updateStatusFields(m);
                  if (newServerId) m.id = String(newServerId);
                  return { ...m };
                }
                return m;
              });
              if (modified) {
                const s = JSON.stringify(next);
                localStorage.setItem(cacheKey, s);
                if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(cacheKey, s);
              }
            }
          }
        }
      } catch {}
    }

    const db = await this.init();
    if (!db) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('messages', 'readwrite');
        const store = tx.objectStore('messages');
        const req = store.get(String(messageId));

        req.onsuccess = () => {
          const item = req.result;
          if (item) {
            updateStatusFields(item);
            if (newServerId && newServerId !== messageId) {
              store.delete(String(messageId));
              item.id = String(newServerId);
              store.put(item);
            } else {
              store.put(item);
            }
          }
        };

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  /**
   * Delete a single message from local storage (handles raw id, normalized id, and alias).
   */
  async deleteMessage(messageId) {
    if (!messageId) return true;
    const sId = String(messageId);
    const normId = sId.replace('_alias', '');
    const idsToDelete = [sId, normId, `${normId}_alias`];

    // Atomically persist to client deleted ID blacklist (0ms guarantee)
    recordDeletedMessageIds(idsToDelete);

    const db = await this.init();
    if (!db) {
      idsToDelete.forEach(id => this.memoryStore.messages.delete(id));
      return true;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('messages', 'readwrite');
        const store = tx.objectStore('messages');
        idsToDelete.forEach(id => store.delete(id));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  /**
   * Delete all messages belonging to a group/room from local storage.
   */
  async deleteMessagesByGroupId(groupId) {
    if (!groupId) return true;
    const db = await this.init();
    if (!db) {
      for (const [key, msg] of this.memoryStore.messages.entries()) {
        if (msg.group_id === groupId || msg.tournament_id === groupId) {
          this.memoryStore.messages.delete(key);
        }
      }
      return true;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('messages', 'readwrite');
        const store = tx.objectStore('messages');
        const index = store.index('group_id');
        const req = index.getAllKeys(groupId);
        req.onsuccess = () => {
          const keys = req.result || [];
          keys.forEach(k => store.delete(k));
        };
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  /**
   * Get all chats for the recent chats feed / drawer, strictly scoped to currentUserId.
   */
  async getChats(currentUserId = null) {
    const db = await this.init();

    const filterByOwner = (items) => {
      if (!currentUserId) return items;
      return items.filter(c => {
        if (!c) return false;
        if (c.owner_id && c.owner_id !== currentUserId) return false;
        if (c.friendId && c.isSelfChat && c.friendId !== currentUserId) return false;
        if (Array.isArray(c.participants) && c.participants.length > 0) {
          return c.participants.some(p => String(p) === String(currentUserId));
        }
        if (c.id && String(c.id).startsWith('direct_')) {
          return String(c.id).includes(String(currentUserId));
        }
        return true;
      });
    };

    if (!db) {
      const all = Array.from(this.memoryStore.chats.values());
      const filtered = filterByOwner(all);
      return filtered.sort((a, b) => new Date(b.last_message_timestamp || 0) - new Date(a.last_message_timestamp || 0));
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('chats', 'readonly');
        const store = tx.objectStore('chats');
        const req = store.getAll();

        req.onsuccess = () => {
          const raw = req.result || [];
          const filtered = filterByOwner(raw);
          filtered.sort((a, b) => new Date(b.last_message_timestamp || 0) - new Date(a.last_message_timestamp || 0));
          resolve(filtered);
        };

        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  }

  /**
   * Save chats list to local DB with optional atomic replacement and user ownership.
   */
  async saveChats(chats, replaceAll = false, ownerId = null) {
    if (!Array.isArray(chats) || chats.length === 0) return;
    const db = await this.init();

    if (!db) {
      if (replaceAll) this.memoryStore.chats.clear();
      chats.forEach(c => {
        if (c.id) {
          const item = ownerId ? { ...c, owner_id: ownerId } : c;
          this.memoryStore.chats.set(String(c.id), item);
        }
      });
      return;
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('chats', 'readwrite');
        const store = tx.objectStore('chats');

        if (replaceAll) {
          store.clear();
        }

        chats.forEach(c => {
          if (c && c.id) {
            const item = ownerId ? { ...c, id: String(c.id), owner_id: ownerId } : { ...c, id: String(c.id) };
            store.put(item);
          }
        });

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  /**
   * Get older messages created before a specific timestamp for WhatsApp-style 0ms local pagination.
   * Returns up to limit messages sorted ascending by created_at.
   */
  async getOlderMessages(groupIdOrIds, oldestTime, limit = 40, currentUserId = null) {
    if (!groupIdOrIds || !oldestTime) return [];
    const groupIds = (Array.isArray(groupIdOrIds) ? groupIdOrIds : [groupIdOrIds]).filter(Boolean);
    if (groupIds.length === 0) return [];

    const db = await this.init();
    const targetDate = new Date(oldestTime).getTime();

    if (!db) {
      // In-memory fallback
      const seen = new Set();
      const all = Array.from(this.memoryStore.messages.values())
        .filter(m => groupIds.includes(m.group_id) || groupIds.includes(m.tournament_id))
        .filter(m => {
          if (!m || !isMessageVisibleForUser(m, currentUserId)) return false;
          const msgTime = new Date(m.created_at || m.created_date || 0).getTime();
          if (isNaN(msgTime) || msgTime >= targetDate) return false;
          return true;
        })
        .filter(m => {
          const norm = String(m.id || '').replace('_alias', '');
          if (!norm || seen.has(norm)) return false;
          seen.add(norm);
          return true;
        })
        .map(normalizeMessageTombstone)
        .sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
      return all.slice(-limit);
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('messages', 'readonly');
        const store = tx.objectStore('messages');
        const index = store.index('group_id');

        let pending = groupIds.length;
        const allRaw = [];

        const finish = () => {
          const seen = new Set();
          const items = [];
          for (const rawMsg of allRaw) {
            if (!rawMsg || !rawMsg.id || !isMessageVisibleForUser(rawMsg, currentUserId)) continue;
            const m = normalizeMessageTombstone(rawMsg);
            const msgTime = new Date(m.created_at || m.created_date || 0).getTime();
            if (isNaN(msgTime) || msgTime >= targetDate) continue;
            const norm = String(m.id).replace('_alias', '');
            if (seen.has(norm)) continue;
            seen.add(norm);

            const isTemp = String(m.id).startsWith('temp_') || String(m.id).startsWith('opt_') || String(m.id).startsWith('upload_') || m.isFailed || m.delivery_status === 'failed';
            if (!isTemp) {
              items.push({
                ...m,
                isPending: false,
                delivery_status: (m.delivery_status === 'pending' || !m.delivery_status)
                  ? (m.is_read ? 'read' : m.is_delivered ? 'delivered' : 'sent')
                  : m.delivery_status
              });
            } else {
              items.push(m);
            }
          }
          // Deduplicate any temp/failed message if an identical server message is already in items
          const serverKeys = new Set(
            items.filter(i => !String(i.id).startsWith('temp_') && !String(i.id).startsWith('opt_'))
                 .map(i => `${i.user_id}__${i.message}`)
          );
          const dedupedItems = items.filter(i => {
            const isTemp = String(i.id).startsWith('temp_') || String(i.id).startsWith('opt_');
            if (isTemp && serverKeys.has(`${i.user_id}__${i.message}`)) {
              // Asynchronously clean up stale temp record
              this.deleteMessage(i.id).catch(() => {});
              return false;
            }
            return true;
          });
          dedupedItems.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
          resolve(dedupedItems.slice(-limit));
        };

        groupIds.forEach(gid => {
          const req = index.getAll(gid);
          req.onsuccess = () => {
            if (Array.isArray(req.result)) {
              allRaw.push(...req.result);
            }
            pending--;
            if (pending <= 0) finish();
          };
          req.onerror = () => {
            pending--;
            if (pending <= 0) finish();
          };
        });
      } catch (e) {
        console.warn('[LocalChatDB] getOlderMessages error:', e);
        resolve([]);
      }
    });
  }

  /**
   * Save a single chat header.
   */
  async saveChat(chat, ownerId = null) {
    if (!chat || !chat.id) return;
    return this.saveChats([chat], false, ownerId);
  }
}

// Export singleton instance
export const localChatDB = new LocalChatDatabase();
