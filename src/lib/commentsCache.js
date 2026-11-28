import { MediaComment as MediaCommentEntity } from "@/entities/MediaComment";
import { cacheInvalidateCollection } from "@/lib/cache";

export const _commentsCache = new Map(); // postId => sorted comments array
const _commentsInFlight = new Map(); // postId => Promise<comments[]>
const _pendingWritesByPost = new Map(); // postId => Set<Promise>

const parseDate = (d) => {
  try {
    if (!d) return 0;
    const t = new Date(d).getTime();
    return isNaN(t) ? 0 : t;
  } catch {
    return 0;
  }
};

export function computeCommentsCount(list) {
  if (!Array.isArray(list)) return 0;
  return list.reduce((acc, c) => acc + 1 + (c.replies?.length || 0), 0);
}

/** Tracks an optimistic DB mutation so background fetches never overwrite uncommitted comments/replies/deletes. */
export function trackPendingCommentWrite(postId, promise) {
  if (!postId || !promise) return promise;
  if (!_pendingWritesByPost.has(postId)) _pendingWritesByPost.set(postId, new Set());
  const set = _pendingWritesByPost.get(postId);
  set.add(promise);
  cacheInvalidateCollection("media_comments");
  Promise.resolve(promise).catch(() => {}).finally(() => {
    set.delete(promise);
    if (set.size === 0) _pendingWritesByPost.delete(postId);
  });
  return promise;
}

/** Updates RAM comment cache, clears stale entity filter cache, and notifies open views in 0ms. */
export function setCachedComments(postId, comments) {
  if (!postId) return;
  const list = Array.isArray(comments) ? comments : [];
  _commentsCache.set(postId, list);
  cacheInvalidateCollection("media_comments");
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("bh_comments_changed", {
        detail: { postId, comments: list, count: computeCommentsCount(list) },
      })
    );
  }
}

/** Fetches and caches comments newest-first, waiting for any in-flight optimistic writes first. */
export function fetchCommentsForPost(postId) {
  if (!postId) return Promise.resolve([]);
  if (_commentsInFlight.has(postId)) return _commentsInFlight.get(postId);

  const p = (async () => {
    const pendingSet = _pendingWritesByPost.get(postId);
    if (pendingSet && pendingSet.size > 0) {
      await Promise.allSettled(Array.from(pendingSet));
      cacheInvalidateCollection("media_comments");
    }

    const res = await MediaCommentEntity.filter({ post_id: postId, is_deleted: false });
    const sorted = Array.isArray(res) ? [...res] : [];
    sorted.sort((a, b) => parseDate(b.created_date) - parseDate(a.created_date));

    // Preserve any brand-new optimistic temp- comments created while the DB query was in flight
    const current = _commentsCache.get(postId) || [];
    const activeTemps = current.filter(
      (c) => String(c.id).startsWith("temp-") && !sorted.some((s) => s.text === c.text && s.user_id === c.user_id)
    );
    const merged = activeTemps.length > 0 ? [...activeTemps, ...sorted] : sorted;
    setCachedComments(postId, merged);
    return merged;
  })().finally(() => {
    _commentsInFlight.delete(postId);
  });

  _commentsInFlight.set(postId, p);
  return p;
}
