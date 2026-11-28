import React, { useState, useEffect, useRef } from 'react';
import { Phone, PhoneOff, Video, VideoOff, RefreshCcw, ChevronUp } from 'lucide-react';
import { motion } from 'framer-motion';
import { IncomingAudioRing } from '@/lib/useAudioTones';
import { getUserAvatarUrl } from '@/lib/utils';

export default function IncomingCallModal({ incomingCall, onAccept, onReject }) {
  const isVideo = Boolean(incomingCall?.isVideo || incomingCall?.is_video);
  const [isCameraEnabled, setIsCameraEnabled] = useState(isVideo);
  const [facingMode, setFacingMode] = useState('user');
  const [cameraReady, setCameraReady] = useState(false);
  const [hasCameraError, setHasCameraError] = useState(false);

  const previewVideoRef = useRef(null);
  const streamRef = useRef(null);

  const callerInfo = incomingCall?.caller || {
    ign: incomingCall?.caller_name || 'Player',
    avatar_url: incomingCall?.caller_avatar || null
  };
  const callerName = callerInfo?.ign || incomingCall?.callerName || 'Player';
  const resolvedCallerAvatar = getUserAvatarUrl(callerInfo) || (typeof incomingCall?.callerAvatar === 'string' && incomingCall.callerAvatar.startsWith('http') ? incomingCall.callerAvatar : null) || (typeof callerInfo?.avatar_url === 'string' && callerInfo.avatar_url.startsWith('http') ? callerInfo.avatar_url : null);
  const callerAvatar = (typeof resolvedCallerAvatar === 'string' && resolvedCallerAvatar.trim().length > 0 && (resolvedCallerAvatar.startsWith('http') || resolvedCallerAvatar.startsWith('data:') || resolvedCallerAvatar.startsWith('/'))) ? resolvedCallerAvatar.trim() : null;

  // Dismiss top OS notification banner while in-app incoming call screen is active
  useEffect(() => {
    import('@/lib/CallContext').then(({ getNativeCall }) => {
      const nativeCall = getNativeCall();
      if (nativeCall) {
        nativeCall.cancelIncomingBannerOnly().catch(() => {});
      }
    }).catch(() => {});
  }, []);

  // Manage pre-answer camera preview stream
  useEffect(() => {
    let isCancelled = false;

    const initCamera = async () => {
      if (!isVideo || !isCameraEnabled) {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(t => t.stop());
          streamRef.current = null;
        }
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = null;
        }
        setCameraReady(false);
        return;
      }

      try {
        setHasCameraError(false);
        // If prior stream exists (e.g. flipping camera), stop old tracks
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(t => t.stop());
          streamRef.current = null;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facingMode,
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });

        if (isCancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }

        streamRef.current = stream;
        setCameraReady(true);

        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play().catch(() => {});
        }
      } catch (err) {
        console.warn("[IncomingCallModal] Camera preview error:", err);
        if (!isCancelled) {
          setHasCameraError(true);
          setCameraReady(false);
        }
      }
    };

    initCamera();

    return () => {
      isCancelled = true;
    };
  }, [isVideo, isCameraEnabled, facingMode]);

  // Clean up stream if modal unmounts (e.g., call cancelled by caller or rejected)
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const handleAccept = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => {
        try { t.stop(); } catch (e) {}
      });
      streamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    onAccept({
      initialCameraEnabled: isCameraEnabled && !hasCameraError
    });
  };

  const handleReject = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    onReject();
  };

  const handleToggleCamera = (e) => {
    e.stopPropagation();
    setIsCameraEnabled(prev => !prev);
  };

  const handleFlipCamera = (e) => {
    e.stopPropagation();
    setFacingMode(prev => prev === 'user' ? 'environment' : 'user');
  };

  const showVideoPreview = isVideo && isCameraEnabled && cameraReady && !hasCameraError;

  return (
    <div 
      className="fixed inset-0 z-[2147483647] w-screen h-screen bg-black flex flex-col justify-between px-5 select-none overflow-hidden font-sans pointer-events-auto"
      style={{ width: "100vw", height: "100dvh", top: 0, left: 0, right: 0, bottom: 0, margin: 0, paddingTop: "max(env(safe-area-inset-top, 0px), 48px)", paddingBottom: "max(env(safe-area-inset-bottom, 0px), 32px)" }}
      onTouchStart={e => e.stopPropagation()}
      onTouchMove={e => e.stopPropagation()}
      onTouchEnd={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
    >
      <IncomingAudioRing />

      {/* Video Preview Background (Mirrored for selfie camera) */}
      <video
        ref={previewVideoRef}
        autoPlay
        playsInline
        muted
        className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-300 ${
          showVideoPreview ? 'opacity-100' : 'opacity-0'
        } ${facingMode === 'user' ? '-scale-x-100' : ''}`}
      />

      {/* Dark Vignette Overlay for Video Preview */}
      {showVideoPreview && (
        <div className="absolute inset-0 bg-gradient-to-b from-black/85 via-black/35 to-black/90 pointer-events-none" />
      )}

      {/* Blurred Caller Avatar Glow removed for solid AMOLED black look */}

      {/* Top Header: Name & Status */}
      <div className="relative z-10 pt-4 sm:pt-8 flex flex-col items-center text-center">
        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/10 text-[11px] uppercase tracking-widest text-zinc-300 font-semibold mb-2 shadow-sm">
          {isVideo ? (
            <>
              <Video className="w-3.5 h-3.5 text-orange-400" />
              <span>Incoming Video Call</span>
            </>
          ) : (
            <>
              <Phone className="w-3.5 h-3.5 text-emerald-400" />
              <span>Voice Call</span>
            </>
          )}
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-white tracking-tight mt-1">
          {callerName}
        </h1>
        <p className="text-sm text-emerald-400 font-normal mt-1 flex items-center gap-1.5 animate-pulse">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          Incoming Call...
        </p>
      </div>

      {/* Center: Caller Avatar & Pre-Answer Camera Controls */}
      <div className="relative z-10 flex flex-col items-center justify-center my-auto">
        <div className="relative flex items-center justify-center">
          {/* Pulsing rings only when camera preview is OFF */}
          {!showVideoPreview && (
            <>
              <div className="absolute w-44 h-44 sm:w-52 sm:h-52 rounded-full border border-emerald-500/20 animate-ping pointer-events-none" style={{ animationDuration: '2.5s' }} />
              <div className="absolute w-40 h-40 sm:w-48 sm:h-48 rounded-full border border-emerald-500/30 animate-pulse pointer-events-none" />
            </>
          )}

          <div className={`rounded-full overflow-hidden shadow-2xl bg-[#1e2a30] flex items-center justify-center ring-2 ${
            showVideoPreview ? 'w-28 h-28 sm:w-32 sm:h-32 ring-emerald-400/50 shadow-emerald-950/50' : 'w-44 h-44 sm:w-52 sm:h-52 ring-white/15 border-2 border-white/10'
          } transition-all duration-300`}>
            {callerAvatar ? (
              <img src={callerAvatar} alt="Caller" className="w-full h-full object-cover" />
            ) : (
              <span className="text-5xl font-semibold text-zinc-200">
                {callerName?.[0]?.toUpperCase() || 'U'}
              </span>
            )}
          </div>
        </div>

        {/* Pre-Answer Video Call Controls (Camera On/Off & Flip) */}
        {isVideo && (
          <div className="flex items-center gap-2.5 mt-5">
            {/* Camera Toggle Button */}
            <button
              type="button"
              onClick={handleToggleCamera}
              className={`flex items-center gap-2 px-4 py-2 rounded-full backdrop-blur-xl border transition-all active:scale-95 cursor-pointer shadow-lg ${
                isCameraEnabled 
                  ? 'bg-black/60 border-white/20 text-white hover:bg-black/80' 
                  : 'bg-red-950/80 border-red-500/40 text-rose-300 hover:bg-red-900/80 ring-1 ring-red-500/30'
              }`}
            >
              {isCameraEnabled ? (
                <>
                  <Video className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-semibold tracking-wide">Camera On</span>
                </>
              ) : (
                <>
                  <VideoOff className="w-4 h-4 text-rose-400" />
                  <span className="text-xs font-semibold tracking-wide">Camera Off</span>
                </>
              )}
            </button>

            {/* Flip Camera Button */}
            {isCameraEnabled && (
              <button
                type="button"
                onClick={handleFlipCamera}
                className="p-2.5 rounded-full bg-black/60 hover:bg-black/80 border border-white/20 text-white backdrop-blur-xl transition-all active:scale-90 cursor-pointer shadow-lg"
                title="Flip camera"
              >
                <RefreshCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Action Controls (Slide Up / Tap to Decline & Accept) */}
      <div className="relative z-10 pb-6 sm:pb-10 flex items-end justify-center gap-16 sm:gap-24 w-full">
        {/* Decline Control */}
        <div className="flex flex-col items-center">
          {/* Animated Upward Chevrons */}
          <div className="flex flex-col items-center mb-2 pointer-events-none select-none">
            <motion.div
              animate={{ y: [0, -8, 0], opacity: [0.35, 1, 0.35] }}
              transition={{ repeat: Infinity, duration: 1.5, ease: "easeInOut" }}
              className="flex flex-col items-center -space-y-2 text-rose-400"
            >
              <ChevronUp className="w-5 h-5 opacity-40" />
              <ChevronUp className="w-6 h-6" />
            </motion.div>
            <span className="text-[10px] font-semibold tracking-wider text-rose-300/85 uppercase mt-0.5">
              Slide up
            </span>
          </div>

          {/* Decline Button with Drag & Tap */}
          <motion.button 
            type="button"
            drag="y"
            dragConstraints={{ top: -90, bottom: 0 }}
            dragElastic={0.15}
            dragSnapToOrigin={true}
            onDragEnd={(_e, info) => {
              if (info.offset.y < -35 || info.velocity.y < -150) {
                handleReject();
              }
            }}
            onClick={(e) => { e.stopPropagation(); handleReject(); }}
            whileTap={{ scale: 0.92 }}
            className="w-16 h-16 sm:w-18 sm:h-18 rounded-full bg-[#1c242c] hover:bg-[#252f38] text-rose-400 flex items-center justify-center shadow-xl shadow-red-950/40 border border-red-500/50 cursor-grab active:cursor-grabbing touch-none"
            title="Slide up or tap to decline"
          >
            <PhoneOff className="w-7 h-7 pointer-events-none" />
          </motion.button>
          <span className="text-xs font-medium text-rose-400 mt-2">Decline</span>
        </div>

        {/* Accept Control */}
        <div className="flex flex-col items-center">
          {/* Animated Upward Chevrons */}
          <div className="flex flex-col items-center mb-2 pointer-events-none select-none">
            <motion.div
              animate={{ y: [0, -8, 0], opacity: [0.35, 1, 0.35] }}
              transition={{ repeat: Infinity, duration: 1.5, ease: "easeInOut", delay: 0.2 }}
              className="flex flex-col items-center -space-y-2 text-orange-400"
            >
              <ChevronUp className="w-5 h-5 opacity-40" />
              <ChevronUp className="w-6 h-6" />
            </motion.div>
            <span className="text-[10px] font-semibold tracking-wider text-orange-300/85 uppercase mt-0.5">
              Slide up
            </span>
          </div>

          {/* Accept Button with Radar Ring, Drag & Tap */}
          <div className="relative flex items-center justify-center">
            <span className="absolute w-22 h-22 sm:w-24 sm:h-24 rounded-full bg-orange-500/25 animate-ping pointer-events-none" style={{ animationDuration: '2s' }} />
            <span className="absolute w-26 h-26 sm:w-28 sm:h-28 rounded-full bg-orange-400/15 animate-pulse pointer-events-none" />

            <motion.button 
              type="button"
              drag="y"
              dragConstraints={{ top: -90, bottom: 0 }}
              dragElastic={0.15}
              dragSnapToOrigin={true}
              onDragEnd={(_e, info) => {
                if (info.offset.y < -35 || info.velocity.y < -150) {
                  handleAccept();
                }
              }}
              onClick={(e) => { e.stopPropagation(); handleAccept(); }}
              whileTap={{ scale: 0.92 }}
              className="relative z-10 w-16 h-16 sm:w-18 sm:h-18 rounded-full bg-gradient-to-r from-[#FF5500] to-[#FF7700] hover:from-[#ff620e] hover:to-[#ff881a] text-white flex items-center justify-center shadow-xl shadow-orange-950/80 border border-orange-400/40 cursor-grab active:cursor-grabbing touch-none"
              title="Slide up or tap to accept"
            >
              <Phone className="w-7 h-7 pointer-events-none" />
            </motion.button>
          </div>
          <span className="text-xs font-semibold text-orange-400 mt-2">Answer</span>
        </div>
      </div>
    </div>
  );
}
