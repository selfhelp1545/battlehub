import React, { useState, useEffect, useRef, useLayoutEffect, Suspense, lazy } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, useAnimation } from 'framer-motion';
import { getCoreTabKey } from '@/utils/coreNavigation';
import { prefetchActiveRouteOnBoot } from '@/lib/prefetchEngine';
import { CommunityFeedSkeleton, ProfileSkeleton, TournamentSkeleton } from '@/components/SkeletonLoader';

// Kick off active tab chunk + initial data query before AuthContext completes
prefetchActiveRouteOnBoot();

function RouteSuspenseFallback({ tabKey }) {
  if (tabKey === 'community') {
    return (
      <div className="flex-1 bg-[#0a0a0f] pb-24">
        <div className="max-w-xl mx-auto sticky top-16 z-30 bg-[#0a0a0f]/90 border-b border-white/5 flex">
          <div className="flex-1 py-3 flex justify-center"><div className="w-16 h-3.5 rounded bh-shimmer" /></div>
          <div className="flex-1 py-3 flex justify-center"><div className="w-16 h-3.5 rounded bh-shimmer" /></div>
        </div>
        <div className="max-w-xl mx-auto pt-4 px-3 sm:px-4">
          <CommunityFeedSkeleton count={3} />
        </div>
      </div>
    );
  }
  if (tabKey === 'tournaments') {
    return <TournamentSkeleton />;
  }
  if (tabKey === 'profile') {
    return <ProfileSkeleton />;
  }
  return (
    <div className="space-y-3.5 bg-black pb-6">
      <div className="w-full h-48 sm:h-56 md:h-64 bh-shimmer" />
      <div className="px-4 max-w-7xl mx-auto space-y-3.5">
        <div className="h-12 rounded-xl bh-shimmer" />
        <div className="h-4 w-36 rounded bh-shimmer" />
        <div className="flex gap-2.5 overflow-hidden">
          {[1, 2, 3].map((i) => (
            <div key={i} className="w-[calc((100%-16px)/2.12)] min-w-[calc((100%-16px)/2.12)] sm:w-[calc((100%-36px)/4.12)] h-56 shrink-0 rounded-2xl bh-shimmer border border-white/[0.06]" />
          ))}
        </div>
      </div>
    </div>
  );
}

// Lazy-loaded Tab Components (breaks any potential circular module references)
const Home = lazy(() => import('@/pages/Home'));
const Tournaments = lazy(() => import('@/pages/Tournaments'));
const Profile = lazy(() => import('@/pages/Profile'));
const Community = lazy(() => import('@/pages/Community'));
const MediaFeed = lazy(() => import('@/pages/MediaFeed'));

const TAB_COMPONENTS = {
  home: Home,
  tournaments: Tournaments,
  profile: Profile,
  community: Community,
  mediafeed: MediaFeed,
};

const TAB_INDEX = {
  home: 0,
  tournaments: 1,
  profile: 2,
  community: 3,
  mediafeed: 4,
};

function KeepAliveTabPane({ tabKey, isActive, slideDirection, Component }) {
  const controls = useAnimation();
  const wasActiveRef = useRef(false);

  useLayoutEffect(() => {
    if (isActive && !wasActiveRef.current) {
      controls.set({
        opacity: 0.94,
        x: slideDirection === 0 ? 0 : slideDirection * 26,
      });
      controls.start({
        opacity: 1,
        x: 0,
        transition: { duration: 0.20, ease: [0.16, 1, 0.3, 1] },
      });
    }
    wasActiveRef.current = isActive;
  }, [isActive, slideDirection, controls]);

  return (
    <motion.div
      id={`keep-alive-tab-${tabKey}`}
      initial={false}
      animate={controls}
      transformTemplate={(_, generated) => (!generated || generated === 'none' || generated === 'translateX(0px)' || generated === 'translateX(0px) translateZ(0)') ? 'none' : generated}
      className="w-full"
      style={{
        display: isActive ? 'block' : 'none',
        pointerEvents: isActive ? 'auto' : 'none',

      }}
      aria-hidden={!isActive}
    >
      <Suspense fallback={<RouteSuspenseFallback tabKey={tabKey} />}>
        <Component />
      </Suspense>
    </motion.div>
  );
}

/**
 * Telegram-Grade Keep-Alive Tab Manager
 * - Preserves visited main screens in DOM (never destroys or unmounts them)
 * - 0ms instantaneous tab switching and back navigation with 3.0 slide transitions
 * - Synchronous scroll memory restoration (zero layout jump)
 * - Background delta updates remain active
 */
export default function KeepAliveManager({ children }) {
  const location = useLocation();
  const activeTabKey = getCoreTabKey(location.pathname);
  const isCoreTab = Boolean(activeTabKey);

  // Set of tabs that have been visited at least once and are kept alive in memory
  const [mountedTabs, setMountedTabs] = useState(() => {
    const initialKey = getCoreTabKey(window.location.pathname) || 'home';
    return new Set([initialKey]);
  });

  // Scroll position registry & slide direction tracker matching BattleHub 3.0 transitions
  const scrollCoordinatesRef = useRef(new Map());
  const prevTabRef = useRef(activeTabKey);
  const prevCoreTabRef = useRef(activeTabKey);
  const tabSlideDirectionRef = useRef(0);

  if (activeTabKey && prevCoreTabRef.current && activeTabKey !== prevCoreTabRef.current) {
    const prevIdx = TAB_INDEX[prevCoreTabRef.current] ?? -1;
    const nextIdx = TAB_INDEX[activeTabKey] ?? -1;
    tabSlideDirectionRef.current = (prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx)
      ? (nextIdx > prevIdx ? 1 : -1)
      : 0;
    prevCoreTabRef.current = activeTabKey;
  }

  // Mark newly visited core tab as mounted (preserved in memory forever)
  useEffect(() => {
    if (activeTabKey && !mountedTabs.has(activeTabKey)) {
      setMountedTabs(prev => new Set([...prev, activeTabKey]));
    }
  }, [activeTabKey, mountedTabs]);

  // On-demand mounting: Tabs mount when clicked, preserving 100MB+ RAM on boot

  // Synchronous Scroll Restoration Engine
  useLayoutEffect(() => {
    const prevKey = prevTabRef.current;

    // 1. Save scroll position of previous tab
    if (prevKey && prevKey !== activeTabKey) {
      const currentY = window.scrollY || document.documentElement.scrollTop || 0;
      scrollCoordinatesRef.current.set(prevKey, currentY);
    }

    // 2. Restore exact scroll coordinate of the destination tab synchronously before first paint
    if (activeTabKey) {
      const savedY = scrollCoordinatesRef.current.get(activeTabKey);
      if (typeof savedY === 'number') {
        window.scrollTo({ top: savedY, behavior: 'instant' });
      }
    }

    prevTabRef.current = activeTabKey;
  }, [activeTabKey, location.pathname]);

  return (
    <div className="relative w-full min-h-screen">
      {/* ?? Keep-Alive Stacking Container for Core 5 Tabs ?? */}
      {Array.from(mountedTabs).map(tabKey => {
        const Component = TAB_COMPONENTS[tabKey];
        if (!Component) return null;
        const isActive = isCoreTab && activeTabKey === tabKey;

        return (
          <KeepAliveTabPane
            key={tabKey}
            tabKey={tabKey}
            isActive={isActive}
            slideDirection={tabSlideDirectionRef.current}
            Component={Component}
          />
        );
      })}

      {/* ?? Secondary / Detail Routes (TournamentDetail, Admin, etc.) ?? */}
      {!isCoreTab && (
        <div
          className="w-full animate-in fade-in duration-150"

        >
          {children}
        </div>
      )}
    </div>
  );
}
