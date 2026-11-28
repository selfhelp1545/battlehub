import React, { useRef, useEffect } from 'react';

export default function VideoPlayer({ track, className = "" }) {
  const containerRef = useRef(null);

  useEffect(() => {
    if (!track || !containerRef.current) return;
    
    try {
      track.play(containerRef.current, { fit: 'cover' });
    } catch (err) {
      console.warn("[VideoPlayer] Track play error:", err);
    }

    // Fix browser overlays (PiP, Translate, Lens) and ensure video is 100% muted
    // so no self-voice or video track audio can ever leak
    const timer = setTimeout(() => {
      if (containerRef.current) {
        const videos = containerRef.current.getElementsByTagName('video');
        for (let i = 0; i < videos.length; i++) {
          const video = videos[i];
          video.setAttribute('disablePictureInPicture', 'true');
          video.setAttribute('controlsList', 'nodownload nofullscreen noremoteplayback');
          video.style.pointerEvents = 'none'; // Hides hover overlays
          video.muted = true;
          video.defaultMuted = true;
          video.volume = 0;
        }
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      try {
        track.stop();
      } catch (e) {}
    };
  }, [track]);

  return (
    <div 
      ref={containerRef} 
      className={`w-full h-full bg-black overflow-hidden rounded-xl ${className}`}
    />
  );
}
