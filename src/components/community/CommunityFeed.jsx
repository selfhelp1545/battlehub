import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { CommunityPost } from '@/entities/CommunityPost';
import { User } from '@/entities/User';
import { useAuth } from '@/lib/AuthContext';
import { supabase } from '@/lib/supabaseClient';
import { Loader2, ThumbsUp, ThumbsDown, MessageSquare, MoreVertical, Plus, Image as ImageIcon, CheckCircle, XCircle, X, Flag, Trash2, Send, Heart, Eye, EyeOff, Ban, Pin, Check, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, RefreshCw, Share2, Copy } from 'lucide-react';
import CreatePostModal from './CreatePostModal';
import { CommunityFeedSkeleton } from '@/components/SkeletonLoader';
import MediaShareDrawer from '../media/MediaShareDrawer';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { createPageUrl } from '@/utils';
import { getAllUserIds } from '@/lib/utils';
import { Report, Follower, Channel } from '@/api/entities';
import PlayerProfile from '@/pages/PlayerProfile';
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { createPortal } from 'react-dom';
import { formatDistanceToNow } from 'date-fns';
import { containsProfanity } from '@/utils/profanityFilter';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Module-level in-memory RAM caches for 0ms navigation & zero duplicate queries
let ramCommunityPosts = null;
let ramCommunityLastFetchedAt = 0;
const RAM_COMMUNITY_TTL = 30000;
const CHANNELS_CACHE_KEY = 'bh_community_channels_cache';
const FOLLOWS_CACHE_PREFIX = 'bh_community_follows_cache_';
const _channelCache = new Map(); // authorId => channel object | null
const _followsCache = new Map(); // userId => { [authorId]: followId }

const getInitialCachedUser = () => {
  try {
    const raw = localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('bh_cached_profile_v2');
    if (raw && raw !== 'null' && raw !== 'undefined') {
      const parsed = JSON.parse(raw);
      if (parsed?.id) return parsed;
    }
  } catch {}
  return null;
};

const getInitialChannelsMap = () => {
  const merged = {};
  try {
    const raw = localStorage.getItem(CHANNELS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') Object.assign(merged, parsed);
    }
  } catch {}
  _channelCache.forEach((v, k) => { if (v) merged[k] = v; });
  return merged;
};

const persistChannelsMap = (entriesObj) => {
  try {
    const prevRaw = localStorage.getItem(CHANNELS_CACHE_KEY);
    const prev = prevRaw ? JSON.parse(prevRaw) : {};
    const merged = { ...(prev && typeof prev === 'object' ? prev : {}) };
    Object.entries(entriesObj || {}).forEach(([k, ch]) => {
      if (k && ch) {
        merged[k] = {
          id: ch.id,
          owner_id: ch.owner_id,
          user_id: ch.user_id,
          name: ch.name,
          logo_url: typeof ch.logo_url === 'string' && ch.logo_url.length < 1024 ? ch.logo_url : ''
        };
      }
    });
    const keys = Object.keys(merged);
    if (keys.length > 100) {
      keys.slice(0, keys.length - 100).forEach((k) => delete merged[k]);
    }
    localStorage.setItem(CHANNELS_CACHE_KEY, JSON.stringify(merged));
  } catch {}
};

const getInitialFollowsMap = (uid) => {
  if (!uid) return {};
  if (_followsCache.has(uid)) return _followsCache.get(uid) || {};
  try {
    const raw = localStorage.getItem(`${FOLLOWS_CACHE_PREFIX}${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        _followsCache.set(uid, parsed);
        return parsed;
      }
    }
  } catch {}
  return {};
};

const persistFollowsMap = (uid, mapObj) => {
  if (!uid || !mapObj) return;
  _followsCache.set(uid, mapObj);
  try {
    localStorage.setItem(`${FOLLOWS_CACHE_PREFIX}${uid}`, JSON.stringify(mapObj));
  } catch {}
};

const sortCommunityPosts = (list) => {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => {
    if (a.is_pinned && !b.is_pinned) return -1;
    if (!a.is_pinned && b.is_pinned) return 1;
    return new Date(b.created_date || 0).getTime() - new Date(a.created_date || 0).getTime();
  });
};

const sanitizePostsForStorage = (list) => {
  return (list || []).slice(0, 30).map((p) => {
    if (!p || typeof p !== 'object') return p;
    const copy = { ...p };
    if (typeof copy.image_url === 'string' && copy.image_url.startsWith('data:') && copy.image_url.length > 2048) {
      copy.image_url = '';
    }
    if (typeof copy.author_avatar === 'string' && copy.author_avatar.startsWith('data:') && copy.author_avatar.length > 2048) {
      copy.author_avatar = '';
    }
    return copy;
  });
};

const getInitialCachedPosts = () => {
  if (Array.isArray(ramCommunityPosts) && ramCommunityPosts.length > 0) {
    return ramCommunityPosts;
  }
  try {
    const bus = typeof window !== 'undefined' ? window.__BH_PREFETCH_BUS__?.get('community_posts') : null;
    if (Array.isArray(bus) && bus.length > 0) {
      ramCommunityPosts = sortCommunityPosts(bus);
      return ramCommunityPosts;
    }
    const sessRaw = sessionStorage.getItem('bh_community_posts_cache');
    if (sessRaw) {
      const sess = JSON.parse(sessRaw);
      if (Array.isArray(sess) && sess.length > 0) {
        ramCommunityPosts = sortCommunityPosts(sess);
        return ramCommunityPosts;
      }
    }
    const local = JSON.parse(localStorage.getItem('bh_community_posts_cache') || '[]');
    if (Array.isArray(local) && local.length > 0) {
      ramCommunityPosts = sortCommunityPosts(local);
      return ramCommunityPosts;
    }
  } catch {}
  return [];
};

const syncCommunityCache = (list) => {
  if (!Array.isArray(list)) return;
  ramCommunityPosts = list;
  ramCommunityLastFetchedAt = Date.now();
  if (typeof window !== 'undefined') window.__BH_COMMUNITY_FETCHED_AT__ = ramCommunityLastFetchedAt;
  try {
    const compact = sanitizePostsForStorage(list);
    sessionStorage.setItem('bh_community_posts_cache', JSON.stringify(compact));
    localStorage.setItem('bh_community_posts_cache', JSON.stringify(compact));
    if (typeof window !== 'undefined' && window.__BH_PREFETCH_BUS__) {
      window.__BH_PREFETCH_BUS__.set('community_posts', compact);
    }
  } catch {}
};

const safeFormatDistance = (d) => {
  try {
    if (!d) return "Unknown";
    const dateObj = new Date(d);
    if (isNaN(dateObj.getTime())) return "Unknown";
    return formatDistanceToNow(dateObj, { addSuffix: true });
  } catch (e) {
    return "Unknown";
  }
};

const formatShortPostDate = (d) => {
  try {
    if (!d) return "Just now";
    const dateObj = new Date(d);
    if (isNaN(dateObj.getTime())) return "Just now";
    const diffSec = Math.floor((Date.now() - dateObj.getTime()) / 1000);
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays < 7) return `${diffDays}d`;
    const sameYear = dateObj.getFullYear() === new Date().getFullYear();
    return dateObj.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  } catch {
    return "Just now";
  }
};

const renderPostText = (text) => {
  if (!text) return null;
  return text.split(/((?:#|@)[A-Za-z0-9_]+)/g).map((part, idx) =>
    part.startsWith('#') || part.startsWith('@') ? (
      <span key={idx} className="text-[#F35F03] font-semibold">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
};

const getPostImages = (post) => {
  if (Array.isArray(post?.image_urls) && post.image_urls.length > 0) {
    return post.image_urls.filter(Boolean);
  }
  const isPollOrQuiz = post?.type?.includes('poll') || post?.type === 'quiz';
  if (!isPollOrQuiz) {
    if (Array.isArray(post?.options) && post.options.length > 0) {
      const urls = post.options
        .map((item) => (typeof item === 'string' ? item : item?.image_url || item?.url))
        .filter((u) => typeof u === 'string' && u.trim().length > 0);
      if (urls.length > 0) return urls;
    }
    if (Array.isArray(post?.options?.image_urls) && post.options.image_urls.length > 0) {
      return post.options.image_urls.filter(Boolean);
    }
  }
  if (post?.image_url) {
    if (typeof post.image_url === 'string' && post.image_url.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(post.image_url);
        if (Array.isArray(parsed)) return parsed.filter(Boolean);
      } catch {}
    }
    return [post.image_url];
  }
  return [];
};

function PostImageCarousel({ images, onImageClick }) {
  const trackRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const handleScroll = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    const clamped = Math.max(0, Math.min(images.length - 1, idx));
    if (clamped !== activeIndex) {
      setActiveIndex(clamped);
    }
  };

  const scrollToIndex = (idx) => {
    const el = trackRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(images.length - 1, idx));
    setActiveIndex(clamped);
    el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
  };

  return (
    <div className="mx-3 sm:mx-4 mb-1.5">
      <div className="relative rounded-xl overflow-hidden border border-white/[0.08] bg-zinc-950 group">
        <div
          ref={trackRef}
          onScroll={handleScroll}
          className="flex overflow-x-auto snap-x snap-mandatory scroll-smooth overscroll-x-contain no-scrollbar"
        >
          {images.map((imgUrl, idx) => (
            <div key={idx} className="w-full min-w-full shrink-0 snap-center snap-always bg-zinc-950">
              <img
                src={imgUrl}
                alt={`Post ${idx + 1}`}
                draggable={false}
                onClick={() => onImageClick(idx)}
                className="w-full h-[340px] sm:h-[430px] object-cover cursor-pointer select-none"
              />
            </div>
          ))}
        </div>

        {/* Instagram top-right slide counter pill */}
        <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10 text-white text-[11px] font-bold pointer-events-none">
          {activeIndex + 1}/{images.length}
        </div>

        {/* Left / Right chevron controls */}
        {activeIndex > 0 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); scrollToIndex(activeIndex - 1); }}
            aria-label="Previous photo"
            className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15 backdrop-blur-sm absolute left-2.5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
        {activeIndex < images.length - 1 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); scrollToIndex(activeIndex + 1); }}
            aria-label="Next photo"
            className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15 backdrop-blur-sm absolute right-2.5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Instagram pagination dots below image */}
      <div className="flex items-center justify-center gap-1.5 pt-2 pb-0.5">
        {images.map((_, idx) => (
          <button
            key={idx}
            type="button"
            onClick={(e) => { e.stopPropagation(); scrollToIndex(idx); }}
            aria-label={`Slide ${idx + 1}`}
            className={`rounded-full transition-all duration-200 cursor-pointer ${
              idx === activeIndex
                ? 'w-2 h-2 bg-[#F35F03]'
                : 'w-1.5 h-1.5 bg-zinc-600 hover:bg-zinc-400'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

const getPostCommentCount = (post) => {
  const list = Array.isArray(post?.comments) ? post.comments : [];
  return list.reduce((acc, c) => acc + 1 + (c.replies?.length || 0), 0);
};

const hasUserIdMatch = (arr, uid, idSet) => {
  if (!Array.isArray(arr) || (!uid && (!idSet || idSet.size === 0))) return false;
  return arr.some((id) => id === uid || idSet?.has(id));
};

function PostImpressionObserver({ post, user, onVisible }) {
  const sentinelRef = useRef(null);
  const onVisibleRef = useRef(onVisible);
  onVisibleRef.current = onVisible;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !user?.id || !post?.id) return undefined;
    let timer = null;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          if (!timer) {
            timer = setTimeout(() => {
              timer = null;
              onVisibleRef.current?.(post);
            }, 400);
          }
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [post?.id, user?.id]);

  return <div ref={sentinelRef} className="w-full h-[1px] pointer-events-none" aria-hidden="true" />;
}

export default function CommunityFeed() {
  const { user: authUser } = useAuth();
  const [posts, setPosts] = useState(() => getInitialCachedPosts());
  const postsRef = useRef(posts);
  postsRef.current = posts;
  const reactionSeqRef = useRef({}); // postId => latest monotonic mutation id
  const [loading, setLoading] = useState(() => getInitialCachedPosts().length === 0);
  const [user, setUser] = useState(() => authUser || getInitialCachedUser());
  const [channelsMap, setChannelsMap] = useState(() => getInitialChannelsMap());
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();

  // New UI states
  const [activeTab, setActiveTab] = useState('all');
  const [follows, setFollows] = useState(() => getInitialFollowsMap((authUser || getInitialCachedUser())?.id));
  const [activeMenuPostId, setActiveMenuPostId] = useState(null);
  const [fullscreenImage, setFullscreenImage] = useState(null); // { urls: string[], index: number }
  const fullscreenTouchStartX = useRef(null);
  const [activeCommentPost, setActiveCommentPost] = useState(null);
  const [newComment, setNewComment] = useState("");
  const [sendingComment, setSendingComment] = useState(false);
  const [viewProfileId, setViewProfileId] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [expandedReplies, setExpandedReplies] = useState({});
  const [expandedTexts, setExpandedTexts] = useState({});
  const [sharePost, setSharePost] = useState(null);
  const [verifiedUserIds, setVerifiedUserIds] = useState(() => new Set());
  const [hiddenPostIds, setHiddenPostIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('bh_hidden_community_posts') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [blockedUserIds, setBlockedUserIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('bh_blocked_community_users') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [reportingPostId, setReportingPostId] = useState(null);
  const [reportReason, setReportReason] = useState("");
  const [isReporting, setIsReporting] = useState(false);
  const [deleteConfirmPostId, setDeleteConfirmPostId] = useState(null);
  const viewedSessionRef = useRef(new Set());
  const isAdmin = user?.role === 'admin' || user?.email === 'shopecdiv@gmail.com';

  const toggleReplies = (commentId) => {
    setExpandedReplies(prev => ({
      ...prev,
      [commentId]: !prev[commentId]
    }));
  };

  useEffect(() => {
    if (authUser?.id) {
      setUser(prev => prev?.id === authUser.id ? { ...prev, ...authUser } : authUser);
    }
  }, [authUser]);

  useEffect(() => {
    const cachedUid = user?.id;
    if (cachedUid) {
      loadFollows(cachedUid);
    }
    User.me().then(u => {
      if (u) {
        setUser(u);
        if (u.id !== cachedUid) loadFollows(u.id);
        fetchChannelsForPosts([{ author_id: u.id }]);
      }
    }).catch(() => {
      if (!cachedUid) setUser(null);
    });
    loadPosts(false);
    Promise.all([
      User.filter({ role: 'admin' }).catch(() => []),
      User.filter({ is_verified: true }).catch(() => [])
    ]).then(([admins, verified]) => {
      const vIds = new Set([
        ...(admins || []).map(u => String(u.id)).filter(Boolean),
        ...(verified || []).map(u => String(u.id)).filter(Boolean),
      ]);
      if (vIds.size > 0) setVerifiedUserIds(vIds);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!fullscreenImage) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setFullscreenImage(null);
      } else if (e.key === 'ArrowRight' && fullscreenImage.urls?.length > 1) {
        setFullscreenImage(prev => prev ? { ...prev, index: (prev.index + 1) % prev.urls.length } : prev);
      } else if (e.key === 'ArrowLeft' && fullscreenImage.urls?.length > 1) {
        setFullscreenImage(prev => prev ? { ...prev, index: (prev.index - 1 + prev.urls.length) % prev.urls.length } : prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenImage]);

  useEffect(() => {
    const isModalOpen = Boolean(activeCommentPost || isCreateModalOpen || fullscreenImage || sharePost);
    if (!isModalOpen) return;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, [activeCommentPost, isCreateModalOpen, fullscreenImage, sharePost]);

  // Revalidate feed cleanly on GlobalPullToRefresh when Community tab is active
  useEffect(() => {
    const onAppRefresh = () => {
      if (typeof window !== 'undefined' && !window.location.pathname.toLowerCase().includes('community')) {
        return;
      }
      loadPosts(true);
      if (user?.id) loadFollows(user.id);
    };
    window.addEventListener('bh_app_refresh', onAppRefresh);
    window.addEventListener('bh_reload_data', onAppRefresh);
    return () => {
      window.removeEventListener('bh_app_refresh', onAppRefresh);
      window.removeEventListener('bh_reload_data', onAppRefresh);
    };
  }, [user?.id]);

  // Cross-tab Follow sync (matches Watch Reels & Videos)
  useEffect(() => {
    const onFollowSync = (e) => {
      const { targetId, followId } = e?.detail || {};
      if (!targetId) return;
      setFollows(prev => {
        const next = { ...prev };
        if (followId) next[targetId] = followId;
        else delete next[targetId];
        if (user?.id) persistFollowsMap(user.id, next);
        return next;
      });
    };
    window.addEventListener('bh_follow_changed', onFollowSync);
    return () => window.removeEventListener('bh_follow_changed', onFollowSync);
  }, [user?.id]);

  const loadFollows = async (userId) => {
    if (!userId) return;
    const cached = getInitialFollowsMap(userId);
    if (Object.keys(cached).length > 0) {
      setFollows(cached);
    }
    try {
      const myFollows = await Follower.filter({ follower_id: userId });
      const followsMap = {};
      (myFollows || []).forEach(f => {
        followsMap[f.following_id] = f.id;
      });
      persistFollowsMap(userId, followsMap);
      setFollows(followsMap);
    } catch(e) {}
  };

  const fetchChannelsForPosts = async (postsList) => {
    try {
      const authorIds = [...new Set((postsList || []).map(p => p.author_id).filter(Boolean))];
      const missingIds = authorIds.filter(id => !_channelCache.has(id));
      if (missingIds.length === 0) return;

      const cMap = {};
      // Single batched Supabase lookup instead of N separate Channel.filter queries
      const quoted = missingIds.map(id => `"${String(id).replace(/"/g, '')}"`).join(',');
      const { data } = await supabase
        .from('channels')
        .select('*')
        .or(`owner_id.in.(${quoted}),user_id.in.(${quoted})`);

      missingIds.forEach(id => _channelCache.set(id, null));
      (data || []).forEach(ch => {
        const owner = ch.owner_id || ch.user_id;
        if (owner) {
          _channelCache.set(owner, ch);
          cMap[owner] = ch;
        }
        if (ch.user_id && ch.user_id !== owner) {
          _channelCache.set(ch.user_id, ch);
          cMap[ch.user_id] = ch;
        }
      });
      if (Object.keys(cMap).length > 0) {
        persistChannelsMap(cMap);
        setChannelsMap(prev => ({ ...prev, ...cMap }));
      }
    } catch(e) {}
  };

  const loadPosts = async (force = false) => {
    const hasCache = (ramCommunityPosts && ramCommunityPosts.length > 0) || (postsRef.current && postsRef.current.length > 0);
    if (!hasCache) setLoading(true);

    // Silent return if already fetched cleanly in current session within TTL and not forced
    if (!force && ramCommunityLastFetchedAt > 0 && ramCommunityPosts && (Date.now() - ramCommunityLastFetchedAt < RAM_COMMUNITY_TTL)) {
      setLoading(false);
      fetchChannelsForPosts(ramCommunityPosts);
      return;
    }

    try {
      let fetchedPosts = [];
      let bootRes = null;
      if (!force && typeof window !== 'undefined' && window.__BH_BOOT_COMMUNITY_PROMISE__) {
        const bp = window.__BH_BOOT_COMMUNITY_PROMISE__;
        window.__BH_BOOT_COMMUNITY_PROMISE__ = null;
        bootRes = await bp.catch(() => null);
      }

      const res = bootRes && !bootRes.error && Array.isArray(bootRes.data)
        ? bootRes
        : await supabase
            .from('community_posts')
            .select('*')
            .order('created_date', { ascending: false })
            .limit(50);

      if (!res?.error && Array.isArray(res?.data)) {
        CommunityPost.detectSchemaFromRows?.(res.data);
        fetchedPosts = res.data;
      } else {
        fetchedPosts = await CommunityPost.filter({}, "-created_date", 50);
      }
      const topPosts = sortCommunityPosts(fetchedPosts).slice(0, 50);
      syncCommunityCache(topPosts);
      setPosts(topPosts);
      fetchChannelsForPosts(topPosts);
    } catch (e) {
      console.error("Error loading community posts", e);
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadPosts(true);
    setRefreshing(false);
  };



  const handleFollowToggle = async (authorId) => {
    if (!user) { toast.error("Please login to follow"); return; }
    const prevFollowId = follows[authorId] || null;
    try {
      if (prevFollowId) {
        setFollows(prev => {
          const next = { ...prev };
          delete next[authorId];
          persistFollowsMap(user.id, next);
          return next;
        });
        window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: authorId, followId: null } }));
        if (prevFollowId !== 'pending') {
          await Follower.delete(prevFollowId);
        } else {
          const existing = await Follower.filter({ follower_id: user.id, following_id: authorId });
          if (existing?.length > 0) await Follower.delete(existing[0].id);
        }
      } else {
        setFollows(prev => {
          const next = { ...prev, [authorId]: 'pending' };
          persistFollowsMap(user.id, next);
          return next;
        });
        window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: authorId, followId: 'pending' } }));
        const existing = await Follower.filter({ follower_id: user.id, following_id: authorId });
        if (existing && existing.length > 0) {
          setFollows(prev => {
            const next = { ...prev, [authorId]: existing[0].id };
            persistFollowsMap(user.id, next);
            return next;
          });
          window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: authorId, followId: existing[0].id } }));
          return;
        }
        const newFollow = await Follower.create({
          follower_id: user.id,
          following_id: authorId
        });
        const newId = newFollow?.id || 'followed';
        setFollows(prev => {
          const next = { ...prev, [authorId]: newId };
          persistFollowsMap(user.id, next);
          return next;
        });
        window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: authorId, followId: newId } }));
      }
    } catch (e) {
      setFollows(prev => {
        const next = { ...prev };
        if (prevFollowId) next[authorId] = prevFollowId;
        else delete next[authorId];
        persistFollowsMap(user.id, next);
        return next;
      });
      toast.error("Failed to update follow");
      console.error(e);
    }
  };

  const handlePin = async (post) => {
    if (!isAdmin) return;
    const prevPosts = posts;
    const nextPinned = !post.is_pinned;
    const nextPosts = sortCommunityPosts(prevPosts.map(p => p.id === post.id ? { ...p, is_pinned: nextPinned } : p));
    setPosts(nextPosts);
    syncCommunityCache(nextPosts);
    setActiveMenuPostId(null);
    toast.success(nextPinned ? "Post pinned" : "Post unpinned");
    try {
      await CommunityPost.update(post.id, { is_pinned: nextPinned });
    } catch (e) {
      setPosts(prevPosts);
      syncCommunityCache(prevPosts);
      toast.error("Failed to update pin");
      console.error(e);
    }
  };

  const handleLike = async (post) => {
    if (!user) { toast.error("Please login to like"); return; }
    handleViewPost(post);
    const seq = (reactionSeqRef.current[post.id] || 0) + 1;
    reactionSeqRef.current[post.id] = seq;

    const aliasArr = Array.from(myUserIds);
    const prevPosts = postsRef.current;
    const isLiked = hasUserIdMatch(post.likes, user.id, myUserIds);
    const newLikes = isLiked
      ? (post.likes || []).filter(id => id !== user.id && !myUserIds.has(id))
      : [...(post.likes || []).filter(id => !myUserIds.has(id)), user.id];
    const newDislikes = (post.dislikes || []).filter(id => id !== user.id && !myUserIds.has(id));

    const nextPosts = prevPosts.map(p => p.id === post.id ? { ...p, likes: newLikes, dislikes: newDislikes } : p);
    setPosts(nextPosts);
    syncCommunityCache(nextPosts);
    try {
      const synced = await CommunityPost.toggleReaction(post.id, user.id, 'likes', aliasArr);
      if (synced && reactionSeqRef.current[post.id] === seq) {
        setPosts(cur => {
          const updated = cur.map(p => p.id === post.id ? { ...p, likes: synced.likes, dislikes: synced.dislikes } : p);
          syncCommunityCache(updated);
          return updated;
        });
      }
    } catch (e) {
      if (reactionSeqRef.current[post.id] === seq) {
        setPosts(prevPosts);
        syncCommunityCache(prevPosts);
      }
      toast.error("Failed to update like");
    }
  };

  const handleDislike = async (post) => {
    if (!user) { toast.error("Please login to dislike"); return; }
    handleViewPost(post);
    const seq = (reactionSeqRef.current[post.id] || 0) + 1;
    reactionSeqRef.current[post.id] = seq;

    const aliasArr = Array.from(myUserIds);
    const prevPosts = postsRef.current;
    const isDisliked = hasUserIdMatch(post.dislikes, user.id, myUserIds);
    const newDislikes = isDisliked
      ? (post.dislikes || []).filter(id => id !== user.id && !myUserIds.has(id))
      : [...(post.dislikes || []).filter(id => !myUserIds.has(id)), user.id];
    const newLikes = (post.likes || []).filter(id => id !== user.id && !myUserIds.has(id));

    const nextPosts = prevPosts.map(p => p.id === post.id ? { ...p, dislikes: newDislikes, likes: newLikes } : p);
    setPosts(nextPosts);
    syncCommunityCache(nextPosts);
    try {
      const synced = await CommunityPost.toggleReaction(post.id, user.id, 'dislikes', aliasArr);
      if (synced && reactionSeqRef.current[post.id] === seq) {
        setPosts(cur => {
          const updated = cur.map(p => p.id === post.id ? { ...p, likes: synced.likes, dislikes: synced.dislikes } : p);
          syncCommunityCache(updated);
          return updated;
        });
      }
    } catch (e) {
      if (reactionSeqRef.current[post.id] === seq) {
        setPosts(prevPosts);
        syncCommunityCache(prevPosts);
      }
      toast.error("Failed to update dislike");
    }
  };

  const handleVote = async (post, optionIndex) => {
    if (!user) { toast.error("Please login to vote"); return; }
    handleViewPost(post);

    // Block changing vote if it's a quiz and already voted
    if (post.type === 'quiz' && post.votes && post.votes[user.id] !== undefined) {
      return;
    }

    const seq = (reactionSeqRef.current[post.id] || 0) + 1;
    reactionSeqRef.current[post.id] = seq;
    const prevPosts = postsRef.current;
    const newVotes = { ...(post.votes || {}), [user.id]: optionIndex };
    const nextPosts = prevPosts.map(p => p.id === post.id ? { ...p, votes: newVotes } : p);
    setPosts(nextPosts);
    syncCommunityCache(nextPosts);

    try {
      const syncedVotes = await CommunityPost.castVote(post.id, user.id, optionIndex, post.type === 'quiz');
      if (syncedVotes && reactionSeqRef.current[post.id] === seq) {
        setPosts(cur => {
          const updated = cur.map(p => p.id === post.id ? { ...p, votes: syncedVotes } : p);
          syncCommunityCache(updated);
          return updated;
        });
      }
    } catch (e) {
      if (reactionSeqRef.current[post.id] === seq) {
        setPosts(prevPosts);
        syncCommunityCache(prevPosts);
      }
      toast.error("Failed to record vote");
    }
  };

  const handleDelete = (postId) => {
    setActiveMenuPostId(null);
    setDeleteConfirmPostId(postId);
  };

  const confirmDeletePost = async () => {
    const postId = deleteConfirmPostId;
    if (!postId) return;
    setDeleteConfirmPostId(null);
    const prevPosts = posts;
    const nextPosts = prevPosts.filter(p => p.id !== postId);
    setPosts(nextPosts);
    syncCommunityCache(nextPosts);
    toast.success("Post deleted");
    try {
      await CommunityPost.delete(postId);
    } catch (e) {
      setPosts(prevPosts);
      syncCommunityCache(prevPosts);
      toast.error("Failed to delete post");
    }
  };

  const handleReport = (postId) => {
    setActiveMenuPostId(null);
    if (!user) { toast.error("Please login to report"); return; }
    setReportReason("");
    setReportingPostId(postId);
  };

  const submitPostReport = async () => {
    if (!reportingPostId || !reportReason.trim() || isReporting) return;
    setIsReporting(true);
    try {
      const post = posts.find(p => p.id === reportingPostId);
      const evidence_urls = [...getPostImages(post)];
      if (Array.isArray(post?.options)) {
        post.options.forEach(opt => {
          if (opt && typeof opt === 'object' && opt.image_url) evidence_urls.push(opt.image_url);
        });
      }

      await Report.create({
        type: 'community_post',
        target_id: reportingPostId,
        reporter_id: user.id,
        reporter_ign: user.ign || user.full_name || 'User',
        reported_user_id: post?.author_id || 'unknown',
        reported_ign: post?.author_name || post?.author_ign || 'Unknown User',
        reason: "Community Post Violation",
        description: `Reason: ${reportReason.trim()}\nPost Content: ${post?.text || 'Image/Poll Post'}`,
        evidence_urls,
        status: 'Pending',
        created_date: new Date().toISOString()
      });
      toast.success("Post reported to admins for review.");
      setReportingPostId(null);
      setReportReason("");
    } catch (e) {
      console.error("Failed to report", e);
      toast.error("Failed to submit report");
    } finally {
      setIsReporting(false);
    }
  };

  const renderCommentText = (text) => {
    if (!text) return null;
    const parts = text.split(/(@\S+)/g);
    return parts.map((part, i) => {
      if (part.startsWith('@')) return <span key={i} className="text-[#F35F03] font-medium">{part}</span>;
      return <span key={i}>{part}</span>;
    });
  };

  const applyCommentsLocal = (postId, newComments) => {
    const count = newComments.reduce((acc, c) => acc + 1 + (c.replies?.length || 0), 0);
    setPosts(prev => {
      const updated = prev.map(p => p.id === postId ? { ...p, comments: newComments, comments_count: count } : p);
      syncCommunityCache(updated);
      return updated;
    });
    setActiveCommentPost(prev => prev && prev.id === postId ? ({ ...prev, comments: newComments }) : prev);
  };

  const handleSendComment = async (e) => {
    e.preventDefault();
    if (!user) { toast.error("Please login to comment"); return; }
    if (!newComment.trim() || !activeCommentPost) return;

    if (containsProfanity(newComment)) {
      toast.error("Inappropriate language detected. Please modify your text.");
      return;
    }

    const currentPost = postsRef.current.find(p => p.id === activeCommentPost.id) || activeCommentPost;
    handleViewPost(currentPost);
    const postId = currentPost.id;
    const replyTarget = replyingTo;
    const prevComments = currentPost.comments || [];
    const myChannel = channelsMap[user.id];
    const commentData = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      username: myChannel?.name || user.ign || user.full_name || 'Player',
      avatar: myChannel?.logo_url || user.avatar_url || '',
      text: newComment.trim(),
      created_date: new Date().toISOString(),
      likes: [],
      replies: []
    };

    const nextComments = replyTarget
      ? prevComments.map(c => c.id === replyTarget.id ? { ...c, replies: [...(c.replies || []), commentData] } : c)
      : [commentData, ...prevComments];

    // 0ms optimistic render (newest comment on top, reply auto-expanded)
    applyCommentsLocal(postId, nextComments);
    if (replyTarget) {
      setExpandedReplies(prev => ({ ...prev, [replyTarget.id]: true }));
    }
    setNewComment("");
    setReplyingTo(null);

    try {
      const synced = await CommunityPost.updateCommentsSafe(postId, (fresh) =>
        replyTarget
          ? fresh.map(c => c.id === replyTarget.id ? { ...c, replies: [...(c.replies || []), commentData] } : c)
          : [commentData, ...fresh]
      );
      applyCommentsLocal(postId, synced);
    } catch (err) {
      applyCommentsLocal(postId, prevComments);
      toast.error("Failed to send comment");
    }
  };

  const handleLikeComment = async (comment) => {
    if (!user) { toast.error("Please login to like"); return; }
    if (!activeCommentPost) return;
    const currentPost = postsRef.current.find(p => p.id === activeCommentPost.id) || activeCommentPost;
    const postId = currentPost.id;
    const prevComments = currentPost.comments || [];
    const isLiked = hasUserIdMatch(comment.likes, user.id, myUserIds);
    const newLikes = isLiked
      ? (comment.likes || []).filter(id => id !== user.id && !myUserIds.has(id))
      : [...(comment.likes || []).filter(id => !myUserIds.has(id)), user.id];

    const nextComments = prevComments.map(c => c.id === comment.id ? { ...c, likes: newLikes } : c);
    applyCommentsLocal(postId, nextComments);
    try {
      await CommunityPost.updateCommentsSafe(postId, (fresh) =>
        fresh.map(c => {
          if (c.id !== comment.id) return c;
          const had = hasUserIdMatch(c.likes, user.id, myUserIds);
          const likes = had
            ? (c.likes || []).filter(id => id !== user.id && !myUserIds.has(id))
            : [...(c.likes || []).filter(id => !myUserIds.has(id)), user.id];
          return { ...c, likes };
        })
      );
    } catch (err) {
      applyCommentsLocal(postId, prevComments);
    }
  };

  const handleDeleteComment = async (commentId) => {
    if (!user || !activeCommentPost) return;
    const currentPost = postsRef.current.find(p => p.id === activeCommentPost.id) || activeCommentPost;
    const postId = currentPost.id;
    const prevComments = currentPost.comments || [];
    const nextComments = prevComments.filter(c => c.id !== commentId);
    applyCommentsLocal(postId, nextComments);
    try {
      const synced = await CommunityPost.updateCommentsSafe(postId, (fresh) =>
        fresh.filter(c => c.id !== commentId)
      );
      applyCommentsLocal(postId, synced);
    } catch (err) {
      applyCommentsLocal(postId, prevComments);
      toast.error("Failed to delete comment");
    }
  };

  const handleLikeReply = async (commentId, replyId) => {
    if (!user) { toast.error("Please login to like"); return; }
    if (!activeCommentPost) return;
    const currentPost = postsRef.current.find(p => p.id === activeCommentPost.id) || activeCommentPost;
    const postId = currentPost.id;
    const prevComments = currentPost.comments || [];

    const transform = (list) => list.map(c => {
      if (c.id !== commentId) return c;
      const newReplies = (c.replies || []).map(r => {
        if (r.id !== replyId) return r;
        const isLiked = hasUserIdMatch(r.likes, user.id, myUserIds);
        const newLikes = isLiked
          ? (r.likes || []).filter(id => id !== user.id && !myUserIds.has(id))
          : [...(r.likes || []).filter(id => !myUserIds.has(id)), user.id];
        return { ...r, likes: newLikes };
      });
      return { ...c, replies: newReplies };
    });

    applyCommentsLocal(postId, transform(prevComments));
    try {
      await CommunityPost.updateCommentsSafe(postId, transform);
    } catch (err) {
      applyCommentsLocal(postId, prevComments);
    }
  };

  const handleDeleteReply = async (commentId, replyId) => {
    if (!user || !activeCommentPost) return;
    const currentPost = postsRef.current.find(p => p.id === activeCommentPost.id) || activeCommentPost;
    const postId = currentPost.id;
    const prevComments = currentPost.comments || [];
    const transform = (list) => list.map(c =>
      c.id === commentId ? { ...c, replies: (c.replies || []).filter(r => r.id !== replyId) } : c
    );
    applyCommentsLocal(postId, transform(prevComments));
    try {
      const synced = await CommunityPost.updateCommentsSafe(postId, transform);
      applyCommentsLocal(postId, synced);
    } catch (err) {
      applyCommentsLocal(postId, prevComments);
      toast.error("Failed to delete reply");
    }
  };

  const navigateToProfile = (userId) => {
    if (user && userId === user.id) return; // Prevent clicking on own profile
    setViewProfileId(userId);
  };

  const renderPollOptions = (post) => {
    const hasVoted = user && post.votes && post.votes[user.id] !== undefined;
    const totalVotes = Object.keys(post.votes || {}).length;
    const userVote = hasVoted ? post.votes[user.id] : null;

    if (post.type === 'text_poll' || post.type === 'quiz') {
      return (
        <div className="px-3 pb-2 space-y-1.5 mt-1.5">
          {post.options?.map((opt, idx) => {
            const votesForOption = Object.values(post.votes || {}).filter(v => v === idx).length;
            const percentage = totalVotes === 0 ? 0 : Math.round((votesForOption / totalVotes) * 100);
            
            let isCorrect = false;
            let isWrongPick = false;
            let bgColor = "bg-zinc-900/70";
            let barColor = "bg-zinc-700/80";
            
            if (post.type === 'quiz' && hasVoted) {
              isCorrect = idx === post.correct_answer_index || opt.is_correct === true;
              isWrongPick = userVote === idx && !isCorrect;
              if (isCorrect) {
                bgColor = "bg-green-900/30";
                barColor = "bg-green-600/50";
              } else if (isWrongPick) {
                bgColor = "bg-red-900/30";
                barColor = "bg-red-600/50";
              }
            } else if (hasVoted && userVote === idx) {
              bgColor = "bg-[#F35F03]/15";
              barColor = "bg-[#F35F03]/40";
            }

            return (
              <div 
                key={idx} 
                onClick={() => handleVote(post, idx)}
                className={`relative overflow-hidden rounded-lg border ${hasVoted ? (userVote === idx ? 'border-[#F35F03]/40' : 'border-white/[0.06]') : 'border-white/10 hover:border-white/25 cursor-pointer'} ${bgColor} min-h-[36px] flex items-center px-3 transition-colors`}
              >
                {hasVoted && (
                  <div className={`absolute top-0 left-0 h-full ${barColor} transition-all duration-500`} style={{ width: `${percentage}%` }} />
                )}
                <div className="relative z-10 flex justify-between w-full items-center text-[13px] font-medium text-zinc-200">
                  <div className="flex items-center gap-2 select-text">
                    {opt.text}
                    {post.type === 'quiz' && hasVoted && isCorrect && <CheckCircle className="w-3.5 h-3.5 text-green-400" />}
                    {post.type === 'quiz' && hasVoted && isWrongPick && <XCircle className="w-3.5 h-3.5 text-red-400" />}
                  </div>
                  {hasVoted && <span>{percentage}%</span>}
                </div>
              </div>
            );
          })}
          <div className="text-[11px] text-zinc-500 mt-1.5">{totalVotes} votes</div>
        </div>
      );
    }

    if (post.type === 'image_poll') {
      return (
        <div className="px-3 pb-2 mt-1.5">
          <div className="grid grid-cols-2 gap-1.5 max-w-sm mx-auto">
            {post.options?.map((opt, idx) => {
              const votesForOption = Object.values(post.votes || {}).filter(v => v === idx).length;
              const percentage = totalVotes === 0 ? 0 : Math.round((votesForOption / totalVotes) * 100);
              const isPicked = hasVoted && userVote === idx;

              return (
                <div 
                  key={idx}
                  className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-all duration-300 ${isPicked ? 'border-[#F35F03] shadow-[0_0_15px_rgba(243,95,3,0.28)]' : 'border-white/10 hover:border-white/30'} cursor-pointer`}
                  onClick={() => handleVote(post, idx)}
                >
                  <img 
                    src={opt.image_url} 
                    alt={opt.text} 
                    className={`w-full h-full object-cover transition-transform duration-500 hover:scale-110 ${hasVoted && !isPicked ? 'grayscale-[30%]' : ''}`} 
                  />
                  
                  {hasVoted && !isPicked && (
                    <div className="absolute inset-0 bg-black/50 z-0 pointer-events-none transition-all duration-300" />
                  )}

                  {hasVoted && isPicked && (
                    <div className="absolute top-2 left-2 z-10 bg-[#F35F03] rounded-full p-1 shadow-lg shadow-[#F35F03]/45 animate-in zoom-in">
                      <Check className="w-3 h-3 text-white" />
                    </div>
                  )}

                  <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-2.5 pt-8 z-10 flex flex-col pointer-events-none">
                    <div className="flex justify-between items-end gap-2">
                      <p className="text-white text-[13px] font-semibold truncate drop-shadow-md">{opt.text}</p>
                      {hasVoted && <span className="text-white text-[13px] font-bold drop-shadow-md">{percentage}%</span>}
                    </div>
                    {hasVoted && (
                      <div className="w-full h-1 bg-white/20 rounded-full mt-1.5 overflow-hidden">
                        <div 
                          className={`h-full rounded-full transition-all duration-1000 ${isPicked ? 'bg-[#F35F03] shadow-[0_0_8px_rgba(243,95,3,0.7)]' : 'bg-zinc-400'}`} 
                          style={{ width: `${percentage}%` }} 
                        />
                      </div>
                    )}
                  </div>

                  <div 
                    className="absolute top-1.5 right-1.5 p-1 bg-black/60 rounded-full text-white hover:bg-black"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleViewPost(post);
                      setFullscreenImage({ urls: post.options.map(o => o.image_url), index: idx });
                    }}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                    </svg>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="text-[11px] text-zinc-500 mt-1.5">{totalVotes} votes</div>
        </div>
      );
    }

    return null;
  };

  const handleViewPost = (post) => {
    if (!user || !post?.id) return;
    if (viewedSessionRef.current.has(post.id)) return;
    viewedSessionRef.current.add(post.id);

    const aliasArr = Array.from(myUserIds);
    const livePost = postsRef.current.find(p => p.id === post.id) || post;
    const isViewed = hasUserIdMatch(livePost.viewers, user.id, myUserIds);
    if (!isViewed) {
      const newViewers = [...(livePost.viewers || []), user.id];
      setPosts(prev => {
        const updated = prev.map(p => p.id === post.id ? { ...p, viewers: newViewers } : p);
        syncCommunityCache(updated);
        return updated;
      });
      CommunityPost.recordView(post.id, user.id, aliasArr).then((syncedViewers) => {
        if (Array.isArray(syncedViewers)) {
          setPosts(cur => {
            const updated = cur.map(p => p.id === post.id ? { ...p, viewers: syncedViewers } : p);
            syncCommunityCache(updated);
            return updated;
          });
        }
      }).catch(() => {
        viewedSessionRef.current.delete(post.id);
      });
    }
  };

  const myUserIds = React.useMemo(() => new Set(user ? getAllUserIds(user) : []), [user]);

  const handleSharePost = (post) => {
    if (!post) return;
    setSharePost(post);
  };

  const handleCopyText = async (text) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      toast.success('Text copied to clipboard');
    } catch {
      toast.error('Could not copy text');
    }
    setActiveMenuPostId(null);
  };

  const handleNotInterested = (postId) => {
    setHiddenPostIds(prev => {
      const next = prev.includes(postId) ? prev : [...prev, postId];
      try { localStorage.setItem('bh_hidden_community_posts', JSON.stringify(next)); } catch {}
      return next;
    });
    setActiveMenuPostId(null);
    toast('Post hidden from feed', {
      action: {
        label: 'Undo',
        onClick: () => {
          setHiddenPostIds(prev => {
            const next = prev.filter(id => id !== postId);
            try { localStorage.setItem('bh_hidden_community_posts', JSON.stringify(next)); } catch {}
            return next;
          });
        }
      }
    });
  };

  const handleBlockUser = (authorId, authorName) => {
    if (!authorId) return;
    const targetId = String(authorId);
    setBlockedUserIds(prev => {
      const next = prev.includes(targetId) ? prev : [...prev, targetId];
      try { localStorage.setItem('bh_blocked_community_users', JSON.stringify(next)); } catch {}
      return next;
    });
    setActiveMenuPostId(null);
    toast(`Blocked ${authorName || 'user'}`, {
      action: {
        label: 'Undo',
        onClick: () => {
          setBlockedUserIds(prev => {
            const next = prev.filter(id => id !== targetId);
            try { localStorage.setItem('bh_blocked_community_users', JSON.stringify(next)); } catch {}
            return next;
          });
        }
      }
    });
  };

  const filteredPosts = posts.filter(post => {
    if (hiddenPostIds.includes(post.id)) return false;
    if (blockedUserIds.includes(String(post.author_id)) && String(post.author_id) !== String(user?.id) && !myUserIds.has(post.author_id)) return false;
    if (activeTab === 'following') {
      return Boolean(follows[post.author_id]);
    }
    if (activeTab === 'my_posts') {
      return myUserIds.has(post.author_id) || (isAdmin && (post.author_name === 'ADMIN' || post.author_name === 'SHIVAM (Admin)'));
    }
    return true;
  });

  return (
    <div className="flex-1 bg-black pb-24 relative" onClick={() => setActiveMenuPostId(null)}>
      
      <button 
        type="button"
        aria-label="Create post"
        onClick={() => setIsCreateModalOpen(true)}
        className="fixed bottom-24 right-4 z-40 group flex items-center justify-center w-14 h-14 bg-[#F35F03] hover:bg-[#d95302] text-white rounded-full shadow-lg shadow-[#F35F03]/30 hover:shadow-[#F35F03]/55 hover:scale-110 active:scale-95 transition-all duration-300 touch-manipulation before:absolute before:inset-0 before:rounded-full before:bg-white/20 before:opacity-0 hover:before:opacity-100 before:transition-opacity overflow-hidden"
      >
        <Plus className="w-7 h-7 relative z-10 group-hover:rotate-90 transition-transform duration-500" />
      </button>

      {/* Synced Subheader Tabs - Locked below main header, hides & reveals in sync with header on scroll */}
      <div className="sticky left-0 right-0 z-40 bg-black/95 backdrop-blur-xl border-b border-white/[0.08] bh-synced-subheader bh-autohide-with-header before:content-[''] before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top,0px)] before:bg-black/95 before:pointer-events-none">
        <div className="max-w-xl mx-auto grid grid-cols-3 h-11 relative">
          {[
            { id: 'all', label: 'All Posts' },
            { id: 'following', label: 'Following' },
            { id: 'my_posts', label: 'My Posts' },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className={`h-full text-[13px] font-bold transition-colors relative cursor-pointer ${
                  isActive ? 'text-[#F35F03]' : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                }`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
          <div
            className="pointer-events-none absolute bottom-0 left-0 w-1/3 h-0.5 bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.7)] rounded-t-full transition-transform duration-200 ease-out will-change-transform"
            style={{
              transform: `translateX(${activeTab === 'following' ? 100 : activeTab === 'my_posts' ? 200 : 0}%)`
            }}
          />
        </div>
      </div>

      <div className="max-w-xl mx-auto pt-2">
        {loading ? (
          <CommunityFeedSkeleton count={3} />
        ) : filteredPosts.length === 0 ? (
          <div className="text-center text-zinc-500 py-20 font-medium px-4">
            {activeTab === 'my_posts'
              ? "You haven't made any posts yet."
              : activeTab === 'following'
              ? (!user ? "Login to see posts from creators you follow." : "Follow creators or hosts to see their posts here.")
              : "No posts yet. Be the first to share something!"}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.08]">
          {filteredPosts.map(post => {
            const postImages = getPostImages(post);

            return (
            <article 
              key={post.id} 
              className={`transition-colors ${
                post.is_pinned ? 'bg-[#F35F03]/[0.04]' : 'bg-transparent'
              }`}
            >
              <PostImpressionObserver post={post} user={user} onVisible={handleViewPost} />
              
              <div className="px-3 sm:px-4 pt-2.5 pb-1.5 flex items-center justify-between gap-2 relative">
                <div 
                  className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-85 transition-opacity"
                  onClick={() => navigateToProfile(post.author_id)}
                >
                  <div className="w-9 h-9 rounded-full overflow-hidden bg-zinc-900 flex-shrink-0 border border-white/10">
                    <img 
                      src={channelsMap[post.author_id]?.logo_url || post.author_avatar || `https://api.dicebear.com/6.x/bottts/svg?seed=${post.author_id}`} 
                      alt={channelsMap[post.author_id]?.name || post.author_name}
                      className="w-full h-full object-cover" 
                      onError={(e) => { e.target.src = `https://api.dicebear.com/6.x/bottts/svg?seed=${post.author_id}`; }}
                    />
                  </div>
                  <div className="min-w-0 flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="font-bold text-white text-[14px] leading-tight truncate max-w-[160px] sm:max-w-[240px]">
                        {channelsMap[post.author_id]?.name || post.author_name}
                      </span>
                      {(post.author_role === 'admin' ||
                        post.is_verified ||
                        post.author_verified ||
                        verifiedUserIds.has(String(post.author_id)) ||
                        channelsMap[post.author_id]?.is_verified ||
                        post.author_name?.toUpperCase().includes("ADMIN") ||
                        post.author_name?.includes("BATTLEHUB") ||
                        post.author_id === 'shopecdiv@gmail.com' ||
                        channelsMap[post.author_id]?.name?.toUpperCase().includes("ADMIN")) && (
                        <VerifiedBadge className="w-3.5 h-3.5" title="Verified" />
                      )}
                      <span className="text-[12px] text-zinc-500 font-medium shrink-0">
                        · {formatShortPostDate(post.created_date)}
                      </span>
                      {post.is_pinned && (
                        <span className="text-[9px] bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/40 px-1.5 py-0.5 rounded-full font-bold tracking-wider">
                          PINNED
                        </span>
                      )}
                      {(post.type === 'quiz' || post.type?.includes('poll')) && (
                        <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-white/[0.08] text-zinc-300 border border-white/10">
                          {post.type.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                
                <div className="flex items-center gap-1.5 shrink-0 relative">
                  {String(post.author_id) !== String(user?.id) && !myUserIds.has(post.author_id) && (
                    <button 
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleFollowToggle(post.author_id); }}
                      title={follows[post.author_id] ? 'Unfollow' : 'Follow'}
                      className={`h-7 text-[11px] font-bold px-3 rounded-full border transition-all duration-200 cursor-pointer active:scale-95 ${
                        follows[post.author_id] 
                          ? 'bg-white/[0.06] border-white/15 text-zinc-300 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30' 
                          : 'bg-[#F35F03]/10 border-[#F35F03]/50 text-[#F35F03] hover:bg-[#F35F03] hover:text-white'
                      }`}
                    >
                      {follows[post.author_id] ? 'Unfollow' : 'Follow'}
                    </button>
                  )}
                  <button 
                    type="button"
                    aria-label="More options"
                    onClick={(e) => { e.stopPropagation(); setActiveMenuPostId(activeMenuPostId === post.id ? null : post.id); }}
                    className="text-zinc-400 hover:text-white p-1 touch-manipulation"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                  {activeMenuPostId === post.id && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-8 w-52 bg-zinc-900/95 backdrop-blur-xl border border-white/[0.12] rounded-2xl shadow-2xl shadow-black/90 overflow-hidden z-30 py-1 animate-in fade-in zoom-in-95 duration-150 origin-top-right"
                    >
                      {post.text && (
                        <button
                          type="button"
                          onClick={() => handleCopyText(post.text)}
                          className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-zinc-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
                        >
                          <span>Copy text</span>
                          <Copy className="w-4 h-4 text-zinc-400 shrink-0" />
                        </button>
                      )}
                      {String(post.author_id) !== String(user?.id) && !myUserIds.has(post.author_id) && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReport(post.id)}
                            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-red-400 hover:bg-white/[0.06] transition-colors cursor-pointer"
                          >
                            <span>Report</span>
                            <Flag className="w-4 h-4 shrink-0" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleNotInterested(post.id)}
                            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-zinc-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
                          >
                            <span>Not interested</span>
                            <EyeOff className="w-4 h-4 text-zinc-400 shrink-0" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBlockUser(post.author_id, channelsMap[post.author_id]?.name || post.author_name)}
                            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-red-400/90 hover:bg-white/[0.06] transition-colors cursor-pointer"
                          >
                            <span className="truncate">Block {channelsMap[post.author_id]?.name || post.author_name || 'user'}</span>
                            <Ban className="w-4 h-4 shrink-0" />
                          </button>
                        </>
                      )}

                      {(isAdmin || myUserIds.has(post.author_id)) && (
                        <div className={String(post.author_id) !== String(user?.id) && !myUserIds.has(post.author_id) ? "border-t border-white/[0.08] mt-1 pt-1" : ""}>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handlePin(post)}
                              className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-[#F35F03] hover:bg-white/[0.06] transition-colors cursor-pointer"
                            >
                              <span>{post.is_pinned ? 'Unpin' : 'Pin'}</span>
                              <Pin className="w-4 h-4 shrink-0" />
                            </button>
                          )}
                          {(myUserIds.has(post.author_id) || isAdmin) && (
                            <button
                              type="button"
                              onClick={() => handleDelete(post.id)}
                              className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-medium text-red-400 hover:bg-white/[0.06] transition-colors cursor-pointer"
                            >
                              <span>Delete</span>
                              <Trash2 className="w-4 h-4 shrink-0" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {post.text && (() => {
                const isLong = post.text.length > 250 || post.text.split('\n').length > 6;
                const isExpanded = expandedTexts[post.id];
                return (
                  <div className="px-3 sm:px-4 pb-2">
                    <p 
                      className="text-zinc-200 whitespace-pre-wrap text-[14.5px] leading-relaxed font-normal transition-all duration-300 select-text cursor-text"
                      style={!isExpanded && isLong ? { display: '-webkit-box', WebkitLineClamp: 6, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {}}
                    >
                      {renderPostText(post.text)}
                    </p>
                    {isLong && (
                      <button 
                        type="button"
                        onClick={(e) => { 
                          e.stopPropagation(); 
                          setExpandedTexts(prev => ({...prev, [post.id]: !prev[post.id]})); 
                        }}
                        className="text-[#F35F03] text-[13px] font-bold mt-1 hover:text-orange-400 transition-colors cursor-pointer"
                      >
                        {isExpanded ? 'Show less' : 'Read more'}
                      </button>
                    )}
                  </div>
                );
              })()}

              {postImages.length === 1 && (
                <div className="mx-3 sm:mx-4 mb-1.5 rounded-xl overflow-hidden border border-white/[0.08] bg-zinc-950">
                  <img 
                    src={postImages[0]} 
                    alt="Post" 
                    className="w-full max-h-[420px] sm:max-h-[480px] object-cover cursor-pointer hover:opacity-95 transition-opacity"
                    onClick={() => { handleViewPost(post); setFullscreenImage({ urls: postImages, index: 0 }); }}
                  />
                </div>
              )}

              {postImages.length >= 2 && (
                <PostImageCarousel
                  images={postImages}
                  onImageClick={(idx) => {
                    handleViewPost(post);
                    setFullscreenImage({ urls: postImages, index: idx });
                  }}
                />
              )}

              {(post.type?.includes('poll') || post.type === 'quiz') && renderPollOptions(post)}

              <div className="px-3 sm:px-4 pb-2 pt-0.5 flex items-center justify-between">
                <div className="inline-flex items-center h-7 rounded-full bg-white/[0.04] border border-white/[0.08] overflow-hidden">
                  <button 
                    type="button"
                    aria-label="Like post"
                    onClick={() => handleLike(post)}
                    className={`flex items-center gap-1 px-2.5 h-full transition-all duration-200 cursor-pointer active:scale-110 touch-manipulation ${
                      hasUserIdMatch(post.likes, user?.id, myUserIds)
                        ? 'bg-[#F35F03]/15 text-[#F35F03]'
                        : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                    }`}
                  >
                    <ThumbsUp className={`w-3.5 h-3.5 transition-transform ${hasUserIdMatch(post.likes, user?.id, myUserIds) ? 'fill-[#F35F03]' : ''}`} />
                    {post.likes?.length > 0 && (
                      <span data-testid="community-like-count" className="text-[11px] font-bold leading-none">{post.likes.length}</span>
                    )}
                  </button>
                  <span className="w-px h-3.5 bg-white/10" />
                  <button 
                    type="button"
                    aria-label="Dislike post"
                    onClick={() => handleDislike(post)}
                    className={`flex items-center gap-1 px-2 h-full transition-all duration-200 cursor-pointer active:scale-110 touch-manipulation ${
                      hasUserIdMatch(post.dislikes, user?.id, myUserIds)
                        ? 'bg-red-500/15 text-red-400'
                        : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                    }`}
                  >
                    <ThumbsDown className={`w-3.5 h-3.5 ${hasUserIdMatch(post.dislikes, user?.id, myUserIds) ? 'fill-red-400' : ''}`} />
                    {post.dislikes?.length > 0 && (
                      <span data-testid="community-dislike-count" className="text-[11px] font-bold leading-none">{post.dislikes.length}</span>
                    )}
                  </button>
                </div>
                
                <div className="flex items-center gap-0.5">
                  <div data-testid="community-view-count-wrap" className="flex items-center justify-center gap-1 px-1.5 h-7 text-zinc-400 rounded-full">
                    <Eye className="w-3.5 h-3.5" />
                    <span data-testid="community-view-count" className="text-[11px] font-bold leading-none">{post.viewers?.length || 0}</span>
                  </div>
                  <button 
                    type="button"
                    aria-label="Comments"
                    onClick={() => { handleViewPost(post); setActiveCommentPost(post); }}
                    className="flex items-center justify-center gap-1 px-1.5 h-7 rounded-full text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors cursor-pointer touch-manipulation"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {getPostCommentCount(post) > 0 && (
                      <span data-testid="community-comment-count" className="text-[11px] font-bold leading-none">{getPostCommentCount(post)}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSharePost(post);
                    }}
                    aria-label="Share post"
                    title="Share post"
                    className="flex items-center justify-center w-7 h-7 rounded-full text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
            );
          })}
          </div>
        )}
      </div>

      <CreatePostModal 
        isOpen={isCreateModalOpen} 
        onClose={() => setIsCreateModalOpen(false)} 
        user={user}
        onPostCreated={(createdPost) => {
          if (createdPost && createdPost.id) {
            const nextList = sortCommunityPosts([createdPost, ...(ramCommunityPosts || posts || []).filter(p => p.id !== createdPost.id)]);
            syncCommunityCache(nextList);
            setPosts(nextList);
          }
          loadPosts(true);
        }}
      />

      {/* Fullscreen Image Modal */}
      {fullscreenImage && fullscreenImage.urls && createPortal(
        <div 
          className="fixed inset-0 z-[9999] bg-black/95 backdrop-blur-2xl flex items-center justify-center p-0 sm:p-8 animate-in fade-in duration-300"
          onClick={() => setFullscreenImage(null)}
        >
          {/* Top Bar with Slide Counter & Close Button */}
          <div className="absolute top-0 left-0 right-0 p-4 sm:p-6 flex justify-between items-center z-[10000] bg-gradient-to-b from-black/60 to-transparent">
            {fullscreenImage.urls.length > 1 ? (
              <div className="px-3 py-1 rounded-full bg-black/60 border border-white/15 text-white text-xs font-bold backdrop-blur-md">
                {fullscreenImage.index + 1} / {fullscreenImage.urls.length}
              </div>
            ) : (
              <div />
            )}
            <button 
              className="group flex items-center justify-center w-12 h-12 bg-white/10 hover:bg-white/20 hover:scale-105 active:scale-95 border border-white/20 rounded-full text-white transition-all duration-300 shadow-2xl backdrop-blur-md"
              onClick={(e) => { e.stopPropagation(); setFullscreenImage(null); }}
              title="Close"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 group-hover:rotate-90 transition-transform duration-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          <div 
            className="relative w-full h-full max-w-5xl max-h-[90vh] flex flex-col justify-center items-center rounded-2xl sm:overflow-hidden sm:border sm:border-white/10 sm:shadow-[0_0_50px_rgba(0,0,0,0.5)] animate-in zoom-in-95 duration-300"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              fullscreenTouchStartX.current = e.touches?.[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (fullscreenTouchStartX.current === null || fullscreenImage.urls.length <= 1) return;
              const endX = e.changedTouches?.[0]?.clientX ?? fullscreenTouchStartX.current;
              const delta = endX - fullscreenTouchStartX.current;
              fullscreenTouchStartX.current = null;
              if (Math.abs(delta) < 45) return;
              setFullscreenImage(prev => {
                if (!prev) return prev;
                const nextIdx = delta < 0
                  ? (prev.index + 1) % prev.urls.length
                  : (prev.index - 1 + prev.urls.length) % prev.urls.length;
                return { ...prev, index: nextIdx };
              });
            }}
          >
            {fullscreenImage.urls.length > 1 && (
              <>
                <button 
                  className="absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 p-3 sm:p-4 bg-black/40 hover:bg-black/70 border border-white/10 rounded-full text-white z-50 transition-all duration-300 hover:scale-110 backdrop-blur-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFullscreenImage(prev => ({ ...prev, index: (prev.index - 1 + prev.urls.length) % prev.urls.length }));
                  }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 sm:h-8 sm:w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <button 
                  className="absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 p-3 sm:p-4 bg-black/40 hover:bg-black/70 border border-white/10 rounded-full text-white z-50 transition-all duration-300 hover:scale-110 backdrop-blur-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFullscreenImage(prev => ({ ...prev, index: (prev.index + 1) % prev.urls.length }));
                  }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 sm:h-8 sm:w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </>
            )}

            <img 
              src={fullscreenImage.urls[fullscreenImage.index]} 
              alt="Fullscreen" 
              draggable={false}
              className="max-w-full max-h-[90vh] object-contain drop-shadow-2xl select-none" 
            />
            
            {fullscreenImage.urls.length > 1 && (
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex gap-2.5 z-50 bg-black/40 px-4 py-2 rounded-full backdrop-blur-md">
                {fullscreenImage.urls.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenImage(prev => prev ? { ...prev, index: i } : prev);
                    }}
                    className={`transition-all duration-300 rounded-full cursor-pointer ${i === fullscreenImage.index ? 'bg-[#F35F03] w-6 h-2 shadow-[0_0_10px_rgba(243,95,3,0.8)]' : 'bg-white/40 w-2 h-2 hover:bg-white/60'}`}
                  />
                ))}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Bottom Sheet Comments Modal (Ported from MediaFeed) */}
      {activeCommentPost && createPortal(
        <div className="fixed inset-0 z-[9999] flex flex-col">
          <div 
            className="absolute inset-0 bg-black/70 backdrop-blur-sm transition-opacity touch-none" 
            onClick={() => { setActiveCommentPost(null); setReplyingTo(null); }}
          />
          <div className="absolute bottom-0 left-0 right-0 h-[65dvh] bg-zinc-950 rounded-t-[2rem] flex flex-col animate-in slide-in-from-bottom-full duration-300 shadow-[0_-10px_50px_rgba(0,0,0,0.85)] border-t border-white/10 overflow-hidden pb-safe">
            
            {/* Header */}
            <div className="flex flex-col items-center pt-4 pb-3 border-b border-white/[0.08] bg-zinc-950/90 backdrop-blur-md touch-none">
              <div className="w-12 h-1.5 bg-zinc-700 rounded-full mb-4" />
              <div className="w-full px-5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-[#F35F03]" />
                  <h3 className="text-lg font-bold text-white">Comments <span className="text-zinc-500 text-sm font-normal">({getPostCommentCount(activeCommentPost)})</span></h3>
                </div>
                <Button type="button" aria-label="Close comments" variant="ghost" size="icon" onClick={() => { setActiveCommentPost(null); setReplyingTo(null); }} className="rounded-full text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800">
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            {/* Comments List */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-6">
              {!activeCommentPost.comments || activeCommentPost.comments.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-zinc-500 py-10">
                  <MessageSquare className="w-12 h-12 mb-3 opacity-20" />
                  <p>No comments yet. Start the conversation!</p>
                </div>
              ) : (
                activeCommentPost.comments.map(comment => (
                  <div key={comment.id} className="flex gap-3">
                    <div 
                      className="w-9 h-9 rounded-full overflow-hidden flex-shrink-0 bg-zinc-900 border border-white/10 cursor-pointer"
                      onClick={() => navigateToProfile(comment.userId)}
                    >
                      <img 
                        src={channelsMap[comment.userId]?.logo_url || comment.avatar || `https://api.dicebear.com/6.x/bottts/svg?seed=${comment.userId}`} 
                        alt="Avatar" 
                        className="w-full h-full object-cover"
                        onError={(e) => { e.target.src = `https://api.dicebear.com/6.x/bottts/svg?seed=${comment.userId}`; }}
                      />
                    </div>
                    <div className="flex-1">
                      {/* Parent Comment */}
                      <div 
                        className="bg-zinc-900/90 rounded-2xl rounded-tl-none p-3.5 border border-white/[0.08] shadow-sm cursor-pointer"
                        onClick={(e) => {
                          if (e.detail === 2) handleLikeComment(comment);
                          if (e.detail === 3) setReplyingTo(comment);
                        }}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-sm text-zinc-200 flex items-center gap-1">
                            <span>{channelsMap[comment.userId]?.name || comment.username}</span>
                            {(verifiedUserIds.has(String(comment.userId)) || channelsMap[comment.userId]?.is_verified || (channelsMap[comment.userId]?.name || comment.username)?.includes("BATTLEHUB") || comment.userId === "shopecdiv@gmail.com") && (
                              <VerifiedBadge className="w-3.5 h-3.5" title="Verified" />
                            )}
                          </span>
                          <span className="text-[11px] text-zinc-500">{safeFormatDistance(comment.created_date)}</span>
                        </div>
                        <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap select-text cursor-text">{renderCommentText(comment.text)}</p>
                      </div>
                      
                      {/* Comment Actions */}
                      <div className="flex items-center gap-4 mt-2 px-2">
                        <button 
                          type="button"
                          onClick={() => handleLikeComment(comment)}
                          className="flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
                        >
                          <Heart className={`w-3.5 h-3.5 ${hasUserIdMatch(comment.likes, user?.id, myUserIds) ? "fill-red-500 text-red-500" : ""}`} />
                          {(comment.likes || []).length > 0 && <span>{(comment.likes || []).length}</span>}
                        </button>
                        <button 
                          type="button"
                          onClick={() => setReplyingTo(comment)}
                          className="text-xs font-medium text-zinc-400 hover:text-white transition-colors"
                        >
                          Reply
                        </button>
                        {(myUserIds.has(comment.userId) || isAdmin) && (
                          <button
                            type="button"
                            title="Delete comment"
                            onClick={() => handleDeleteComment(comment.id)}
                            className="text-xs font-medium text-red-500/70 hover:text-red-400 transition-colors ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Replies List */}
                      {comment.replies && comment.replies.length > 0 && (
                        <div className="mt-3 pl-4 border-l-2 border-white/10">
                          <button
                            onClick={() => toggleReplies(comment.id)}
                            className="flex items-center gap-2 text-[13px] font-bold text-[#F35F03] hover:text-orange-400 mb-2 transition-colors focus:outline-none"
                          >
                            {expandedReplies[comment.id] ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            {comment.replies.length} repl{comment.replies.length === 1 ? 'y' : 'ies'}
                          </button>
                          
                          {expandedReplies[comment.id] && (
                            <div className="space-y-3 mt-3">
                              {comment.replies.map(reply => (
                                <div key={reply.id} className="flex gap-2">
                                  <div 
                                    className="w-6 h-6 rounded-full overflow-hidden flex-shrink-0 bg-zinc-900 cursor-pointer"
                                    onClick={() => navigateToProfile(reply.userId)}
                                  >
                                <img src={channelsMap[reply.userId]?.logo_url || reply.avatar || `https://api.dicebear.com/6.x/bottts/svg?seed=${reply.userId}`} alt="Avatar" className="w-full h-full object-cover" />
                              </div>
                              <div className="flex-1">
                                <div 
                                  className="bg-zinc-900/70 rounded-2xl rounded-tl-none p-2.5 border border-white/[0.06] cursor-pointer"
                                  onClick={(e) => {
                                    if (e.detail === 2) handleLikeReply(comment.id, reply.id);
                                    if (e.detail === 3) {
                                      setReplyingTo(comment);
                                      setNewComment(`@${channelsMap[reply.userId]?.name || reply.username} `);
                                    }
                                  }}
                                >
                                  <div className="flex items-center justify-between mb-0.5">
                                    <span className="font-bold text-xs text-zinc-200 flex items-center gap-1">
                                      <span>{channelsMap[reply.userId]?.name || reply.username}</span>
                                      {(verifiedUserIds.has(String(reply.userId)) || channelsMap[reply.userId]?.is_verified || (channelsMap[reply.userId]?.name || reply.username)?.includes("BATTLEHUB") || reply.userId === "shopecdiv@gmail.com") && (
                                        <VerifiedBadge className="w-3.5 h-3.5" title="Verified" />
                                      )}
                                    </span>
                                    <span className="text-[10px] text-zinc-500">{safeFormatDistance(reply.created_date)}</span>
                                  </div>
                                  <p className="text-sm text-zinc-300 leading-snug select-text cursor-text">{renderCommentText(reply.text)}</p>
                                </div>
                                <div className="flex items-center gap-4 mt-1.5 px-2">
                                  <button 
                                    type="button"
                                    onClick={() => handleLikeReply(comment.id, reply.id)}
                                    className="flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-white"
                                  >
                                    <Heart className={`w-3 h-3 ${hasUserIdMatch(reply.likes, user?.id, myUserIds) ? "fill-red-500 text-red-500" : ""}`} />
                                    {(reply.likes || []).length > 0 && <span>{(reply.likes || []).length}</span>}
                                  </button>
                                  <button 
                                    type="button"
                                    onClick={() => {
                                      setReplyingTo(comment);
                                      setNewComment(`@${channelsMap[reply.userId]?.name || reply.username} `);
                                    }}
                                    className="text-[11px] font-medium text-zinc-500 hover:text-white transition-colors"
                                  >
                                    Reply
                                  </button>
                                  {(myUserIds.has(reply.userId) || isAdmin) && (
                                    <button
                                      type="button"
                                      title="Delete reply"
                                      onClick={() => handleDeleteReply(comment.id, reply.id)}
                                      className="text-[11px] font-medium text-red-500/70 hover:text-red-400 transition-colors ml-auto"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Input Form Fixed at Bottom */}
            <div className="border-t border-white/[0.08] bg-black p-4 pb-6 sm:pb-4 shadow-[0_-10px_20px_rgba(0,0,0,0.4)] relative z-10">
              {replyingTo && (
                <div className="flex items-center justify-between mb-2 px-2">
                  <span className="text-xs text-[#F35F03] font-medium">Replying to {replyingTo.username}</span>
                  <button onClick={() => { setReplyingTo(null); setNewComment(""); }} className="text-zinc-500 hover:text-zinc-300"><X className="w-4 h-4"/></button>
                </div>
              )}
              <form onSubmit={handleSendComment} className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 bg-zinc-900 border border-white/10 shadow-inner">
                  {user ? (
                    <img src={channelsMap[user.id]?.logo_url || user.avatar_url || `https://api.dicebear.com/6.x/bottts/svg?seed=${user.id}`} alt="Me" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-zinc-900" />
                  )}
                </div>
                <div className="flex-1 relative">
                  <Input 
                    value={newComment}
                    onChange={e => setNewComment(e.target.value)}
                    placeholder={user ? (replyingTo ? "Write a reply..." : "Add a comment...") : "Login to comment..."}
                    disabled={!user || sendingComment}
                    className="bg-zinc-900 border-white/10 focus-visible:ring-1 focus-visible:ring-[#F35F03]/50 rounded-full h-12 text-sm px-5 pr-12 text-white placeholder:text-zinc-500 shadow-inner"
                  />
                  <Button 
                    type="submit" 
                    size="icon" 
                    variant="ghost"
                    disabled={!user || !newComment.trim() || sendingComment}
                    className="absolute right-1 top-1 w-10 h-10 rounded-full text-[#F35F03] hover:text-white hover:bg-[#F35F03] transition-colors"
                  >
                    {sendingComment ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-4 h-4 ml-0.5" />}
                  </Button>
                </div>
              </form>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* In-App Share Drawer (Reels style: Friends & Groups first, then Copy Link & More Options) */}
      {sharePost && (
        <MediaShareDrawer
          post={sharePost}
          user={user}
          onClose={() => setSharePost(null)}
          shareUrl={typeof window !== "undefined" ? `${window.location.origin}/Community?post=${encodeURIComponent(sharePost.id)}` : ""}
          shareTitle={`${channelsMap[sharePost.author_id]?.name || sharePost.author_name || "BattleHub"} · BattleHub Community`}
          shareText={
            sharePost.text
              ? `${channelsMap[sharePost.author_id]?.name || sharePost.author_name || "BattleHub"}: ${sharePost.text.slice(0, 120)}${sharePost.text.length > 120 ? "..." : ""}`
              : "Check out this post on BattleHub Community!"
          }
          shareTypeLabel="community post"
        />
      )}

      {/* In-App Post Report Modal (replaces browser prompt/alert for WebView safety) */}
      {reportingPostId && createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={() => !isReporting && setReportingPostId(null)} />
          <div className="relative bg-[#1c1c1e] w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-white/10 text-white z-10">
            <div className="flex items-center gap-2.5 mb-3 text-red-400">
              <Flag className="w-5 h-5" />
              <h3 className="text-base font-bold text-white">Report Post</h3>
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              {['Spam', 'Inappropriate', 'Harassment', 'Misleading'].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setReportReason(chip)}
                  className={`text-xs px-3 py-1 rounded-full border transition-colors ${reportReason === chip ? 'bg-red-600/25 border-red-500 text-red-300' : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'}`}
                >
                  {chip}
                </button>
              ))}
            </div>
            <textarea
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Describe why you are reporting this post..."
              className="w-full bg-black/40 text-white rounded-xl p-3 outline-none focus:ring-1 focus:ring-red-500/50 border border-white/10 resize-none min-h-[84px] text-xs placeholder-zinc-500"
            />
            <div className="flex justify-end gap-2.5 mt-4">
              <button
                type="button"
                disabled={isReporting}
                onClick={() => setReportingPostId(null)}
                className="px-4 py-1.5 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!reportReason.trim() || isReporting}
                onClick={submitPostReport}
                className="px-4 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-full disabled:opacity-40"
              >
                {isReporting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* In-App Delete Confirm Modal */}
      {deleteConfirmPostId && createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setDeleteConfirmPostId(null)} />
          <div className="relative bg-[#1c1c1e] w-full max-w-xs rounded-2xl p-5 shadow-2xl border border-white/10 text-white z-10">
            <h3 className="text-base font-bold text-white mb-2">Delete Post?</h3>
            <p className="text-xs text-zinc-400 mb-5">This post will be permanently removed from Community.</p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteConfirmPostId(null)}
                className="px-4 py-1.5 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeletePost}
                className="px-4 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-full"
              >
                Delete
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Profile Modal */}
      <Sheet open={!!viewProfileId} onOpenChange={(val) => !val && setViewProfileId(null)}>
        <SheetContent 
          side="right"
          className="bg-black border-white/10 p-0 flex flex-col w-full sm:max-w-md overflow-hidden z-[550]"
          onInteractOutside={(e) => e.preventDefault()}
        >
          {viewProfileId && (
            <PlayerProfile 
              inlineUid={viewProfileId} 
              isDrawer={true} 
              onClose={() => setViewProfileId(null)} 
            />
          )}
        </SheetContent>
      </Sheet>

    </div>
  );
}
