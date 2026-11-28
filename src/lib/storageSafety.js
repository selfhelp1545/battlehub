/**
 * 🛡️ Storage Safety Shield & Legacy Key Sanitizer
 * Globally intercepts Storage.prototype.setItem to prevent QuotaExceededError crashes.
 * Automatically evicts non-critical caches ONLY when browser storage quota is exceeded.
 * Preserves all active production caches (0ms tournament & chat caches).
 */
(function initStorageSafety() {
  if (typeof window === 'undefined' || typeof Storage === 'undefined') return;

  const originalSetItem = Storage.prototype.setItem;
  const originalGetItem = Storage.prototype.getItem;

  // List of dead / deprecated legacy versioned keys from older migrations to safely remove on boot
  const LEGACY_KEYS_TO_CLEAN = [
    'bh_messages_drawer_chats_cache_v1',
    'bh_messages_drawer_chats_cache_v2',
    'bh_messages_drawer_chats_cache_v3',
    'bh_wallet_cache',
    'bh_profile_cache',
    'bh_my_tourneys_map_cache',
    't_home_cache',
    'bh_my_groups'
  ];

  // Essential keys that must NEVER be evicted under any circumstances
  const CRITICAL_KEYS = new Set([
    'bh_cached_auth_user',
    'bh_cached_profile_v2',
    'bh_home_master_bundle_v6',
    'bh_community_posts_cache',
    'bh_community_channels_cache',
    'battlehub_tournaments_cache_v2',
    'bh_messages_drawer_chats_cache_v4',
    'bh_groups_drawer_cache_v1',
    'bh_my_regs_cache',
    'bh_my_tourneys_map',
    'bh_session_id',
    'bh_session_platform',
    'bh_session_created_at',
    'fcm_token',
    'bh_mobile_active_token',
    'bh_theme',
    'language'
  ]);

  // Clean old dead/migrated keys on boot to free storage space
  try {
    LEGACY_KEYS_TO_CLEAN.forEach(k => {
      try { window.localStorage.removeItem(k); } catch (e) {}
    });
  } catch (e) {}

  Storage.prototype.setItem = function safeSetItem(key, value) {
    try {
      originalSetItem.call(this, key, value);
    } catch (err) {
      const isQuotaError =
        err?.name === 'QuotaExceededError' ||
        err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err?.code === 22 ||
        err?.code === 1014 ||
        String(err?.message || '').toLowerCase().includes('quota') ||
        String(err?.message || '').toLowerCase().includes('exceeded');

      if (isQuotaError) {
        console.warn(`[StorageSafety] Storage quota exceeded when writing "${key}". Evicting non-essential caches...`);

        // Free only transient non-critical keys
        try {
          const keysToRemove = [];
          for (let i = 0; i < this.length; i++) {
            const k = this.key(i);
            if (!k) continue;
            // Never remove auth tokens or critical caches
            if (k.startsWith('sb-') || CRITICAL_KEYS.has(k)) continue;
            // Only evict temporary drafts and auxiliary prefetch caches
            if (k.startsWith('draft_kills_') || k.startsWith('bh_transient_') || k.startsWith('user_reg_')) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach(k => {
            try { this.removeItem(k); } catch (e) {}
          });
        } catch (cleanErr) {}

        // Retry writing the key
        try {
          originalSetItem.call(this, key, value);
          return;
        } catch (retryErr) {
          // If still failing, write to sessionStorage as seamless fallback
          try {
            window.sessionStorage.setItem(key, value);
            return;
          } catch (sessErr) {
            console.warn(`[StorageSafety] Storage fallback failed for "${key}".`);
          }
        }
      } else {
        throw err;
      }
    }
  };

  Storage.prototype.getItem = function safeGetItem(key) {
    try {
      const val = originalGetItem.call(this, key);
      if (val !== null) return val;
    } catch (e) {}

    // Fallback lookup in sessionStorage for auth tokens & essential keys
    if (this === window.localStorage && key) {
      try {
        return window.sessionStorage.getItem(key);
      } catch (e) {}
    }
    return null;
  };

  console.log('[StorageSafety] Ultra-safe storage shield active ✅');
})();
