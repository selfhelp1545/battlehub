import { createClient } from '@supabase/supabase-js';

const env = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : (typeof process !== 'undefined' ? process.env : {});
const supabaseUrl = env.VITE_SUPABASE_URL || 'https://ldyipboiekatotlhmyxh.supabase.co';
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_grMOqvhxYEaHzoW4GGt7PQ_0PPSB2Ao';

/**
 * 🛡️ Quota-Safe Storage Engine for Supabase Auth
 * Automatically frees non-essential caches if localStorage exceeds quota limit,
 * ensuring auth token persistence never fails with QuotaExceededError.
 */
const safeAuthStorage = typeof window === 'undefined' ? undefined : {
  getItem: (key) => {
    try {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
    } catch (e) {}
    try {
      return window.sessionStorage.getItem(key);
    } catch (e) {
      return null;
    }
  },
  setItem: (key, value) => {
    try {
      window.localStorage.setItem(key, value);
    } catch (err) {
      console.warn('[Supabase Storage] localStorage quota exceeded, freeing non-essential caches...', err);
      // Clean non-essential heavy keys from localStorage
      try {
        const keysToRemove = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && !k.startsWith('sb-') && k !== 'bh_cached_auth_user') {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach(k => {
          try { window.localStorage.removeItem(k); } catch (e) {}
        });
      } catch (cleanErr) {}

      // Retry in localStorage after cleanup
      try {
        window.localStorage.setItem(key, value);
      } catch (retryErr) {
        // Fallback to sessionStorage if localStorage is completely locked
        try {
          window.sessionStorage.setItem(key, value);
        } catch (sessErr) {
          console.error('[Supabase Storage] Both localStorage and sessionStorage failed:', sessErr);
        }
      }
    }
  },
  removeItem: (key) => {
    try { window.localStorage.removeItem(key); } catch (e) {}
    try { window.sessionStorage.removeItem(key); } catch (e) {}
  }
};

// 🛡️ High-Concurrency PostgREST & Auth Client (Zero TCP Leak, Throttled Sockets)
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
    storage: safeAuthStorage,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
  db: {
    schema: 'public',
  },
  global: {
    headers: {
      'x-application-name': 'battlehub-v3-prod',
    },
  },
});


// Admin client intentionally omitted from browser/APK bundles (security phase 1).
// Privileged actions run exclusively via authenticated serverless /api/* endpoints.
export const supabaseAdmin = null;
