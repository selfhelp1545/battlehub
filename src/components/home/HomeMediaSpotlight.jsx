import { supabase } from "@/lib/supabaseClient";
import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { ArrowRight } from "lucide-react";
import { collection, query, orderBy, limit, onSnapshot, doc, getDoc } from "@/lib/supabaseAdapter";
import { db } from "@/lib/supabaseAdapter";
import { formatDistanceToNow } from "date-fns";
import { useAuth } from "@/lib/AuthContext";
import { rankVideosForUser, recordVideoInteraction } from "@/lib/videoRecommendationEngine";
import SmoothImage from "@/components/common/SmoothImage";

const FALLBACK_REEL_THUMB = "https://images.unsplash.com/photo-1542751371-adc38448a05e?q=75&w=480&auto=format&fit=crop";
const FALLBACK_VIDEO_THUMB = "https://images.unsplash.com/photo-1511512578047-dfb367046420?q=75&w=720&auto=format&fit=crop";
const DEFAULT_AVATAR = "https://cdn-icons-png.flaticon.com/512/8254/8254413.png";

const formatViews = (count) => {
  const num = Number(count) || 0;
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M views`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K views`;
  return num === 1 ? "1 view" : `${num} views`;
};

const formatDuration = (val) => {
  if (!val) return null;
  if (typeof val === "string" && val.includes(":")) return val;
  const sec = parseFloat(val);
  if (isNaN(sec) || sec <= 0) return null;
  const mins = Math.floor(sec / 60);
  const remainingSecs = Math.floor(sec % 60);
  return `${mins}:${remainingSecs < 10 ? "0" : ""}${remainingSecs}`;
};

const getTimeAgo = (timestamp) => {
  if (!timestamp) return "Recently";
  try {
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return "Recently";
    return formatDistanceToNow(d, { addSuffix: true });
  } catch {
    return "Recently";
  }
};

// Official BattleHub Verified Rosette Tick (Orange)
function VerifiedBadge({ className = "w-3 h-3 text-[#F35F03]" }) {
  return (
    <svg
      className={`${className} shrink-0 inline-block drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]`}
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <path d="M10.9 2.1a2.4 2.4 0 0 1 2.2 0l1.3.7c.4.2.8.3 1.3.3l1.5.1a2.4 2.4 0 0 1 2.2 1.6l.5 1.4c.2.4.4.8.7 1.1l1.1 1 a2.4 2.4 0 0 1 .7 2.6l-.4 1.4c-.1.5-.1 1 0 1.5l.4 1.4a2.4 2.4 0 0 1-.7 2.6l-1.1 1c-.3.3-.5.7-.7 1.1l-.5 1.4a2.4 2.4 0 0 1-2.2 1.6l-1.5.1c-.5 0-.9.1-1.3.3l-1.3.7a2.4 2.4 0 0 1-2.2 0l-1.3-.7c-.4-.2-.8-.3-1.3-.3l-1.5-.1a2.4 2.4 0 0 1-2.2-1.6l-.5-1.4c-.2-.4-.4-.8-.7-1.1l-1.1-1a2.4 2.4 0 0 1-.7-2.6l.4-1.4c.1-.5.1-1 0-1.5l-.4-1.4a2.4 2.4 0 0 1 .7-2.6l1.1-1c.3-.3.5-.7.7-1.1l.5-1.4a2.4 2.4 0 0 1 2.2-1.6l1.5-.1c.5 0 .9-.1 1.3-.3l1.3-.7zM9.7 14.3l-2.3-2.3a.9.9 0 0 0-1.3 1.3l3 3c.4.4 1 .4 1.4 0l6-6a.9.9 0 0 0-1.3-1.3l-5.5 5.3z" />
    </svg>
  );
}

const isItemVerified = (item, name) => {
  if (!item) return false;
  const upperName = (name || item.channel_name || item.author_name || "").toUpperCase();
  return Boolean(
    item.is_verified ||
    item.verified ||
    item.channel_verified ||
    item.author_verified ||
    item.channel_is_verified ||
    item.channel?.is_verified ||
    item.channel?.verified ||
    item.author_is_verified ||
    item.author?.is_verified ||
    item.author?.verified ||
    item.author_role === "admin" ||
    item.user_role === "admin" ||
    item.role === "admin" ||
    item.author_id === "shopecdiv@gmail.com" ||
    item.user_id === "shopecdiv@gmail.com" ||
    upperName.includes("BATTLEHUB") ||
    upperName.includes("ADMIN") ||
    upperName.includes("OFFICIAL")
  );
};

// Module-level persistent cache for 0ms frame-0 render
let _homeMediaCache = null;
try {
  const local = localStorage.getItem("bh_home_media_cache");
  if (local) _homeMediaCache = JSON.parse(local);
} catch (e) {}

// Custom high-momentum inertia hook: light flick glides fast and continuously!
function useMomentumDrag() {
  const containerRef = useRef(null);
  const isDownRef = useRef(false);
  const startXRef = useRef(0);
  const startScrollLeftRef = useRef(0);
  const lastXRef = useRef(0);
  const lastTimeRef = useRef(0);
  const velocityRef = useRef(0);
  const rafIdRef = useRef(null);
  const hasMovedRef = useRef(false);
  const [scrollProgress, setScrollProgress] = useState({ canScrollLeft: false, canScrollRight: true });

  const updateScrollProgress = () => {
    if (!containerRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = containerRef.current;
    const canLeft = scrollLeft > 2;
    const canRight = scrollLeft + clientWidth < scrollWidth - 2;
    setScrollProgress(prev => {
      if (prev.canScrollLeft === canLeft && prev.canScrollRight === canRight) return prev;
      return { canScrollLeft: canLeft, canScrollRight: canRight };
    });
  };

  const stopGlide = () => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    updateScrollProgress();
  };

  const startGlide = (initialVelocity) => {
    stopGlide();
    let v = initialVelocity * 46;
    const maxV = 42;
    if (v > maxV) v = maxV;
    if (v < -maxV) v = -maxV;

    const friction = 0.955;

    const step = () => {
      if (!containerRef.current || Math.abs(v) < 0.25) {
        stopGlide();
        return;
      }

      const prev = containerRef.current.scrollLeft;
      containerRef.current.scrollLeft -= v;
      updateScrollProgress();

      if (Math.abs(containerRef.current.scrollLeft - prev) < 0.1 && Math.abs(v) > 2) {
        stopGlide();
        return;
      }

      v *= friction;
      rafIdRef.current = requestAnimationFrame(step);
    };

    rafIdRef.current = requestAnimationFrame(step);
  };

  const handlePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    const wasGliding = rafIdRef.current !== null;
    stopGlide();
    isDownRef.current = true;
    hasMovedRef.current = wasGliding;
    startXRef.current = e.clientX;
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();
    velocityRef.current = 0;
    if (containerRef.current) {
      startScrollLeftRef.current = containerRef.current.scrollLeft;
    }
  };

  const handlePointerMove = (e) => {
    if (!isDownRef.current || !containerRef.current) return;
    const now = performance.now();
    const dt = Math.max(1, now - lastTimeRef.current);
    const currentX = e.clientX;
    const dx = currentX - lastXRef.current;

    const instantVelocity = dx / dt;
    velocityRef.current = velocityRef.current * 0.35 + instantVelocity * 0.65;

    lastXRef.current = currentX;
    lastTimeRef.current = now;

    const totalMoved = currentX - startXRef.current;
    if (Math.abs(totalMoved) > 4) {
      hasMovedRef.current = true;
    }

    containerRef.current.scrollLeft = startScrollLeftRef.current - totalMoved * 1.35;
    updateScrollProgress();
  };

  const handlePointerUp = () => {
    if (!isDownRef.current) return;
    isDownRef.current = false;

    if (hasMovedRef.current && Math.abs(velocityRef.current) > 0.035) {
      startGlide(velocityRef.current);
    }

    setTimeout(() => {
      hasMovedRef.current = false;
    }, 80);
  };

  const handlePointerCancel = () => {
    isDownRef.current = false;
    setTimeout(() => {
      hasMovedRef.current = false;
    }, 80);
    stopGlide();
  };

  const handleClickCapture = (e) => {
    if (hasMovedRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  useEffect(() => {
    updateScrollProgress();
    const el = containerRef.current;
    if (el) {
      el.addEventListener('scroll', updateScrollProgress, { passive: true });
      let ro = null;
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(() => {
          updateScrollProgress();
        });
        ro.observe(el);
      }
      return () => {
        el.removeEventListener('scroll', updateScrollProgress);
        if (ro) ro.disconnect();
        stopGlide();
      };
    }
    return () => stopGlide();
  }, []);

  const maskStyle = {
    WebkitMaskImage: scrollProgress.canScrollLeft && scrollProgress.canScrollRight
      ? 'linear-gradient(to right, transparent 0px, black 16px, black calc(100% - 16px), transparent 100%)'
      : scrollProgress.canScrollLeft
      ? 'linear-gradient(to right, transparent 0px, black 16px, black 100%)'
      : scrollProgress.canScrollRight
      ? 'linear-gradient(to right, black 0px, black calc(100% - 16px), transparent 100%)'
      : 'none',
    maskImage: scrollProgress.canScrollLeft && scrollProgress.canScrollRight
      ? 'linear-gradient(to right, transparent 0px, black 16px, black calc(100% - 16px), transparent 100%)'
      : scrollProgress.canScrollLeft
      ? 'linear-gradient(to right, transparent 0px, black 16px, black 100%)'
      : scrollProgress.canScrollRight
      ? 'linear-gradient(to right, black 0px, black calc(100% - 16px), transparent 100%)'
      : 'none',
  };

  return {
    ref: containerRef,
    hasMovedRef,
    handleClickCapture,
    canScrollLeft: scrollProgress.canScrollLeft,
    canScrollRight: scrollProgress.canScrollRight,
    maskStyle,
    handlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onPointerLeave: handlePointerUp,
    }
  };
}

// Hook for 1-by-1 snapping horizontal slider with ultra-fast swipe gestures
function useSingleSnapDrag(itemCount) {
  const containerRef = useRef(null);
  const isDownRef = useRef(false);
  const startXRef = useRef(0);
  const startScrollLeftRef = useRef(0);
  const lastXRef = useRef(0);
  const lastTimeRef = useRef(0);
  const velocityRef = useRef(0);
  const hasMovedRef = useRef(false);
  const rafRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const itemCountRef = useRef(itemCount);
  itemCountRef.current = itemCount;
  const [scrollProgress, setScrollProgress] = useState({ canScrollLeft: false, canScrollRight: true });

  const updateScrollProgress = () => {
    if (!containerRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = containerRef.current;
    const canLeft = scrollLeft > 2;
    const canRight = scrollLeft + clientWidth < scrollWidth - 2;
    setScrollProgress(prev => {
      if (prev.canScrollLeft === canLeft && prev.canScrollRight === canRight) return prev;
      return { canScrollLeft: canLeft, canScrollRight: canRight };
    });
  };

  const getStep = () => {
    if (!containerRef.current) return 0;
    return containerRef.current.clientWidth + 12; // gap-3 is 12px
  };

  const stopTween = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  // Ultra-fast 170ms snappy ease-out tween
  const fastSnapTween = (targetScrollLeft, duration = 170) => {
    stopTween();
    if (!containerRef.current) return;
    const start = containerRef.current.scrollLeft;
    const change = targetScrollLeft - start;
    if (Math.abs(change) < 1) {
      containerRef.current.scrollLeft = targetScrollLeft;
      return;
    }

    const startTime = performance.now();
    const step = (currentTime) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(1, elapsed / duration);
      // Fast cubic ease-out
      const ease = 1 - Math.pow(1 - progress, 3);

      if (containerRef.current) {
        containerRef.current.scrollLeft = start + change * ease;
        updateScrollProgress();
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        if (containerRef.current) {
          containerRef.current.scrollLeft = targetScrollLeft;
        }
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const scrollTo = (index) => {
    if (!containerRef.current) return;
    const step = getStep();
    if (step <= 0) return;
    const target = Math.max(0, Math.min(itemCountRef.current - 1, index));
    fastSnapTween(target * step, 190);
    setActiveIndex(target);
  };

  const handlePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    stopTween();
    isDownRef.current = true;
    hasMovedRef.current = false;
    startXRef.current = e.clientX;
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();
    velocityRef.current = 0;
    if (containerRef.current) {
      startScrollLeftRef.current = containerRef.current.scrollLeft;
    }
  };

  const handlePointerMove = (e) => {
    if (!isDownRef.current || !containerRef.current) return;
    const now = performance.now();
    const dt = Math.max(1, now - lastTimeRef.current);
    const currentX = e.clientX;
    const dx = currentX - lastXRef.current;

    const instantVelocity = dx / dt;
    velocityRef.current = velocityRef.current * 0.35 + instantVelocity * 0.65;
    lastXRef.current = currentX;
    lastTimeRef.current = now;

    const totalMoved = currentX - startXRef.current;
    if (Math.abs(totalMoved) > 4) {
      hasMovedRef.current = true;
    }

    // 1.35x tracking speed makes the drag feel fast and light
    containerRef.current.scrollLeft = startScrollLeftRef.current - totalMoved * 1.35;
  };

  const handlePointerUp = () => {
    if (!isDownRef.current) return;
    isDownRef.current = false;
    if (!containerRef.current) return;

    const step = getStep();
    if (step > 0) {
      const startIndex = Math.round(startScrollLeftRef.current / step);
      const totalMoved = lastXRef.current - startXRef.current;
      const v = velocityRef.current;

      let targetIndex = startIndex;
      // Ultra-responsive fast swipe: even a light 15px flick triggers immediate fast slide
      if (totalMoved < -15 || v < -0.08) {
        const jump = Math.abs(v) > 1.1 ? 2 : 1;
        targetIndex = Math.min(itemCountRef.current - 1, startIndex + jump);
      } else if (totalMoved > 15 || v > 0.08) {
        const jump = Math.abs(v) > 1.1 ? 2 : 1;
        targetIndex = Math.max(0, startIndex - jump);
      } else {
        targetIndex = Math.round(containerRef.current.scrollLeft / step);
      }

      targetIndex = Math.max(0, Math.min(itemCountRef.current - 1, targetIndex));
      fastSnapTween(targetIndex * step, 170);
      setActiveIndex(targetIndex);
    }

    setTimeout(() => {
      hasMovedRef.current = false;
    }, 60);
  };

  const handleScroll = (e) => {
    if (isDownRef.current || rafRef.current) return;
    const el = e.currentTarget;
    const step = el.clientWidth + 12;
    if (step <= 0) return;
    const idx = Math.round(el.scrollLeft / step);
    if (idx >= 0 && idx < itemCountRef.current) {
      setActiveIndex(idx);
    }
  };

  useEffect(() => {
    updateScrollProgress();
    const el = containerRef.current;
    if (el) {
      let ro = null;
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(() => {
          updateScrollProgress();
        });
        ro.observe(el);
      }
      return () => {
        if (ro) ro.disconnect();
        stopTween();
      };
    }
    return () => stopTween();
  }, []);

  const maskStyle = {
    WebkitMaskImage: scrollProgress.canScrollLeft && scrollProgress.canScrollRight
      ? 'linear-gradient(to right, transparent 0px, black 16px, black calc(100% - 16px), transparent 100%)'
      : scrollProgress.canScrollLeft
      ? 'linear-gradient(to right, transparent 0px, black 16px, black 100%)'
      : scrollProgress.canScrollRight
      ? 'linear-gradient(to right, black 0px, black calc(100% - 16px), transparent 100%)'
      : 'none',
    maskImage: scrollProgress.canScrollLeft && scrollProgress.canScrollRight
      ? 'linear-gradient(to right, transparent 0px, black 16px, black calc(100% - 16px), transparent 100%)'
      : scrollProgress.canScrollLeft
      ? 'linear-gradient(to right, transparent 0px, black 16px, black 100%)'
      : scrollProgress.canScrollRight
      ? 'linear-gradient(to right, black 0px, black calc(100% - 16px), transparent 100%)'
      : 'none',
  };

  return {
    ref: containerRef,
    hasMovedRef,
    activeIndex,
    scrollTo,
    canScrollLeft: scrollProgress.canScrollLeft,
    canScrollRight: scrollProgress.canScrollRight,
    maskStyle,
    handlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: (e) => {
        handlePointerMove(e);
        updateScrollProgress();
      },
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerUp,
      onPointerLeave: handlePointerUp,
      onScroll: (e) => {
        handleScroll(e);
        updateScrollProgress();
      },
    }
  };
}

export default function HomeMediaSpotlight({ user: propUser, initialReels = [], initialVideos = [] }) {
  const { user: authUser } = useAuth();
  const user = propUser || authUser;
  const navigate = useNavigate();
  const reelsDrag = useMomentumDrag();
  const [reels, setReels] = useState(() => {
    if (initialReels && initialReels.length > 0) return initialReels;
    const cached = _homeMediaCache?.cachedReels || [];
    return rankVideosForUser(cached, user?.id);
  });
  const [videos, setVideos] = useState(() => {
    if (initialVideos && initialVideos.length > 0) return initialVideos;
    const cached = _homeMediaCache?.cachedVideos || (_homeMediaCache?.cachedVideo ? [_homeMediaCache.cachedVideo] : []);
    return rankVideosForUser(cached, user?.id);
  });
  const videosDrag = useSingleSnapDrag(videos.length);
  const [loading, setLoading] = useState(() => !(_homeMediaCache?.cachedReels?.length > 0 || _homeMediaCache?.cachedVideos?.length > 0));

  useEffect(() => {
    let isMounted = true;

    async function fetchSpotlightMedia() {
      try {
        const { data: all, error } = await supabase
          .from("media_posts")
          .select("*")
          .eq("status", "published")
          .order("created_at", { ascending: false })
          .limit(30);

        if (error) {
          console.error("HomeMediaSpotlight supabase error:", error);
          if (isMounted) setLoading(false);
          return;
        }

        if (!isMounted || !all || all.length === 0) {
          if (isMounted) setLoading(false);
          return;
        }

        // Batch fetch authors in single query
        const uids = [...new Set(all.map(p => p.user_id || p.author_id).filter(Boolean))];
        let usersMap = {};
        if (uids.length > 0) {
          const { data: uDocs } = await supabase
            .from("users")
            .select("id, ign, full_name, avatar_url, role")
            .in("id", uids);
          if (uDocs) {
            uDocs.forEach(u => { usersMap[u.id] = u; });
          }
        }

        for (let item of all) {
          const uData = usersMap[item.user_id || item.author_id];
          if (uData) {
            if (!item.author_name && !item.channel_name) {
              item.author_name = uData.ign || uData.full_name;
              item.author_avatar = uData.avatar_url;
            }
            item.author_is_verified = Boolean(uData.role === "admin");
            item.author_role = uData.role;
          }
        }

        // Filter Reels (vertical / shorts)
        const reelPosts = all.filter(
          (p) =>
            p.type === "reel" ||
            p.video_type === "short" ||
            p.aspect_ratio === "vertical" ||
            (p.tags && Array.isArray(p.tags) && p.tags.includes("reel"))
        );

        // Filter Landscape Videos
        const vidPosts = all.filter(
          (p) =>
            p.type === "video" ||
            p.video_type === "video" ||
            p.aspect_ratio === "landscape" ||
            (!reelPosts.some((r) => r.id === p.id))
        );

        const rankedReels = rankVideosForUser(reelPosts, user?.id);
        const rankedVideos = rankVideosForUser(vidPosts, user?.id);

        if (isMounted) {
          setReels(rankedReels);
          setVideos(rankedVideos);
          setLoading(false);
          _homeMediaCache = {
            cachedReels: rankedReels.slice(0, 8),
            cachedVideos: rankedVideos.slice(0, 5),
            cachedVideo: rankedVideos[0] || null,
          };
          try {
            localStorage.setItem(
              "bh_home_media_cache",
              JSON.stringify(_homeMediaCache)
            );
          } catch {}
        }
      } catch (err) {
        console.error("HomeMediaSpotlight fetch error:", err);
        if (isMounted) setLoading(false);
      }
    }

    fetchSpotlightMedia();

    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  const handleReelClick = (reel) => {
    if (reelsDrag.hasMovedRef.current) {
      return;
    }
    if (!reel?.id) {
      navigate(createPageUrl("MediaFeed") + "?tab=reels");
      return;
    }
    // Record positive interest signal
    recordVideoInteraction(user?.id, reel, "watch", { percentage: 60, watchedSeconds: 15 });
    navigate(`${createPageUrl("MediaFeed")}?tab=reels&postId=${reel.id}`);
  };

  const handleVideoClick = (vid) => {
    if (videosDrag.hasMovedRef.current) {
      return;
    }
    if (!vid?.id) {
      navigate(createPageUrl("MediaFeed") + "?tab=videos");
      return;
    }
    // Record positive interest signal
    recordVideoInteraction(user?.id, vid, "watch", { percentage: 60, watchedSeconds: 30 });
    navigate(`${createPageUrl("MediaFeed")}?tab=videos&postId=${vid.id}`);
  };

  if (loading && reels.length === 0 && videos.length === 0) {
    return (
      <section className="px-1.5 sm:px-4 max-w-7xl mx-auto mb-7 space-y-2.5">
        <div className="h-4 w-32 rounded bh-shimmer" />
        <div className="flex gap-2 overflow-hidden py-1">
          <div className="w-[calc((100%-12px)/2.12)] min-w-[calc((100%-12px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] shrink-0 aspect-[9/13.8] rounded-2xl border border-white/[0.06] bh-shimmer" />
          <div className="w-[calc((100%-12px)/2.12)] min-w-[calc((100%-12px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] shrink-0 aspect-[9/13.8] rounded-2xl border border-white/[0.06] bh-shimmer" />
          <div className="w-[calc((100%-12px)/2.12)] min-w-[calc((100%-12px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] shrink-0 aspect-[9/13.8] rounded-2xl border border-white/[0.06] bh-shimmer" />
        </div>
        <div className="w-full aspect-[16/10] rounded-2xl border border-white/[0.06] bh-shimmer" />
      </section>
    );
  }

  if (reels.length === 0 && videos.length === 0) {
    return null;
  }

  return (
    <section className="px-1.5 sm:px-4 max-w-7xl mx-auto mb-2 space-y-3">
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">
            Latest Videos
          </h2>
        </div>
      </div>

      {/* 1. YouTube Shorts / Instagram Reels Style */}
      {reels.length > 0 && (
        <div className="relative -mx-1.5 sm:-mx-4">
          <div
            className={`pointer-events-none absolute left-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-r from-black to-transparent transition-opacity duration-150 ${
              reelsDrag.canScrollLeft ? "opacity-100" : "opacity-0"
            }`}
          />
          <div
            ref={reelsDrag.ref}
            {...reelsDrag.handlers}
            className="flex gap-2 sm:gap-2.5 overflow-x-auto no-scrollbar px-1.5 sm:px-4 py-1 cursor-grab active:cursor-grabbing select-none overscroll-x-contain"
            style={{
              ...reelsDrag.maskStyle,
              WebkitOverflowScrolling: "touch",
              touchAction: "pan-y"
            }}
          >
          {reels.map((reel) => {
            const thumb = reel.thumbnail_url || reel.media_urls?.[0] || FALLBACK_REEL_THUMB;
            const viewsStr = formatViews(reel.views || reel.viewers?.length || 0);
            const title = reel.title || "Untitled Reel";
            const channelName =
              reel.channel_name ||
              reel.author_name ||
              reel.author_ign ||
              reel.author?.ign ||
              "Creator";
            const channelAvatar =
              reel.channel_logo ||
              reel.author_avatar ||
              reel.author?.avatar_url ||
              DEFAULT_AVATAR;
            const isVerified = isItemVerified(reel, channelName);

            return (
              <div
                key={reel.id}
                onClick={() => handleReelClick(reel)}
                style={{ transform: "translateZ(0)" }}
                className="relative w-[calc((100%-12px)/2.12)] min-w-[calc((100%-12px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] shrink-0 aspect-[9/13.8] rounded-2xl overflow-hidden bg-zinc-950/90 border border-white/[0.08] hover:border-white/[0.18] active:scale-[0.98] transition-all duration-150 group cursor-pointer shadow-sm select-none will-change-transform"
              >
                {/* Clean Poster Image */}
                <SmoothImage
                  src={thumb}
                  alt={title}
                  width={480}
                  fallback={FALLBACK_REEL_THUMB}
                  loading="eager"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none select-none"
                />

                {/* Subtle Bottom Gradient with Title, Channel Logo/Name & Views */}
                <div className="absolute inset-x-0 bottom-0 pt-16 pb-2.5 px-2.5 bg-gradient-to-t from-black/95 via-black/70 to-transparent flex flex-col justify-end pointer-events-none">
                  {/* Reel Title */}
                  <h3 className="text-[11px] sm:text-xs font-bold text-white line-clamp-2 leading-tight drop-shadow-md">
                    {title}
                  </h3>

                  {/* Channel Logo & Name */}
                  <div className="flex items-center gap-1.5 mt-1.5 min-w-0">
                    <div className="w-4 h-4 rounded-full overflow-hidden bg-zinc-800 border border-white/20 shrink-0 shadow-sm">
                      <img
                        src={channelAvatar}
                        alt=""
                        draggable={false}
                        className="w-full h-full object-cover pointer-events-none"
                        onError={(e) => {
                          e.currentTarget.src = DEFAULT_AVATAR;
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[10px] sm:text-[11px] font-semibold text-zinc-200 truncate drop-shadow">
                        {channelName}
                      </span>
                      {isVerified && (
                        <VerifiedBadge className="w-3 h-3 text-[#F35F03]" />
                      )}
                    </div>
                  </div>

                  {/* Views count */}
                  <p className="text-[9px] sm:text-[10px] text-zinc-400 font-medium mt-0.5 drop-shadow">
                    {viewsStr}
                  </p>
                </div>
              </div>
            );
          })}
          </div>
          <div
            className={`pointer-events-none absolute right-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-l from-black to-transparent transition-opacity duration-150 ${
              reelsDrag.canScrollRight ? "opacity-100" : "opacity-0"
            }`}
          />
        </div>
      )}

      {/* 2. YouTube Landscape Video Shelf */}
      {videos.length > 0 && (
        <div className="space-y-2.5">
          <div className="relative -mx-1.5 sm:-mx-4">
            <div
              className={`pointer-events-none absolute left-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-r from-black to-transparent transition-opacity duration-150 ${
                videosDrag.canScrollLeft ? "opacity-100" : "opacity-0"
              }`}
            />
            <div
              ref={videosDrag.ref}
              {...videosDrag.handlers}
              className="flex gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar px-1.5 sm:px-4 py-1 cursor-grab active:cursor-grabbing select-none overscroll-x-contain"
              style={{
                ...videosDrag.maskStyle,
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y"
              }}
            >
            {videos.map((video) => {
              const durationStr = formatDuration(video.duration);
              const thumb = video.thumbnail_url || video.media_urls?.[0] || FALLBACK_VIDEO_THUMB;
              const viewsStr = formatViews(video.views || video.viewers?.length || 0);
              const title = video.title || "Untitled Video";
              const channelName =
                video.channel_name ||
                video.author_name ||
                video.author_ign ||
                video.author?.ign ||
                "Creator";
              const channelAvatar =
                video.channel_logo ||
                video.author_avatar ||
                video.author?.avatar_url ||
                DEFAULT_AVATAR;
              const timeAgo = getTimeAgo(video.created_date || video.created_at);
              const isVerified = isItemVerified(video, channelName);

              return (
                <div
                  key={video.id}
                  onClick={() => handleVideoClick(video)}
                  style={{ transform: "translateZ(0)" }}
                  className="w-[92%] min-w-[92%] sm:w-[calc((100%-24px)/1.5)] sm:min-w-[calc((100%-24px)/1.5)] shrink-0 bg-zinc-950/90 border border-white/[0.08] hover:border-white/[0.18] rounded-2xl overflow-hidden transition-all duration-200 cursor-pointer group active:scale-[0.99] shadow-sm select-none flex flex-col will-change-transform"
                >
                  {/* 16:9 Thumbnail */}
                  <div className="relative aspect-[16/9] w-full bg-zinc-900 overflow-hidden">
                    <SmoothImage
                      src={thumb}
                      alt={title}
                      width={640}
                      fallback={FALLBACK_VIDEO_THUMB}
                      loading="eager"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none select-none"
                    />

                    {/* Bottom-right Duration badge */}
                    {durationStr && (
                      <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 bg-black/85 backdrop-blur-sm rounded text-[11px] font-semibold text-white tracking-wider pointer-events-none">
                        {durationStr}
                      </div>
                    )}
                  </div>

                  {/* Video Metadata */}
                  <div className="p-3 sm:p-3.5 flex items-start gap-3 flex-1">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full overflow-hidden bg-zinc-800 border border-white/10 shrink-0 mt-0.5">
                      <img
                        src={channelAvatar}
                        alt=""
                        draggable={false}
                        className="w-full h-full object-cover pointer-events-none"
                        onError={(e) => {
                          e.currentTarget.src = DEFAULT_AVATAR;
                        }}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-zinc-100 group-hover:text-white transition-colors line-clamp-2 leading-snug">
                        {title}
                      </h3>
                      <p className="text-[11px] text-zinc-400 mt-1 flex items-center gap-1.5 flex-wrap">
                        <span className="font-medium text-zinc-300 truncate max-w-[150px] inline-flex items-center gap-1">
                          <span className="truncate">{channelName}</span>
                          {isVerified && (
                            <VerifiedBadge className="w-3.5 h-3.5 text-[#F35F03]" />
                          )}
                        </span>
                        <span>•</span>
                        <span>{viewsStr}</span>
                        <span>•</span>
                        <span>{timeAgo}</span>
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
            <div
              className={`pointer-events-none absolute right-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-l from-black to-transparent transition-opacity duration-150 ${
                videosDrag.canScrollRight ? "opacity-100" : "opacity-0"
              }`}
            />
          </div>
        </div>
      )}

    </section>
  );
}
