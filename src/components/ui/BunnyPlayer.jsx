import React, { useEffect, useRef, useState } from 'react';
import { attachVideoSource } from '@/lib/hlsHelper';

const LIBRARY_ID = import.meta.env.VITE_BUNNY_STREAM_LIBRARY_ID || "766908";

/**
 * Unified Video Player:
 * - Uses Bunny Stream embed iframe when `src` points to Bunny CDN (`*.b-cdn.net` / `bunnycdn.com`) and MiniPlayer DOM sync is not active
 * - Uses adaptive `hls.js` / native `<video>` playback with `sharedState` sync for CloudFront, Cloudinary, Chat, Store, and legacy media URLs
 */
export default function BunnyPlayer({
  src,
  poster,
  autoPlay = false,
  loop = false,
  muted = false,
  className = '',
  sharedState = null,
  userId = null,
  postId = null,
  onEnded = null,
  onSwipeDown = null,
}) {
  const videoRef = useRef(null);
  const hlsCtrlRef = useRef(null);
  const lastHistSaveRef = useRef(0);
  const bufferingTimerRef = useRef(null);
  const [isBuffering, setIsBuffering] = useState(false);

  const clearBuffering = () => {
    if (bufferingTimerRef.current) {
      clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    setIsBuffering(false);
  };

  const scheduleBuffering = () => {
    if (bufferingTimerRef.current) return;
    bufferingTimerRef.current = setTimeout(() => {
      bufferingTimerRef.current = null;
      setIsBuffering(true);
    }, 180);
  };

  useEffect(() => () => {
    if (bufferingTimerRef.current) clearTimeout(bufferingTimerRef.current);
  }, []);

  let videoId = null;
  if (src && (src.includes('.b-cdn.net') || src.includes('bunnycdn.com'))) {
    try {
      const urlParts = new URL(src).pathname.split('/').filter(Boolean);
      const playlistIdx = urlParts.findIndex((p) => p.includes('.m3u8'));
      if (playlistIdx > 0) videoId = urlParts[playlistIdx - 1];
      else if (urlParts.length >= 2) videoId = urlParts[urlParts.length - 2];
    } catch (e) {
      console.error("Failed to parse Bunny Video ID from src:", src);
    }
  }

  const useBunnyEmbed = Boolean(videoId && !sharedState);

  useEffect(() => {
    const vid = videoRef.current;
    if (useBunnyEmbed || !vid || !src) return undefined;

    const ctrl = attachVideoSource(vid, src, { isReel: false, autoPlay: false });
    hlsCtrlRef.current = ctrl;

    const resumeTime = sharedState?.current?.currentTime;
    const applyResumeAndPlay = () => {
      if (typeof resumeTime === 'number' && resumeTime > 0 && Math.abs(vid.currentTime - resumeTime) > 1.2) {
        try {
          vid.currentTime = resumeTime;
        } catch {}
      }
      if (autoPlay || sharedState?.current?.isPlaying) {
        const p = vid.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            if (!vid.muted) {
              vid.muted = true;
              vid.play().catch(() => {});
            }
          });
        }
      }
    };

    if (vid.readyState >= 1) applyResumeAndPlay();
    else vid.addEventListener('loadedmetadata', applyResumeAndPlay, { once: true });

    return () => {
      vid.removeEventListener('loadedmetadata', applyResumeAndPlay);
      ctrl.destroy();
      if (hlsCtrlRef.current === ctrl) hlsCtrlRef.current = null;
    };
  }, [src, useBunnyEmbed, autoPlay, sharedState]);

  if (useBunnyEmbed) {
    const embedUrl = `https://iframe.mediadelivery.net/embed/${LIBRARY_ID}/${videoId}?autoplay=${autoPlay}&loop=${loop}&muted=${muted}&preload=true&responsive=true`;
    return (
      <div className={`relative w-full h-full overflow-hidden bg-black ${className}`} style={{ minHeight: '200px' }}>
        <iframe
          src={embedUrl}
          loading="lazy"
          className="absolute top-0 left-0 w-full h-full border-0"
          allow="accelerometer;gyroscope;autoplay;encrypted-media;picture-in-picture;fullscreen"
          allowFullScreen
        />
      </div>
    );
  }

  const handleTimeUpdate = (e) => {
    const vid = e.currentTarget;
    if (sharedState?.current) {
      sharedState.current.currentTime = vid.currentTime;
    }
    if (userId && postId && vid.duration) {
      const now = Date.now();
      if (now - lastHistSaveRef.current > 3000) {
        lastHistSaveRef.current = now;
        try {
          const hist = JSON.parse(localStorage.getItem(`bh_watch_history_${userId}`)) || [];
          const existingIdx = hist.findIndex((h) => h.postId === postId);
          const entry = {
            postId,
            progress: vid.currentTime,
            duration: vid.duration,
            percentage: (vid.currentTime / vid.duration) * 100,
            lastWatched: now,
          };
          if (existingIdx !== -1) hist[existingIdx] = entry;
          else hist.unshift(entry);
          localStorage.setItem(`bh_watch_history_${userId}`, JSON.stringify(hist.slice(0, 100)));
        } catch {}
      }
    }
  };

  let touchStartY = 0;
  return (
    <div
      className={`relative w-full h-full bg-black ${className}`}
      onTouchStart={(e) => { touchStartY = e.touches?.[0]?.clientY || 0; }}
      onTouchEnd={(e) => {
        if (!onSwipeDown) return;
        const endY = e.changedTouches?.[0]?.clientY || 0;
        if (endY - touchStartY > 70) onSwipeDown();
      }}
    >
      <video
        ref={videoRef}
        poster={poster}
        loop={loop}
        muted={muted}
        controls
        playsInline
        preload="metadata"
        onWaiting={scheduleBuffering}
        onLoadedData={clearBuffering}
        onCanPlay={clearBuffering}
        onError={clearBuffering}
        onPlay={() => { clearBuffering(); if (sharedState?.current) sharedState.current.isPlaying = true; }}
        onPlaying={clearBuffering}
        onPause={() => { clearBuffering(); if (sharedState?.current) sharedState.current.isPlaying = false; }}
        onTimeUpdate={handleTimeUpdate}
        onEnded={() => { clearBuffering(); if (onEnded) onEnded(); }}
        className="w-full h-full object-contain"
      />
      {isBuffering && (
        <div
          data-testid="player-buffering-bar"
          className="absolute left-0 right-0 bottom-0 h-[3px] pointer-events-none z-20 bg-gradient-to-r from-orange-500/30 via-[#00FFFF] to-orange-500/30 animate-pulse shadow-[0_0_8px_rgba(0,255,255,0.6)]"
        />
      )}
    </div>
  );
}
