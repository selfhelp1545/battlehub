import { CommunityPost as BaseCommunityPost } from '@/api/entities';
import { supabase } from '@/lib/supabaseClient';
import { cacheInvalidateCollection, cacheInvalidate } from '@/lib/cache';

// Session capability flags avoid repeated 404 RPC / 400 missing-column network errors
const _missingRpcs = new Set();
const _schemaFlags = { hasCommentsCount: null };
const _postQueues = new Map(); // postId => Promise tail (serializes mutations per post)

function markRpcSuiteMissing() {
  _missingRpcs.add('toggle_community_reaction');
  _missingRpcs.add('cast_community_vote');
  _missingRpcs.add('record_community_view');
}

function enqueuePostMutation(postId, fn) {
  const prev = _postQueues.get(postId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  _postQueues.set(postId, next);
  next.catch(() => {}).finally(() => {
    if (_postQueues.get(postId) === next) _postQueues.delete(postId);
  });
  return next;
}

function invalidatePostCaches(postId) {
  cacheInvalidateCollection('community_posts');
  if (postId) cacheInvalidate(`get_community_posts_${postId}`);
}

BaseCommunityPost.detectSchemaFromRows = function (rows) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const sample = rows[0];
  if (sample && typeof sample === 'object') {
    _schemaFlags.hasCommentsCount = Object.prototype.hasOwnProperty.call(sample, 'comments_count');
  }
};

BaseCommunityPost.toggleReaction = function (postId, userId, kind, aliasIds = []) {
  if (!postId || !userId || (kind !== 'likes' && kind !== 'dislikes')) return Promise.resolve(null);
  return enqueuePostMutation(postId, async () => {
    const idSet = new Set([userId, ...aliasIds].filter(Boolean));
    if (!_missingRpcs.has('toggle_community_reaction')) {
      try {
        const { data, error } = await supabase.rpc('toggle_community_reaction', {
          p_post_id: postId,
          p_user_id: userId,
          p_kind: kind,
        });
        if (!error && Array.isArray(data) && data[0]) {
          invalidatePostCaches(postId);
          return { likes: data[0].likes || [], dislikes: data[0].dislikes || [] };
        }
        if (error && (error.code === 'PGRST202' || error.code === '42883' || String(error.message || '').includes('Could not find the function'))) {
          markRpcSuiteMissing();
        }
      } catch {}
    }

    const { data: row, error: selErr } = await supabase
      .from('community_posts')
      .select('likes, dislikes')
      .eq('id', postId)
      .single();
    if (selErr || !row) throw selErr || new Error('Post not found');

    let likes = Array.isArray(row.likes) ? row.likes.filter(Boolean) : [];
    let dislikes = Array.isArray(row.dislikes) ? row.dislikes.filter(Boolean) : [];

    if (kind === 'likes') {
      const had = likes.some((id) => idSet.has(id));
      likes = likes.filter((id) => !idSet.has(id));
      dislikes = dislikes.filter((id) => !idSet.has(id));
      if (!had) likes.push(userId);
    } else {
      const had = dislikes.some((id) => idSet.has(id));
      dislikes = dislikes.filter((id) => !idSet.has(id));
      likes = likes.filter((id) => !idSet.has(id));
      if (!had) dislikes.push(userId);
    }

    const { error: updErr } = await supabase
      .from('community_posts')
      .update({ likes, dislikes, updated_date: new Date().toISOString() })
      .eq('id', postId);
    if (updErr) throw updErr;
    invalidatePostCaches(postId);
    return { likes, dislikes };
  });
};

BaseCommunityPost.castVote = function (postId, userId, optionIndex, isQuiz = false) {
  if (!postId || !userId) return Promise.resolve(null);
  return enqueuePostMutation(postId, async () => {
    if (!_missingRpcs.has('cast_community_vote')) {
      try {
        const { data, error } = await supabase.rpc('cast_community_vote', {
          p_post_id: postId,
          p_user_id: userId,
          p_option_index: optionIndex,
          p_is_quiz: Boolean(isQuiz),
        });
        if (!error && data && typeof data === 'object') {
          invalidatePostCaches(postId);
          return data;
        }
        if (error && (error.code === 'PGRST202' || error.code === '42883' || String(error.message || '').includes('Could not find the function'))) {
          markRpcSuiteMissing();
        }
      } catch {}
    }

    const { data: row, error: selErr } = await supabase
      .from('community_posts')
      .select('votes')
      .eq('id', postId)
      .single();
    if (selErr || !row) throw selErr || new Error('Post not found');

    const votes = { ...(row.votes || {}) };
    if (isQuiz && votes[userId] !== undefined) return votes;
    votes[userId] = optionIndex;

    const { error: updErr } = await supabase
      .from('community_posts')
      .update({ votes, updated_date: new Date().toISOString() })
      .eq('id', postId);
    if (updErr) throw updErr;
    invalidatePostCaches(postId);
    return votes;
  });
};

BaseCommunityPost.recordView = function (postId, userId, aliasIds = []) {
  if (!postId || !userId) return Promise.resolve(null);
  return enqueuePostMutation(postId, async () => {
    const idSet = new Set([userId, ...aliasIds].filter(Boolean));
    if (!_missingRpcs.has('record_community_view')) {
      try {
        const { data, error } = await supabase.rpc('record_community_view', {
          p_post_id: postId,
          p_user_id: userId,
        });
        if (!error && Array.isArray(data)) {
          invalidatePostCaches(postId);
          return data;
        }
        if (error && (error.code === 'PGRST202' || error.code === '42883' || String(error.message || '').includes('Could not find the function'))) {
          markRpcSuiteMissing();
        }
      } catch {}
    }

    const { data: row, error: selErr } = await supabase
      .from('community_posts')
      .select('viewers')
      .eq('id', postId)
      .single();
    if (selErr || !row) return null;

    const viewers = Array.isArray(row.viewers) ? row.viewers.filter(Boolean) : [];
    if (!viewers.some((id) => idSet.has(id))) {
      viewers.push(userId);
      const { error: updErr } = await supabase
        .from('community_posts')
        .update({ viewers })
        .eq('id', postId);
      if (updErr) throw updErr;
      invalidatePostCaches(postId);
    }
    return viewers;
  });
};

BaseCommunityPost.updateCommentsSafe = function (postId, transformFn) {
  if (!postId || typeof transformFn !== 'function') return Promise.resolve([]);
  return enqueuePostMutation(postId, async () => {
    const { data: row, error: selErr } = await supabase
      .from('community_posts')
      .select('*')
      .eq('id', postId)
      .single();
    if (selErr || !row) throw selErr || new Error('Post not found');

    BaseCommunityPost.detectSchemaFromRows([row]);
    const freshComments = Array.isArray(row.comments) ? row.comments : [];
    const nextComments = transformFn(freshComments);
    const count = nextComments.reduce((acc, c) => acc + 1 + (c.replies?.length || 0), 0);

    const payload = { comments: nextComments, updated_date: new Date().toISOString() };
    if (_schemaFlags.hasCommentsCount) payload.comments_count = count;

    const { error: updErr } = await supabase
      .from('community_posts')
      .update(payload)
      .eq('id', postId);
    if (updErr) throw updErr;
    invalidatePostCaches(postId);
    return nextComments;
  });
};

export const CommunityPost = BaseCommunityPost;
