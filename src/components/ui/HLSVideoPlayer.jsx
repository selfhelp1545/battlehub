import React, { useEffect, useRef } from 'react';
import { attachVideoSource } from '@/lib/hlsHelper';

const HLSVideoPlayer = ({ src, className, autoPlay, loop, muted, controls, onClick, playsInline = true, poster, onPlay, onPause, onEnded, preload = 'metadata', isReel = false }) => {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    const ctrl = attachVideoSource(video, src, { isReel, autoPlay });
    return () => ctrl.destroy();
  }, [src, autoPlay, isReel]);

  return (
    <video
      ref={videoRef}
      className={className}
      autoPlay={autoPlay}
      loop={loop}
      muted={muted}
      controls={controls}
      onClick={onClick}
      playsInline={playsInline}
      poster={poster}
      onPlay={onPlay}
      onPause={onPause}
      onEnded={onEnded}
      preload={preload}
    />
  );
};

export default HLSVideoPlayer;
