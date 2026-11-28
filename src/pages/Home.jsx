import React, { useState, useEffect, useMemo, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { ArrowRight } from "lucide-react";
import { WatchIcon } from "@/components/BottomNavigation";
import { useAuth } from "@/lib/AuthContext";
import { hapticNotification } from "@/lib/nativeBridge";
import BannerCarousel from "../components/home/BannerCarousel";
import MatchCountdownTimer from "../components/home/MatchCountdownTimer";
import HomeTournamentCard from "../components/home/HomeTournamentCard";
import RecentChatsFeed from "../components/home/RecentChatsFeed";
import HomeMediaSpotlight from "../components/home/HomeMediaSpotlight";
import { getMasterHomeSnapshot, fetchMasterHomeBundle } from "@/lib/homeDataLoader";

// Custom high-momentum inertia hook: light flick glides fast and continuously (like Reels!)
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

// Helper to strictly identify tournaments where registration is active and open
const isRegistrationOpen = (t) => {
  if (!t || t.is_template === true || !t.title) return false;
  const s = String(t.status || "").trim().toLowerCase();
  if (
    s.includes("close") ||
    s === "live" ||
    s === "completed" ||
    s === "cancelled" ||
    s === "ended"
  ) {
    return false;
  }
  return s.includes("open") || s === "upcoming" || !t.status;
};

export default function Home() {
  const navigate = useNavigate();
  const { user: authUser } = useAuth();
  
  // Instant synchronous master bundle pre-hydration (0ms frame-0 unified render)
  const [homeBundle, setHomeBundle] = useState(() => getMasterHomeSnapshot(authUser?.id));
  const [isInitialLoading, setIsInitialLoading] = useState(() => !homeBundle.hasCache);
  const currentUser = authUser;

  // Standard Hard-Pull / Overscroll to Explore State
  const [pullOffset, setPullOffset] = useState(0);
  const [pullProgress, setPullProgress] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [thresholdMet, setThresholdMet] = useState(false);

  const pullOffsetRef = useRef(0);
  const pullProgressRef = useRef(0);
  const touchStartYRef = useRef(0);
  const touchStartTimeRef = useRef(0);
  const isAtBottomAtTouchStartRef = useRef(false);
  const isTriggeredRef = useRef(false);
  const thresholdMetRef = useRef(false);
  const handlersRef = useRef({});

  const myRegisteredDrag = useMomentumDrag();
  const featuredRow1Drag = useMomentumDrag();
  const featuredRow2Drag = useMomentumDrag();

  const isScrolledToBottom = () => {
    const scrollTop = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;
    const windowHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    const scrollHeight = Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight,
      document.documentElement.offsetHeight,
      document.body.offsetHeight
    );
    return scrollTop + windowHeight >= scrollHeight - 8;
  };

  const triggerExplore = () => {
    if (isTriggeredRef.current) return;
    isTriggeredRef.current = true;
    setThresholdMet(true);
    setPullProgress(1);
    pullProgressRef.current = 1;
    setPullOffset(38);
    setIsPulling(false);

    try {
      hapticNotification("success");
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([35, 50, 35]);
      }
    } catch (e) {}

    setTimeout(() => {
      navigate(createPageUrl("MediaFeed"));
      setTimeout(() => {
        isTriggeredRef.current = false;
        pullOffsetRef.current = 0;
        setPullOffset(0);
        pullProgressRef.current = 0;
        setPullProgress(0);
        setThresholdMet(false);
        thresholdMetRef.current = false;
      }, 800);
    }, 180);
  };

  const PULL_THRESHOLD = 170; // Deliberate firm pull threshold (was 95)

  handlersRef.current = {
    onTouchStart: (e) => {
      if (isTriggeredRef.current) return;
      touchStartYRef.current = e.touches[0].clientY;
      touchStartTimeRef.current = performance.now();
      isAtBottomAtTouchStartRef.current = isScrolledToBottom();
      thresholdMetRef.current = false;
      setThresholdMet(false);
    },
    onTouchMove: (e) => {
      if (isTriggeredRef.current) return;
      const currentY = e.touches[0].clientY;
      const deltaY = touchStartYRef.current - currentY; // positive when dragging UP
      const atBottom = isScrolledToBottom();

      // If user reaches bottom during this swipe, anchor start position so subsequent movement pulls
      if (!isAtBottomAtTouchStartRef.current && atBottom && deltaY > 0) {
        isAtBottomAtTouchStartRef.current = true;
        touchStartYRef.current = currentY;
        return;
      }

      if (isAtBottomAtTouchStartRef.current && atBottom && deltaY > 0) {
        const rawProgress = Math.min(1, Math.max(0, deltaY / PULL_THRESHOLD));
        pullProgressRef.current = rawProgress;
        setPullProgress(rawProgress);

        // Standard physical rubber-band curve: whole homepage moves together smoothly
        const visualOffset = Math.min(Math.pow(deltaY, 0.78) * 1.15, 45);
        pullOffsetRef.current = visualOffset;
        setPullOffset(visualOffset);
        setIsPulling(true);

        const isPastThreshold = deltaY >= PULL_THRESHOLD;
        if (isPastThreshold && !thresholdMetRef.current) {
          thresholdMetRef.current = true;
          setThresholdMet(true);
          try {
            hapticNotification("medium");
            if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(30);
          } catch (err) {}
        } else if (!isPastThreshold && thresholdMetRef.current) {
          thresholdMetRef.current = false;
          setThresholdMet(false);
        }

        if (e.cancelable && deltaY > 8) {
          e.preventDefault();
        }
      } else if (deltaY <= 0 && pullOffsetRef.current > 0) {
        pullOffsetRef.current = 0;
        setPullOffset(0);
        pullProgressRef.current = 0;
        setPullProgress(0);
        setIsPulling(false);
        thresholdMetRef.current = false;
        setThresholdMet(false);
      }
    },
    onTouchEnd: (e) => {
      if (isTriggeredRef.current) return;
      const wasThresholdMet = thresholdMetRef.current;
      const duration = performance.now() - touchStartTimeRef.current;
      const currentY = e.changedTouches?.[0]?.clientY || touchStartYRef.current;
      const deltaY = touchStartYRef.current - currentY;
      const velocity = duration > 0 ? deltaY / duration : 0;
      // Hard deliberate pull: only triggers if threshold was met or firm deliberate fast flick with high displacement
      const isHardFlick = isAtBottomAtTouchStartRef.current && deltaY > 140 && velocity > 1.0;

      isAtBottomAtTouchStartRef.current = false;
      setIsPulling(false);

      if (wasThresholdMet || isHardFlick) {
        triggerExplore();
      } else {
        pullOffsetRef.current = 0;
        setPullOffset(0);
        pullProgressRef.current = 0;
        setPullProgress(0);
        thresholdMetRef.current = false;
        setThresholdMet(false);
      }
    }
  };

  useEffect(() => {
    const onTouchStart = (e) => handlersRef.current.onTouchStart?.(e);
    const onTouchMove = (e) => handlersRef.current.onTouchMove?.(e);
    const onTouchEnd = (e) => handlersRef.current.onTouchEnd?.(e);

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });

    let wheelTimer = null;
    let wheelAccum = 0;

    const handleWheel = (e) => {
      if (isTriggeredRef.current) return;
      if (!isScrolledToBottom()) {
        wheelAccum = 0;
        return;
      }

      if (e.deltaY > 0) {
        wheelAccum += e.deltaY;
        const WHEEL_THRESHOLD = 750; // Increased threshold: requires firm deliberate wheel scroll
        const progress = Math.min(1, wheelAccum / WHEEL_THRESHOLD);
        pullProgressRef.current = progress;
        setPullProgress(progress);
        const visualOffset = progress * 30;
        pullOffsetRef.current = visualOffset;
        setPullOffset(visualOffset);
        setIsPulling(true);

        if (progress >= 0.95) {
          setThresholdMet(true);
        } else {
          setThresholdMet(false);
        }

        if (wheelAccum >= WHEEL_THRESHOLD) {
          wheelAccum = 0;
          triggerExplore();
        } else {
          clearTimeout(wheelTimer);
          wheelTimer = setTimeout(() => {
            wheelAccum = 0;
            pullOffsetRef.current = 0;
            setPullOffset(0);
            pullProgressRef.current = 0;
            setPullProgress(0);
            setIsPulling(false);
            setThresholdMet(false);
          }, 320);
        }
      }
    };

    window.addEventListener("wheel", handleWheel, { passive: true });

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("wheel", handleWheel);
      clearTimeout(wheelTimer);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    fetchMasterHomeBundle(authUser).then((freshBundle) => {
      if (!isMounted) return;
      setHomeBundle(freshBundle);
      setIsInitialLoading(false);
    }).catch((err) => {
      console.warn("Home master bundle fetch error:", err);
      if (isMounted) setIsInitialLoading(false);
    });

    const onAppRefresh = () => {
      const p = (window.location.pathname || '/').toLowerCase();
      if (p !== '/' && p !== '/home') return;
      fetchMasterHomeBundle(authUser, true).then((freshBundle) => {
        if (!isMounted || !freshBundle) return;
        setHomeBundle(freshBundle);
        setIsInitialLoading(false);
      }).catch(() => {});
    };

    window.addEventListener('bh_app_refresh', onAppRefresh);
    window.addEventListener('bh_reload_data', onAppRefresh);
    return () => {
      isMounted = false;
      window.removeEventListener('bh_app_refresh', onAppRefresh);
      window.removeEventListener('bh_reload_data', onAppRefresh);
    };
  }, [authUser?.id]);

  // Match user registrations with tournament data (Up to 4 tournaments)
  const myRegisteredTournaments = useMemo(() => {
    const regs = homeBundle.myRegistrations || [];
    const tourneys = homeBundle.tournaments || [];
    if (regs.length === 0 || tourneys.length === 0) return [];

    const list = [];
    const seenTournamentIds = new Set();

    regs.forEach(reg => {
      if (!reg || !reg.tournament_id || seenTournamentIds.has(reg.tournament_id)) return;
      if (reg.status === "Cancelled" || reg.is_cancelled || reg.status === "Withdrawn") return;

      const t = tourneys.find(tourney => String(tourney.id) === String(reg.tournament_id));
      if (t && t.status !== "Cancelled") {
        seenTournamentIds.add(reg.tournament_id);
        list.push({ tournament: t, registration: reg });
      }
    });

    // Sort: Live matches first, then upcoming by date_time, then completed
    return list.sort((a, b) => {
      const isLiveA = a.tournament.status === "Live";
      const isLiveB = b.tournament.status === "Live";
      if (isLiveA && !isLiveB) return -1;
      if (!isLiveA && isLiveB) return 1;

      const isCompA = a.tournament.status === "Completed";
      const isCompB = b.tournament.status === "Completed";
      if (!isCompA && isCompB) return 1;
      if (isCompA && !isCompB) return -1;

      return new Date(a.tournament.date_time || 0) - new Date(b.tournament.date_time || 0);
    });
  }, [homeBundle.myRegistrations, homeBundle.tournaments]);

  const allTournaments = homeBundle.tournaments || [];
  const featuredRow1 = homeBundle.featuredRow1 || [];
  const featuredRow2 = homeBundle.featuredRow2 || [];
  const openCount = featuredRow1.length + featuredRow2.length;

  return (
    <div 
      className="bg-black text-white pb-2 will-change-transform select-none"
      style={{
        transform: `translateY(-${pullOffset}px)`,
        transition: isPulling ? 'none' : 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Unified Master Skeleton (Only on first-ever load when cache is completely empty) */}
      {isInitialLoading && (
        <div className="space-y-3.5">
          {/* Banner Skeleton */}
          <div className="w-full h-[calc(15.5rem+env(safe-area-inset-top,0px))] sm:h-[calc(18.5rem+env(safe-area-inset-top,0px))] md:h-[calc(21rem+env(safe-area-inset-top,0px))] bh-shimmer" />
          
          <div className="px-1.5 sm:px-4 max-w-7xl mx-auto space-y-3.5">
            {/* Recent Message Skeleton */}
            <div className="h-12 rounded-xl bh-shimmer" />
          
          {/* Tournaments Row Skeleton */}
          <div className="space-y-2">
            <div className="h-4 w-36 rounded bh-shimmer" />
            <div className="flex gap-2 sm:gap-3 overflow-hidden pb-1">
              {Array(4).fill(0).map((_, i) => (
                <div
                  key={i}
                  className="w-[calc((100%-16px)/2.12)] min-w-[calc((100%-16px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] h-56 shrink-0 rounded-2xl border border-white/[0.06] bh-shimmer flex-none"
                />
              ))}
            </div>
          </div>

          {/* Videos Shelf Skeleton */}
          <div className="space-y-2">
            <div className="h-4 w-28 rounded bh-shimmer" />
            <div className="flex gap-2 overflow-hidden">
              {Array(3).fill(0).map((_, i) => (
                <div key={i} className="w-[calc((100%-16px)/2.12)] min-w-[calc((100%-16px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] aspect-[9/13.8] rounded-2xl border border-white/[0.06] bh-shimmer" />
              ))}
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Synchronized Unified Content - All Sections Mount Simultaneously */}
      {!isInitialLoading && (
        <>
          {/* 1. Banner Carousel (Full-Bleed Seamless Edge-to-Edge) */}
          <div className="w-full mb-3.5">
            <BannerCarousel tournaments={allTournaments} initialBanners={homeBundle.banners} />
          </div>

          {/* Countdown Timer (Only shows if match within 12h) */}
          <div className="px-1.5 sm:px-4 max-w-7xl mx-auto mb-3.5">
            <MatchCountdownTimer user={currentUser} registrations={homeBundle.myRegistrations} tournaments={allTournaments} />
          </div>

          {/* 2. Recent Messages & Squad/Group Activity */}
          <RecentChatsFeed user={currentUser} initialChats={homeBundle.recentChats} />

          {/* 3. My Registered Tournaments */}
          {myRegisteredTournaments.length > 0 && (
            <section className="px-1.5 sm:px-4 max-w-7xl mx-auto mb-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                  <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">
                    My Matches
                  </h2>
                </div>
                <Link
                  to={createPageUrl("Tournaments") + "?tab=my"}
                  className="text-xs font-semibold text-white hover:text-zinc-300 flex items-center gap-1 transition-colors shrink-0"
                >
                  <span>All Matches</span>
                  <ArrowRight className="w-3.5 h-3.5 text-white" />
                </Link>
              </div>

              <div className="relative -mx-1.5 sm:-mx-4">
                <div
                  className={`pointer-events-none absolute left-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-r from-black to-transparent transition-opacity duration-150 ${
                    myRegisteredDrag.canScrollLeft ? "opacity-100" : "opacity-0"
                  }`}
                />
                <div
                  ref={myRegisteredDrag.ref}
                  {...myRegisteredDrag.handlers}
                  onClickCapture={myRegisteredDrag.handleClickCapture}
                  className="flex gap-2 sm:gap-3 overflow-x-auto no-scrollbar px-1.5 sm:px-4 pb-2 pt-0.5 overscroll-x-contain cursor-grab active:cursor-grabbing select-none"
                  style={{
                    ...myRegisteredDrag.maskStyle,
                    WebkitOverflowScrolling: "touch",
                    touchAction: "pan-y"
                  }}
                >
                  {myRegisteredTournaments.map(({ tournament, registration }) => (
                    <div
                      key={tournament.id}
                      className="w-[calc((100%-12px)/2.12)] min-w-[calc((100%-12px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] shrink-0 flex-none"
                    >
                      <HomeTournamentCard
                        tournament={tournament}
                        registration={registration}
                        isMyMatch={true}
                      />
                    </div>
                  ))}
                </div>
                <div
                  className={`pointer-events-none absolute right-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-l from-black to-transparent transition-opacity duration-150 ${
                    myRegisteredDrag.canScrollRight ? "opacity-100" : "opacity-0"
                  }`}
                />
              </div>
            </section>
          )}

          {/* 4. Featured Tournaments (2 lines, both sliding independently with fast reel momentum) */}
          {(featuredRow1.length > 0 || featuredRow2.length > 0) && (
            <section className="px-1.5 sm:px-4 max-w-7xl mx-auto mb-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                  <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">
                    Featured Tournaments
                  </h2>
                  <span className="text-[11px] text-zinc-500 font-semibold">
                    ({openCount})
                  </span>
                </div>
                <Link
                  to={createPageUrl("Tournaments")}
                  className="text-xs font-semibold text-white hover:text-zinc-300 flex items-center gap-1 transition-colors shrink-0"
                >
                  <span>All Tournaments</span>
                  <ArrowRight className="w-3.5 h-3.5 text-white" />
                </Link>
              </div>

              <div className="space-y-2 sm:space-y-3">
                {/* Line 1 - Independent Slide */}
                <div className="relative -mx-1.5 sm:-mx-4">
                  <div
                    className={`pointer-events-none absolute left-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-r from-black to-transparent transition-opacity duration-150 ${
                      featuredRow1Drag.canScrollLeft ? "opacity-100" : "opacity-0"
                    }`}
                  />
                  <div
                    ref={featuredRow1Drag.ref}
                    {...featuredRow1Drag.handlers}
                    onClickCapture={featuredRow1Drag.handleClickCapture}
                    className="flex gap-2 sm:gap-3 overflow-x-auto no-scrollbar px-1.5 sm:px-4 pb-0.5 pt-0.5 overscroll-x-contain cursor-grab active:cursor-grabbing select-none"
                    style={{
                      ...featuredRow1Drag.maskStyle,
                      WebkitOverflowScrolling: "touch",
                      touchAction: "pan-y"
                    }}
                  >
                    {featuredRow1.map((tournament) => (
                      <div
                        key={tournament.id}
                        className="w-[calc((100%-12px)/2.12)] min-w-[calc((100%-12px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] shrink-0 flex-none"
                      >
                        <HomeTournamentCard
                          tournament={tournament}
                        />
                      </div>
                    ))}
                  </div>
                  <div
                    className={`pointer-events-none absolute right-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-l from-black to-transparent transition-opacity duration-150 ${
                      featuredRow1Drag.canScrollRight ? "opacity-100" : "opacity-0"
                    }`}
                  />
                </div>

                {/* Line 2 - Independent Slide */}
                {featuredRow2.length > 0 && (
                  <div className="relative -mx-1.5 sm:-mx-4">
                    <div
                      className={`pointer-events-none absolute left-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-r from-black to-transparent transition-opacity duration-150 ${
                        featuredRow2Drag.canScrollLeft ? "opacity-100" : "opacity-0"
                      }`}
                    />
                    <div
                      ref={featuredRow2Drag.ref}
                      {...featuredRow2Drag.handlers}
                      onClickCapture={featuredRow2Drag.handleClickCapture}
                      className="flex gap-2 sm:gap-3 overflow-x-auto no-scrollbar px-1.5 sm:px-4 pb-0.5 pt-0.5 overscroll-x-contain cursor-grab active:cursor-grabbing select-none"
                      style={{
                        ...featuredRow2Drag.maskStyle,
                        WebkitOverflowScrolling: "touch",
                        touchAction: "pan-y"
                      }}
                    >
                      {featuredRow2.map((tournament) => (
                        <div
                          key={tournament.id}
                          className="w-[calc((100%-12px)/2.12)] min-w-[calc((100%-12px)/2.12)] sm:w-[calc((100%-36px)/4.12)] sm:min-w-[calc((100%-36px)/4.12)] shrink-0 flex-none"
                        >
                          <HomeTournamentCard
                            tournament={tournament}
                          />
                        </div>
                      ))}
                    </div>
                    <div
                      className={`pointer-events-none absolute right-0 top-0 bottom-0 w-1.5 sm:w-4 z-10 bg-gradient-to-l from-black to-transparent transition-opacity duration-150 ${
                        featuredRow2Drag.canScrollRight ? "opacity-100" : "opacity-0"
                      }`}
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Trending Reels & Videos Spotlight */}
          <HomeMediaSpotlight user={currentUser} initialReels={homeBundle.reels} initialVideos={homeBundle.videos} />
        </>
      )}

      {/* Footer */}
      <footer className="px-1.5 sm:px-4 pt-1 pb-1 text-center max-w-7xl mx-auto relative overflow-hidden select-none">
        <div className="relative z-10 flex flex-col items-center justify-center gap-1">
          <img 
            src="/logo.png" 
            alt="BattleHub Logo" 
            className="w-7 h-7 object-contain drop-shadow-md cursor-pointer transition-transform duration-300"
            style={{
              transform: thresholdMet ? 'scale(1.18)' : pullOffset > 0 ? `scale(${1 + (pullOffset / 50) * 0.12})` : 'scale(1)',
            }}
            onClick={triggerExplore}
          />
          <div className="space-y-0.5">
            <h3 className="text-xs sm:text-sm font-semibold tracking-wide text-zinc-400 flex items-center justify-center gap-1.5">
              <span>Made with</span>
              <span className="text-red-500">❤️</span>
              <span>by</span>
              <span className="font-extrabold text-white tracking-wider">
                Battle<span className="text-orange-500">Hub</span>
              </span>
            </h3>
          </div>
        </div>

        {/* Pull-to-Explore Circular Ring with Emerging Explore Icon */}
        <div 
          className="relative w-8 h-8 mx-auto mt-1 flex items-center justify-center pointer-events-none transition-all duration-200"
          style={{
            opacity: pullOffset > 3 ? Math.min(1, pullOffset / 14) : 0,
          }}
        >
          {/* SVG Progress Circle */}
          <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 44 44">
            <defs>
              <linearGradient id="exploreOrangeRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#d95302" />
                <stop offset="50%" stopColor="#F35F03" />
                <stop offset="100%" stopColor="#fb923c" />
              </linearGradient>
            </defs>

            {/* Subtle Track */}
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="rgba(243, 95, 3, 0.15)"
              strokeWidth="2.5"
            />

            {/* Drawing Line (fills 0% to 100%) */}
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="url(#exploreOrangeRingGrad)"
              strokeWidth="2.8"
              strokeLinecap="round"
              style={{
                strokeDasharray: 113.1,
                strokeDashoffset: 113.1 * (1 - pullProgress),
                transition: isPulling ? 'none' : 'stroke-dashoffset 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            />
          </svg>

          {/* Center Watch Icon (Starts appearing at 50%, clearly visible and growing from 70% onwards) */}
          <div 
            className="flex items-center justify-center transition-all duration-150"
            style={{
              opacity: pullProgress < 0.5 
                ? 0 
                : pullProgress < 0.7 
                  ? ((pullProgress - 0.5) / 0.2) * 0.45 
                  : 0.45 + ((pullProgress - 0.7) / 0.3) * 0.55,
              transform: pullProgress < 0.5 
                ? 'scale(0.6)' 
                : pullProgress < 0.7 
                  ? `scale(${0.65 + ((pullProgress - 0.5) / 0.2) * 0.25})` 
                  : `scale(${0.9 + ((pullProgress - 0.7) / 0.3) * 0.3})`,
            }}
          >
            <WatchIcon className="w-4 h-4 text-orange-400" />
          </div>
        </div>
      </footer>
    </div>
  );
}
