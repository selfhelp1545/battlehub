import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useCall } from '@/lib/CallContext';
import { useAuth } from '@/lib/AuthContext';
import { getUserAvatarUrl } from '@/lib/utils';
import { supabase } from '@/lib/supabaseClient';
import { 
  Phone, Mic, MicOff, Video, VideoOff, PhoneOff, 
  RefreshCcw, Volume2, Volume1, Lock, ChevronDown, Maximize2 
} from 'lucide-react';
import { motion } from 'framer-motion';
import { CallerAudioRingback } from '@/lib/useAudioTones';

// Dedicated Singleton Call Portal Target Container
function getCallPortalRoot() {
  if (typeof document === 'undefined') return null;
  let root = document.getElementById('bh-call-portal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'bh-call-portal-root';
    document.body.appendChild(root);
  }
  return root;
}

// Bulletproof Portal: Mounts strictly to #bh-call-portal-root (prevents ANY duplicate portal roots in body)
function CallPortal({ children, isMinimized = false }) {
  if (typeof window === 'undefined') return null;
  const root = getCallPortalRoot();
  if (!root) return null;

  return createPortal(
    <div 
      className={isMinimized ? "fixed inset-0 z-[2147483647] pointer-events-none" : "fixed inset-0 z-[2147483647] pointer-events-auto w-screen h-screen overflow-hidden"}
      style={!isMinimized ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, width: '100vw', height: '100dvh', margin: 0, padding: 0 } : undefined}
      onTouchStart={e => !isMinimized && e.stopPropagation()}
      onTouchMove={e => !isMinimized && e.stopPropagation()}
      onTouchEnd={e => !isMinimized && e.stopPropagation()}
      onClick={e => !isMinimized && e.stopPropagation()}
      onPointerDown={e => !isMinimized && e.stopPropagation()}
    >
      {children}
    </div>,
    root
  );
}

export default function AudioCallScreen() {
  const { 
    activeCall, endCall, incomingCall, acceptCall, rejectCall, 
    localStream, remoteStream, flipCamera, toggleSpeaker, isSpeakerOn, facingMode,
    callDuration: contextDuration,
    isMediaConnected,
    connectionQuality,
    isCallMinimized,
    setIsCallMinimized
  } = useCall();
  const callDuration = contextDuration ?? 0;
  const { user } = useAuth();
  
  const localVideoFsRef = useRef(null);
  const localVideoPipRef = useRef(null);
  const localVideoRingingRef = useRef(null);
  const remoteVideoFsRef = useRef(null);
  const remoteVideoPipRef = useRef(null);
  const audioRef = useRef(null);
  const constraintsRef = useRef(null);

  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isLocalLarge, setIsLocalLarge] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const isMinimized = !!isCallMinimized;
  const setIsMinimized = setIsCallMinimized || (() => {});
  const isDraggingRef = useRef(false);
  const dragStartTimeRef = useRef(0);

  // Clean up portal container when call component completely unmounts
  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        const root = document.getElementById('bh-call-portal-root');
        if (root) {
          root.innerHTML = '';
        }
      }
    };
  }, []);
  
  
  const isCallerOutgoing = activeCall?.isCaller && !activeCall?.isGroup && (activeCall?.status === 'calling' || activeCall?.status === 'ringing');
  const isCallerRinging = activeCall?.status === 'ringing';
  const isCallerCalling = activeCall?.status === 'calling';
  const isCallDeclined = activeCall?.status === 'declined';
  const isCallConnected = activeCall && (activeCall.status === 'accepted' || activeCall.status === 'connected');
  const isVideoCall = Boolean(activeCall?.isVideo || activeCall?.is_video);

  const otherUser = activeCall?.isCaller ? activeCall?.recipient : (activeCall?.caller || activeCall?.recipient);
  const [fetchedUser, setFetchedUser] = useState(null);
  const [avatarError, setAvatarError] = useState(false);

  // Fetch full user profile from Supabase if activeCall only contained partial info
  useEffect(() => {
    setAvatarError(false);
    const targetId = otherUser?.id || activeCall?.recipient?.id || activeCall?.caller?.id;
    const searchIgn = otherUser?.ign || activeCall?.callerName || activeCall?.recipient?.ign || otherUser?.name;

    if (targetId) {
      supabase.from('users').select('id, auth_id, unique_id, ign, full_name, avatar_url')
        .or(`id.eq.${targetId},auth_id.eq.${targetId},unique_id.eq.${targetId}`)
        .maybeSingle()
        .then(({ data }) => {
          if (data && data.avatar_url) {
            setFetchedUser(data);
            setAvatarError(false);
          } else if (searchIgn) {
            supabase.from('users').select('id, auth_id, unique_id, ign, full_name, avatar_url')
              .eq('ign', searchIgn)
              .maybeSingle()
              .then(({ data: ignUser }) => {
                if (ignUser && ignUser.avatar_url) {
                  setFetchedUser(ignUser);
                  setAvatarError(false);
                }
              }).catch(() => {});
          }
        }).catch(() => {});
    } else if (searchIgn) {
      supabase.from('users').select('id, auth_id, unique_id, ign, full_name, avatar_url')
        .eq('ign', searchIgn)
        .maybeSingle()
        .then(({ data: ignUser }) => {
          if (ignUser && ignUser.avatar_url) {
            setFetchedUser(ignUser);
            setAvatarError(false);
          }
        }).catch(() => {});
    }
  }, [otherUser?.id, otherUser?.avatar_url, otherUser?.ign, activeCall?.roomId]);

  const effectiveUser = fetchedUser || otherUser;
  const displayName = effectiveUser?.ign || effectiveUser?.full_name || effectiveUser?.name || otherUser?.ign || otherUser?.full_name || activeCall?.callerName || activeCall?.recipient?.ign || activeCall?.caller?.ign || 'Player';

  const rawAvatar = getUserAvatarUrl(effectiveUser) 
    || getUserAvatarUrl(otherUser) 
    || (typeof effectiveUser?.avatar_url === 'string' && effectiveUser.avatar_url.startsWith('http') ? effectiveUser.avatar_url : null)
    || (typeof otherUser?.avatar_url === 'string' && otherUser.avatar_url.startsWith('http') ? otherUser.avatar_url : null) 
    || (typeof activeCall?.recipient?.avatar_url === 'string' && activeCall.recipient.avatar_url.startsWith('http') ? activeCall.recipient.avatar_url : null)
    || (typeof activeCall?.callerAvatar === 'string' && activeCall.callerAvatar.startsWith('http') ? activeCall.callerAvatar : null);

  const displayAvatar = (!avatarError && typeof rawAvatar === 'string' && rawAvatar.trim().length > 0 && (rawAvatar.startsWith('http') || rawAvatar.startsWith('data:') || rawAvatar.startsWith('/'))) ? rawAvatar.trim() : null;

  useEffect(() => {
    if (!activeCall) {
      setIsMinimized(false);
    }
  }, [activeCall]);

  // Call timer is globally synchronized across Caller & Callee via CallContext

  // Reset mute, video and call duration state when a new call connects
  useEffect(() => {
    if (activeCall?.roomId) {
      setIsMuted(false);
      const vidTrack = localStream?.getVideoTracks()?.[0];
      setIsVideoOn(vidTrack ? vidTrack.enabled : true);
      setIsLocalLarge(false);
      setShowControls(true);
    }
  }, [activeCall?.roomId, localStream]);

    const formatTime = (seconds) => {
    const totalSecs = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    const s = totalSecs % 60;
    if (h > 0) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Attach local stream to video elements
  const attachLocalStream = useCallback(() => {
    if (!localStream || !isVideoCall) return;
    
    [localVideoRingingRef, localVideoFsRef, localVideoPipRef].forEach(ref => {
      const el = ref.current;
      if (el) {
        el.muted = true;
        if (el.srcObject !== localStream) {
          el.srcObject = localStream;
        }
        el.play().catch(() => {});
      }
    });
  }, [localStream, isVideoCall]);

  // Attach remote stream to video/audio elements
  const attachRemoteStream = useCallback(() => {
    if (!remoteStream) return;
    
    if (isVideoCall) {
      if (remoteVideoFsRef.current) {
        if (remoteVideoFsRef.current.srcObject !== remoteStream) {
          remoteVideoFsRef.current.srcObject = remoteStream;
        }
        remoteVideoFsRef.current.play().catch(() => {});
      }
      if (remoteVideoPipRef.current) {
        if (remoteVideoPipRef.current.srcObject !== remoteStream) {
          remoteVideoPipRef.current.srcObject = remoteStream;
        }
        remoteVideoPipRef.current.play().catch(() => {});
      }
    }
    if (audioRef.current) {
      if (audioRef.current.srcObject !== remoteStream) {
        audioRef.current.srcObject = remoteStream;
      }
      audioRef.current.play().catch(() => {});
    }
  }, [remoteStream, isVideoCall]);

  useEffect(() => {
    attachLocalStream();
  }, [attachLocalStream, isCallConnected, isCallerOutgoing, facingMode, isVideoOn]);

  useEffect(() => {
    attachRemoteStream();
  }, [attachRemoteStream, isCallConnected]);
  useEffect(() => {
    const unlockAudio = () => {
      if (audioRef.current && audioRef.current.paused && audioRef.current.srcObject) {
        audioRef.current.play().catch(() => {});
      }
    };
    window.addEventListener('touchstart', unlockAudio, { passive: true });
    window.addEventListener('click', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('touchstart', unlockAudio);
      window.removeEventListener('click', unlockAudio);
    };
  }, []);


  useEffect(() => {
    attachLocalStream();
    attachRemoteStream();
  }, [isLocalLarge]);

  const toggleMute = () => {
    if (localStream) {
      const track = localStream.getAudioTracks()[0];
      if (track) {
        track.enabled = !track.enabled;
        setIsMuted(!track.enabled);
      }
    } else {
      setIsMuted(prev => !prev);
    }
  };

  const toggleVideo = () => {
    if (localStream) {
      const track = localStream.getVideoTracks()[0];
      if (track) {
        track.enabled = !track.enabled;
        setIsVideoOn(track.enabled);
      }
    }
  };

  useEffect(() => {
    if (localStream && isVideoCall) {
      const videoTrack = localStream.getVideoTracks()[0];
      if (videoTrack) setIsVideoOn(videoTrack.enabled);
      const audioTrack = localStream.getAudioTracks()[0];
      if (audioTrack) setIsMuted(!audioTrack.enabled);
    }
  }, [localStream, isVideoCall]);

  if (!activeCall) return null;


  // =================== FLOATING MINIMIZED PILL (WHATSAPP MULTITASKING) ===================
  if (isMinimized) {
    return (
      <CallPortal isMinimized={true}>
        {/* Hidden audio element - keeps remote audio playing seamlessly */}
        <audio 
            ref={(el) => {
              audioRef.current = el;
              if (el) {
                el.muted = false;
                el.volume = 1.0;
                if (remoteStream && el.srcObject !== remoteStream) {
                  el.srcObject = remoteStream;
                }
                el.play().catch(() => {});
              }
            }} 
            autoPlay 
            playsInline 
          />
        {isCallerRinging && <CallerAudioRingback />}

        {/* Floating WhatsApp-Style Draggable Call Bubble */}
        <motion.div
          key="bh_floating_minimized_call_pill"
          drag
          dragMomentum={false}
          dragElastic={0.1}
          dragConstraints={{ left: -260, right: 10, top: -40, bottom: 500 }}
          initial={{ scale: 0.8, opacity: 0, y: -20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.8, opacity: 0 }}
          onDragStart={() => {
            isDraggingRef.current = true;
            dragStartTimeRef.current = Date.now();
          }}
          onDragEnd={() => {
            setTimeout(() => {
              isDraggingRef.current = false;
            }, 150);
          }}
          className="fixed top-16 right-4 z-[2147483647] pointer-events-auto flex items-center gap-2 bg-[#182229]/95 backdrop-blur-2xl border border-white/15 rounded-full pl-2 pr-2.5 py-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.85)] cursor-pointer select-none active:scale-95"
          onClick={() => {
            if (!isDraggingRef.current && (Date.now() - dragStartTimeRef.current > 200 || dragStartTimeRef.current === 0)) {
              setIsMinimized(false);
            }
          }}
        >
          {/* Mini Video (if video call) OR Avatar with Live Pulse */}
          {isVideoCall && remoteStream && remoteStream.getVideoTracks().length > 0 ? (
            <div className="relative w-10 h-10 rounded-xl overflow-hidden border border-emerald-500/80 shrink-0 bg-black">
              <video
                ref={(el) => {
                  if (el && el.srcObject !== remoteStream) {
                    el.srcObject = remoteStream;
                  }
                }}
                autoPlay
                playsInline
                muted
                disablePictureInPicture
                controlsList="nodownload nofullscreen noremoteplayback"
                className="w-full h-full object-cover"
              />
              <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-black" />
            </div>
          ) : (
            <div className="relative w-10 h-10 rounded-full overflow-hidden border border-emerald-500 shrink-0 bg-[#2a3942] flex items-center justify-center">
              {displayAvatar ? (
                <img src={displayAvatar} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-white font-semibold text-sm">
                  {displayName?.charAt(0)?.toUpperCase() || 'U'}
                </span>
              )}
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#111b21]" />
            </div>
          )}

          {/* Recipient IGN & Status / Duration */}
          <div className="flex flex-col min-w-0 pr-1">
            <span className="text-xs font-semibold text-white truncate max-w-[85px] leading-tight">
              {displayName}
            </span>
            <span className="text-[10px] font-mono font-medium flex items-center gap-1">
              {isCallerOutgoing ? (
                <span className="text-zinc-400 font-sans">{isCallerCalling ? 'Calling...' : 'Ringing...'}</span>
              ) : connectionQuality === 'reconnecting' ? (
                <span className="text-amber-400 font-sans animate-pulse">Reconnecting...</span>
              ) : !isMediaConnected ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                  <span className="text-amber-200 font-sans">Connecting...</span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-emerald-400">{formatTime(callDuration)}</span>
                </>
              )}
            </span>
          </div>

          {/* Quick Mute Toggle */}
          {isCallConnected && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); toggleMute(); }}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isMuted ? 'bg-red-500/30 text-red-400 border border-red-500/50' : 'bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white'
              }`}
              title={isMuted ? "Unmute Mic" : "Mute Mic"}
            >
              {isMuted ? <MicOff className="w-3.5 h-3.5 pointer-events-none" /> : <Mic className="w-3.5 h-3.5 pointer-events-none" />}
            </button>
          )}

          {/* Quick Speaker Toggle */}
          {isCallConnected && !isVideoCall && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); toggleSpeaker(audioRef); }}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isSpeakerOn ? 'bg-emerald-500/30 text-emerald-400 border border-emerald-500/50' : 'bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white'
              }`}
              title={isSpeakerOn ? "Speakerphone ON" : "Earpiece Mode"}
            >
              {isSpeakerOn ? <Volume2 className="w-3.5 h-3.5 pointer-events-none" /> : <Volume1 className="w-3.5 h-3.5 pointer-events-none" />}
            </button>
          )}

          {/* Maximize Icon */}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setIsMinimized(false); }}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            title="Expand Call"
          >
            <Maximize2 className="w-3.5 h-3.5 pointer-events-none" />
          </button>

          {/* Quick End Call */}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); endCall(); }}
            onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); endCall(); }}
            className="w-8 h-8 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center text-white shadow-md active:scale-90 transition-transform cursor-pointer"
            title="End Call"
          >
            <PhoneOff className="w-4 h-4 pointer-events-none" />
          </button>
        </motion.div>
      </CallPortal>
    );
  }
  // =================== CALL DECLINED (CALLER FEEDBACK) ===================
  if (isCallDeclined) {


    return (
      <CallPortal>
        <div 
          className="w-full h-full min-h-screen bg-black flex flex-col items-center justify-center p-6 select-none font-sans relative"
          style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 40px)', paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 24px)' }}
        >
          <div className="relative flex flex-col items-center text-center">
            {/* Recipient Avatar */}
            <div className="w-28 h-28 rounded-full overflow-hidden shadow-2xl bg-zinc-900 flex items-center justify-center ring-2 ring-rose-500/50 mb-5">
              {displayAvatar ? (
                <img src={displayAvatar} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-4xl font-bold text-white">
                  {displayName.charAt(0).toUpperCase()}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-wide">
              {displayName}
            </h1>

            {/* Red Declined Status Badge */}
            <div className="mt-4 flex items-center gap-2 bg-rose-500/20 border border-rose-500/40 px-4 py-1.5 rounded-full text-rose-400 text-sm font-semibold shadow-lg shadow-rose-950/40">
              <PhoneOff className="w-4 h-4 text-rose-400" />
              <span>Call Declined</span>
            </div>
          </div>
        </div>
      </CallPortal>
    );
  }

  // =================== CALLER OUTGOING (CALLING & RINGING) ===================
  if (isCallerOutgoing) {


    return (
      <CallPortal>
        {isCallerRinging && <CallerAudioRingback />}
        <div 
          className="w-full h-full min-h-screen bg-black flex flex-col justify-between px-5 select-none overflow-hidden relative font-sans"
          style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 48px)', paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 28px)' }}
        >
          {/* 1. Full-Screen Live Camera Preview for Outgoing Video Call */}
          {isVideoCall && (
            <div className="absolute inset-0 w-full h-full z-0 overflow-hidden bg-black">
              <video 
                ref={(el) => {
                  localVideoRingingRef.current = el;
                  if (el) {
                    el.muted = true;
                    if (localStream && el.srcObject !== localStream) {
                      el.srcObject = localStream;
                    }
                    el.play().catch(() => {});
                  }
                }}
                autoPlay 
                playsInline 
                muted 
                disablePictureInPicture
                controlsList="nodownload nofullscreen noremoteplayback"
                style={{ willChange: 'transform' }}
                className={`w-full h-full object-cover transition-opacity duration-300 ${
                  facingMode === 'user' ? 'transform -scale-x-100' : ''
                } ${!isVideoOn ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-transparent to-black/85 pointer-events-none" />
            </div>
          )}

          {/* Top Bar: Minimize Arrow & Security */}
          <div className="relative z-20 w-full flex items-center justify-between">
            <button 
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsMinimized(true); }}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white bg-white/10 hover:bg-white/20 active:scale-95 transition-all cursor-pointer"
              title="Minimize to floating window"
            >
              <ChevronDown className="w-6 h-6" />
            </button>
            <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-medium bg-white/5 px-3 py-1.5 rounded-full border border-white/10 shadow-sm">
              <Lock className="w-3.5 h-3.5 text-zinc-400" />
              <span>End-to-end encrypted</span>
            </div>
            <div className="w-10" />
          </div>

          {/* Top Contact Header: User Name + Status */}
          <div className="relative z-20 flex flex-col items-center text-center mt-3">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-wide drop-shadow-md">
              {displayName}
            </h1>
            <p className="text-sm mt-1.5 font-medium tracking-wide flex items-center gap-1">
              <span className={isCallerCalling ? "text-zinc-400" : "text-emerald-400"}>
                {isCallerCalling ? 'Calling' : 'Ringing'}
              </span>
              <span className={`flex space-x-0.5 ${isCallerCalling ? 'text-zinc-400' : 'text-emerald-400'}`}>
                <span className="animate-pulse">.</span>
                <span className="animate-pulse" style={{ animationDelay: '200ms' }}>.</span>
                <span className="animate-pulse" style={{ animationDelay: '400ms' }}>.</span>
              </span>
            </p>
          </div>

          {/* Center Area: Clean Avatar on Pure Black, NO background blur/image */}
          <div className="relative z-10 flex flex-col items-center justify-center my-auto">
            <div className="relative flex items-center justify-center">
              <div className="absolute w-44 h-44 sm:w-52 sm:h-52 rounded-full border border-white/10 animate-pulse pointer-events-none" />
              
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-full overflow-hidden shadow-2xl bg-zinc-900 flex items-center justify-center ring-2 ring-white/15 border-2 border-white/10">
                {displayAvatar ? (
                  <img src={displayAvatar} alt={displayName} className="w-full h-full object-cover" onError={() => setAvatarError(true)} />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-orange-500 via-rose-500 to-purple-600 flex items-center justify-center">
                    <span className="text-5xl font-black text-white select-none">
                      {displayName.charAt(0).toUpperCase()}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Floating Action Dock */}
          <div className="relative z-50 pb-2 flex items-center justify-center w-full">
            <div className="w-full max-w-sm mx-auto bg-zinc-900/90 border border-white/10 rounded-3xl p-3 sm:p-4 flex items-center justify-around shadow-[0_12px_40px_rgba(0,0,0,0.8)] backdrop-blur-xl">
              {/* Button 1: Speaker (Audio Call) or Flip Camera (Video Call) */}
              {!isVideoCall ? (
                <div className="flex flex-col items-center gap-1.5">
                  <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); toggleSpeaker(audioRef); }}
                    onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); toggleSpeaker(audioRef); }}
                    className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                      isSpeakerOn 
                        ? 'bg-white text-black shadow-lg shadow-white/30 scale-105' 
                        : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                    }`}
                    title="Toggle Speaker"
                  >
                    {isSpeakerOn ? <Volume2 className="w-6 h-6 pointer-events-none" /> : <Volume1 className="w-6 h-6 pointer-events-none" />}
                  </button>
                  <span className="text-[11px] font-medium text-zinc-300">Speaker</span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5">
                  <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); flipCamera(); }}
                    onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); flipCamera(); }}
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                    title="Flip Camera"
                  >
                    <RefreshCcw className="w-6 h-6 pointer-events-none" />
                  </button>
                  <span className="text-[11px] font-medium text-zinc-300">Flip</span>
                </div>
              )}

              {/* Button 2: Video Off/On (Video Call ONLY) */}
              {isVideoCall && (
                <div className="flex flex-col items-center gap-1.5">
                  <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); toggleVideo(); }}
                    onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); toggleVideo(); }}
                    className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                      !isVideoOn 
                        ? 'bg-rose-500 text-white shadow-lg shadow-rose-950/80 scale-105' 
                        : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                    }`}
                    title="Toggle Camera"
                  >
                    {!isVideoOn ? <VideoOff className="w-6 h-6 pointer-events-none" /> : <Video className="w-6 h-6 pointer-events-none" />}
                  </button>
                  <span className="text-[11px] font-medium text-zinc-300">Camera</span>
                </div>
              )}

              {/* Button 3: Mute Mic Button */}
              <div className="flex flex-col items-center gap-1.5">
                <button 
                  type="button"
                  onClick={(e) => { e.stopPropagation(); toggleMute(); }}
                  onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); toggleMute(); }}
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                    isMuted 
                      ? 'bg-rose-500 text-white shadow-lg shadow-rose-950/80 scale-105' 
                      : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                  }`}
                  title="Mute Microphone"
                >
                  {isMuted ? <MicOff className="w-6 h-6 pointer-events-none" /> : <Mic className="w-6 h-6 pointer-events-none" />}
                </button>
                <span className="text-[11px] font-medium text-zinc-300">{isMuted ? 'Unmute' : 'Mute'}</span>
              </div>

              {/* Button 4: Cancel Call Button */}
              <div className="flex flex-col items-center gap-1.5">
                <button 
                  type="button"
                  onClick={(e) => { e.stopPropagation(); endCall(); }}
                  onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); endCall(); }}
                  className="w-14 h-14 sm:w-16 sm:h-16 bg-red-600 hover:bg-red-500 active:scale-90 rounded-full flex items-center justify-center text-white shadow-xl shadow-red-950/80 border border-white/20 transition-all cursor-pointer"
                  title="Cancel Call"
                >
                  <PhoneOff className="w-6 h-6 pointer-events-none" />
                </button>
                <span className="text-[11px] font-medium text-red-400">Cancel</span>
              </div>
            </div>
          </div>
        </div>
      </CallPortal>
    );
  }

  // =================== CALL CONNECTED (CLEAN PROFESSIONAL DARK THEME) ===================
  if (isCallConnected) {


    return (
      <CallPortal>
        <div 
          className="w-full h-full min-h-screen bg-black relative flex flex-col justify-between px-5 overflow-hidden select-none font-sans" 
          ref={constraintsRef}
          style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 48px)', paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 28px)' }}
        >
          {/* Hidden audio element - always present for remote audio with active routing & volume */}
          <audio 
            ref={(el) => {
              audioRef.current = el;
              if (el) {
                el.muted = false;
                el.volume = 1.0;
                if (remoteStream && el.srcObject !== remoteStream) {
                  el.srcObject = remoteStream;
                }
                el.play().catch(() => {});
              }
            }} 
            autoPlay 
            playsInline 
          />

          {/* Top Section: Top Bar + Contact Header & Timer */}
          <div className="relative z-40 w-full flex flex-col items-center pointer-events-auto">
            {/* Top Bar: Minimize Arrow & Security */}
            <div className="w-full flex items-center justify-between">
              <button 
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsMinimized(true); }}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white bg-white/10 hover:bg-white/20 active:scale-95 transition-all cursor-pointer"
                title="Minimize to floating window"
              >
                <ChevronDown className="w-6 h-6" />
              </button>
              <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-medium bg-white/5 px-3 py-1.5 rounded-full border border-white/10 shadow-sm">
                <Lock className="w-3.5 h-3.5 text-zinc-400" />
                <span>End-to-end encrypted</span>
              </div>
              <div className="w-10" />
            </div>

            {/* Contact Name & Live Duration Timer */}
            <div className="flex flex-col items-center text-center mt-3 pointer-events-none">
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-wide drop-shadow-md">
                {displayName}
              </h1>
              <div className="mt-1.5 bg-zinc-900/90 border border-white/10 px-3.5 py-1 rounded-full shadow-lg flex items-center gap-1.5">
                {connectionQuality === 'reconnecting' ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                    <span className="text-xs sm:text-sm text-amber-300 font-medium tracking-wide">
                      Reconnecting...
                    </span>
                  </>
                ) : !isMediaConnected ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                    <span className="text-xs sm:text-sm text-amber-200 font-medium tracking-wide">
                      Connecting...
                    </span>
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-xs sm:text-sm text-emerald-300 font-mono font-bold tracking-wider">
                      {formatTime(callDuration)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Full Screen View (Video or Audio Call UI) */}
          <div 
            className="absolute inset-0 flex flex-col justify-between px-5 cursor-pointer z-0 bg-black"
            onClick={() => setShowControls(prev => !prev)}
          >
            {isVideoCall ? (
              <>
                {/* Full Screen Video Streams */}
                <video 
                  ref={(el) => {
                    remoteVideoFsRef.current = el;
                    if (el) {
                      el.muted = true;
                      if (remoteStream && el.srcObject !== remoteStream) el.srcObject = remoteStream;
                      el.play().catch(() => {});
                    }
                  }} 
                  autoPlay playsInline muted disablePictureInPicture controlsList="nodownload nofullscreen noremoteplayback"
                  style={{ willChange: 'transform' }}
                  className={`w-full h-full object-cover ${isLocalLarge ? 'hidden' : 'block'}`}
                />
                <video 
                  ref={(el) => {
                    localVideoFsRef.current = el;
                    if (el) {
                      el.muted = true;
                      if (localStream && el.srcObject !== localStream) el.srcObject = localStream;
                      el.play().catch(() => {});
                    }
                  }} 
                  autoPlay playsInline muted disablePictureInPicture controlsList="nodownload nofullscreen noremoteplayback"
                  style={{ willChange: 'transform' }}
                  className={`w-full h-full object-cover ${facingMode === 'user' ? 'transform -scale-x-100' : ''} ${!isLocalLarge ? 'hidden' : 'block'}`}
                />

                {/* Remote Video Connecting/Buffering Placeholder */}
                {(!remoteStream || remoteStream.getVideoTracks().length === 0) && !isLocalLarge && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black z-10 pointer-events-none">
                    <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden shadow-2xl bg-zinc-900 flex items-center justify-center ring-2 ring-white/20 animate-pulse">
                      {displayAvatar ? (
                        <img src={displayAvatar} alt={displayName} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-4xl font-bold text-white">
                          {displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-zinc-400 mt-3 font-medium tracking-wide">Connecting video...</span>
                  </div>
                )}
                
                {/* Draggable Picture-in-Picture Video */}
                <motion.div 
                  drag 
                  dragConstraints={constraintsRef}
                  dragMomentum={false}
                  dragElastic={0}
                  className="absolute right-6 top-24 w-28 h-40 sm:w-32 sm:h-44 rounded-2xl overflow-hidden shadow-2xl border-2 border-white/20 z-50 cursor-move pointer-events-auto bg-black"
                  onClick={(e) => { e.stopPropagation(); setIsLocalLarge(prev => !prev); setShowControls(true); }}
                >
                  <video 
                    ref={(el) => {
                      remoteVideoPipRef.current = el;
                      if (el) {
                        el.muted = true;
                        if (remoteStream && el.srcObject !== remoteStream) el.srcObject = remoteStream;
                        el.play().catch(() => {});
                      }
                    }} 
                    autoPlay playsInline muted disablePictureInPicture controlsList="nodownload nofullscreen noremoteplayback"
                    className={`w-full h-full object-cover pointer-events-none ${!isLocalLarge ? 'hidden' : 'block'}`}
                  />
                  <video 
                    ref={(el) => {
                      localVideoPipRef.current = el;
                      if (el) {
                        el.muted = true;
                        if (localStream && el.srcObject !== localStream) el.srcObject = localStream;
                        el.play().catch(() => {});
                      }
                    }} 
                    autoPlay playsInline muted disablePictureInPicture controlsList="nodownload nofullscreen noremoteplayback"
                    className={`w-full h-full object-cover pointer-events-none ${facingMode === 'user' ? 'transform -scale-x-100' : ''} ${isLocalLarge ? 'hidden' : 'block'}`}
                  />
                </motion.div>
              </>
            ) : (
              /* Audio Call Connected Main View - Clean Pure Black */
              <div className="w-full h-full flex flex-col justify-between relative overflow-hidden bg-black">
                {/* Centered Avatar with Audio Visualizer */}
                <div className="relative z-10 flex flex-col items-center justify-center my-auto">
                  <div className="relative flex items-center justify-center">
                    {/* Glowing Radar Pulse Rings */}
                    <span className="absolute w-52 h-52 sm:w-64 sm:h-64 rounded-full bg-emerald-500/10 animate-ping pointer-events-none" style={{ animationDuration: '3s' }} />
                    <span className="absolute w-60 h-60 sm:w-72 sm:h-72 rounded-full border border-emerald-500/20 animate-pulse pointer-events-none" />

                    <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-full overflow-hidden shadow-2xl bg-zinc-900 flex items-center justify-center ring-2 ring-emerald-500/40 border-2 border-white/15">
                      {displayAvatar ? (
                        <img src={displayAvatar} alt={displayName} className="w-full h-full object-cover" onError={() => setAvatarError(true)} />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-700 flex items-center justify-center">
                          <span className="text-5xl font-black text-white select-none">
                            {displayName.charAt(0).toUpperCase()}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Clean Voice Frequency Bars */}
                  <div className="flex items-center gap-1.5 h-6 mt-8 px-4 py-1.5 rounded-full bg-zinc-900/90 border border-white/10 shadow-lg">
                    {[14, 22, 10, 26, 18, 12, 24, 16, 8].map((height, i) => (
                      <span 
                        key={i} 
                        className="w-1 rounded-full bg-emerald-400/90 animate-pulse"
                        style={{ 
                          height: `${height}px`,
                          animationDuration: `${0.6 + (i % 4) * 0.2}s`,
                          animationDelay: `${i * 0.1}s` 
                        }} 
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Floating Control Dock */}
          <div className={`relative z-50 pb-2 flex items-center justify-center w-full transition-all duration-300 pointer-events-auto ${showControls ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6 pointer-events-none'}`}>
            <div className="w-full max-w-sm mx-auto bg-zinc-900/90 border border-white/10 rounded-3xl p-3 sm:p-4 flex items-center justify-around shadow-[0_12px_40px_rgba(0,0,0,0.8)] backdrop-blur-xl">
              {/* Button 1: Speaker (Audio Call) or Flip Camera (Video Call) */}
              {!isVideoCall ? (
                <div className="flex flex-col items-center gap-1.5">
                  <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); toggleSpeaker(audioRef); }}
                    onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); toggleSpeaker(audioRef); }}
                    className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                      isSpeakerOn 
                        ? 'bg-white text-black shadow-lg shadow-white/30 scale-105' 
                        : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                    }`}
                    title="Toggle Speaker"
                  >
                    {isSpeakerOn ? <Volume2 className="w-6 h-6 pointer-events-none" /> : <Volume1 className="w-6 h-6 pointer-events-none" />}
                  </button>
                  <span className="text-[11px] font-medium text-zinc-300">Speaker</span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5">
                  <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); flipCamera(); }}
                    onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); flipCamera(); }}
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                    title="Flip Camera"
                  >
                    <RefreshCcw className="w-6 h-6 pointer-events-none" />
                  </button>
                  <span className="text-[11px] font-medium text-zinc-300">Flip</span>
                </div>
              )}

              {/* Button 2: Video Off/On (Video Call ONLY) */}
              {isVideoCall && (
                <div className="flex flex-col items-center gap-1.5">
                  <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); toggleVideo(); }}
                    onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); toggleVideo(); }}
                    className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                      !isVideoOn 
                        ? 'bg-rose-500 text-white shadow-lg shadow-rose-950/80 scale-105' 
                        : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                    }`}
                    title="Toggle Camera"
                  >
                    {!isVideoOn ? <VideoOff className="w-6 h-6 pointer-events-none" /> : <Video className="w-6 h-6 pointer-events-none" />}
                  </button>
                  <span className="text-[11px] font-medium text-zinc-300">Camera</span>
                </div>
              )}

              {/* Button 3: Mute Mic Button */}
              <div className="flex flex-col items-center gap-1.5">
                <button 
                  type="button"
                  onClick={(e) => { e.stopPropagation(); toggleMute(); }}
                  onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); toggleMute(); }}
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                    isMuted 
                      ? 'bg-rose-500 text-white shadow-lg shadow-rose-950/80 scale-105' 
                      : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                  }`}
                  title="Mute Microphone"
                >
                  {isMuted ? <MicOff className="w-6 h-6 pointer-events-none" /> : <Mic className="w-6 h-6 pointer-events-none" />}
                </button>
                <span className="text-[11px] font-medium text-zinc-300">{isMuted ? 'Unmute' : 'Mute'}</span>
              </div>

              {/* Button 4: End Call Button */}
              <div className="flex flex-col items-center gap-1.5">
                <button 
                  type="button"
                  onClick={(e) => { e.stopPropagation(); endCall(); }}
                  onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); endCall(); }}
                  className="w-14 h-14 sm:w-16 sm:h-16 bg-red-600 hover:bg-red-500 active:scale-90 rounded-full flex items-center justify-center text-white shadow-xl shadow-red-950/80 border border-white/20 transition-all cursor-pointer"
                  title="End Call"
                >
                  <PhoneOff className="w-6 h-6 pointer-events-none" />
                </button>
                <span className="text-[11px] font-medium text-red-400">End</span>
              </div>
            </div>
          </div>
        </div>
      </CallPortal>
    );
  }

  return null;
}
