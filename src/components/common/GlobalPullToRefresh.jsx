import React, { useState, useEffect, useRef, useCallback } from 'react';
import { queryClientInstance } from '@/lib/query-client';
import { ArrowDown, Loader2 } from 'lucide-react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

const PULL_THRESHOLD = 95; // pixels of physical pull to trigger refresh
const MAX_PULL_OFFSET = 72; // maximum visual displacement of indicator

const triggerHaptic = (style = 'light') => {
  try {
    const s = style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light;
    Haptics.impact({ style: s }).catch(() => {});
  } catch (e) {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(20);
    }
  }
};

export default function GlobalPullToRefresh({ children, onRefresh, enabled = true }) {
  const [pullOffset, setPullOffset] = useState(0);
  const [pullProgress, setPullProgress] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);

  const touchStartY = useRef(0);
  const touchStartX = useRef(0);
  const isPullingRef = useRef(false);
  const isRefreshingRef = useRef(false);
  const pullProgressRef = useRef(0);
  const hapticTriggeredRef = useRef(false);
  const isAtTopRef = useRef(false);

  isRefreshingRef.current = isRefreshing;

  const isScrolledToTop = useCallback(() => {
    const scrollTop = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;
    return scrollTop <= 2;
  }, []);

  const handleRefresh = useCallback(async () => {
    if (isRefreshingRef.current) return;
    setIsRefreshing(true);
    triggerHaptic('medium');

    const startTime = performance.now();
    try {
      // 1. Invalidate all active React Query queries
      if (queryClientInstance && typeof queryClientInstance.invalidateQueries === 'function') {
        queryClientInstance.invalidateQueries().catch(() => {});
      }

      // 2. Dispatch global app refresh events
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bh_app_refresh'));
        window.dispatchEvent(new CustomEvent('bh_reload_data'));
      }

      // 3. Optional custom callback
      if (typeof onRefresh === 'function') {
        await onRefresh();
      }
    } catch (e) {
      console.warn('PullToRefresh error:', e);
    } finally {
      // Ensure smooth visual experience with minimum 700ms spin time
      const elapsed = performance.now() - startTime;
      const remaining = Math.max(0, 700 - elapsed);
      setTimeout(() => {
        setIsRefreshing(false);
        setPullOffset(0);
        setPullProgress(0);
        pullProgressRef.current = 0;
      }, remaining);
    }
  }, [onRefresh]);

  useEffect(() => {
    if (!enabled) return;

    const handleTouchStart = (e) => {
      if (isRefreshingRef.current || e.touches.length !== 1) return;
      touchStartY.current = e.touches[0].clientY;
      touchStartX.current = e.touches[0].clientX;
      isAtTopRef.current = isScrolledToTop();
      isPullingRef.current = false;
      hapticTriggeredRef.current = false;
    };

    const handleTouchMove = (e) => {
      if (isRefreshingRef.current || e.touches.length !== 1) return;
      if (!isAtTopRef.current) {
        // If user started while not at top, verify if they just reached top
        if (isScrolledToTop() && touchStartY.current === 0) {
          touchStartY.current = e.touches[0].clientY;
          touchStartX.current = e.touches[0].clientX;
          isAtTopRef.current = true;
        } else {
          return;
        }
      }

      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;
      const deltaY = currentY - touchStartY.current;
      const deltaX = Math.abs(currentX - touchStartX.current);

      // Ignore if scrolling up or if primarily horizontal swipe
      if (deltaY <= 0 || deltaX > deltaY) return;

      // Don't intercept if inside an explicitly scrollable child element that isn't at its top
      let targetEl = e.target;
      let isInsideScrollable = false;
      while (targetEl && targetEl !== document.body && targetEl !== document.documentElement) {
        if (targetEl.scrollTop > 0) {
          isInsideScrollable = true;
          break;
        }
        targetEl = targetEl.parentElement;
      }
      if (isInsideScrollable) return;

      // Rubber-band resistance curve
      const visualOffset = Math.min(MAX_PULL_OFFSET, Math.pow(deltaY, 0.85) * 1.5);
      const progress = Math.min(1, deltaY / PULL_THRESHOLD);

      isPullingRef.current = true;
      pullProgressRef.current = progress;
      setPullOffset(visualOffset);
      setPullProgress(progress);
      setIsPulling(true);

      // Trigger light haptic bump exactly when threshold is crossed
      if (progress >= 1 && !hapticTriggeredRef.current) {
        hapticTriggeredRef.current = true;
        triggerHaptic('light');
      } else if (progress < 1) {
        hapticTriggeredRef.current = false;
      }

      // Prevent native overscroll browser bounce if pulling down
      if (deltaY > 15 && e.cancelable) {
        e.preventDefault();
      }
    };

    const handleTouchEnd = () => {
      if (!isPullingRef.current || isRefreshingRef.current) return;
      isPullingRef.current = false;
      setIsPulling(false);

      if (pullProgressRef.current >= 1) {
        setPullOffset(48); // lock indicator at resting position while spinning
        handleRefresh();
      } else {
        setPullOffset(0);
        setPullProgress(0);
        pullProgressRef.current = 0;
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [enabled, handleRefresh, isScrolledToTop]);

  const showIndicator = pullOffset > 4 || isRefreshing;
  const isPastThreshold = pullProgress >= 1;

  // Circular progress math (radius = 9, circumference = 2 * PI * 9 ≈ 56.5)
  const strokeDashoffset = 56.5 * (1 - Math.min(1, pullProgress));

  return (
    <>
      {/* Floating Circular Pull-To-Refresh Indicator */}
      <div 
        className="fixed left-1/2 -translate-x-1/2 z-[9999] pointer-events-none select-none transition-transform will-change-transform"
        style={{
          top: 'calc(3.8rem + env(safe-area-inset-top, 0px))',
          transform: `translate3d(-50%, ${isRefreshing ? 14 : pullOffset - 36}px, 0) scale(${showIndicator ? (isRefreshing ? 1 : Math.min(1, 0.4 + pullProgress * 0.6)) : 0})`,
          opacity: showIndicator ? (isRefreshing ? 1 : Math.min(1, pullProgress * 1.4)) : 0,
          transition: isPulling ? 'opacity 0.1s linear' : 'transform 0.28s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease-out'
        }}
      >
        <div className="w-10 h-10 rounded-full bg-[#121216]/95 backdrop-blur-md border border-white/15 shadow-[0_8px_30px_rgba(0,0,0,0.7)] flex items-center justify-center ring-1 ring-black/40">
          {isRefreshing ? (
            <div className="w-5 h-5 rounded-full border-2 border-white/20 border-t-[#F35F03] animate-spin" />
          ) : (
            <div className="relative w-6 h-6 flex items-center justify-center">
              {/* Circular fill track */}
              <svg className="w-6 h-6 -rotate-90 transform" viewBox="0 0 24 24">
                <circle
                  cx="12"
                  cy="12"
                  r="9"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  className="text-white/10"
                  fill="none"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="9"
                  stroke="#F35F03"
                  strokeWidth="2.2"
                  strokeDasharray="56.5"
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  className="transition-[stroke-dashoffset] duration-75"
                  fill="none"
                />
              </svg>

              {/* Arrow rotating when threshold met */}
              <ArrowDown 
                className={`w-3 h-3 absolute transition-all duration-200 ${
                  isPastThreshold ? 'text-[#F35F03] -rotate-180 scale-110' : 'text-zinc-300 rotate-0 scale-95'
                }`}
              />
            </div>
          )}
        </div>
      </div>

      {children}
    </>
  );
}
