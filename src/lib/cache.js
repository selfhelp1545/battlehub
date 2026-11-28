// In-memory and localStorage-backed TTL cache for Firestore data
// Prevents duplicate reads and survives Firestore quota exhaustion and page reloads

const _store = {};
const _inFlightPromises = new Map();

/**
 * 🛡️ High-Concurrency In-Flight Deduplication & 0ms SWR Cache Wrapper
 * Prevents Cache Stampede: If 50 components or rapid renders request the same key concurrently,
 * only 1 database query is executed; all other callers receive the shared in-flight promise.
 * In addition, stale data is returned immediately (0ms) while revalidating silently in background.
 */
export async function cacheGetOrFetch(key, fetcherFn, ttlMs = 5 * 60 * 1000, returnStaleImmediately = true) {
  // 1. Fresh hit from memory or localStorage (0ms)
  const cached = cacheGet(key);
  if (cached !== null && typeof cached !== 'undefined') {
    return cached;
  }

  // 2. Stale hit (0ms) - return stale data instantly while kicking off silent background revalidation
  const stale = cacheGetStale(key);
  if (stale !== null && typeof stale !== 'undefined' && returnStaleImmediately) {
    if (!_inFlightPromises.has(key)) {
      const bgPromise = (async () => {
        try {
          const fresh = await fetcherFn();
          if (fresh !== null && typeof fresh !== 'undefined') {
            cacheSet(key, fresh, ttlMs);
          }
          return fresh;
        } catch (e) {
          return stale;
        } finally {
          _inFlightPromises.delete(key);
        }
      })();
      _inFlightPromises.set(key, bgPromise);
    }
    return stale;
  }

  // 3. In-flight promise sharing (Zero duplicate network requests)
  if (_inFlightPromises.has(key)) {
    return _inFlightPromises.get(key);
  }

  // 4. Initiate single network request
  const fetchPromise = (async () => {
    try {
      const result = await fetcherFn();
      if (result !== null && typeof result !== 'undefined') {
        cacheSet(key, result, ttlMs);
      }
      return result;
    } finally {
      _inFlightPromises.delete(key);
    }
  })();

  _inFlightPromises.set(key, fetchPromise);
  return fetchPromise;
}

export function cacheGetStale(key) {
  // 1. Check memory store (even if past expiry)
  const entry = _store[key];
  if (entry && entry.data !== undefined && entry.data !== null) {
    return entry.data;
  }

  // 2. Check localStorage (even if past expiry)
  try {
    const raw = localStorage.getItem(`bh_c_${key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data !== undefined && parsed.data !== null) {
        _store[key] = { data: parsed.data, expiry: parsed.expiry || (Date.now() + 5 * 60 * 1000) };
        return parsed.data;
      }
    }
  } catch (e) {}

  return null;
}

export function cacheGet(key) {
  // 1. Try memory
  const entry = _store[key];
  if (entry) {
    if (Date.now() > entry.expiry) {
      // Kept in store for cacheGetStale fallback, but returns null for fresh cacheGet
      return null;
    } else {
      return entry.data;
    }
  }

  // 2. Try localStorage fallback (resilience against quota exhaustion & page refresh)
  try {
    const raw = localStorage.getItem(`bh_c_${key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && (!parsed.expiry || Date.now() < parsed.expiry)) {
        _store[key] = { data: parsed.data, expiry: parsed.expiry || (Date.now() + 5 * 60 * 1000) };
        return parsed.data;
      }
    }
  } catch (e) {}

  return null;
}

export function cacheSet(key, data, ttlMs = 5 * 60 * 1000) {
  const expiry = Date.now() + ttlMs;
  _store[key] = { data, expiry };
  try {
    localStorage.setItem(`bh_c_${key}`, JSON.stringify({ data, expiry }));
  } catch (e) {}
}

export function cacheInvalidate(key) {
  delete _store[key];
  try { localStorage.removeItem(`bh_c_${key}`); } catch (e) {}
}

export function cacheInvalidateCollection(collectionName) {
  const prefix = `${collectionName}_`;
  Object.keys(_store).forEach(k => {
    if (k.includes(prefix)) delete _store[k];
  });
  try {
    Object.keys(localStorage).forEach(k => {
      if (k.startsWith(`bh_c_`) && k.includes(prefix)) localStorage.removeItem(k);
    });
  } catch (e) {}
}

export function cacheRemoveDoc(collectionName, docId, matcherFn = null) {
  cacheInvalidateCollection(collectionName);
}

export function cacheUpdateDoc(collectionName, docId, updatedData) {
  cacheInvalidateCollection(collectionName);
}

export function cacheInvalidateAll() {
  Object.keys(_store).forEach(k => delete _store[k]);
  try {
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('bh_c_')) toRemove.push(k);
    }
    toRemove.forEach(k => localStorage.removeItem(k));
  } catch (e) {}
}

