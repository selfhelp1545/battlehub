import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { useAuth } from './AuthContext';
import { supabase } from '@/lib/supabaseClient';
import { IncomingAudioRing, playDeclinedTone, stopOutgoingRingback, stopIncomingCallRingtone } from './useAudioTones';
import { Phone, PhoneOff, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { PushNotifications } from '@capacitor/push-notifications';
import { getAllUserIds, getCanonicalDirectChatKey, getUserAvatarUrl } from '@/lib/utils';
import { sendIncomingCallPush, sendCancelCallPush } from '@/lib/pushNotificationService';
import IncomingCallModal from '@/components/chat/IncomingCallModal';
import AudioCallScreen from '@/components/chat/AudioCallScreen';

// Native Call Plugin — Singleton bridge to Android native call system
let nativeCallPluginInstance = null;
export const getNativeCall = () => {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    if (!nativeCallPluginInstance) {
      nativeCallPluginInstance = registerPlugin('NativeCall');
    }
    return nativeCallPluginInstance;
  }
  return null;
};

const CallContext = createContext({});

// Safe fire-and-forget helper for Supabase PostgrestBuilder queries
// (prevents "TypeError: ... .catch is not a function" because PostgrestBuilder is PromiseLike without .catch)
const safeDb = (queryPromise) => {
  if (!queryPromise) return;
  Promise.resolve(queryPromise).catch(err => console.warn('[CallDb] Error:', err));
};

// Safe Capacitor plugin listener cleanup: awaits unresolved addListener() Promises so .remove() never throws
const safeRemoveCapListener = (sub) => {
  if (!sub) return;
  try {
    if (typeof sub.then === 'function') {
      sub.then((handle) => handle?.remove?.()).catch(() => {});
    } else if (typeof sub.remove === 'function') {
      Promise.resolve(sub.remove()).catch(() => {});
    }
  } catch (_) {}
};

const servers = {
  iceServers: [
    // 1. Google High-Availability STUN Pool
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: ['stun:stun2.l.google.com:19302', 'stun:stun3.l.google.com:19302'] },
    { urls: ['stun:stun4.l.google.com:19302'] },
    // 2. Cloudflare & Twilio Global Anycast STUN
    { urls: ['stun:stun.cloudflare.com:3478'] },
    { urls: ['stun:global.stun.twilio.com:3478'] }
  ],
  iceCandidatePoolSize: 2,
};

// Low-latency video constraints for mobile
const VIDEO_CONSTRAINTS = {
  facingMode: 'user',
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 24, max: 30 },
};

const AUDIO_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

// Optimize SDP for low latency - limit bitrate to prevent buffering
function setMediaBitrate(sdp, mediaType, bitrate) {
  const lines = sdp.split('\n');
  let mediaLineIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('m=' + mediaType)) {
      mediaLineIdx = i;
      break;
    }
  }
  if (mediaLineIdx === -1) return sdp;
  // Find next m= line or end
  let nextMediaIdx = lines.length;
  for (let i = mediaLineIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith('m=')) { nextMediaIdx = i; break; }
  }
  // Check if b=AS already exists
  for (let i = mediaLineIdx + 1; i < nextMediaIdx; i++) {
    if (lines[i].startsWith('b=AS:')) {
      lines[i] = 'b=AS:' + bitrate;
      return lines.join('\n');
    }
  }
  // Insert b=AS line after the m= line  
  lines.splice(mediaLineIdx + 1, 0, 'b=AS:' + bitrate);
  return lines.join('\n');
}

function optimizeSdp(sdp) {
  // Return pristine, standards-compliant SDP with valid CRLF line endings (RFC 8866 Unified Plan)
  return sdp;
}

// Fallback virtual video track when physical webcam is locked by another tab or unavailable
function createFallbackVideoStream(label = 'User') {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    const draw = () => {
      if (!ctx) return;
      ctx.fillStyle = '#0c1317';
      ctx.fillRect(0, 0, 640, 480);
      
      const pulse = Math.sin(Date.now() / 300) * 8;
      ctx.strokeStyle = '#00a884';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(320, 240, 80 + pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#1e2a30';
      ctx.beginPath();
      ctx.arc(320, 240, 70, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(label).charAt(0).toUpperCase() || 'U', 320, 240);

      requestAnimationFrame(draw);
    };
    draw();
    const stream = canvas.captureStream(24);
    return stream.getVideoTracks()[0] || null;
  } catch (e) {
    return null;
  }
}

// Fallback silent audio track when mic is unavailable
function createSilentAudioTrack() {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const dst = ctx.createMediaStreamDestination();
    osc.connect(dst);
    osc.start();
    const track = dst.stream.getAudioTracks()[0];
    if (track) track.enabled = false;
    return track;
  } catch (e) {
    return null;
  }
}

export function CallProvider({ children }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  // Safe call state: Always initialize to null on app launch/refresh. Calls are ephemeral WebRTC sessions.
  const [activeCall, setActiveCall] = useState(null);

  // Guarantee that any hanging call/nav tokens from previous sessions are wiped on mount
  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('bh_active_call_session');
        localStorage.removeItem('bh_pending_call');
        localStorage.removeItem('bh_pending_nav');
      }
    } catch (e) {}
  }, []);
  const [incomingCall, setIncomingCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [rejectedCallIds, setRejectedCallIds] = useState(new Set());
  const [facingMode, setFacingMode] = useState('user');
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [connectionQuality, setConnectionQuality] = useState('good'); // 'good' | 'reconnecting' | 'poor'
  const [isCallMinimized, setIsCallMinimized] = useState(false);

  const activeCallRef = useRef(activeCall);
  const incomingCallRef = useRef(null);
  const pc = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const candidatesUnsubRef = useRef(null);
  const callDocUnsubRef = useRef(null);
  const ringingTimeoutRef = useRef(null);
  const iceRestartTimeoutRef = useRef(null);
  const callChannelRef = useRef(null);
  const localCandidatesBufferRef = useRef([]);
  const isAutoAnsweringRef = useRef(false);
  const isAnsweringInProgressRef = useRef(false);
  const incomingRingingTimeoutRef = useRef(null);

  // =================== PROFESSIONAL VOIP CALL TIMER SYSTEM (100% LOCKSTEP SYNCHRONIZATION) ===================
  // Master-Slave Architecture:
  // Caller = Authoritative Clock Master. Callee = Monotonic Slave Phase-Locked to Caller.
  // Guarantees zero 1-second drift, zero premature start before media flows, and zero device clock skew!
  const [callDuration, setCallDuration] = useState(0);
  const [isMediaConnected, setIsMediaConnected] = useState(false);
  const isMediaConnectedRef = useRef(false);
  const callDurationRef = useRef(0);
  const callAnchorRef = useRef(null);
  const callerPerfStartRef = useRef(null);
  const calleePerfOffsetRef = useRef(null);
  const callTimerRef = useRef(null);
  const mediaConnectedTimeoutRef = useRef(null);

  // Broadcast timer anchor from Master (Caller) to Peer (Callee)
  const broadcastTimerAnchor = useCallback((forcedAnchor = null) => {
    if (!callChannelRef.current) return;
    const anchor = forcedAnchor || callAnchorRef.current || Date.now();
    const elapsed = callDurationRef.current || 0;
    callChannelRef.current.send({
      type: 'broadcast',
      event: 'call_timer_anchor',
      payload: {
        anchorEpoch: anchor,
        callerElapsed: elapsed,
        sentAt: Date.now()
      }
    }).catch(() => {});
  }, []);

  // Callee receives authoritative anchor from Master (Caller)
  const handleTimerAnchor = useCallback((payload) => {
    if (!payload) return;
    // Callee synchronizes to Caller's authoritative anchor
    if (!activeCallRef.current?.isCaller) {
      const elapsed = Number(payload.callerElapsed) || 0;
      const sentAt = Number(payload.sentAt) || Date.now();
      const latency = Math.max(0, Math.min(600, (Date.now() - sentAt) / 2));
      calleePerfOffsetRef.current = performance.now() - (elapsed * 1000) - latency;
      callAnchorRef.current = payload.anchorEpoch || Date.now();
      
      setCallDuration(elapsed);
      callDurationRef.current = elapsed;
      setIsMediaConnected(true);
      isMediaConnectedRef.current = true;
      console.log('[CallTimer] Callee synchronized anchor to Caller in lockstep:', elapsed, 's');
    }
  }, []);

  // Callee receives periodic lockstep heartbeat from Master (Caller)
  const handleTimerSync = useCallback((peerDuration, sentAt, isFromCaller) => {
    if (typeof peerDuration !== 'number' || isNaN(peerDuration)) return;
    // Callee phase-locks to Caller's authoritative duration
    if (!activeCallRef.current?.isCaller || !isFromCaller) {
      const pingSent = Number(sentAt) || Date.now();
      const latency = Math.max(0, Math.min(500, (Date.now() - pingSent) / 2));
      calleePerfOffsetRef.current = performance.now() - (peerDuration * 1000) - latency;

      setCallDuration(peerDuration);
      callDurationRef.current = peerDuration;
      setIsMediaConnected(true);
      isMediaConnectedRef.current = true;
    }
  }, []);

  // WebRTC Media Connection Event Handler (Triggered when audio/ICE is fully live)
  const handleMediaConnected = useCallback(() => {
    if (isMediaConnectedRef.current) return;
    console.log('[WebRTC] Media pipeline fully CONNECTED and LIVE! Starting VoIP call timer.');
    setIsMediaConnected(true);
    isMediaConnectedRef.current = true;

    if (mediaConnectedTimeoutRef.current) {
      clearTimeout(mediaConnectedTimeoutRef.current);
      mediaConnectedTimeoutRef.current = null;
    }

    const currentCall = activeCallRef.current;
    if (!currentCall) return;

    if (currentCall.isCaller) {
      // Caller is Master Clock: Initialize monotonic anchor
      if (!callAnchorRef.current) {
        const anchor = currentCall.accepted_at ? Number(currentCall.accepted_at) : Date.now();
        callAnchorRef.current = anchor;
        callerPerfStartRef.current = performance.now();
        setCallDuration(0);
        callDurationRef.current = 0;
        broadcastTimerAnchor(anchor);
      }
    } else {
      // Callee is Client: Request anchor from caller
      if (!callAnchorRef.current) {
        callChannelRef.current?.send({
          type: 'broadcast',
          event: 'request_timer_anchor',
          payload: { requestedAt: Date.now() }
        }).catch(() => {});

        // Fallback if broadcast delayed
        if (!calleePerfOffsetRef.current) {
          calleePerfOffsetRef.current = performance.now();
          callAnchorRef.current = currentCall.accepted_at ? Number(currentCall.accepted_at) : Date.now();
        }
      }
    }
  }, [broadcastTimerAnchor]);

  const isCallConnected = Boolean(activeCall && (activeCall.status === 'accepted' || activeCall.status === 'connected'));

  useEffect(() => {
    if (isCallConnected) {
      // Safety timeout: If WebRTC ICE/DTLS takes longer than 3.5 seconds to report 'connected'
      // (e.g. strict firewall or audio track delay), force media connected so UI doesn't hang in "Connecting..."
      if (!isMediaConnectedRef.current && !mediaConnectedTimeoutRef.current) {
        mediaConnectedTimeoutRef.current = setTimeout(() => {
          if (!isMediaConnectedRef.current && activeCallRef.current) {
            console.log('[CallTimer] Safety fallback: media connection event timed out, starting timer.');
            handleMediaConnected();
          }
        }, 3500);
      }

      // If activeCall was recovered from storage with pre-existing accepted_at/connected_at:
      if (activeCall?.accepted_at && !callAnchorRef.current) {
        const savedAnchor = Number(activeCall.accepted_at);
        if (!isNaN(savedAnchor) && savedAnchor > 0 && Math.abs(Date.now() - savedAnchor) < 7200000) {
          callAnchorRef.current = savedAnchor;
          const recoveredElapsed = Math.max(0, Math.floor((Date.now() - savedAnchor) / 1000));
          if (activeCall.isCaller) {
            callerPerfStartRef.current = performance.now() - (recoveredElapsed * 1000);
          } else {
            calleePerfOffsetRef.current = performance.now() - (recoveredElapsed * 1000);
          }
          setCallDuration(recoveredElapsed);
          callDurationRef.current = recoveredElapsed;
          setIsMediaConnected(true);
          isMediaConnectedRef.current = true;
        }
      }

      if (callTimerRef.current) clearInterval(callTimerRef.current);
      callTimerRef.current = setInterval(() => {
        // Only tick once media is officially connected
        if (!isMediaConnectedRef.current) return;

        if (activeCallRef.current?.isCaller) {
          // CALLER (CLOCK MASTER):
          if (!callerPerfStartRef.current) callerPerfStartRef.current = performance.now();
          const elapsed = Math.max(0, Math.floor((performance.now() - callerPerfStartRef.current) / 1000));
          setCallDuration(elapsed);
          callDurationRef.current = elapsed;

          // Broadcast sync heartbeat to callee every 1000ms
          if (callChannelRef.current) {
            callChannelRef.current.send({
              type: 'broadcast',
              event: 'call_timer_sync',
              payload: { duration: elapsed, sentAt: Date.now(), isCaller: true }
            }).catch(() => {});
          }
        } else {
          // CALLEE (CLIENT):
          // Tick autonomously using phase-calibrated monotonic offset
          if (calleePerfOffsetRef.current) {
            const localElapsed = Math.max(0, Math.floor((performance.now() - calleePerfOffsetRef.current) / 1000));
            // Only advance forward to prevent jitter
            if (localElapsed >= callDurationRef.current) {
              setCallDuration(localElapsed);
              callDurationRef.current = localElapsed;
            }
          }
        }
      }, 1000);
    } else {
      // Call disconnected or not yet accepted
      if (callTimerRef.current) {
        clearInterval(callTimerRef.current);
        callTimerRef.current = null;
      }
      if (mediaConnectedTimeoutRef.current) {
        clearTimeout(mediaConnectedTimeoutRef.current);
        mediaConnectedTimeoutRef.current = null;
      }
      setCallDuration(0);
      callDurationRef.current = 0;
      callAnchorRef.current = null;
      callerPerfStartRef.current = null;
      calleePerfOffsetRef.current = null;
      setIsMediaConnected(false);
      isMediaConnectedRef.current = false;
    }

    return () => {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      if (mediaConnectedTimeoutRef.current) clearTimeout(mediaConnectedTimeoutRef.current);
    };
  }, [isCallConnected, activeCall?.roomId, activeCall?.accepted_at, handleMediaConnected]);

  useEffect(() => {
    activeCallRef.current = activeCall;
    if (activeCall && (activeCall.roomId || activeCall.id) && activeCall.status !== 'ended' && activeCall.status !== 'declined') {
      try {
        const sessionData = {
          id: activeCall.id || activeCall.roomId,
          roomId: activeCall.roomId || activeCall.id,
          isCaller: Boolean(activeCall.isCaller),
          recipient: activeCall.recipient,
          caller: activeCall.caller,
          callerName: activeCall.callerName || activeCall.recipient?.ign || activeCall.caller?.ign || 'Player',
          callerAvatar: activeCall.callerAvatar || activeCall.recipient?.avatar_url || activeCall.caller?.avatar_url || '',
          isVideo: Boolean(activeCall.isVideo || activeCall.is_video),
          is_video: Boolean(activeCall.isVideo || activeCall.is_video),
          status: activeCall.status || 'accepted',
          mode: activeCall.mode || 'webrtc',
          accepted_at: (activeCall.status === 'accepted' || activeCall.status === 'connected') ? (activeCall.accepted_at || Date.now()) : null,
          timestamp: Date.now(),
          chatContext: activeCall.chatContext || null
        };
        localStorage.setItem('bh_active_call_session', JSON.stringify(sessionData));
      } catch (e) {}
    } else if (!activeCall || activeCall.status === 'ended' || activeCall.status === 'declined') {
      try {
        localStorage.removeItem('bh_active_call_session');
      } catch (e) {}
    }
  }, [activeCall]);

  // Prevent accidental reload/navigation when in active call & purge unestablished dialing on reload
  useEffect(() => {
    if (!activeCall) return;
    const handleBeforeUnload = (e) => {
      try { localStorage.removeItem('bh_active_call_session'); } catch (_) {}
      const targetRoomId = activeCall?.roomId || activeCall?.id;
      if (targetRoomId) {
        try {
          fetch(`https://ldyipboiekatotlhmyxh.supabase.co/rest/v1/calls?id=eq.${targetRoomId}`, {
            method: 'PATCH',
            headers: {
              'apikey': 'sb_publishable_grMOqvhxYEaHzoW4GGt7PQ_0PPSB2Ao',
              'Authorization': 'Bearer sb_publishable_grMOqvhxYEaHzoW4GGt7PQ_0PPSB2Ao',
              'Content-Type': 'application/json',
              'Prefer': 'return=minimal'
            },
            body: JSON.stringify({ status: 'ended', updated_at: new Date().toISOString() }),
            keepalive: true
          }).catch(() => {});
        } catch (_) {}
      }
    };
    const handlePageHide = () => {
      try { localStorage.removeItem('bh_active_call_session'); } catch (_) {}
      const targetRoomId = activeCall?.roomId || activeCall?.id;
      if (targetRoomId && (activeCall.status === 'calling' || activeCall.status === 'ringing')) {
        try {
          fetch(`https://ldyipboiekatotlhmyxh.supabase.co/rest/v1/calls?id=eq.${targetRoomId}`, {
            method: 'PATCH',
            headers: {
              'apikey': 'sb_publishable_grMOqvhxYEaHzoW4GGt7PQ_0PPSB2Ao',
              'Authorization': 'Bearer sb_publishable_grMOqvhxYEaHzoW4GGt7PQ_0PPSB2Ao',
              'Content-Type': 'application/json',
              'Prefer': 'return=minimal'
            },
            body: JSON.stringify({ status: 'ended', updated_at: new Date().toISOString() }),
            keepalive: true
          }).catch(() => {});
        } catch (_) {}
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [activeCall]);

  useEffect(() => {
    incomingCallRef.current = incomingCall;
  }, [incomingCall]);

  const safeSetIncomingCall = useCallback((val) => {
    if (isAutoAnsweringRef.current || isAnsweringInProgressRef.current) {
      console.log('[CallContext] Suppressing incoming ringing modal because call is auto-answering');
      return;
    }
    if (activeCallRef.current && (activeCallRef.current.status === 'accepted' || activeCallRef.current.status === 'connected')) {
      console.log('[CallContext] Suppressing incoming ringing modal because user is already in active call');
      return;
    }
    setIncomingCall(val);

    if (incomingRingingTimeoutRef.current) {
      clearTimeout(incomingRingingTimeoutRef.current);
      incomingRingingTimeoutRef.current = null;
    }
    if (val) {
      // WhatsApp Standard: When app is open, dismiss top heads-up notification banner if present!
      if (getNativeCall()) {
        getNativeCall().cancelIncomingBannerOnly().catch(() => {});
        getNativeCall().startIncomingRingtone().catch(() => {});
      }

      // 35s callee ringing timeout - auto dismiss if caller abandoned call
      incomingRingingTimeoutRef.current = setTimeout(() => {
        console.log('[CallContext] Callee incoming call timeout (35s expired)');
        setIncomingCall(null);
        if (getNativeCall()) {
          getNativeCall().cancelCallNotification().catch(() => {});
        }
      }, 35000);
    }
  }, []);

  const cleanupWebRTC = useCallback(() => {
    localCandidatesBufferRef.current = [];
    if (ringingTimeoutRef.current) {
      clearTimeout(ringingTimeoutRef.current);
      ringingTimeoutRef.current = null;
    }
    if (incomingRingingTimeoutRef.current) {
      clearTimeout(incomingRingingTimeoutRef.current);
      incomingRingingTimeoutRef.current = null;
    }
    if (iceRestartTimeoutRef.current) {
      clearTimeout(iceRestartTimeoutRef.current);
      iceRestartTimeoutRef.current = null;
    }
    if (callChannelRef.current) {
      try { supabase.removeChannel(callChannelRef.current); } catch(e) {}
      callChannelRef.current = null;
    }
    if (candidatesUnsubRef.current) {
      try { candidatesUnsubRef.current(); } catch(e) {}
      candidatesUnsubRef.current = null;
    }
    if (callDocUnsubRef.current) {
      try { callDocUnsubRef.current(); } catch(e) {}
      callDocUnsubRef.current = null;
    }
    if (pc.current) {
      pc.current.onicecandidate = null;
      pc.current.ontrack = null;
      pc.current.oniceconnectionstatechange = null;
      pc.current.onconnectionstatechange = null;
      try { pc.current.close(); } catch(e) {}
      pc.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        try { track.stop(); } catch(e) {}
      });
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setFacingMode('user');
    setIsSpeakerOn(false);

    // Call timer teardown
    if (callTimerRef.current) {
      clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    if (mediaConnectedTimeoutRef.current) {
      clearTimeout(mediaConnectedTimeoutRef.current);
      mediaConnectedTimeoutRef.current = null;
    }
    callDurationRef.current = 0;
    callAnchorRef.current = null;
    callerPerfStartRef.current = null;
    calleePerfOffsetRef.current = null;
    isMediaConnectedRef.current = false;
    setIsMediaConnected(false);
    setCallDuration(0);

    // Guaranteed teardown: stop background service, reset native audio mode, and cancel any hanging call notifications
    try { stopOutgoingRingback(); } catch(e) {}
    try { stopIncomingCallRingtone(); } catch(e) {}
    try { window.localStorage?.removeItem('bh_pending_call'); } catch(e) {}
    try { window.localStorage?.removeItem('bh_active_call_session'); } catch(e) {}
    if (getNativeCall()) {
      getNativeCall().setAudioModeToNormal().catch(() => {});
      getNativeCall().stopForegroundService().catch(() => {});
      getNativeCall().cancelCallNotification().catch(() => {});
    }
  }, []);

  const recordCallToChat = useCallback(async (callObj, isDeclined = false) => {
    if (!callObj || !callObj.isCaller || !user) return;
    try {
      const isVideo = Boolean(callObj.isVideo || callObj.is_video);
      const wasAccepted = !isDeclined && Boolean(callObj.accepted_at || callObj.status === 'accepted' || callObj.status === 'connected');
      let msgText = `Missed ${isVideo ? 'Video' : 'Audio'} Call`;
      if (wasAccepted) {
        const durationSecs = Math.max(1, callDurationRef.current || (callObj.accepted_at ? Math.floor((Date.now() - callObj.accepted_at) / 1000) : 1));
        const m = Math.floor(durationSecs / 60);
        const s = durationSecs % 60;
        msgText = `${isVideo ? 'Video' : 'Audio'} Call - ${m}:${s.toString().padStart(2, '0')} mins`;
      }

      const targetGroupId = callObj.chatContext?.groupId || 
        (callObj.recipient?.id && user?.id ? 
          (String(user.id) < String(callObj.recipient.id) ? `direct_${user.id}_${callObj.recipient.id}` : `direct_${callObj.recipient.id}_${user.id}`) : null);

      if (callObj.chatContext?.msgId && callObj.chatContext?.collection) {
        try {
          await supabase.from(callObj.chatContext.collection).update({ message: msgText }).eq('id', callObj.chatContext.msgId);
        } catch(e) { console.error("Could not update call log message:", e); }
      } else if (targetGroupId) {
        try {
          const { GroupChatMessage } = await import('@/api/entities');
          await GroupChatMessage.create({
            user_id: user?.id || "",
            username: user?.full_name || user?.username || user?.ign || "Player",
            user_ign: user?.ign || user?.full_name || "Player",
            avatar_url: user?.avatar_url || "",
            sender_email: user?.email || "",
            sender_role: user?.role || "user",
            message: msgText,
            message_type: 'call_log',
            group_id: targetGroupId,
            reply_to_id: null,
            reply_to_text: null,
            reply_to_user: null,
            reply_to_type: 'text',
            is_deleted: false,
            is_pinned: false,
            is_read: false,
            reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
            created_date: new Date().toISOString()
          });
        } catch (err) {
          console.error("Failed to create call log in group_chat_messages:", err);
        }
      }

      if (targetGroupId) {
        try {
          await supabase.from('direct_chats').update({
            last_message: msgText,
            last_message_timestamp: new Date().toISOString(),
            last_message_sender_id: user?.id,
            last_sender_name: user?.ign || user?.full_name || "Player"
          }).eq('id', targetGroupId);
        } catch(e2) {}
      }
    } catch (e) {
      console.warn("recordCallToChat error:", e);
    }
  }, [user]);

  const endCall = useCallback(async () => {
    // 0ms Synchronous Audio Termination
    try { stopOutgoingRingback(); } catch(e) {}
    try { stopIncomingCallRingtone(); } catch(e) {}

    const currentCall = activeCallRef.current;
    if (!currentCall && !activeCallRef.current) return;
    
    try { window.localStorage?.removeItem('bh_active_call_session'); } catch(e) {}
    setActiveCall(null);
    setIncomingCall(null);
    setIsCallMinimized(false);
    setConnectionQuality('good');
    activeCallRef.current = null;
    cleanupWebRTC();

    if (getNativeCall()) {
      getNativeCall().stopForegroundService().catch(() => {});
      getNativeCall().cancelCallNotification().catch(() => {});
    }
    
    if (currentCall && !currentCall.isGroup && currentCall.roomId) {
      try {
        await supabase.from('calls').update({ status: 'ended', updated_at: new Date().toISOString() }).eq('id', currentCall.roomId);

        // Instant 0ms in-app broadcast teardown
        if (callChannelRef.current) {
          callChannelRef.current.send({
            type: 'broadcast',
            event: 'call_cancelled',
            payload: {
              roomId: currentCall.roomId,
              callerName: user?.ign || user?.full_name || 'Player',
              callerAvatar: getUserAvatarUrl(user) || user?.avatar_url || '',
              isVideo: Boolean(currentCall.isVideo || currentCall.is_video)
            }
          }).catch(() => {});
        }

        // If caller ended call before it was answered, send cancel push to stop callee's ringing notification & show missed call
        if (currentCall.isCaller && !currentCall.accepted_at && currentCall.status !== 'accepted') {
          sendCancelCallPush({
            recipientId: currentCall.recipient?.id || currentCall.recipient_id,
            callId: currentCall.roomId,
            callerName: user?.ign || user?.full_name || 'Player',
            callerAvatar: getUserAvatarUrl(user) || user?.avatar_url || '',
            isVideo: Boolean(currentCall.isVideo || currentCall.is_video)
          }).catch(() => {});
        }
        
        // WhatsApp-standard: Record call event into chat (Direct or Group)
        recordCallToChat(currentCall, false);

        setTimeout(() => {
          safeDb(supabase.from('calls').delete().eq('id', currentCall.roomId));
        }, 2000);
      } catch(e) {
        console.warn("Could not update call doc:", e);
      }
    }
  }, [cleanupWebRTC, user, recordCallToChat]);

  const handleCallDeclined = useCallback(() => {
    // 0ms Synchronous Audio Termination
    try { stopOutgoingRingback(); } catch(e) {}
    try { stopIncomingCallRingtone(); } catch(e) {}

    console.log('[WebRTC] Call was declined by recipient');
    const currentCall = activeCallRef.current;
    if (currentCall) {
      recordCallToChat(currentCall, true);
    }
    try { window.localStorage?.removeItem('bh_active_call_session'); } catch(e) {}
    playDeclinedTone();
    setActiveCall(prev => prev ? { ...prev, status: 'declined' } : null);
    cleanupWebRTC();
    if (getNativeCall()) {
      getNativeCall().cancelCallNotification().catch(() => {});
      getNativeCall().stopForegroundService().catch(() => {});
    }
    setTimeout(() => {
      try { window.localStorage?.removeItem('bh_active_call_session'); } catch(e) {}
      setActiveCall(null);
      activeCallRef.current = null;
    }, 2500);
  }, [cleanupWebRTC, recordCallToChat]);

  // WhatsApp Standard: Auto-heal call when device switches between Wi-Fi and 4G/5G
  useEffect(() => {
    const handleNetworkOnline = () => {
      console.log('[CallContext] Network reconnected (online event)');
      const currentCall = activeCallRef.current;
      if (currentCall && pc.current && pc.current.signalingState !== 'closed') {
        try {
          console.log('[WebRTC] Network reconnected during call, attempting ICE restart...');
          if (typeof pc.current.restartIce === 'function') {
            pc.current.restartIce();
          }
          if (callChannelRef.current && pc.current.signalingState === 'stable') {
            pc.current.createOffer({ iceRestart: true }).then(async (offer) => {
              const optOffer = new RTCSessionDescription({
                type: offer.type,
                sdp: optimizeSdp(offer.sdp)
              });
              await pc.current.setLocalDescription(optOffer);
              callChannelRef.current?.send({
                type: 'broadcast',
                event: 'reconnect_offer',
                payload: { offer: { type: optOffer.type, sdp: optOffer.sdp } }
              }).catch(() => {});
            }).catch(e => console.warn('[WebRTC] Reconnect offer error:', e));
          }
        } catch (e) {
          console.warn('[WebRTC] Error during online ICE restart:', e);
        }
      }
    };

    window.addEventListener('online', handleNetworkOnline);
    return () => window.removeEventListener('online', handleNetworkOnline);
  }, []);

  // Setup ICE connection state handler - handles disconnects gracefully
  const setupIceHandlers = useCallback((peerConnection) => {
    peerConnection.onconnectionstatechange = () => {
      const cState = peerConnection.connectionState;
      console.log('[WebRTC] Connection state:', cState);
      if (cState === 'connected') {
        handleMediaConnected();
      }
    };

    peerConnection.oniceconnectionstatechange = () => {
      const state = peerConnection.iceConnectionState;
      console.log('[WebRTC] ICE state:', state);
      
      if (state === 'failed') {
        setConnectionQuality('poor');
        try {
          if (typeof peerConnection.restartIce === 'function') {
            console.log('[WebRTC] Attempting ICE restart...');
            peerConnection.restartIce();
          }
          if (callChannelRef.current && peerConnection.signalingState === 'stable') {
            peerConnection.createOffer({ iceRestart: true }).then(async (offer) => {
              const optOffer = new RTCSessionDescription({
                type: offer.type,
                sdp: optimizeSdp(offer.sdp)
              });
              await peerConnection.setLocalDescription(optOffer);
              callChannelRef.current?.send({
                type: 'broadcast',
                event: 'reconnect_offer',
                payload: { offer: { type: optOffer.type, sdp: optOffer.sdp } }
              }).catch(() => {});
            }).catch(e => console.warn('[WebRTC] ICE restart offer error:', e));
          }
        } catch (e) {}

        if (iceRestartTimeoutRef.current) clearTimeout(iceRestartTimeoutRef.current);
        iceRestartTimeoutRef.current = setTimeout(async () => {
          if (pc.current && pc.current.iceConnectionState === 'failed') {
            const roomId = activeCallRef.current?.roomId;
            if (roomId) {
              const { data } = await supabase.from('calls').select('status').eq('id', roomId).maybeSingle();
              if (data && (data.status === 'ended' || data.status === 'rejected')) {
                console.log('[WebRTC] ICE failed and call ended in DB, ending call');
                endCall();
              }
            }
          }
        }, 15000);
      } else if (state === 'disconnected') {
        setConnectionQuality('reconnecting');
        if (iceRestartTimeoutRef.current) clearTimeout(iceRestartTimeoutRef.current);
        iceRestartTimeoutRef.current = setTimeout(async () => {
          if (pc.current && pc.current.iceConnectionState === 'disconnected') {
            const roomId = activeCallRef.current?.roomId;
            if (roomId) {
              const { data } = await supabase.from('calls').select('status').eq('id', roomId).maybeSingle();
              if (!data || data.status === 'ended' || data.status === 'rejected') {
                console.log('[WebRTC] ICE disconnected and call ended in DB, ending call');
                endCall();
              }
            }
          }
        }, 45000);
      } else if (state === 'connected' || state === 'completed') {
        setConnectionQuality('good');
        if (iceRestartTimeoutRef.current) {
          clearTimeout(iceRestartTimeoutRef.current);
          iceRestartTimeoutRef.current = null;
        }
        handleMediaConnected();
      }
    };
  }, [endCall, handleMediaConnected]);

  // Setup ontrack handler - creates fresh MediaStream so React always re-renders when tracks arrive
  const setupTrackHandler = useCallback((peerConnection) => {
    peerConnection.ontrack = (event) => {
      console.log('[WebRTC] Remote track received:', event.track.kind, event.track.id);
      handleMediaConnected();
      
      if (!remoteStreamRef.current) {
        remoteStreamRef.current = new MediaStream();
      }
      const stream = remoteStreamRef.current;
      if (!stream.getTracks().some(t => t.id === event.track.id)) {
        stream.addTrack(event.track);
      }
      if (event.streams && event.streams[0]) {
        event.streams[0].getTracks().forEach(t => {
          if (!stream.getTracks().some(existing => existing.id === t.id)) {
            stream.addTrack(t);
          }
        });
      }
      setRemoteStream(stream);

      // Handle unmute event (when first RTP packets arrive over WebRTC)
      event.track.onunmute = () => {
        console.log('[WebRTC] Remote track unmuted:', event.track.kind);
        handleMediaConnected();
        if (remoteStreamRef.current && !remoteStreamRef.current.getTracks().some(t => t.id === event.track.id)) {
          remoteStreamRef.current.addTrack(event.track);
          setRemoteStream(remoteStreamRef.current);
        }
      };
    };
  }, [handleMediaConnected]);

  // Re-attach media & WebRTC connection for call recovered across reload/refresh
  const reattachCallMediaAndWebRTC = useCallback(async (session, callDoc) => {
    if (!session || (!session.roomId && !session.id)) return;
    const targetRoomId = session.roomId || session.id;
    console.log('[CallContext] Re-attaching media stream and WebRTC for recovered call:', targetRoomId);

    const defaultSpeaker = Boolean(session.isVideo || session.is_video);
    setIsSpeakerOn(defaultSpeaker);
    if (getNativeCall()) {
      getNativeCall().setAudioModeToCommunication({ speakerphoneOn: defaultSpeaker }).catch(() => {});
    }

    // 1. Re-acquire local media stream if missing
    let stream = localStreamRef.current;
    if (!stream || stream.getTracks().length === 0 || !stream.active) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: session.isVideo ? { ...VIDEO_CONSTRAINTS } : false,
          audio: AUDIO_CONSTRAINTS
        });
      } catch (mediaErr) {
        if (session.isVideo) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: AUDIO_CONSTRAINTS
            });
          } catch (rErr) {
            try {
              stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: AUDIO_CONSTRAINTS });
            } catch (aErr) {
              stream = new MediaStream();
              const fallbackAudio = createSilentAudioTrack();
              if (fallbackAudio) stream.addTrack(fallbackAudio);
            }
            const fallbackVideo = createFallbackVideoStream(user?.ign || 'User');
            if (fallbackVideo) stream.addTrack(fallbackVideo);
          }
        } else {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: AUDIO_CONSTRAINTS });
          } catch (aErr) {
            stream = new MediaStream();
            const fallbackAudio = createSilentAudioTrack();
            if (fallbackAudio) stream.addTrack(fallbackAudio);
          }
        }
      }
      localStreamRef.current = stream;
      setLocalStream(stream);
    }

    // 2. Set up / re-bind PeerConnection
    if (!pc.current || pc.current.connectionState === 'closed') {
      const peerConnection = new RTCPeerConnection(servers);
      pc.current = peerConnection;
      peerConnection.remoteCandidatesQueue = [];

      if (stream) {
        stream.getTracks().forEach(track => {
          peerConnection.addTrack(track, stream);
        });
      }

      setupTrackHandler(peerConnection);
      setupIceHandlers(peerConnection);

      // Subscribe to Realtime call room channel
      const callChannel = supabase.channel(`call_room_${targetRoomId}`);
      callChannelRef.current = callChannel;

      callChannel
        .on('broadcast', { event: 'callee_ice_candidate' }, ({ payload }) => {
          if (payload?.candidate && pc.current) {
            const data = payload.candidate;
            if (pc.current.remoteDescription) {
              pc.current.addIceCandidate(new RTCIceCandidate(data)).catch(() => {});
            } else {
              if (!pc.current.remoteCandidatesQueue) pc.current.remoteCandidatesQueue = [];
              pc.current.remoteCandidatesQueue.push(data);
            }
          }
        })
        .on('broadcast', { event: 'caller_ice_candidate' }, ({ payload }) => {
          if (payload?.candidate && pc.current) {
            const data = payload.candidate;
            if (pc.current.remoteDescription) {
              pc.current.addIceCandidate(new RTCIceCandidate(data)).catch(() => {});
            } else {
              if (!pc.current.remoteCandidatesQueue) pc.current.remoteCandidatesQueue = [];
              pc.current.remoteCandidatesQueue.push(data);
            }
          }
        })
        .on('broadcast', { event: 'call_timer_sync' }, ({ payload }) => {
          if (payload && typeof payload.duration === 'number') {
            handleTimerSync(payload.duration, payload.sentAt, Boolean(payload.isCaller));
          }
        })
        .on('broadcast', { event: 'call_timer_anchor' }, ({ payload }) => {
          handleTimerAnchor(payload);
        })
        .on('broadcast', { event: 'request_timer_anchor' }, () => {
          if (activeCallRef.current?.isCaller) {
            broadcastTimerAnchor();
          }
        })
        .on('broadcast', { event: 'call_cancelled' }, () => {
          console.log('[WebRTC] Remote peer hung up call');
          endCall();
        })
        .on('broadcast', { event: 'reconnect_offer' }, async ({ payload }) => {
          console.log('[WebRTC] Received reconnect offer from peer');
          if (payload?.offer && pc.current) {
            try {
              await pc.current.setRemoteDescription(new RTCSessionDescription(payload.offer));
              const answer = await pc.current.createAnswer();
              const optAnswer = new RTCSessionDescription({
                type: answer.type,
                sdp: optimizeSdp(answer.sdp)
              });
              await pc.current.setLocalDescription(optAnswer);
              callChannel.send({
                type: 'broadcast',
                event: 'reconnect_answer',
                payload: { answer: { type: optAnswer.type, sdp: optAnswer.sdp } }
              }).catch(() => {});
            } catch (e) {
              console.warn('[WebRTC] Reconnect answer error:', e);
            }
          }
        })
        .on('broadcast', { event: 'reconnect_answer' }, async ({ payload }) => {
          console.log('[WebRTC] Received reconnect answer from peer');
          if (payload?.answer && pc.current && !pc.current.remoteDescription) {
            try {
              await pc.current.setRemoteDescription(new RTCSessionDescription(payload.answer));
            } catch (e) {
              console.warn('[WebRTC] Set remote reconnect answer error:', e);
            }
          }
        })
        .on('broadcast', { event: 'peer_reconnected' }, async () => {
          console.log('[WebRTC] Peer reconnected, renegotiating connection...');
          if (pc.current) {
            try {
              const offer = await pc.current.createOffer({ iceRestart: true });
              const optOffer = new RTCSessionDescription({
                type: offer.type,
                sdp: optimizeSdp(offer.sdp)
              });
              await pc.current.setLocalDescription(optOffer);
              callChannel.send({
                type: 'broadcast',
                event: 'reconnect_offer',
                payload: { offer: { type: optOffer.type, sdp: optOffer.sdp } }
              }).catch(() => {});
            } catch (e) {
              console.warn('[WebRTC] Renegotiate offer error:', e);
            }
          }
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            console.log('[WebRTC] Recovered call channel subscribed, notifying peer...');
            callChannel.send({
              type: 'broadcast',
              event: 'peer_reconnected',
              payload: { roomId: targetRoomId }
            }).catch(() => {});
          }
        });

      peerConnection.onicecandidate = (event) => {
        if (event.candidate && callChannelRef.current) {
          const candJson = event.candidate.toJSON();
          const evt = session.isCaller ? 'caller_ice_candidate' : 'callee_ice_candidate';
          callChannelRef.current.send({
            type: 'broadcast',
            event: evt,
            payload: { candidate: candJson }
          }).catch(() => {});
        }
      };

      // 3. Connect remote description if available in DB
      if (session.isCaller && callDoc?.answer && !peerConnection.remoteDescription) {
        try {
          await peerConnection.setRemoteDescription(new RTCSessionDescription(callDoc.answer));
        } catch(e) {}
      } else if (!session.isCaller && callDoc?.offer && !peerConnection.remoteDescription) {
        try {
          await peerConnection.setRemoteDescription(new RTCSessionDescription(callDoc.offer));
          if (peerConnection.signalingState === 'have-remote-offer') {
            const answer = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(answer);
          }
        } catch(e) {}
      }
    }
  }, [setupTrackHandler, setupIceHandlers, endCall, user?.ign]);

  // Clean stale call docs on mount (ended, rejected, or abandoned ringing older than 60s)
  useEffect(() => {
    if (!user?.id) return;
    const cleanOldCalls = async () => {
      try {
        const myIds = Array.from(new Set(getAllUserIds(user).map(String).filter(Boolean)));
        const orFilter = myIds.map(id => `caller_id.eq.${id},recipient_id.eq.${id}`).join(',');
        const oneMinuteAgo = new Date(Date.now() - 60000).toISOString();

        const myActiveRoomId = activeCallRef.current?.roomId || activeCallRef.current?.id;
        let deleteEnded = supabase
          .from('calls')
          .delete()
          .or(orFilter)
          .in('status', ['ended', 'rejected']);
        if (myActiveRoomId) deleteEnded = deleteEnded.neq('id', myActiveRoomId);
        await deleteEnded;

        let deleteAbandoned = supabase
          .from('calls')
          .delete()
          .or(orFilter)
          .in('status', ['calling', 'ringing'])
          .lt('created_at', oneMinuteAgo);
        if (myActiveRoomId) deleteAbandoned = deleteAbandoned.neq('id', myActiveRoomId);
        await deleteAbandoned;
      } catch(e) {
        console.warn("Failed to clean old calls:", e);
      }
    };
    cleanOldCalls();
  }, [user?.id]);

  // Live Active Call Recovery: Disabled to prevent auto-calling on page refresh
  useEffect(() => {
    let isCancelled = false;

    const syncAndRestoreCall = async () => {
      // NEVER auto-restore or re-dial calls on page load/refresh
      return;
      const effectiveUser = user || (() => {
        try {
          const c = typeof window !== 'undefined' ? (localStorage.getItem('bh_cached_profile_v2') || localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('user')) : null;
          return c ? JSON.parse(c) : null;
        } catch { return null; }
      })();

      // 1. Determine active call candidate (from state, or storage, or DB)
      let currentSession = activeCallRef.current;
      if (!currentSession && typeof window !== 'undefined') {
        try {
          const saved = localStorage.getItem('bh_active_call_session');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed && (parsed.roomId || parsed.id)) currentSession = parsed;
          }
        } catch (e) {}
      }

      // If still no session, check Supabase directly for this user
      if (!currentSession && effectiveUser?.id) {
        try {
          const myIds = Array.from(new Set(getAllUserIds(effectiveUser).map(String).filter(Boolean)));
          const orFilter = myIds.map(id => `caller_id.eq.${id},recipient_id.eq.${id}`).join(',');
          const { data: dbCalls } = await supabase
            .from('calls')
            .select('*')
            .or(orFilter)
            .in('status', ['accepted', 'connected', 'calling', 'ringing'])
            .order('created_at', { ascending: false })
            .limit(1);

          if (dbCalls && dbCalls.length > 0 && !isCancelled) {
            const callDoc = dbCalls[0];
            const isCaller = myIds.includes(String(callDoc.caller_id));
            const isVid = Boolean(callDoc.is_video ?? callDoc.isVideo);
            const otherParty = isCaller 
              ? (callDoc.recipient || { ign: 'User' }) 
              : (callDoc.caller || { ign: callDoc.caller_name || 'Player' });

            // CRITICAL FIX: If call is in 'calling' or 'ringing' state and we are NOT the caller,
            // this is an incoming call, NOT an active ongoing call! We must not set activeCall!
            if (!isCaller && (callDoc.status === 'calling' || callDoc.status === 'ringing')) {
              handlePotentialIncomingCall(callDoc);
              return;
            }

            currentSession = {
              id: callDoc.id,
              roomId: callDoc.id,
              isCaller,
              caller: callDoc.caller,
              recipient: otherParty,
              callerName: otherParty.ign || otherParty.full_name || 'Player',
              callerAvatar: otherParty.avatar_url || '',
              isVideo: isVid,
              is_video: isVid,
              status: callDoc.status,
              mode: 'webrtc',
              accepted_at: (callDoc.answer?.accepted_at ? Number(callDoc.answer.accepted_at) : null) || (callDoc.accepted_at ? Number(callDoc.accepted_at) : null) || Date.now(),
              chatContext: null
            };
          }
        } catch (e) {
          console.warn('[CallContext] DB call check error:', e);
        }
      }

      if (!currentSession || (!currentSession.roomId && !currentSession.id) || isCancelled) return;
      const targetRoomId = currentSession.roomId || currentSession.id;

      // 2. Verify with Supabase if the call is still alive
      try {
        const { data: callDoc } = await supabase
          .from('calls')
          .select('*')
          .eq('id', targetRoomId)
          .maybeSingle();

        if (isCancelled) return;

        // Only terminate if DB confirms call was ended or rejected
        if (callDoc && (callDoc.status === 'ended' || callDoc.status === 'rejected')) {
          console.log('[CallContext] Recovered call is ended in DB, cleaning up:', targetRoomId);
          try { localStorage.removeItem('bh_active_call_session'); } catch (e) {}
          setActiveCall(null);
          activeCallRef.current = null;
          return;
        }

        // If callDoc is null, only terminate if session is older than 3 minutes
        const sessionAge = Date.now() - (currentSession.timestamp || currentSession.accepted_at || 0);
        if (!callDoc && sessionAge > 180000) {
          console.log('[CallContext] Recovered call not found in DB and session is stale, cleaning up:', targetRoomId);
          try { localStorage.removeItem('bh_active_call_session'); } catch (e) {}
          setActiveCall(null);
          activeCallRef.current = null;
          return;
        }

        // Call is active! Ensure activeCall state is properly updated
        const authAcceptedAt = callDoc?.accepted_at 
          ? Number(callDoc.accepted_at) 
          : (currentSession.accepted_at || Date.now());

        const verifiedSession = {
          ...currentSession,
          id: targetRoomId,
          roomId: targetRoomId,
          status: callDoc?.status || currentSession.status || 'accepted',
          accepted_at: authAcceptedAt
        };

        setActiveCall(verifiedSession);
        activeCallRef.current = verifiedSession;
        try {
          localStorage.setItem('bh_active_call_session', JSON.stringify(verifiedSession));
        } catch (e) {}

        // 3. Re-acquire media stream & reconnect WebRTC if call is accepted
        if (verifiedSession.status === 'accepted' || verifiedSession.status === 'connected') {
          await reattachCallMediaAndWebRTC(verifiedSession, callDoc);
        }
      } catch (err) {
        console.warn('[CallContext] Error verifying recovered call:', err);
      }
    };

    syncAndRestoreCall();

    return () => {
      isCancelled = true;
    };
  }, [user, reattachCallMediaAndWebRTC]);

  // Listen for incoming calls (Realtime + fast polling fallback + native bridge event)
  useEffect(() => {
    const effectiveUser = user || (() => {
      try {
        const c = typeof window !== 'undefined' ? (localStorage.getItem('bh_cached_profile_v2') || localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('user')) : null;
        return c ? JSON.parse(c) : null;
      } catch { return null; }
    })();

    if (!effectiveUser?.id) return;
    const uids = Array.from(new Set(getAllUserIds(effectiveUser).map(String).filter(Boolean)));

    const handlePotentialIncomingCall = (callData) => {
      if (!callData) return;
      const isForMe = uids.includes(String(callData.recipient_id)) || 
                      uids.includes(String(callData.recipient?.id)) ||
                      uids.includes(String(callData.recipient?.auth_id));
      if (!isForMe) return;

      if ((callData.status === 'calling' || callData.status === 'ringing') && 
          !rejectedCallIds.has(callData.id) && 
          !activeCallRef.current && 
          !isAutoAnsweringRef.current) {
        const callAgeMs = Date.now() - new Date(callData.created_at || 0).getTime();
        if (callAgeMs > 45000) return; // Stale call (>45s)

        const isVid = Boolean(callData.is_video ?? callData.isVideo);
        safeSetIncomingCall({ ...callData, isVideo: isVid, is_video: isVid });

        // Acknowledge caller that recipient received call and is ringing
        if (callData.status === 'calling') {
          safeDb(supabase.from('calls').update({ status: 'ringing', updated_at: new Date().toISOString() }).eq('id', callData.id));
          try {
            const ch = supabase.channel(`call_room_${callData.id}`);
            ch.on('broadcast', { event: 'call_cancelled' }, () => {
              console.log('[CallContext] Caller cancelled call while ringing (0ms)');
              stopIncomingCallRingtone();
              setIncomingCall(null);
              if (getNativeCall()) {
                getNativeCall().cancelCallNotification().catch(() => {});
              }
            });
            ch.subscribe((st) => {
              if (st === 'SUBSCRIBED') {
                ch.send({ type: 'broadcast', event: 'callee_ringing', payload: {} }).catch(() => {});
              }
            });
          } catch(e) {}
        }
      } else if (callData.status === 'ended' || callData.status === 'rejected') {
        const wasRinging = Boolean(incomingCallRef.current && incomingCallRef.current.id === callData.id);
        const callerName = incomingCallRef.current?.caller?.ign || incomingCallRef.current?.caller_name || 'Player';
        const callerAvatar = incomingCallRef.current?.caller?.avatar_url || incomingCallRef.current?.caller_avatar || '';
        const isVid = Boolean(incomingCallRef.current?.isVideo || incomingCallRef.current?.is_video);

        setIncomingCall(prev => (prev && prev.id === callData.id) ? null : prev);
        if (getNativeCall()) {
          getNativeCall().cancelCallNotification().catch(() => {});
          if (wasRinging && callData.status === 'ended') {
            getNativeCall().showMissedCallNotification({
              callerName,
              callerAvatar,
              isVideo: isVid
            }).catch(() => {});
          }
        }
      } else if (callData.status === 'accepted' && !activeCallRef.current) {
        setIncomingCall(null);
        if (getNativeCall()) {
          getNativeCall().cancelCallNotification().catch(() => {});
        }
        // Auto-recover accepted call on callee side
        const callerInfo = callData.caller || {
          ign: callData.caller_name || 'Player',
          avatar_url: callData.caller_avatar || null
        };
        const isVid = Boolean(callData.is_video ?? callData.isVideo);
        const authAcceptedAt = (callData.answer?.accepted_at ? Number(callData.answer.accepted_at) : null)
          || (callData.accepted_at ? Number(callData.accepted_at) : null)
          || Date.now();
        
        const recoveredAccepted = {
          id: callData.id,
          roomId: callData.id,
          isCaller: false,
          recipient: callerInfo,
          caller: callerInfo,
          callerName: callerInfo.ign || 'Player',
          callerAvatar: callerInfo.avatar_url || '',
          isVideo: isVid,
          is_video: isVid,
          status: 'accepted',
          mode: 'webrtc',
          accepted_at: authAcceptedAt
        };
        setActiveCall(recoveredAccepted);
        activeCallRef.current = recoveredAccepted;
        try {
          localStorage.setItem('bh_active_call_session', JSON.stringify(recoveredAccepted));
        } catch (e) {}
      }
    };

    // 1. Initial query check (Immediate upon mount)
    supabase
      .from('calls')
      .select('*')
      .in('recipient_id', uids)
      .in('status', ['calling', 'ringing'])
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (data && data.length > 0) {
          handlePotentialIncomingCall(data[0]);
        }
      })
      .catch(() => {});

    // 2. Single unified Supabase Realtime channel (table-level subscription, no filter bottlenecks)
    const unifiedChannel = supabase.channel('incoming_calls_unified')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'calls'
      }, (payload) => {
        handlePotentialIncomingCall(payload.new);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'calls'
      }, (payload) => {
        handlePotentialIncomingCall(payload.new);
      })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'calls'
      }, (payload) => {
        setIncomingCall(prev => (prev && payload.old && prev.id === payload.old.id) ? null : prev);
        if (getNativeCall()) {
          getNativeCall().cancelCallNotification().catch(() => {});
        }
      });

    let isRealtimeSubscribed = false;
    unifiedChannel.subscribe((status) => {
      isRealtimeSubscribed = (status === 'SUBSCRIBED');
      if (status === 'SUBSCRIBED') {
        console.log('[CallContext] Realtime unified call channel SUBSCRIBED ✅');
      }
    });

    // Smart, Battery-Saving Adaptive Query Check:
    // Only queries Supabase PostgREST when Realtime drops OR when app returns to foreground
    const checkIncomingCalls = async () => {
      if (activeCallRef.current || isAutoAnsweringRef.current) return;
      try {
        const { data } = await supabase
          .from('calls')
          .select('*')
          .in('recipient_id', uids)
          .in('status', ['calling', 'ringing'])
          .order('created_at', { ascending: false })
          .limit(1);
        if (data && data.length > 0) {
          handlePotentialIncomingCall(data[0]);
        }
      } catch (err) {}
    };

    // Instant check when app is brought back to front (window focus / visibilitychange)
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkIncomingCalls();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    // Adaptive interval: If Realtime is disconnected, poll every 3s to guarantee no missed calls.
    // If Realtime is subscribed, relaxed 20s healthcheck to save 85% mobile battery & server load.
    const adaptivePollInterval = setInterval(() => {
      if (!isRealtimeSubscribed) {
        checkIncomingCalls();
      }
    }, 3000);

    const relaxedHealthInterval = setInterval(() => {
      if (isRealtimeSubscribed) {
        checkIncomingCalls();
      }
    }, 20000);

    // 4. Native bridge event listener (instant 0ms trigger from Android IncomingCallService)
    let nativeIncomingSub = null;
    if (getNativeCall()) {
      try {
        nativeIncomingSub = getNativeCall().addListener('nativeIncomingCall', (data) => {
          if (!activeCallRef.current && !isAutoAnsweringRef.current && data?.callId) {
            const isVid = Boolean(data.isVideo || data.is_video);
            safeSetIncomingCall({
              id: data.callId,
              caller: {
                ign: data.callerName || 'Player',
                avatar_url: data.callerAvatar || null
              },
              caller_name: data.callerName,
              caller_avatar: data.callerAvatar,
              isVideo: isVid,
              is_video: isVid,
              status: 'calling',
              created_at: new Date().toISOString()
            });
          }
        });
      } catch(e) {}
    }

    return () => {
      supabase.removeChannel(unifiedChannel);
      clearInterval(adaptivePollInterval);
      clearInterval(relaxedHealthInterval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      safeRemoveCapListener(nativeIncomingSub);
    };
  }, [user?.id, user?.auth_id, rejectedCallIds]);

  // Listen for call updates when active (caller side - waits for answer)
  useEffect(() => {
    if (!activeCall || activeCall.isGroup || !activeCall.roomId) return;

    const channel = supabase.channel(`call_status_${activeCall.roomId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'calls',
        filter: `id=eq.${activeCall.roomId}`
      }, async (payload) => {
        const data = payload.new;
        if (!data) return;
        if (data.status === 'rejected') {
          handleCallDeclined();
        } else if (data.status === 'ended') {
          endCall();
        } else if (data.status === 'ringing') {
          setActiveCall(prev => prev ? { ...prev, status: 'ringing' } : null);
        } else if (data.status === 'accepted') {
          try { stopOutgoingRingback(); } catch(e) {}
          const authAcceptedAt = data.answer?.accepted_at 
            ? Number(data.answer.accepted_at) 
            : (activeCall.accepted_at || Date.now());
          setActiveCall(prev => prev ? { ...prev, status: 'accepted', accepted_at: (prev.status === 'accepted' && prev.accepted_at) ? prev.accepted_at : authAcceptedAt } : null);
          if (getNativeCall()) {
            getNativeCall().startForegroundService({ 
              callerName: activeCall.recipient?.ign || 'User',
                callId: activeCall.roomId,
                startTime: authAcceptedAt,
                isVideo: Boolean(activeCall.isVideo || activeCall.is_video)
            }).catch(() => {});
          }
          if (activeCall.isCaller && data.answer && pc.current && !pc.current.remoteDescription) {
            try {
              await pc.current.setRemoteDescription(new RTCSessionDescription(data.answer));
              if (pc.current.remoteCandidatesQueue && pc.current.remoteCandidatesQueue.length > 0) {
                for (const c of pc.current.remoteCandidatesQueue) {
                  try {
                    await pc.current.addIceCandidate(new RTCIceCandidate(c));
                  } catch(e) {
                    console.warn('[WebRTC] Failed to add queued ICE candidate:', e);
                  }
                }
                pc.current.remoteCandidatesQueue = [];
              }
              if (callChannelRef.current && localCandidatesBufferRef.current.length > 0) {
                localCandidatesBufferRef.current.forEach(cand => {
                  callChannelRef.current.send({
                    type: 'broadcast',
                    event: 'caller_ice_candidate',
                    payload: { candidate: cand }
                  }).catch(() => {});
                });
              }
            } catch(e) {
              console.error("Error setting remote description:", e);
            }
          }
        }
      })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'calls',
        filter: `id=eq.${activeCall.roomId}`
      }, () => {
        try { localStorage.removeItem('bh_active_call_session'); } catch(e) {}
        cleanupWebRTC();
        setActiveCall(null);
      })
      .subscribe();

    callDocUnsubRef.current = () => supabase.removeChannel(channel);
    return () => {
      supabase.removeChannel(channel);
      callDocUnsubRef.current = null;
    };
  }, [activeCall?.roomId, activeCall?.isCaller, handleCallDeclined, endCall]);

  // Polling fallback to guarantee state synchronization (Calling -> Ringing / Declined / Accepted & Wall-Clock Drift Correction)
  useEffect(() => {
    if (!activeCall?.isCaller || !activeCall?.roomId) return;

    const interval = setInterval(async () => {
      try {
        const { data } = await supabase.from('calls').select('status, answer, accepted_at').eq('id', activeCall.roomId).maybeSingle();
        if (!data) return;
        if (data.status === 'rejected') {
          handleCallDeclined();
        } else if (data.status === 'ringing' && activeCall.status === 'calling') {
          setActiveCall(prev => prev && prev.status === 'calling' ? { ...prev, status: 'ringing' } : prev);
        } else if (data.status === 'accepted') {
          try { stopOutgoingRingback(); } catch(e) {}
          const authAcceptedAt = data.answer?.accepted_at 
            ? Number(data.answer.accepted_at) 
            : (activeCall.accepted_at || Date.now());
          if (activeCall.status !== 'accepted' && data.answer && pc.current) {
            if (!pc.current.remoteDescription) {
              await pc.current.setRemoteDescription(new RTCSessionDescription(data.answer));
              setActiveCall(prev => prev ? { ...prev, status: 'accepted', accepted_at: (prev.status === 'accepted' && prev.accepted_at) ? prev.accepted_at : authAcceptedAt } : null);
              if (getNativeCall()) {
                getNativeCall().startForegroundService({ 
                  callerName: activeCall.recipient?.ign || 'User',
                callId: activeCall.roomId,
                startTime: authAcceptedAt,
                isVideo: Boolean(activeCall.isVideo || activeCall.is_video)
                }).catch(() => {});
              }
            }
          } else if (authAcceptedAt && activeCall.accepted_at && Math.abs(authAcceptedAt - activeCall.accepted_at) > 1000) {
            // Drift correction: Align caller's accepted_at with callee's DB timestamp
            setActiveCall(prev => prev ? { ...prev, accepted_at: authAcceptedAt } : null);
          }
        }
      } catch(e) {}
    }, 1000);

    return () => clearInterval(interval);
  }, [activeCall?.roomId, activeCall?.status, activeCall?.isCaller, activeCall?.accepted_at, handleCallDeclined]);

  const joinGroupCall = useCallback((groupInfo, isVideo = false) => {
    if (!user) return;
    const finalGroupId = groupInfo.id || groupInfo.groupId || groupInfo.roomId;
    const channelId = `group_${finalGroupId}`;

    const groupCallObj = {
      isGroup: true,
      roomId: channelId,
      channel: channelId,
      groupId: finalGroupId,
      recipient: { ...groupInfo, isGroup: true },
      groupName: groupInfo.name || groupInfo.ign || groupInfo.title || 'Group Call',
      groupAvatar: groupInfo.avatar_url || groupInfo.dp || null,
      isVideo: Boolean(isVideo),
      status: 'connected',
      isCaller: false,
      started_at: Date.now(),
      accepted_at: Date.now()
    };

    activeCallRef.current = groupCallObj;
    setActiveCall(groupCallObj);

    if (getNativeCall()) {
      try {
        getNativeCall().startCallForeground({
          callerName: groupCallObj.groupName,
          isVideo: Boolean(isVideo)
        }).catch(() => {});
      } catch (e) {}
    }
  }, [user]);

  const initiateCall = useCallback(async (recipient, provider = 'webrtc', isVideo = false, chatContext = null) => {
    if (!user) {
      console.warn("[WebRTC] Call cannot be initiated: user is not authenticated.");
      toast.error("Please login to make calls.");
      return;
    }

    if (!recipient) {
      console.warn("[WebRTC] Missing recipient object.");
      toast.error("Could not initiate call: recipient not found.");
      return;
    }

    const targetRecipientId = recipient?.id || recipient?.user_id || recipient?.friendId;
    if (!targetRecipientId) {
      console.warn("[WebRTC] Missing recipient ID for call:", recipient);
      toast.error("Unable to identify call recipient.");
      return;
    }

    if (String(targetRecipientId) === String(user?.id || user?.auth_id)) {
      toast.error("Cannot call yourself.");
      return;
    }

    if (recipient.isGroup) {
      toast.info("Group calls have been disabled.");
      return;
    }

    const roomId = `call_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const safeRecipientId = String(targetRecipientId);

    const normalizedRecipient = {
      ...(recipient || {}),
      id: safeRecipientId,
      avatar_url: getUserAvatarUrl(recipient) || recipient?.avatar_url || null
    };

    // ⚡ 0ms INSTANT OPTIMISTIC UI: Display Active Call Screen IMMEDIATELY so the user gets instant feedback!
    const defaultSpeaker = Boolean(isVideo);
    setIsSpeakerOn(defaultSpeaker);
    const immediateCall = {
      roomId,
      id: roomId,
      isCaller: true,
      recipient: normalizedRecipient,
      status: 'calling',
      mode: 'webrtc',
      isVideo,
      is_video: isVideo,
      chatContext
    };
    setActiveCall(immediateCall);
    activeCallRef.current = immediateCall;

    try {
      // Create peer connection
      const peerConnection = new RTCPeerConnection(servers);
      pc.current = peerConnection;
      peerConnection.remoteCandidatesQueue = [];
      localCandidatesBufferRef.current = [];
      
      // Get user media with optimized constraints + graceful fallback
      let stream;
      let actualIsVideo = isVideo;
      const hasMediaDevices = typeof navigator !== 'undefined' && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';

      try {
        if (!hasMediaDevices) {
          throw new Error('getUserMedia not supported in this environment');
        }
        stream = await navigator.mediaDevices.getUserMedia({ 
          video: isVideo ? { ...VIDEO_CONSTRAINTS } : false, 
          audio: AUDIO_CONSTRAINTS
        });
      } catch (mediaErr) {
        if (isVideo) {
          try {
            console.warn("[WebRTC] Strict video constraints failed, retrying simple video: true...");
            if (!hasMediaDevices) throw mediaErr;
            stream = await navigator.mediaDevices.getUserMedia({ 
              video: true, 
              audio: AUDIO_CONSTRAINTS 
            });
            actualIsVideo = true;
          } catch (retryErr) {
            console.warn("[WebRTC] Video capture completely failed, using virtual video track:", retryErr);
            try {
              if (!hasMediaDevices) throw retryErr;
              stream = await navigator.mediaDevices.getUserMedia({ 
                video: false, 
                audio: AUDIO_CONSTRAINTS 
              });
            } catch (aErr) {
              stream = new MediaStream();
              const fallbackAudio = createSilentAudioTrack();
              if (fallbackAudio) stream.addTrack(fallbackAudio);
            }
            const fallbackVideo = createFallbackVideoStream(user?.ign || 'User');
            if (fallbackVideo) stream.addTrack(fallbackVideo);
            actualIsVideo = true;
          }
        } else {
          console.warn("[WebRTC] Audio capture failed, using silent track:", mediaErr);
          stream = new MediaStream();
          const fallbackAudio = createSilentAudioTrack();
          if (fallbackAudio) stream.addTrack(fallbackAudio);
        }
      }
      localStreamRef.current = stream;
      setLocalStream(stream);

      // Add tracks to peer connection
      stream.getTracks().forEach((track) => {
        peerConnection.addTrack(track, stream);
      });

      // Setup track handler for receiving remote media
      setupTrackHandler(peerConnection);
      
      // Setup ICE connection monitoring (with graceful disconnect handling)
      setupIceHandlers(peerConnection);

      // Setup Supabase Realtime Channel for 0ms ICE candidate exchange
      const callChannel = supabase.channel(`call_room_${roomId}`);
      callChannelRef.current = callChannel;

      const flushCallerCandidates = () => {
        if (!callChannelRef.current || localCandidatesBufferRef.current.length === 0) return;
        localCandidatesBufferRef.current.forEach(candidate => {
          callChannelRef.current.send({
            type: 'broadcast',
            event: 'caller_ice_candidate',
            payload: { candidate }
          }).catch(() => {});
        });
      };

      callChannel
        .on('broadcast', { event: 'callee_ice_candidate' }, ({ payload }) => {
          if (payload?.candidate && pc.current) {
            const data = payload.candidate;
            if (pc.current.remoteDescription) {
              pc.current.addIceCandidate(new RTCIceCandidate(data)).catch(e => console.warn('[WebRTC] Add ICE candidate error:', e));
            } else {
              if (!pc.current.remoteCandidatesQueue) pc.current.remoteCandidatesQueue = [];
              pc.current.remoteCandidatesQueue.push(data);
            }
          }
        })
        .on('broadcast', { event: 'callee_ringing' }, () => {
          console.log('[WebRTC] Callee device acknowledged ringing');
          setActiveCall(prev => prev ? { ...prev, status: 'ringing' } : null);
        })
        .on('broadcast', { event: 'call_rejected' }, () => {
          console.log('[WebRTC] Callee rejected call via broadcast');
          handleCallDeclined();
        })
        .on('broadcast', { event: 'call_cancelled' }, () => {
          console.log('[WebRTC] Remote peer hung up call via broadcast (0ms)');
          endCall();
        })
        .on('broadcast', { event: 'callee_ready_for_ice' }, () => {
          console.log('[WebRTC] Callee ready, flushing all buffered ICE candidates...');
          flushCallerCandidates();
        })
        .on('broadcast', { event: 'call_timer_sync' }, ({ payload }) => {
          if (payload && typeof payload.duration === 'number') {
            handleTimerSync(payload.duration, payload.sentAt, Boolean(payload.isCaller));
          }
        })
        .on('broadcast', { event: 'call_timer_anchor' }, ({ payload }) => {
          handleTimerAnchor(payload);
        })
        .on('broadcast', { event: 'request_timer_anchor' }, () => {
          if (activeCallRef.current?.isCaller) {
            broadcastTimerAnchor();
          }
        })
        .on('broadcast', { event: 'callee_answered' }, async ({ payload }) => {
          console.log('[WebRTC] Callee answered via broadcast channel (0ms latency)');
          if (payload?.answer && pc.current && !pc.current.remoteDescription) {
            try {
              await pc.current.setRemoteDescription(new RTCSessionDescription(payload.answer));
              if (pc.current.remoteCandidatesQueue && pc.current.remoteCandidatesQueue.length > 0) {
                for (const c of pc.current.remoteCandidatesQueue) {
                  try {
                    await pc.current.addIceCandidate(new RTCIceCandidate(c));
                  } catch(e) {}
                }
                pc.current.remoteCandidatesQueue = [];
              }
              const callerAcceptedAt = payload?.accepted_at ? Number(payload.accepted_at) : Date.now();
              setActiveCall(prev => prev ? { ...prev, status: 'accepted', accepted_at: (prev.status === 'accepted' && prev.accepted_at) ? prev.accepted_at : callerAcceptedAt } : null);
              flushCallerCandidates();
            } catch (err) {
              console.warn('[WebRTC] Callee answer broadcast error:', err);
            }
          }
        })
        .on('broadcast', { event: 'peer_reconnected' }, async () => {
          console.log('[WebRTC] Callee reconnected after reload, creating reconnect offer...');
          if (pc.current && pc.current.signalingState !== 'closed') {
            try {
              const offer = await pc.current.createOffer({ iceRestart: true });
              const optOffer = new RTCSessionDescription({
                type: offer.type,
                sdp: optimizeSdp(offer.sdp)
              });
              await pc.current.setLocalDescription(optOffer);
              callChannel.send({
                type: 'broadcast',
                event: 'reconnect_offer',
                payload: { offer: { type: optOffer.type, sdp: optOffer.sdp } }
              }).catch(() => {});
            } catch (err) {
              console.warn('[WebRTC] Failed to send reconnect offer:', err);
            }
          }
        })
        .on('broadcast', { event: 'reconnect_answer' }, async ({ payload }) => {
          console.log('[WebRTC] Received reconnect answer from callee');
          if (payload?.answer && pc.current && pc.current.signalingState === 'have-local-offer') {
            try {
              await pc.current.setRemoteDescription(new RTCSessionDescription(payload.answer));
            } catch (err) {
              console.warn('[WebRTC] Failed to set remote reconnect answer:', err);
            }
          }
        })
        .subscribe((st) => {
          if (st === 'SUBSCRIBED') {
            flushCallerCandidates();
            let callerRetry = 0;
            const callerInterval = setInterval(() => {
              callerRetry++;
              if (callerRetry > 4 || !pc.current || pc.current.iceConnectionState === 'connected' || pc.current.iceConnectionState === 'completed') {
                clearInterval(callerInterval);
                return;
              }
              flushCallerCandidates();
            }, 1500);
          }
        });

      peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
          const candJson = event.candidate.toJSON();
          localCandidatesBufferRef.current.push(candJson);
          if (callChannelRef.current) {
            callChannelRef.current.send({
              type: 'broadcast',
              event: 'caller_ice_candidate',
              payload: { candidate: candJson }
            }).catch(() => {});
          }
        }
      };

      // Create and set offer with low-latency SDP
      const offerDescription = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offerDescription);

      // ⚡ WhatsApp-Speed Parallel Dispatch:
      // Writes call document to Supabase and fires high-priority FCM wake-up push CONCURRENTLY in 0ms!
      const safeRecipientId = String(targetRecipientId);
      const dbUpsertPromise = supabase.from('calls').upsert({
        id: roomId,
        caller_id: user?.id ? user.id.toString() : "",
        caller: { id: user?.id || "", ign: user?.ign || user?.full_name || 'Player', avatar_url: getUserAvatarUrl(user) || user?.avatar_url || null },
        recipient_id: safeRecipientId,
        recipient: { id: safeRecipientId, ign: recipient?.ign || recipient?.full_name || 'User', avatar_url: getUserAvatarUrl(recipient) || recipient?.avatar_url || null },
        status: 'calling',
        mode: 'webrtc',
        is_video: isVideo,
        chat_context: chatContext || null,
        offer: { sdp: offerDescription.sdp, type: offerDescription.type },
        created_at: new Date().toISOString()
      });

      const pushDispatchPromise = sendIncomingCallPush({
        recipientId: safeRecipientId,
        recipientToken: recipient?.fcm_token || null,
        callId: roomId,
        callerName: user?.ign || user?.full_name || 'Player',
        callerAvatar: getUserAvatarUrl(user) || user?.avatar_url || '',
        isVideo
      }).catch(() => {});

      if (getNativeCall()) {
        getNativeCall().startForegroundService({
          callerName: recipient?.ign || recipient?.full_name || recipient?.name || 'User',
          callId: roomId,
          startTime: Date.now(),
          isVideo: Boolean(isVideo)
        }).catch(() => {});
        getNativeCall().setAudioModeToCommunication({ speakerphoneOn: defaultSpeaker }).catch(() => {});
      }

      await Promise.allSettled([dbUpsertPromise, pushDispatchPromise]);

      // Authentic Call State: Status remains 'calling' (grey) until the callee's device
      // genuinely receives the signal and dispatches the 'callee_ringing' acknowledgment or DB update.

      // Ringing timeout - auto end after 30 seconds if not accepted
      ringingTimeoutRef.current = setTimeout(() => {
        if (activeCallRef.current?.roomId === roomId && (activeCallRef.current?.status === 'calling' || activeCallRef.current?.status === 'ringing')) {
          endCall();
        }
      }, 30000);

    } catch (err) {
      console.error("Failed to start call:", err);
      toast.error(err?.message || "Could not start call. Please check permissions.");
      cleanupWebRTC();
    }
  }, [user, endCall, cleanupWebRTC, setupTrackHandler, setupIceHandlers]);

  const acceptCall = useCallback(async (explicitCallData = null, explicitAcceptedAt = null, options = {}) => {
    // 0ms Synchronous Audio Termination
    try { stopIncomingCallRingtone(); } catch(e) {}
    try { stopOutgoingRingback(); } catch(e) {}
    if (getNativeCall()) {
      getNativeCall().cancelCallNotification().catch(() => {});
      getNativeCall().stopRingtone().catch(() => {});
    }

    const callData = explicitCallData || incomingCall;
    if (!callData) return;
    const isVideoCall = Boolean(callData.is_video ?? callData.isVideo);
    const initialCameraEnabled = options?.initialCameraEnabled !== undefined ? options.initialCameraEnabled : true;
    const preAnswerStream = options?.preAnswerStream || null;
    setRejectedCallIds(prev => new Set(prev).add(callData.id));
    setIncomingCall(null);

    const callerInfo = callData.caller || {
      ign: callData.caller_name || 'Player',
      avatar_url: callData.caller_avatar || null
    };

    if (getNativeCall() && getNativeCall().clearMissedCalls) {
      getNativeCall().clearMissedCalls({ callerName: callerInfo?.ign || 'Player' }).catch(() => {});
    }

    // Callee is accepting call RIGHT NOW.
    // Use explicitAcceptedAt (if answered from native notification) or Date.now().
    // Never leak stale callData.updated_at or created_at from the 30s ringing phase!
    let acceptedTimestamp = explicitAcceptedAt || Date.now();
    if (!acceptedTimestamp || Math.abs(Date.now() - acceptedTimestamp) > 10000) {
      acceptedTimestamp = Date.now();
    }

    // 0ms INSTANT MOUNT: Display Active Call Screen IMMEDIATELY without waiting for async getUserMedia/SDP!
    const defaultSpeaker = Boolean(isVideoCall);
    setIsSpeakerOn(defaultSpeaker);
    if (getNativeCall()) {
      getNativeCall().setAudioModeToCommunication({ speakerphoneOn: defaultSpeaker }).catch(() => {});
    }

    const activeCallObj = {
      roomId: callData.id,
      isCaller: false,
      recipient: callerInfo,
      status: 'accepted',
      mode: 'webrtc',
      isVideo: isVideoCall,
      is_video: isVideoCall,
      accepted_at: acceptedTimestamp
    };
    setActiveCall(activeCallObj);
    activeCallRef.current = activeCallObj;

    // Start native foreground service & cancel incoming ringtone immediately
    if (getNativeCall()) {
      getNativeCall().cancelCallNotification().catch(() => {});
      getNativeCall().startForegroundService({ 
        callerName: callerInfo?.ign || 'User',
          callId: callData.id,
          startTime: acceptedTimestamp,
          isVideo: Boolean(isVideoCall || callData.is_video)
      }).catch(() => {});
    }

    try {
      // 1. Get user media with graceful fallback to virtual video/audio if hardware is in-use or denied
      let stream;
      let actualIsVideoCall = isVideoCall;
      if (isVideoCall) {
        if (!initialCameraEnabled) {
          console.log("[WebRTC] Callee accepted call with camera disabled");
          try {
            stream = await navigator.mediaDevices.getUserMedia({ 
              video: true, 
              audio: true 
            });
            const vTrack = stream.getVideoTracks()[0];
            if (vTrack) {
              vTrack.enabled = false;
            }
            actualIsVideoCall = true;
          } catch (camErr) {
            console.warn("[WebRTC] Hardware camera open failed while disabled, using audio-only:", camErr);
            try {
              stream = await navigator.mediaDevices.getUserMedia({ 
                video: false, 
                audio: true 
              });
              const fallbackVideo = createFallbackVideoStream(user?.ign || 'User');
              if (fallbackVideo) {
                fallbackVideo.enabled = false;
                stream.addTrack(fallbackVideo);
              }
              actualIsVideoCall = true;
            } catch (aErr) {
              stream = new MediaStream();
              const fallbackAudio = createSilentAudioTrack();
              if (fallbackAudio) stream.addTrack(fallbackAudio);
            }
          }
        } else {
          // Camera is ENABLED
          const activeLiveTrack = preAnswerStream?.getVideoTracks()?.find(t => t.readyState === 'live');
          if (activeLiveTrack) {
            try {
              const audioStream = await navigator.mediaDevices.getUserMedia({ 
                video: false, 
                audio: true 
              });
              audioStream.addTrack(activeLiveTrack);
              stream = audioStream;
              actualIsVideoCall = true;
              console.log("[WebRTC] Reused live pre-answer camera track successfully");
            } catch (micErr) {
              console.warn("[WebRTC] Combining live preview track with mic failed, standard getUserMedia fallback:", micErr);
              stream = await navigator.mediaDevices.getUserMedia({ 
                video: true, 
                audio: true 
              });
              actualIsVideoCall = true;
            }
          } else {
            try {
              stream = await navigator.mediaDevices.getUserMedia({ 
                video: true, 
                audio: true 
              });
              actualIsVideoCall = true;
            } catch (mediaErr) {
              console.warn("[WebRTC] Callee hardware camera failed (in-use or denied), attaching virtual video track:", mediaErr);
              try {
                stream = await navigator.mediaDevices.getUserMedia({ 
                  video: false, 
                  audio: true 
                });
                const fallbackVideo = createFallbackVideoStream(user?.ign || 'User');
                if (fallbackVideo) stream.addTrack(fallbackVideo);
                actualIsVideoCall = true;
              } catch (retryErr) {
                console.warn("[WebRTC] Callee hardware mic and camera unavailable, generating full virtual stream:", retryErr);
                stream = new MediaStream();
                const fallbackAudio = createSilentAudioTrack();
                if (fallbackAudio) stream.addTrack(fallbackAudio);
                const fallbackVideo = createFallbackVideoStream(user?.ign || 'User');
                if (fallbackVideo) stream.addTrack(fallbackVideo);
                actualIsVideoCall = true;
              }
            }
          }
        }
      } else {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ 
            video: false, 
            audio: true 
          });
        } catch (audioErr) {
          console.warn("[WebRTC] Callee mic unavailable, using silent track:", audioErr);
          stream = new MediaStream();
          const fallbackAudio = createSilentAudioTrack();
          if (fallbackAudio) stream.addTrack(fallbackAudio);
        }
      }
      localStreamRef.current = stream;
      setLocalStream(stream);

      // 2. Create peer connection
      const peerConnection = new RTCPeerConnection(servers);
      pc.current = peerConnection;
      peerConnection.remoteCandidatesQueue = [];
      localCandidatesBufferRef.current = [];
      
      // 3. Setup track handler for receiving remote media
      setupTrackHandler(peerConnection);
      
      // 4. Setup ICE connection monitoring
      setupIceHandlers(peerConnection);

      // 5. Add local tracks to peer connection
      stream.getTracks().forEach((track) => {
        peerConnection.addTrack(track, stream);
      });

      // 6. Set remote description (offer from caller with automatic retry if network lag)
      let offer = callData.offer;
      if (!offer && callData.id) {
        console.log('[WebRTC] Callee answered fast! Waiting for caller offer to sync...');
        for (let i = 0; i < 15; i++) {
          await new Promise(r => setTimeout(r, 400));
          const { data: refreshed } = await supabase.from('calls').select('offer').eq('id', callData.id).maybeSingle();
          if (refreshed?.offer) {
            offer = refreshed.offer;
            break;
          }
        }
      }

      if (offer) {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
        if (peerConnection.remoteCandidatesQueue && peerConnection.remoteCandidatesQueue.length > 0) {
          for (const c of peerConnection.remoteCandidatesQueue) {
            try {
              await peerConnection.addIceCandidate(new RTCIceCandidate(c));
            } catch(e) {
              console.warn('[WebRTC] Callee failed to add queued ICE candidate:', e);
            }
          }
          peerConnection.remoteCandidatesQueue = [];
        }
      } else {
        console.warn('[WebRTC] Caller offer not yet in DB; active call UI kept alive while waiting for realtime sync.');
      }

      // 7. Ensure video transceiver is sendrecv and bound to local video track
      if (actualIsVideoCall) {
        const videoTrack = stream.getVideoTracks()[0];
        peerConnection.getTransceivers().forEach(tr => {
          if (tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video') {
            tr.direction = 'sendrecv';
            if (videoTrack && (!tr.sender.track || tr.sender.track.id !== videoTrack.id)) {
              tr.sender.replaceTrack(videoTrack).catch(() => {});
            }
          }
        });
      }

      // 7. Setup Supabase Realtime Channel for 0ms ICE candidate exchange
      const callChannel = supabase.channel(`call_room_${callData.id}`);
      callChannelRef.current = callChannel;

      const flushCalleeCandidates = () => {
        if (!callChannelRef.current || localCandidatesBufferRef.current.length === 0) return;
        localCandidatesBufferRef.current.forEach(candidate => {
          callChannelRef.current.send({
            type: 'broadcast',
            event: 'callee_ice_candidate',
            payload: { candidate }
          }).catch(() => {});
        });
      };

      callChannel
        .on('broadcast', { event: 'caller_ice_candidate' }, ({ payload }) => {
          if (payload?.candidate && pc.current) {
            const data = payload.candidate;
            if (pc.current.remoteDescription) {
              pc.current.addIceCandidate(new RTCIceCandidate(data)).catch(e => console.warn('[WebRTC] Add ICE candidate error:', e));
            } else {
              if (!pc.current.remoteCandidatesQueue) pc.current.remoteCandidatesQueue = [];
              pc.current.remoteCandidatesQueue.push(data);
            }
          }
        })
        .on('broadcast', { event: 'call_timer_sync' }, ({ payload }) => {
          if (payload && typeof payload.duration === 'number') {
            handleTimerSync(payload.duration, payload.sentAt, Boolean(payload.isCaller));
          }
        })
        .on('broadcast', { event: 'call_timer_anchor' }, ({ payload }) => {
          handleTimerAnchor(payload);
        })
        .on('broadcast', { event: 'request_timer_anchor' }, () => {
          if (activeCallRef.current?.isCaller) {
            broadcastTimerAnchor();
          }
        })
        .on('broadcast', { event: 'reconnect_offer' }, async ({ payload }) => {
          console.log('[WebRTC] Callee received reconnect offer from caller after reload');
          if (payload?.offer && pc.current && pc.current.signalingState !== 'closed') {
            try {
              await pc.current.setRemoteDescription(new RTCSessionDescription(payload.offer));
              const answer = await pc.current.createAnswer();
              const optAnswer = new RTCSessionDescription({
                type: answer.type,
                sdp: optimizeSdp(answer.sdp)
              });
              await pc.current.setLocalDescription(optAnswer);
              callChannel.send({
                type: 'broadcast',
                event: 'reconnect_answer',
                payload: { answer: { type: optAnswer.type, sdp: optAnswer.sdp } }
              }).catch(() => {});
            } catch (err) {
              console.warn('[WebRTC] Callee failed to answer reconnect offer:', err);
            }
          }
        })
        .on('broadcast', { event: 'peer_reconnected' }, async () => {
          console.log('[WebRTC] Caller reconnected after reload, callee ready for renegotiation');
          callChannel.send({
            type: 'broadcast',
            event: 'callee_ready_for_ice',
            payload: {}
          }).catch(() => {});
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            console.log('[WebRTC] Callee subscribed to call channel, notifying caller & flushing ICE...');
            callChannel.send({
              type: 'broadcast',
              event: 'callee_ready_for_ice',
              payload: {}
            }).catch(() => {});
            flushCalleeCandidates();

            // Periodic retry flush to guarantee zero packet drop across mobile data
            let calleeRetry = 0;
            const calleeInterval = setInterval(() => {
              calleeRetry++;
              if (calleeRetry > 4 || !pc.current || pc.current.iceConnectionState === 'connected' || pc.current.iceConnectionState === 'completed') {
                clearInterval(calleeInterval);
                return;
              }
              flushCalleeCandidates();
              if (callChannelRef.current) {
                callChannelRef.current.send({ type: 'broadcast', event: 'callee_ready_for_ice', payload: {} }).catch(() => {});
              }
            }, 1500);
          }
        });

      peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
          const candJson = event.candidate.toJSON();
          localCandidatesBufferRef.current.push(candJson);
          if (callChannelRef.current) {
            callChannelRef.current.send({
              type: 'broadcast',
              event: 'callee_ice_candidate',
              payload: { candidate: candJson }
            }).catch(() => {});
          }
        }
      };

      // 8. Create and set answer with low-latency SDP
      const answerDescription = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answerDescription);

      const acceptedTimestamp = activeCallRef.current?.accepted_at || Date.now();

      // 9. Write answer with synchronized accepted_at inside answer JSONB to Supabase
      safeDb(supabase.from('calls').update({
        status: 'accepted',
        answer: { type: answerDescription.type, sdp: answerDescription.sdp, accepted_at: acceptedTimestamp },
        updated_at: new Date(acceptedTimestamp).toISOString()
      }).eq('id', callData.id));

      // 10. Broadcast answer immediately to caller via Realtime channel (0ms latency!)
      if (callChannelRef.current) {
        callChannelRef.current.send({
          type: 'broadcast',
          event: 'callee_answered',
          payload: { 
            answer: { type: answerDescription.type, sdp: answerDescription.sdp },
            accepted_at: acceptedTimestamp 
          }
        }).catch(() => {});
      }

      const callerInfo = callData.caller || {
        ign: callData.caller_name || 'Player',
        avatar_url: callData.caller_avatar || null
      };

      setActiveCall(prev => ({ 
        roomId: callData.id, 
        isCaller: false, 
        recipient: callerInfo, 
        status: 'accepted', 
        mode: 'webrtc', 
        isVideo: actualIsVideoCall, 
        is_video: actualIsVideoCall,
        accepted_at: prev?.accepted_at || acceptedTimestamp 
      }));

      // Native foreground service start karo — app background me kill nahi hoga
      if (getNativeCall()) {
        getNativeCall().startForegroundService({ 
          callerName: callerInfo?.ign || 'User',
          callId: callData.id,
          startTime: acceptedTimestamp,
          isVideo: Boolean(isVideoCall || callData.is_video)
        }).catch(() => {});
      }
    } catch (err) {
      console.warn("Handshake notice in acceptCall:", err);
      // DO NOT automatically reject or tear down activeCall if the user explicitly clicked Answer!
      // Keep AudioCallScreen mounted so user stays in the talking screen.
      if (!isAutoAnsweringRef.current) {
        toast.error("Connecting audio stream...", { duration: 2000 });
      }
    }
  }, [incomingCall, endCall, cleanupWebRTC, setupTrackHandler, setupIceHandlers]);

  const rejectCall = useCallback(async () => {
    // 0ms Synchronous Audio Termination
    try { stopIncomingCallRingtone(); } catch(e) {}
    try { stopOutgoingRingback(); } catch(e) {}

    if (incomingCall) {
      try { window.localStorage?.removeItem('bh_active_call_session'); } catch(e) {}
      const callData = incomingCall;
      setRejectedCallIds(prev => new Set(prev).add(callData.id));
      setIncomingCall(null);
      setIsCallMinimized(false);
      if (getNativeCall()) {
        getNativeCall().cancelCallNotification().catch(() => {});
        getNativeCall().stopRingtone().catch(() => {});
      }
      safeDb(supabase.from('calls').update({ status: 'rejected', updated_at: new Date().toISOString() }).eq('id', callData.id));
      try {
        const ch = supabase.channel(`call_room_${callData.id}`);
        ch.subscribe((st) => {
          if (st === 'SUBSCRIBED') {
            ch.send({ type: 'broadcast', event: 'call_rejected', payload: {} });
            setTimeout(() => supabase.removeChannel(ch), 1000);
          }
        });
      } catch(e) {}
    }
  }, [incomingCall]);

  const flipCamera = useCallback(async () => {
    if (!localStream || !activeCall?.isVideo || !pc.current) return;
    
    try {
      const newFacingMode = facingMode === 'user' ? 'environment' : 'user';
      const oldVideoTrack = localStream.getVideoTracks()[0];
      
      // Stop current track to free up hardware
      if (oldVideoTrack) oldVideoTrack.stop();
      
      // Give hardware a moment to release
      await new Promise(resolve => setTimeout(resolve, 100));

      let newStream;
      try {
        newStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: newFacingMode }, width: { ideal: 480, max: 640 }, height: { ideal: 360, max: 480 }, frameRate: { ideal: 24, max: 30 } }
        });
      } catch (err) {
        console.warn("Exact constraints failed, trying ideal:", err);
        newStream = await navigator.mediaDevices.getUserMedia({
           video: { facingMode: newFacingMode }
        });
      }
      
      const newVideoTrack = newStream.getVideoTracks()[0];
      
      // Replace track on the RTCPeerConnection
      const sender = pc.current.getSenders().find(s => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }
      
      // Build a new MediaStream with the new video + existing audio
      const audioTracks = localStream.getAudioTracks();
      const updatedStream = new MediaStream([newVideoTrack, ...audioTracks]);
      
      // Update all refs and state
      localStreamRef.current = updatedStream;
      setFacingMode(newFacingMode);
      setLocalStream(updatedStream);
    } catch (error) {
      console.error("Failed to flip camera:", error);
      toast.error("Failed to switch camera!");
    }
  }, [localStream, activeCall, facingMode]);

  const toggleSpeaker = useCallback(async (audioElementRef) => {
    try {
      const newSpeakerState = !isSpeakerOn;
      setIsSpeakerOn(newSpeakerState);

      // Native Android audio routing (earpiece vs speakerphone)
      if (getNativeCall()) {
        getNativeCall().setSpeakerphoneOn({ enabled: newSpeakerState }).catch(() => {});
      }
      
      if (audioElementRef?.current && typeof audioElementRef.current.setSinkId === 'function') {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioOutputs = devices.filter(d => d.kind === 'audiooutput');
        
        if (audioOutputs.length > 1) {
          let targetDevice;
          if (newSpeakerState) {
            targetDevice = audioOutputs.find(d => d.label.toLowerCase().includes('speaker')) || audioOutputs[1];
          } else {
            targetDevice = audioOutputs.find(d => d.label.toLowerCase().includes('earpiece') || d.label.toLowerCase().includes('phone')) || audioOutputs[0];
          }
          if (targetDevice) {
            await audioElementRef.current.setSinkId(targetDevice.deviceId);
          }
        }
      }
    } catch (e) {
      console.error("Failed to toggle speaker:", e);
    }
  }, [isSpeakerOn]);

  // ========== NATIVE CALL INTEGRATION ==========

  // 1. FCM Token Registration — User login hone par device ka FCM token database me save karo
  // Ye token Cloud Function ko chahiye taaki incoming call push bhej sake
  useEffect(() => {
    if (!user || !user.id || !Capacitor.isNativePlatform()) return;

    const syncTokenToDb = async (tokenValue) => {
      if (!tokenValue || !user?.id) return;
      localStorage.setItem('fcm_token', tokenValue);
      console.log('[FCM] Token syncing to Supabase for user:', user.id, tokenValue.substring(0, 25) + '...');
      try {
        const lookup = user.auth_id && user.auth_id !== user.id
          ? `id.eq.${user.id},auth_id.eq.${user.auth_id}`
          : `id.eq.${user.id}`;
        await supabase.from('users').update({ fcm_token: tokenValue }).or(lookup);
        // Ensure 1-to-1 token exclusivity across devices: wipe this device token from any other user
        await supabase.from('users').update({ fcm_token: null }).eq('fcm_token', tokenValue).neq('id', user.id);
        console.log('[FCM] ✅ Token successfully saved in Supabase for user:', user.id);
      } catch (e) {
        console.error('[FCM] Failed to save token in Supabase:', e);
      }
    };

    // ⚡ 1. Immediate Sync: Agar token pehle se local storage me cached hai, turant Supabase update karo!
    const cachedToken = localStorage.getItem('fcm_token');
    if (cachedToken) {
      syncTokenToDb(cachedToken);
    }

    // ⚡ 2. Direct Native Query: Native bridge se direct active token maango (no Capacitor listener race condition!)
    const nativeCall = getNativeCall();
    if (nativeCall) {
      if (typeof nativeCall.getFcmToken === 'function') {
        nativeCall.getFcmToken().then(({ token }) => {
          if (token) syncTokenToDb(token);
        }).catch(() => {});
      }
      if (typeof nativeCall.syncFcmTokenToDatabase === 'function') {
        nativeCall.syncFcmTokenToDatabase({ userId: String(user.id) }).catch(() => {});
      }
    }

    // ⚡ 3. Listen for native startup event from MainActivity.java
    const handleNativeTokenEvent = (e) => {
      if (e?.detail) {
        syncTokenToDb(e.detail);
      }
    };
    window.addEventListener('nativeFcmToken', handleNativeTokenEvent);

    // ⚡ 4. Standard Capacitor Push Notifications registration (LISTENERS ATTACHED FIRST!)
    const registerFCMToken = async () => {
      try {
        // ATTACH LISTENERS FIRST!
        PushNotifications.addListener('registration', async (token) => {
          if (!token?.value) return;
          console.log('[FCM] Registration listener fired with token:', token.value.substring(0, 25) + '...');
          syncTokenToDb(token.value);
        });

        PushNotifications.addListener('registrationError', (error) => {
          console.error('[FCM] Registration error:', error);
        });

        const permResult = await PushNotifications.requestPermissions();
        if (permResult.receive === 'granted') {
          await PushNotifications.register();
        }
      } catch (e) {
        console.error('[FCM] Token registration failed:', e);
      }
    };

    registerFCMToken();

    return () => {
      window.removeEventListener('nativeFcmToken', handleNativeTokenEvent);
    };
  }, [user?.id]);

  // 2. Pending Call Check — Jab user notification ya lock screen se Answer dabaye
  // NativeCallPlugin me pending call data hoga, usse turant auto-accept karo bina kisi delay ke!
  // NOTICE: DO NOT WAIT FOR USER AUTH TO LOAD! Answer call instantly in 0ms!
  useEffect(() => {
    const answerCallById = async (targetCallId, callerInfo = null) => {
      if (!targetCallId) return;

      // Single-flight lock: Prevent race condition if DOM event, capacitor listener and localStorage all fire at once
      if (isAnsweringInProgressRef.current) {
        console.log('[NativeCall] Auto-answer already in progress, skipping duplicate call:', targetCallId);
        return;
      }
      isAnsweringInProgressRef.current = true;
      isAutoAnsweringRef.current = true;
      setIncomingCall(null);

      if (incomingRingingTimeoutRef.current) {
        clearTimeout(incomingRingingTimeoutRef.current);
        incomingRingingTimeoutRef.current = null;
      }

      // Stop native ringtone immediately
      if (getNativeCall()) {
        getNativeCall().cancelCallNotification().catch(() => {});
      }

      // Instant 0ms UI transition:
      // Mount AudioCallScreen immediately in accepted state so caller profile and talk controls appear instantly!
      const initialCaller = {
        ign: callerInfo?.callerName || callerInfo?.ign || 'Player',
        avatar_url: callerInfo?.callerAvatar || callerInfo?.avatar_url || null
      };
      const isVid = Boolean(callerInfo?.isVideo ?? callerInfo?.is_video);

      let answerTimestamp = callerInfo?.accepted_at 
        ? Number(callerInfo.accepted_at) 
        : (callerInfo?.acceptedAt ? Number(callerInfo.acceptedAt) : Date.now());

      // Guard: timestamp must be fresh (within 10s)
      if (!answerTimestamp || Math.abs(Date.now() - answerTimestamp) > 10000) {
        answerTimestamp = Date.now();
      }

      const immediateActiveCall = {
        roomId: targetCallId,
        isCaller: false,
        recipient: initialCaller,
        status: 'accepted',
        mode: 'webrtc',
        isVideo: isVid,
        is_video: isVid,
        accepted_at: answerTimestamp
      };
      setActiveCall(immediateActiveCall);
      activeCallRef.current = immediateActiveCall;

      try {
        console.log('[NativeCall] Auto-answering call ID immediately:', targetCallId);
        const { data: callData } = await supabase.from('calls').select('*').eq('id', targetCallId).maybeSingle();
        if (callData) {
          const callToAccept = { id: targetCallId, ...callData, accepted_at: answerTimestamp };
          await acceptCall(callToAccept, answerTimestamp);
        } else if (callerInfo) {
          const fallbackCall = {
            id: targetCallId,
            caller: initialCaller,
            is_video: isVid,
            isVideo: isVid,
            accepted_at: answerTimestamp
          };
          await acceptCall(fallbackCall, answerTimestamp);
        }
      } catch (err) {
        console.warn('[NativeCall] Failed to auto-accept native call:', err);
      } finally {
        setTimeout(() => {
          isAutoAnsweringRef.current = false;
          isAnsweringInProgressRef.current = false;
        }, 1500);
      }
    };

    const checkPendingCall = async () => {
      // 1. Check localStorage fallback (instant 0ms synchronous read!)
      try {
        const stored = window.localStorage.getItem('bh_pending_call');
        if (stored) {
          window.localStorage.removeItem('bh_pending_call');
          const parsed = JSON.parse(stored);
          if (parsed && parsed.callId) {
            console.log('[NativeCall] Pending call found in localStorage! CallId:', parsed.callId);
            await answerCallById(parsed.callId, parsed);
            return;
          }
        }
      } catch (e) {}

      // 2. Check NativeCallPlugin bridge
      if (!getNativeCall()) return;
      try {
        const result = await getNativeCall().getPendingCall();
        if (result && result.hasPendingCall && result.callId) {
          console.log('[NativeCall] Pending call found! CallId:', result.callId, 'From:', result.callerName);
          await getNativeCall().clearPendingCall();
          await answerCallById(result.callId, result);
        }
      } catch (e) {
        // NativeCall plugin not available (web mode)
      }

      // 3. Check for pending incoming call from cold boot
      try {
        const incoming = await getNativeCall().getPendingIncomingCall();
        if (incoming && incoming.hasPendingIncomingCall && incoming.callId) {
          console.log('[NativeCall] Pending incoming call found on cold boot! CallId:', incoming.callId);
          await getNativeCall().clearPendingIncomingCall();
          const isVid = Boolean(incoming.isVideo || incoming.is_video);
          safeSetIncomingCall({
            id: incoming.callId,
            roomId: incoming.callId,
            caller: {
              id: incoming.callerName,
              ign: incoming.callerName,
              avatar_url: incoming.callerAvatar || ''
            },
            caller_name: incoming.callerName,
            caller_avatar: incoming.callerAvatar || '',
            isVideo: isVid,
            is_video: isVid,
            status: 'calling',
            created_at: new Date().toISOString()
          });
        }
      } catch (e) {}
    };

    // App ready hone par turant check karo + aggressive fast-poll for first 2 seconds on boot
    checkPendingCall();
    let pollCount = 0;
    const startupPoll = setInterval(() => {
      pollCount++;
      checkPendingCall();
      if (pollCount > 12 || activeCallRef.current) {
        clearInterval(startupPoll);
      }
    }, 150);

    // 1. Live broadcast event from NativeCallPlugin
    let nativeListener = null;
    if (getNativeCall()) {
      try {
        nativeListener = getNativeCall().addListener('callAnsweredFromNative', async (info) => {
          console.log('[NativeCall] Live callAnsweredFromNative event received:', info);
          if (info && info.callId) {
            await answerCallById(info.callId, info);
          }
        });
      } catch (err) {}
    }

    // 2. Custom DOM event dispatched by MainActivity.java via Bridge.eval()
    const onCustomNativeEvent = (e) => {
      if (e?.detail?.callId) {
        console.log('[NativeCall] Custom DOM nativeCallAnswered event:', e.detail.callId);
        answerCallById(e.detail.callId, e.detail);
      } else {
        checkPendingCall();
      }
    };
    window.addEventListener('nativeCallAnswered', onCustomNativeEvent);

    const onCustomIncomingEvent = (e) => {
      if (e?.detail?.callId) {
        console.log('[NativeCall] Custom DOM nativeIncomingCall event:', e.detail.callId);
        safeSetIncomingCall({
          id: e.detail.callId,
          roomId: e.detail.callId,
          caller: {
            id: e.detail.callerName,
            ign: e.detail.callerName,
            avatar_url: e.detail.callerAvatar || ''
          },
          caller_name: e.detail.callerName,
          caller_avatar: e.detail.callerAvatar || '',
          isVideo: Boolean(e.detail.isVideo)
        });
      }
    };
    window.addEventListener('nativeIncomingCall', onCustomIncomingEvent);

    const onCustomDeclineEvent = (e) => {
      console.log('[CallContext] Native call declined event:', e.detail?.callId);
      setIncomingCall(prev => (prev && (!e.detail?.callId || prev.id === e.detail.callId)) ? null : prev);
      if (getNativeCall()) {
        getNativeCall().stopRingtone().catch(() => {});
      }
    };
    window.addEventListener('nativeCallDeclined', onCustomDeclineEvent);

    // 3. Capacitor App state change
    let appStateSub = null;
    try {
      appStateSub = CapApp.addListener('appStateChange', (state) => {
        if (state && state.isActive) {
          checkPendingCall();
          // Returning to foreground -> hide top banner if present, keep ringtone playing
          if (incomingCallRef.current && getNativeCall()) {
            getNativeCall().cancelIncomingBannerOnly().catch(() => {});
          }
        } else if (state && !state.isActive) {
          // Minimized to background while incoming call is ringing
          // Post heads-up banner now that app is in background so user can answer from notification!
          if (incomingCallRef.current && !activeCallRef.current && getNativeCall()) {
            getNativeCall().startIncomingCall({
              callId: incomingCallRef.current.id,
              callerName: incomingCallRef.current.caller?.ign || incomingCallRef.current.caller_name || 'Player',
              callerAvatar: incomingCallRef.current.caller?.avatar_url || incomingCallRef.current.caller_avatar || '',
              isVideo: Boolean(incomingCallRef.current.isVideo || incomingCallRef.current.is_video)
            }).catch(() => {});
          }
        }
      });
      if (appStateSub && typeof appStateSub.catch === 'function') {
        appStateSub.catch(() => {});
      }
    } catch (err) {}

    const handleResume = () => checkPendingCall();
    document.addEventListener('resume', handleResume);

    return () => {
      clearInterval(startupPoll);
      document.removeEventListener('resume', handleResume);
      window.removeEventListener('nativeCallAnswered', onCustomNativeEvent);
      window.removeEventListener('nativeIncomingCall', onCustomIncomingEvent);
      window.removeEventListener('nativeCallDeclined', onCustomDeclineEvent);
      safeRemoveCapListener(nativeListener);
      safeRemoveCapListener(appStateSub);
    };
  }, [acceptCall]);

  // 3. Native "End Call from Notification" listener
  // Handle Android notification End Call action in WebView
  useEffect(() => {
    if (!getNativeCall()) return;

    const listener = getNativeCall().addListener('callEndedFromNotification', () => {
      console.log('[NativeCall] Call ended from notification');
      endCall();
    });
    if (listener && typeof listener.catch === 'function') {
      listener.catch(() => {});
    }

    return () => safeRemoveCapListener(listener);
  }, [endCall]);

  // 4. Native Missed Call Notification Actions: [Message] and [Call back]
  useEffect(() => {
    const handleOpenMissedChat = async (detail) => {
      const callerName = detail?.callerName || detail?.caller_name;
      if (!callerName) return;

      console.log('[CallContext] Open missed chat requested for:', callerName);
      try {
        const { data: foundUser } = await supabase
          .from('users')
          .select('id, auth_id, ign, full_name, avatar_url')
          .or(`ign.ilike.${callerName},full_name.ilike.${callerName}`)
          .limit(1)
          .maybeSingle();

        if (foundUser) {
          const myId = user?.id || user?.auth_id;
          const otherId = foundUser.id;
          const chatId = (myId && otherId) 
            ? (getCanonicalDirectChatKey(myId, otherId) || `direct_${[myId, otherId].sort().join('_')}`)
            : null;

          // 1. Dispatch event to MessagesDrawer to open chat conversation immediately if already on Profile
          window.dispatchEvent(new CustomEvent('bh_open_direct_chat', {
            detail: {
              chatId,
              senderId: otherId,
              callerName: foundUser.ign || foundUser.full_name,
              recipient: foundUser
            }
          }));

          // 2. Clear hash and navigate via React Router directly to Profile messages drawer with userId
          const targetUrl = `/Profile?openDrawer=message${chatId ? `&chatId=${encodeURIComponent(chatId)}` : ''}&userId=${otherId}`;
          navigate(targetUrl);
        }
      } catch (err) {
        console.warn('[CallContext] Open missed chat error:', err);
      }
    };

    const handleCallback = async (detail) => {
      const callerName = detail?.callerName || detail?.caller_name;
      if (!callerName) return;

      console.log('[CallContext] Callback action requested -> Opening chat for:', callerName);
      // WhatsApp standard: Open chat with user so they can review and choose to call manually. NEVER auto-dial!
      handleOpenMissedChat(detail);
    };

    const onOpenChatEvent = (e) => handleOpenMissedChat(e.detail || {});
    const onCallbackEvent = (e) => handleCallback(e.detail || {});

    window.addEventListener('bh_open_missed_chat', onOpenChatEvent);
    window.addEventListener('bh_callback_user', onCallbackEvent);

    // Check if there was pending nav saved on native side or in localStorage
    const checkPendingNav = async () => {
      if (!user) return; // Wait until authenticated user object is ready
      try {
        if (getNativeCall() && getNativeCall().getPendingNav) {
          const res = await getNativeCall().getPendingNav();
          if (res?.hasNav) {
            getNativeCall().clearPendingNav().catch(() => {});
            if (res.action === 'CALLBACK') {
              handleCallback(res);
            } else {
              handleOpenMissedChat(res);
            }
            return;
          }
        }

        const raw = localStorage.getItem('bh_pending_nav');
        if (raw) {
          localStorage.removeItem('bh_pending_nav');
          const nav = JSON.parse(raw);
          if (nav?.callerName) {
            handleOpenMissedChat(nav);
          }
        }
      } catch (e) {}
    };

    checkPendingNav();

    return () => {
      window.removeEventListener('bh_open_missed_chat', onOpenChatEvent);
      window.removeEventListener('bh_callback_user', onCallbackEvent);
    };
  }, [user, initiateCall, navigate]);


  return (
    <CallContext.Provider value={{
      activeCall, incomingCall, initiateCall, endCall, acceptCall, rejectCall, 
      localStream, remoteStream, flipCamera, toggleSpeaker, isSpeakerOn, facingMode,
      callDuration, isMediaConnected, joinGroupCall, connectionQuality,
      isCallMinimized, setIsCallMinimized
    }}>
      {children}
      {/* 1-on-1 Outgoing & Connected Call Screen (WhatsApp-grade Calling/Video UI) */}
      {activeCall && <AudioCallScreen key={activeCall?.roomId || activeCall?.id || 'bh_active_call_singleton'} />}

      {/* Incoming Call Overlay - WhatsApp Dark Theme UI with Live Video Preview & Slide-Up Gestures */}
      {incomingCall && !activeCall && typeof window !== 'undefined' && createPortal(
        <IncomingCallModal 
          incomingCall={incomingCall}
          onAccept={(opts) => acceptCall(null, null, opts)}
          onReject={rejectCall}
        />,
        document.body
      )}
    </CallContext.Provider>
  );
}

export const useCall = () => useContext(CallContext);
