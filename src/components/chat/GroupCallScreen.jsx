import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import AgoraRTC from 'agora-rtc-sdk-ng';
import { 
  PhoneOff, Mic, MicOff, Video, VideoOff, Volume2, Volume1, 
  Lock, ChevronDown, Maximize2, Users, Radio
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '@/lib/supabaseClient';
import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeCall = registerPlugin('NativeCall');

export default function GroupCallScreen({ activeCall, endCall, user }) {
  const [joined, setJoined] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOn, setIsVideoOn] = useState(Boolean(activeCall?.isVideo));
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [isMinimized, setIsMinimized] = useState(false);
  const [activeSpeakers, setActiveSpeakers] = useState({});
  const [remoteParticipants, setRemoteParticipants] = useState([]);
  const [remoteProfiles, setRemoteProfiles] = useState({});
  const [callDuration, setCallDuration] = useState(0);

  const clientRef = useRef(null);
  const localAudioTrackRef = useRef(null);
  const localVideoTrackRef = useRef(null);
  const localVideoContainerRef = useRef(null);
  const remoteVideoRefs = useRef({});

  // Listen to external maximize event (e.g. from group chat top banner)
  useEffect(() => {
    const handleMax = () => setIsMinimized(false);
    window.addEventListener('bh_maximize_call', handleMax);
    return () => window.removeEventListener('bh_maximize_call', handleMax);
  }, []);

  // Synchronized call duration timer
  useEffect(() => {
    const timer = setInterval(() => {
      setCallDuration(prev => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Format MM:SS or HH:MM:SS
  const formatTime = (secs) => {
    const total = Math.max(0, Math.floor(secs || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Helper to fetch user profiles for remote participant IDs
  const resolveUserProfile = useCallback(async (uid) => {
    if (!uid) return;
    try {
      const { data } = await supabase
        .from('users')
        .select('id, ign, full_name, avatar_url')
        .or(`id.eq.${uid},auth_id.eq.${uid}`)
        .maybeSingle();
      if (data) {
        setRemoteProfiles(prev => {
          if (prev[uid]) return prev;
          return {
            ...prev,
            [uid]: {
              name: data.ign || data.full_name || 'Player',
              avatar: data.avatar_url || ''
            }
          };
        });
      }
    } catch (e) {}
  }, []);

  // Agora lifecycle for Group Call
  useEffect(() => {
    let isActive = true;
    const appId = import.meta.env.VITE_AGORA_APP_ID || "e45002fef6cf4f3697eac0f6a1c06c28";
    const channelName = activeCall.channel || `group_${activeCall.groupId || activeCall.recipient?.id}`;

    const initAgora = async () => {
      try {
        const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
        clientRef.current = client;

        // Autoplay policy fallback: unblock audio on first touch if Android/browser blocked it
        AgoraRTC.onAudioAutoplayFailed = () => {
          console.warn("[GroupCall] Agora audio autoplay failed, waiting for user gesture...");
          const resumeAudio = () => {
            AgoraRTC.resumeAudio();
            window.removeEventListener('click', resumeAudio);
            window.removeEventListener('touchstart', resumeAudio);
          };
          window.addEventListener('click', resumeAudio, { once: true, passive: true });
          window.addEventListener('touchstart', resumeAudio, { once: true, passive: true });
        };

        // Enable real-time active speaker volume indicator
        client.enableAudioVolumeIndicator();
        client.on("volume-indicator", (volumes) => {
          if (!isActive) return;
          const speakers = {};
          volumes.forEach((vol) => {
            if (vol.level > 5) {
              speakers[String(vol.uid)] = true;
            }
          });
          setActiveSpeakers(speakers);
        });

        // Remote user published audio/video
        client.on("user-published", async (remoteUser, mediaType) => {
          if (String(remoteUser?.uid) === String(user?.id) || String(remoteUser?.uid) === String(client.uid)) {
            return;
          }
          await client.subscribe(remoteUser, mediaType);

          if (mediaType === "audio") {
            remoteUser.audioTrack?.play();
          }

          if (mediaType === "video") {
            const uidStr = String(remoteUser.uid);
            setTimeout(() => {
              const el = remoteVideoRefs.current[uidStr];
              if (el && remoteUser.videoTrack) {
                remoteUser.videoTrack.play(el);
              }
            }, 100);
          }

          if (isActive) {
            setRemoteParticipants(prev => {
              if (prev.find(p => String(p.uid) === String(remoteUser.uid))) return prev.map(p => String(p.uid) === String(remoteUser.uid) ? remoteUser : p);
              return [...prev, remoteUser];
            });
            resolveUserProfile(String(remoteUser.uid));
          }
        });

        client.on("user-unpublished", (remoteUser, mediaType) => {
          if (mediaType === "video") {
            const uidStr = String(remoteUser.uid);
            remoteUser.videoTrack?.stop();
            setRemoteParticipants(prev => prev.map(p => String(p.uid) === uidStr ? remoteUser : p));
          }
        });

        client.on("user-left", (remoteUser) => {
          if (isActive) {
            setRemoteParticipants(prev => prev.filter(p => String(p.uid) !== String(remoteUser.uid)));
          }
        });

        // Join channel with user ID as UID
        const myUid = String(user?.id || Date.now());
        await client.join(appId, channelName, null, myUid);

        if (!isActive) {
          client.leave();
          return;
        }

        // Initialize Local Microphone
        try {
          const localAudio = await AgoraRTC.createMicrophoneAudioTrack();
          if (isActive) {
            localAudioTrackRef.current = localAudio;
            localAudio.setEnabled(true);
            await client.publish([localAudio]);
          } else {
            localAudio.close();
          }
        } catch (micErr) {
          console.warn("[GroupCall] Local mic access warning:", micErr);
        }

        // Initialize Local Video if call started as Video Call
        if (activeCall.isVideo) {
          try {
            const localVideo = await AgoraRTC.createCameraVideoTrack();
            if (isActive) {
              localVideoTrackRef.current = localVideo;
              await client.publish([localVideo]);
              if (localVideoContainerRef.current) {
                localVideo.play(localVideoContainerRef.current);
              }
            } else {
              localVideo.close();
            }
          } catch (vidErr) {
            console.warn("[GroupCall] Local camera access warning:", vidErr);
          }
        }

        if (isActive) {
          setJoined(true);
          if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
            NativeCall.setAudioModeToCommunication({ speakerphoneOn: true }).catch(() => {});
            NativeCall.startForegroundService({
              callerName: activeCall.groupName || 'Group Call',
              callId: activeCall.channel || `group_${activeCall.groupId || 'room'}`,
              startTime: Date.now(),
              isVideo: Boolean(activeCall.isVideo)
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.error("[GroupCall] Agora connection failed:", err);
      }
    };

    initAgora();

    return () => {
      isActive = false;
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.close();
        localAudioTrackRef.current = null;
      }
      if (localVideoTrackRef.current) {
        localVideoTrackRef.current.close();
        localVideoTrackRef.current = null;
      }
      if (clientRef.current) {
        clientRef.current.leave();
        clientRef.current = null;
      }
      if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
        NativeCall.setAudioModeToNormal().catch(() => {});
        NativeCall.stopForegroundService().catch(() => {});
      }
    };
  }, [activeCall.channel, activeCall.groupId, activeCall.recipient?.id, activeCall.isVideo, user?.id]);

  useEffect(() => {
    if (isVideoOn && localVideoTrackRef.current && localVideoContainerRef.current) {
      localVideoTrackRef.current.play(localVideoContainerRef.current);
    }
  }, [isVideoOn]);

  // Controls: Mute / Unmute
  const toggleMic = () => {
    if (localAudioTrackRef.current) {
      const next = !isMuted;
      localAudioTrackRef.current.setEnabled(!next);
      setIsMuted(next);
    }
  };

  // Controls: Video On / Off
  const toggleVideo = async () => {
    if (!clientRef.current) return;
    if (isVideoOn && localVideoTrackRef.current) {
      await clientRef.current.unpublish(localVideoTrackRef.current).catch(() => {});
      localVideoTrackRef.current.close();
      localVideoTrackRef.current = null;
      setIsVideoOn(false);
    } else {
      try {
        const localVideo = await AgoraRTC.createCameraVideoTrack();
        localVideoTrackRef.current = localVideo;
        await clientRef.current.publish([localVideo]);
        if (localVideoContainerRef.current) {
          localVideo.play(localVideoContainerRef.current);
        }
        setIsVideoOn(true);
      } catch (e) {
        console.warn("[GroupCall] Camera toggle error:", e);
      }
    }
  };

  // Controls: Speaker On / Off
  const toggleSpeaker = () => {
    const next = !isSpeakerOn;
    setIsSpeakerOn(next);
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      NativeCall.setAudioModeToCommunication({ speakerphoneOn: next }).catch(() => {});
    }
  };

  // Controls: Leave Group Call
  const handleLeaveCall = () => {
    if (localAudioTrackRef.current) {
      localAudioTrackRef.current.close();
      localAudioTrackRef.current = null;
    }
    if (localVideoTrackRef.current) {
      localVideoTrackRef.current.close();
      localVideoTrackRef.current = null;
    }
    if (clientRef.current) {
      clientRef.current.leave();
      clientRef.current = null;
    }
    endCall();
  };

  const groupTitle = activeCall.groupName || activeCall.recipient?.ign || activeCall.recipient?.name || 'Group Call';
  const totalCount = remoteParticipants.length + 1;
  const isMySpeaking = activeSpeakers[String(user?.id)] === true;

  if (typeof window === 'undefined') return null;

  return createPortal(
    <div 
      className={isMinimized ? "fixed inset-0 z-[2147483647] pointer-events-none" : "fixed inset-0 z-[2147483647] pointer-events-auto w-screen h-screen overflow-hidden bg-black font-sans select-none"}
      style={!isMinimized ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, width: '100vw', height: '100dvh', margin: 0, padding: 0 } : undefined}
      onTouchStart={e => !isMinimized && e.stopPropagation()}
      onTouchMove={e => !isMinimized && e.stopPropagation()}
      onTouchEnd={e => !isMinimized && e.stopPropagation()}
      onClick={e => !isMinimized && e.stopPropagation()}
      onPointerDown={e => !isMinimized && e.stopPropagation()}
    >
      {/* ── MINIMIZED FLOATING PILL ── */}
      {isMinimized && (
        <div 
          onClick={() => setIsMinimized(false)}
          className="fixed top-12 left-1/2 -translate-x-1/2 z-[2147483647] bg-zinc-950/95 border border-emerald-500/40 rounded-full px-4 py-2 shadow-2xl flex items-center gap-3 backdrop-blur-md cursor-pointer pointer-events-auto active:scale-95 transition-all"
        >
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          <div className="flex flex-col min-w-0 max-w-[140px]">
            <span className="text-xs font-bold text-white truncate">{groupTitle}</span>
            <span className="text-[10px] text-emerald-400 font-mono">{formatTime(callDuration)} • {totalCount} in call</span>
          </div>
          <button 
            type="button" 
            onClick={(e) => { e.stopPropagation(); handleLeaveCall(); }}
            className="w-7 h-7 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center ml-1 shadow cursor-pointer active:scale-90 transition-transform"
            title="Leave Call"
          >
            <PhoneOff className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── FULL SCREEN AMOLED BLACK GROUP CALL INTERFACE ── */}
      {!isMinimized && (
        <div 
          className="w-full h-full min-h-screen bg-black flex flex-col justify-between px-4 sm:px-6 relative select-none overflow-hidden"
          style={{ 
            paddingTop: 'max(env(safe-area-inset-top, 0px), 48px)', 
            paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 28px)' 
          }}
        >
          {/* Top Bar: Minimize Arrow & Security */}
          <div className="relative z-20 w-full flex items-center justify-between">
            <button 
              type="button"
              onClick={() => setIsMinimized(true)}
              className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white bg-white/10 hover:bg-white/20 active:scale-95 transition-all cursor-pointer"
              title="Minimize to floating window"
            >
              <ChevronDown className="w-6 h-6" />
            </button>
            
            <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-medium bg-white/5 px-3 py-1.5 rounded-full border border-white/10 shadow-sm">
              <Lock className="w-3.5 h-3.5 text-zinc-400" />
              <span>Group Voice • Encrypted</span>
            </div>

            <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-medium bg-emerald-950/60 border border-emerald-500/30 px-3 py-1.5 rounded-full">
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              <span>{totalCount}</span>
            </div>
          </div>

          {/* Group Header: Group Name + Live Timer */}
          <div className="relative z-20 flex flex-col items-center text-center mt-2 sm:mt-3">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-wide drop-shadow-md">
              {groupTitle}
            </h1>
            
            <div className="mt-1.5 bg-zinc-900/90 border border-white/10 px-3.5 py-1 rounded-full shadow-lg flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs sm:text-sm text-emerald-300 font-mono font-bold tracking-wider">
                {formatTime(callDuration)}
              </span>
              <span className="text-[11px] text-zinc-400">
                • {joined ? 'HD Connected' : 'Connecting...'}
              </span>
            </div>
          </div>

          {/* Center Area: Multi-Participant Grid with Active Speaker Detection */}
          <div className="relative z-10 flex-1 my-4 flex items-center justify-center overflow-y-auto">
            <div className={`grid gap-3 sm:gap-4 w-full max-w-md mx-auto items-center justify-center ${
              totalCount <= 2 ? 'grid-cols-2' : totalCount <= 4 ? 'grid-cols-2' : 'grid-cols-3'
            }`}>
              {/* Card 1: Current User (You) */}
              <div className="flex flex-col items-center justify-center p-3 sm:p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08] relative transition-all">
                {isVideoOn ? (
                  <div 
                    ref={localVideoContainerRef}
                    className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden bg-zinc-900 border-2 border-emerald-500 relative"
                  />
                ) : (
                  <div className={`relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-zinc-900 border-2 transition-all duration-200 ${
                    isMySpeaking ? 'border-emerald-400 ring-4 ring-emerald-500/30 scale-105' : 'border-white/10'
                  }`}>
                    {user?.avatar_url ? (
                      <img src={user.avatar_url} alt="You" className="w-full h-full object-cover rounded-full" />
                    ) : (
                      <span className="text-2xl sm:text-3xl font-bold text-white">
                        {(user?.ign || user?.full_name || 'Y').charAt(0).toUpperCase()}
                      </span>
                    )}
                    
                    {/* Speaking badge */}
                    {isMySpeaking && (
                      <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center shadow">
                        <Radio className="w-3 h-3 text-black animate-pulse" />
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-1.5 mt-2.5 max-w-[100px] truncate">
                  <span className="text-xs font-semibold text-white truncate">You</span>
                  {isMuted ? (
                    <MicOff className="w-3 h-3 text-rose-400 shrink-0" />
                  ) : (
                    <Mic className={`w-3 h-3 shrink-0 ${isMySpeaking ? 'text-emerald-400' : 'text-zinc-500'}`} />
                  )}
                </div>
              </div>

              {/* Cards for Remote Participants */}
              {remoteParticipants.map((p) => {
                const uidStr = String(p.uid);
                const isSpeaking = activeSpeakers[uidStr] === true;
                const profile = remoteProfiles[uidStr] || {};
                const name = profile.name || `Member ${uidStr.slice(-4)}`;
                const avatar = profile.avatar;

                return (
                  <div 
                    key={uidStr}
                    className="flex flex-col items-center justify-center p-3 sm:p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08] relative transition-all"
                  >
                    {/* Video Container if remote video is on */}
                    <div 
                      ref={el => {
                        if (el) {
                          remoteVideoRefs.current[uidStr] = el;
                          if (p.videoTrack && (!p.videoTrack.isPlaying || el.dataset.trackId !== p.videoTrack.getTrackId())) { el.dataset.trackId = p.videoTrack.getTrackId(); try { p.videoTrack.play(el); } catch(e){} }
                        }
                      }}
                      className={p.videoTrack ? "w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden bg-zinc-900 border-2 border-emerald-500" : "hidden"}
                    />

                    {!p.videoTrack && (
                      <div className={`relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-zinc-900 border-2 transition-all duration-200 ${
                        isSpeaking ? 'border-emerald-400 ring-4 ring-emerald-500/30 scale-105' : 'border-white/10'
                      }`}>
                        {avatar ? (
                          <img src={avatar} alt={name} className="w-full h-full object-cover rounded-full" />
                        ) : (
                          <span className="text-2xl sm:text-3xl font-bold text-white">
                            {name.charAt(0).toUpperCase()}
                          </span>
                        )}

                        {isSpeaking && (
                          <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center shadow">
                            <Radio className="w-3 h-3 text-black animate-pulse" />
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 mt-2.5 max-w-[100px] truncate">
                      <span className="text-xs font-semibold text-zinc-200 truncate">{name}</span>
                      <Mic className={`w-3 h-3 shrink-0 ${isSpeaking ? 'text-emerald-400' : 'text-zinc-500'}`} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Dock: Sleek Floating Glass Controls */}
          <div className="relative z-30 w-full flex justify-center pb-2 pointer-events-auto">
            <div className="bg-zinc-900/90 border border-white/10 backdrop-blur-2xl px-5 py-3 rounded-3xl flex items-center gap-5 sm:gap-7 shadow-2xl">
              {/* Speaker Phone Toggle */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleSpeaker}
                  className={`w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                    isSpeakerOn 
                      ? 'bg-white/20 text-white border border-white/20' 
                      : 'bg-white/10 hover:bg-white/15 text-zinc-400'
                  }`}
                  title="Toggle Speaker"
                >
                  {isSpeakerOn ? <Volume2 className="w-6 h-6 pointer-events-none" /> : <Volume1 className="w-6 h-6 pointer-events-none" />}
                </button>
                <span className="text-[11px] font-medium text-zinc-400">Speaker</span>
              </div>

              {/* Camera Toggle */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleVideo}
                  className={`w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                    isVideoOn 
                      ? 'bg-emerald-600/30 text-emerald-400 border border-emerald-500/40' 
                      : 'bg-white/10 hover:bg-white/15 text-zinc-400'
                  }`}
                  title="Toggle Video"
                >
                  {isVideoOn ? <Video className="w-6 h-6 pointer-events-none" /> : <VideoOff className="w-6 h-6 pointer-events-none" />}
                </button>
                <span className="text-[11px] font-medium text-zinc-400">Camera</span>
              </div>

              {/* Microphone Mute / Unmute */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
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

              {/* Leave Call Button */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleLeaveCall}
                  className="w-13 h-13 sm:w-14 sm:h-14 bg-red-600 hover:bg-red-500 active:scale-90 rounded-full flex items-center justify-center text-white shadow-xl shadow-red-950/80 border border-white/20 transition-all cursor-pointer"
                  title="Leave Group Call"
                >
                  <PhoneOff className="w-6 h-6 pointer-events-none" />
                </button>
                <span className="text-[11px] font-medium text-red-400">Leave</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
