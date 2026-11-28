import React, { useState, useEffect, useRef } from "react";
import { ThumbsUp, ThumbsDown, Share2, Bookmark, BadgeCheck, ChevronDown, ChevronUp, MoreVertical, Clock, Flag } from "lucide-react";
import { toast } from "sonner";
import { MediaPost } from "@/entities/MediaPost";
import { Report } from "@/entities/Report";
import { Channel, Follower } from "@/api/entities";
import { formatDistanceToNow } from "date-fns";
import { createPortal } from "react-dom";
import VideoCard from "@/components/media/VideoCard";
import BunnyPlayer from "@/components/ui/BunnyPlayer";
import { attachVideoSource } from "@/lib/hlsHelper";
import { _commentsCache, fetchCommentsForPost, computeCommentsCount } from "@/lib/commentsCache";

const _channelCache = new Map();
const _followCache = new Map();

const safeDate = (d) => {
  try {
    if (!d) return "";
    const obj = new Date(d);
    if (isNaN(obj.getTime())) return "";
    return formatDistanceToNow(obj, { addSuffix: true });
  } catch { return ""; }
};

const formatViews = (n) => {
  if (!n) return "0";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return `${n}`;
};

const renderTextWithLinks = (text) => {
  if (!text) return null;
  const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, i) => {
    if (part.match(urlRegex)) {
      const href = part.startsWith("http") ? part : `https://${part}`;
      return <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline break-words">{part}</a>;
    }
    return part;
  });
};

export default function VideoDetailView({ post, user, onShare, onUpdate, onViewProfile, suggestedPosts = [], onSelectVideo, onOpenComments, sharedVideoState, onMinimize }) {
  const [liked, setLiked] = useState(post.likes?.includes(user?.id));
  const [saved, setSaved] = useState(post.saves?.includes(user?.id));
  const [likesCount, setLikesCount] = useState(post.likes?.length || 0);
  const [channelInfo, setChannelInfo] = useState(null);
  const [followId, setFollowId] = useState(null);
  const [descExpanded, setDescExpanded] = useState(false);
  const initialCachedComments = _commentsCache.get(post.id) || [];
  const [comments, setComments] = useState(initialCachedComments);
  const [commentsLoading, setCommentsLoading] = useState(!_commentsCache.has(post.id));
  const [disliked, setDisliked] = useState(post.dislikes?.includes(user?.id) || false);
  const [dislikesCount, setDislikesCount] = useState(post.dislikes?.length || 0);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [isReporting, setIsReporting] = useState(false);
  const preloadVideoRef = useRef(null);
  const preloadCtrlRef = useRef(null);
  const uid = post.user_id || post.author_id;

  useEffect(() => {
    setLiked(post.likes?.includes(user?.id) || false);
    setSaved(post.saves?.includes(user?.id) || false);
    setLikesCount(post.likes?.length || 0);
    setDisliked(post.dislikes?.includes(user?.id) || false);
    setDislikesCount(post.dislikes?.length || 0);
  }, [post, user?.id]);

  const [followerCount, setFollowerCount] = useState(post.author_followers || 0);

  useEffect(() => {
    if (!uid) return;
    if (_channelCache.has(uid)) {
      setChannelInfo(_channelCache.get(uid));
    } else {
      Channel.filter({ owner_id: uid }).then(res => {
        const info = (res && res.length > 0) ? res[0] : null;
        _channelCache.set(uid, info);
        setChannelInfo(info);
      }).catch(() => {});
    }
    
    Follower.filter({ following_id: uid }).then(res => {
      if (res) setFollowerCount(res.length);
    }).catch(() => {});
    if (user && user.id !== uid) {
      const fKey = `${user.id}:${uid}`;
      if (_followCache.has(fKey)) {
        setFollowId(_followCache.get(fKey));
      } else {
        Follower.filter({ follower_id: user.id, following_id: uid }).then(res => {
          const val = (res && res.length > 0) ? res[0].id : null;
          _followCache.set(fKey, val);
          setFollowId(val);
        }).catch(() => {});
      }
    }
  }, [uid, user]);

  useEffect(() => {
    if (!uid) return;
    const onFollowSync = (e) => {
      if (e?.detail?.targetId === uid) {
        const val = e.detail.followId || null;
        if (user?.id) _followCache.set(`${user.id}:${uid}`, val);
        setFollowId(val);
      }
    };
    window.addEventListener('bh_follow_changed', onFollowSync);
    return () => window.removeEventListener('bh_follow_changed', onFollowSync);
  }, [uid, user?.id]);

  const [currentUserChannel, setCurrentUserChannel] = useState(null);
  useEffect(() => {
    if (user?.id) {
      Channel.filter({ owner_id: user.id }).then(c => {
        if (c && c.length > 0) setCurrentUserChannel(c[0]);
      }).catch(() => {});
    }
  }, [user?.id]);

  const [localViews, setLocalViews] = useState(post.views || 0);
  useEffect(() => {
    if (user?.id) {
      MediaPost.incrementView(post.id, user.id).then(newCount => {
        if (newCount !== undefined && newCount !== localViews) {
          setLocalViews(newCount);
        }
      }).catch(() => {});
    }
  }, [post.id, user?.id]);

  const [localCommentsCount, setLocalCommentsCount] = useState(
    _commentsCache.has(post.id) ? computeCommentsCount(_commentsCache.get(post.id)) : (post.comments_count || 0)
  );

  useEffect(() => {
    let cancelled = false;
    if (_commentsCache.has(post.id)) {
      const cached = _commentsCache.get(post.id);
      setComments(cached);
      setLocalCommentsCount(computeCommentsCount(cached));
      setCommentsLoading(false);
    } else {
      setCommentsLoading(true);
    }

    fetchCommentsForPost(post.id).then((fetched) => {
      if (cancelled) return;
      setComments(fetched);
      setLocalCommentsCount(computeCommentsCount(fetched));
      setCommentsLoading(false);
    }).catch(() => {
      if (!cancelled) setCommentsLoading(false);
    });

    const onCommentsSync = (e) => {
      if (e?.detail?.postId === post.id) {
        setComments(e.detail.comments || []);
        setLocalCommentsCount(Number(e.detail.count) || 0);
        setCommentsLoading(false);
      }
    };
    window.addEventListener("bh_comments_changed", onCommentsSync);
    return () => {
      cancelled = true;
      window.removeEventListener("bh_comments_changed", onCommentsSync);
    };
  }, [post.id]);

  const handleLike = async () => {
    if (!user) { toast.error("Please login to like"); return; }
    const origLiked = liked;
    const origLikesCount = likesCount;
    const origDisliked = disliked;
    const origDislikesCount = dislikesCount;
    const prevLikes = Array.isArray(post.likes) ? post.likes : [];
    const nextLiked = !origLiked;
    const nextLikes = nextLiked
      ? [...prevLikes.filter(id => id !== user.id), user.id]
      : prevLikes.filter(id => id !== user.id);

    setLiked(nextLiked);
    setLikesCount(origLiked ? Math.max(0, origLikesCount - 1) : origLikesCount + 1);
    const updates = { likes: nextLikes };

    if (!origLiked && origDisliked) {
      const prevDislikes = Array.isArray(post.dislikes) ? post.dislikes : [];
      updates.dislikes = prevDislikes.filter(id => id !== user.id);
      setDisliked(false);
      setDislikesCount(Math.max(0, origDislikesCount - 1));
      MediaPost.toggleDislike(post.id, user.id).catch(() => {});
    }
    onUpdate?.(post.id, updates);

    try {
      const isLiked = await MediaPost.toggleLike(post.id, user.id);
      if (typeof isLiked === 'boolean' && isLiked !== nextLiked) setLiked(isLiked);
    } catch {
      setLiked(origLiked);
      setLikesCount(origLikesCount);
      setDisliked(origDisliked);
      setDislikesCount(origDislikesCount);
      onUpdate?.(post.id, { likes: prevLikes });
      toast.error("Failed to update like");
    }
  };

  const handleDislike = async () => {
    if (!user) { toast.error("Please login to dislike"); return; }
    const origDisliked = disliked;
    const origDislikesCount = dislikesCount;
    const origLiked = liked;
    const origLikesCount = likesCount;
    const prevDislikes = Array.isArray(post.dislikes) ? post.dislikes : [];
    const nextDisliked = !origDisliked;
    const nextDislikes = nextDisliked
      ? [...prevDislikes.filter(id => id !== user.id), user.id]
      : prevDislikes.filter(id => id !== user.id);

    setDisliked(nextDisliked);
    setDislikesCount(origDisliked ? Math.max(0, origDislikesCount - 1) : origDislikesCount + 1);
    const updates = { dislikes: nextDislikes };

    if (!origDisliked && origLiked) {
      const prevLikes = Array.isArray(post.likes) ? post.likes : [];
      updates.likes = prevLikes.filter(id => id !== user.id);
      setLiked(false);
      setLikesCount(Math.max(0, origLikesCount - 1));
      MediaPost.toggleLike(post.id, user.id).catch(() => {});
    }
    onUpdate?.(post.id, updates);

    try {
      const isDisliked = await MediaPost.toggleDislike(post.id, user.id);
      if (typeof isDisliked === 'boolean' && isDisliked !== nextDisliked) setDisliked(isDisliked);
    } catch {
      setDisliked(origDisliked);
      setDislikesCount(origDislikesCount);
      setLiked(origLiked);
      setLikesCount(origLikesCount);
      onUpdate?.(post.id, { dislikes: prevDislikes });
      toast.error("Failed to update dislike");
    }
  };

  const handleSave = async () => {
    if (!user) { toast.error("Please login to save"); return; }
    const orig = saved;
    const prevSaves = Array.isArray(post.saves) ? post.saves : [];
    const nextSaved = !orig;
    const nextSaves = nextSaved
      ? [...prevSaves.filter(id => id !== user.id), user.id]
      : prevSaves.filter(id => id !== user.id);

    setSaved(nextSaved);
    toast.success(nextSaved ? "Saved to Watch Later" : "Removed from Watch Later");
    onUpdate?.(post.id, { saves: nextSaves });

    try {
      const isSaved = await MediaPost.toggleSave(post.id, user.id);
      if (typeof isSaved === 'boolean' && isSaved !== nextSaved) setSaved(isSaved);
    } catch {
      setSaved(orig);
      onUpdate?.(post.id, { saves: prevSaves });
      toast.error("Failed to update Watch Later");
    }
  };

  const handleFollow = async () => {
    if (!user) { toast.error("Please login to follow"); return; }
    const fKey = `${user.id}:${uid}`;
    const prevFollowId = followId;
    const prevFollowers = followerCount;
    try {
      if (prevFollowId) {
        _followCache.set(fKey, null);
        setFollowId(null);
        setFollowerCount(Math.max(0, prevFollowers - 1));
        window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: uid, followId: null } }));
        if (prevFollowId !== 'pending') {
          await Follower.delete(prevFollowId);
        } else {
          const existing = await Follower.filter({ follower_id: user.id, following_id: uid });
          if (existing?.length > 0) await Follower.delete(existing[0].id);
        }
      } else {
        _followCache.set(fKey, 'pending');
        setFollowId('pending');
        setFollowerCount(prevFollowers + 1);
        window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: uid, followId: 'pending' } }));
        const existing = await Follower.filter({ follower_id: user.id, following_id: uid });
        if (existing && existing.length > 0) {
          _followCache.set(fKey, existing[0].id);
          setFollowId(existing[0].id);
          setFollowerCount(prevFollowers);
          window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: uid, followId: existing[0].id } }));
          return;
        }
        const res = await Follower.create({ follower_id: user.id, following_id: uid });
        const newId = res?.id || 'followed';
        _followCache.set(fKey, newId);
        setFollowId(newId);
        window.dispatchEvent(new CustomEvent('bh_follow_changed', { detail: { targetId: uid, followId: newId } }));
      }
    } catch (err) {
      _followCache.set(fKey, prevFollowId);
      setFollowId(prevFollowId);
      setFollowerCount(prevFollowers);
      toast.error("Failed to update follow");
      console.error(err);
    }
  };



  const channelName = channelInfo?.name || post.author_name || "Unknown";
  const avatar = channelInfo?.logo_url || post.author_avatar;
  const isVerified = post.author_role === "admin" || post.author_name?.includes("BATTLEHUB") || post.author_id === "shopecdiv@gmail.com";
  const firstComment = comments[0];

  // Process suggested videos: Smart Mix
  const relatedVideos = React.useMemo(() => {
    const valid = suggestedPosts.filter(p => p.id !== post.id && p.type === 'video');
    const sameChannel = valid.filter(p => (p.user_id || p.author_id) === uid);
    const others = valid.filter(p => (p.user_id || p.author_id) !== uid);
    
    // Shuffle others to simulate a mix of similar/followed content
    const shuffledOthers = [...others].sort(() => 0.5 - Math.random());
    
    const result = [];
    // 1st slot: One video from the same channel
    if (sameChannel.length > 0) result.push(sameChannel[0]);
    
    // Next 3 slots: Videos from other channels (mixed variety)
    result.push(...shuffledOthers.slice(0, 3));
    
    // Fill the rest with remaining videos from same channel and others
    if (sameChannel.length > 1) result.push(...sameChannel.slice(1));
    result.push(...shuffledOthers.slice(3));
    
    return result;
  }, [suggestedPosts, post.id, uid]);

  // RAM Pre-buffer #1 Up-Next non-Bunny video (6MB / 5s cap) + warm thumbnails & comments
  useEffect(() => {
    const nextVid = relatedVideos[0];
    const nextSrc = nextVid?.media_url || nextVid?.video_url;
    relatedVideos.slice(0, 2).forEach((v) => {
      if (v?.id && !_commentsCache.has(v.id)) fetchCommentsForPost(v.id).catch(() => {});
      const thumb = v?.thumbnail_url;
      if (thumb && typeof thumb === 'string' && !thumb.startsWith('data:') && !thumb.includes('b-cdn.net')) {
        const img = new Image();
        img.decoding = 'async';
        img.src = thumb;
      }
    });

    const el = preloadVideoRef.current;
    if (!el || !nextSrc || nextSrc.includes('.b-cdn.net') || nextSrc.includes('bunnycdn.com') || nextSrc.startsWith('data:')) {
      return undefined;
    }
    const ctrl = attachVideoSource(el, nextSrc, { isReel: false, isPreload: true, autoPlay: false });
    preloadCtrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      if (preloadCtrlRef.current === ctrl) preloadCtrlRef.current = null;
    };
  }, [relatedVideos]);

  const submitVideoReport = async () => {
    if (!user) { toast.error("Please login to report"); return; }
    if (!reportReason.trim() || isReporting) return;
    setIsReporting(true);
    try {
      await Report.create({
        type: 'media_post',
        target_id: post.id,
        reporter_id: user.id,
        reporter_ign: user.ign || user.full_name || 'User',
        reported_user_id: uid || 'unknown',
        reported_ign: channelName,
        reason: "Video Post Violation",
        description: `Reason: ${reportReason.trim()}\nVideo Title: ${post.title || 'Untitled'}`,
        evidence_urls: (post.media_url || post.video_url) ? [post.media_url || post.video_url] : [],
        status: 'Pending',
        created_date: new Date().toISOString()
      });
      toast.success("Video reported to admins for review.");
      setReportModalOpen(false);
      setReportReason("");
    } catch (err) {
      console.error("Failed to report video", err);
      toast.error("Failed to submit report. Please try again.");
    } finally {
      setIsReporting(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-[#0f0f0f]">
      <video ref={preloadVideoRef} muted playsInline preload="none" className="hidden" aria-hidden="true" />

      {/* ── Pinned Video Player ── */}
      <div
        className="w-full bg-black flex-shrink-0 relative z-30 shadow-[0_4px_30px_rgba(0,0,0,0.8)] bhtv-video-container"
        style={{ aspectRatio: '16/9' }}
      >
        <BunnyPlayer 
          src={post.media_url || post.video_url} 
          poster={post.thumbnail_url}
          autoPlay 
          className="w-full h-full max-h-[85vh] sm:max-h-[100dvh]" 
          sharedState={sharedVideoState}
          onSwipeDown={() => onMinimize && onMinimize()}
          userId={user?.id}
          postId={post.id}
        />
      </div>

      {/* ── Scrollable Content ── */}
      <div className="flex-1 overflow-y-auto no-scrollbar flex flex-col px-4 pt-4 pb-28 bhtv-video-content">

        {/* Title — click to expand description */}
        <div
          className="cursor-pointer mb-1 flex flex-col gap-0.5 px-1"
          onClick={() => post.description && setDescExpanded(v => !v)}
        >
          <h1 className="text-white font-bold text-lg leading-tight">{post.title || "Untitled"}</h1>
          <div className="flex items-center text-gray-400 text-[13px] gap-2 mt-1">
            <span>{formatViews(localViews)} views</span>
            <span>•</span>
            <span>{safeDate(post.created_date || post.created_at)}</span>
            {post.description && (
              <span className="ml-auto flex items-center gap-0.5 text-gray-400 text-xs font-semibold">
                {descExpanded ? (
                  <><ChevronUp className="w-4 h-4" /> less</>
                ) : (
                  <><ChevronDown className="w-4 h-4" /> more</>
                )}
              </span>
            )}
          </div>
        </div>

        {/* Description — expands on title click */}
        {post.description && descExpanded && (
          <div className="mt-2 mb-3 text-gray-300 text-[13px] whitespace-pre-wrap leading-relaxed bg-white/5 rounded-xl p-3">
            {renderTextWithLinks(post.description)}
          </div>
        )}

        {/* ── Action Buttons ── */}
        <div className="flex items-center gap-2 mt-3 mb-4 w-full">
          {/* Like / Dislike Group */}
          <div className="flex items-center bg-white/10 rounded-full flex-shrink-0">
            <button
              type="button"
              aria-label="Like video"
              onClick={handleLike}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-l-full text-[13px] font-semibold transition-all duration-75 active:scale-95 touch-manipulation hover:bg-white/20 text-white`}
            >
              <ThumbsUp className="w-[18px] h-[18px]" fill={liked ? "currentColor" : "none"} />
              <span data-testid="video-like-count">{likesCount}</span>
            </button>
            <div className="w-[1px] h-5 bg-white/20" />
            <button
              type="button"
              aria-label="Dislike video"
              onClick={handleDislike}
              className={`flex items-center gap-1.5 justify-center px-3 py-2 rounded-r-full hover:bg-white/20 transition-all duration-75 active:scale-95 touch-manipulation text-white`}
            >
              <ThumbsDown className="w-[18px] h-[18px]" fill={disliked ? "currentColor" : "none"} />
              <span data-testid="video-dislike-count">{dislikesCount}</span>
            </button>
          </div>

          <button
            type="button"
            aria-label="Share video"
            onClick={() => onShare && onShare(post)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] font-semibold bg-white/10 text-white hover:bg-white/20 transition-all duration-75 active:scale-95 touch-manipulation whitespace-nowrap flex-shrink-0"
          >
            <Share2 className="w-[18px] h-[18px]" />
            Share
          </button>

          <button
            type="button"
            aria-label={saved ? "Saved" : "Save"}
            onClick={handleSave}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] font-semibold transition-all duration-75 active:scale-95 touch-manipulation whitespace-nowrap flex-shrink-0 bg-white/10 text-white hover:bg-white/20`}
          >
            <Bookmark className="w-[18px] h-[18px]" fill={saved ? "currentColor" : "none"} />
            {saved ? "Saved" : "Save"}
          </button>

          {/* 3 Dot Menu Button */}
          <div className="relative ml-auto">
            <button
              type="button"
              aria-label="More options"
              onClick={(e) => { e.stopPropagation(); setShowMoreMenu(!showMoreMenu); }}
              className="flex items-center justify-center w-11 h-11 rounded-full bg-white/10 text-white hover:bg-white/20 transition-all duration-75 active:scale-90 touch-manipulation flex-shrink-0"
            >
              <MoreVertical className="w-6 h-6" />
            </button>

            {/* Bottom Sheet Menu via Portal */}
            {showMoreMenu && createPortal(
              <>
                <div 
                  className="fixed inset-0 bg-black/60 z-[100] animate-in fade-in duration-150" 
                  onClick={(e) => { e.stopPropagation(); setShowMoreMenu(false); }} 
                />
                <div className="fixed bottom-0 left-0 right-0 bg-[#212121] rounded-t-2xl z-[101] animate-in slide-in-from-bottom duration-150 shadow-[0_-10px_40px_rgba(0,0,0,0.5)] border-t border-white/10 pb-safe">
                  <div className="w-12 h-1 bg-white/20 rounded-full mx-auto mt-3 mb-2" />
                  <div className="flex flex-col py-2">
                    <button 
                      type="button"
                      onClick={() => { setShowMoreMenu(false); handleSave(); }}
                      className="w-full flex items-center gap-4 px-6 py-4 text-white hover:bg-white/10 transition-colors"
                    >
                      <Clock className={`w-6 h-6 ${saved ? 'text-orange-500' : ''}`} />
                      <span className="text-[15px] font-medium">{saved ? "Remove from Watch later" : "Save to Watch later"}</span>
                    </button>
                    <button 
                      type="button"
                      onClick={() => {
                        setShowMoreMenu(false);
                        if (!user) { toast.error("Please login to report"); return; }
                        setReportReason("");
                        setReportModalOpen(true);
                      }}
                      className="w-full flex items-center gap-4 px-6 py-4 text-white hover:bg-white/10 transition-colors"
                    >
                      <Flag className="w-6 h-6 text-red-400" />
                      <span className="text-[15px] font-medium text-red-400">Report</span>
                    </button>
                  </div>
                </div>
              </>,
              document.body
            )}
          </div>
        </div>

        {/* ── Channel Row ── */}
        <div className="flex items-center gap-3 mt-1 mb-3">
          {/* Avatar */}
          <div
            className="w-10 h-10 rounded-full overflow-hidden bg-gray-700 flex-shrink-0 cursor-pointer"
            onClick={() => onViewProfile && onViewProfile(uid)}
          >
            {avatar ? (
              <img src={avatar} alt={channelName} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white text-sm font-bold">
                {channelName[0]?.toUpperCase()}
              </div>
            )}
          </div>

          {/* Name & Subs */}
          <div
            className="flex flex-col flex-1 min-w-0 cursor-pointer"
            onClick={() => onViewProfile && onViewProfile(uid)}
          >
            <div className="flex items-center gap-1 text-white font-bold text-[14px]">
              <span className="truncate">{channelName}</span>
              {isVerified && <BadgeCheck className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />}
            </div>
            <span className="text-gray-400 text-[12px]">{followerCount} followers</span>
          </div>

          {/* Subscribe / Following button */}
          {user && uid !== user.id && (
            <button
              type="button"
              onClick={handleFollow}
              className={`flex-shrink-0 px-4 py-2 rounded-full text-[13px] font-bold transition-all duration-75 active:scale-95 touch-manipulation ${
                followId
                  ? "bg-white/10 text-gray-300 hover:bg-white/15 border border-white/10"
                  : "bg-white text-black hover:bg-gray-200"
              }`}
            >
              {followId ? "Following" : "Follow"}
            </button>
          )}
        </div>

        {/* ── Comments Preview (click to open bottom sheet) ── */}
        <div
          data-testid="video-comments-trigger"
          className="bg-white/5 hover:bg-white/8 rounded-xl p-4 cursor-pointer transition-colors touch-manipulation"
          onClick={() => onOpenComments && onOpenComments(post)}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="font-bold text-white text-[14px]">
              Comments <span data-testid="video-comment-count" className="text-gray-400 font-normal">{localCommentsCount}</span>
            </span>
            <ChevronDown className="w-4 h-4 text-gray-400" />
          </div>

          {commentsLoading ? (
            <div className="h-5 w-48 rounded bg-white/10 animate-pulse" />
          ) : firstComment ? (
            <div className="flex gap-3 items-start">
              <div className="w-7 h-7 rounded-full overflow-hidden bg-gray-700 flex-shrink-0">
                <img 
                  src={(firstComment.user_id === user?.id && currentUserChannel) ? currentUserChannel.logo_url : (firstComment.user_avatar || firstComment.avatar_url || `https://api.dicebear.com/6.x/bottts/svg?seed=${firstComment.user_id || firstComment.id}`)} 
                  alt="Avatar" 
                  className="w-full h-full object-cover" 
                />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-white text-[12px] font-semibold mr-2">
                  {(firstComment.user_id === user?.id && currentUserChannel) ? currentUserChannel.name : firstComment.username}
                </span>
                <span className="text-gray-300 text-[12px] line-clamp-1">{firstComment.content || firstComment.text}</span>
              </div>
            </div>
          ) : (
            <p className="text-gray-500 text-[13px]">No comments yet. Be the first!</p>
          )}
        </div>

        {/* ── Suggested Videos ── */}
        {relatedVideos.length > 0 && (
          <div className="mt-6 -mx-1">
            <h3 className="text-white font-bold text-[16px] mb-3 px-1">Up next</h3>
            <div className="flex flex-col gap-1">
              {relatedVideos.map(p => (
                <VideoCard
                  key={p.id}
                  post={p}
                  user={user}
                  onShare={onShare}
                  onClick={() => onSelectVideo && onSelectVideo(p)}
                />
              ))}
            </div>
          </div>
        )}
      </div>



      {/* Report Modal */}
      {reportModalOpen && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/70 animate-in fade-in duration-150" onClick={() => !isReporting && setReportModalOpen(false)} />
          <div className="relative bg-[#1c1c1e] w-full max-w-sm rounded-2xl p-5 shadow-2xl animate-in zoom-in-95 duration-150 border border-white/10">
            <div className="flex items-center gap-2.5 mb-3 text-red-400">
              <Flag className="w-5 h-5" />
              <h3 className="text-white text-base font-bold">Report Video</h3>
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
              autoFocus
              className="w-full bg-black/50 text-white rounded-xl p-3 outline-none focus:ring-1 focus:ring-red-500/50 border border-white/10 resize-none min-h-[84px] text-xs placeholder-gray-500"
              placeholder="Reason for reporting..."
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
            />
            <div className="flex justify-end gap-3 mt-4">
              <button
                type="button"
                disabled={isReporting}
                onClick={() => setReportModalOpen(false)}
                className="px-4 py-1.5 text-xs font-semibold text-gray-300 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitVideoReport}
                disabled={!reportReason.trim() || isReporting}
                className="px-4 py-1.5 text-xs font-bold text-white bg-red-600 rounded-full disabled:opacity-50 disabled:cursor-not-allowed hover:bg-red-700 transition-colors"
              >
                {isReporting ? "Submitting..." : "Submit Report"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
