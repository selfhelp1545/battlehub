import { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/supabaseAdapter';
import { doc, updateDoc, onSnapshot } from '@/lib/supabaseAdapter';
import AgoraRTC from 'agora-rtc-sdk-ng';
import { toast } from 'sonner';
import { Capacitor } from '@capacitor/core';

// Local Audio Bus for multi-tab/same-machine echo suppression
let localAudioBus = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    localAudioBus = new BroadcastChannel('bh_party_local_audio_bus');
  }
} catch (e) {}

export function useAgoraVoice({ partyId, user, partyMembers = [] }) {
  const [joined, setJoined] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [remoteVideoOff, setRemoteVideoOff] = useState(false);
  const [activeSpeakers, setActiveSpeakers] = useState({});
  const [isVideoOn, setIsVideoOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [remoteVideoTracks, setRemoteVideoTracks] = useState({});
  const [localVideoTrack, setLocalVideoTrack] = useState(null);
  const [cameras, setCameras] = useState([]);
  const [currentCameraIndex, setCurrentCameraIndex] = useState(0);

  const clientRef = useRef(null);
  const localAudioTrackRef = useRef(null);
  const localVideoTrackRef = useRef(null);
  const remoteAudioTracksRef = useRef({});
  const localDeviceActiveSpeakersRef = useRef(new Set());
  const isMountedRef = useRef(true);
  const isConnectingRef = useRef(false);
  const currentConnectedPartyIdRef = useRef(null);
  const uniqueUidRef = useRef('');

  // Keep live ref of current user id to avoid stale closure issues
  const currentUserIdRef = useRef(String(user?.id || ''));
  useEffect(() => {
    if (user?.id) {
      currentUserIdRef.current = String(user.id);
    }
  }, [user?.id]);

  // Unique session token so UID conflicts never block reconnection
  const sessionTokenRef = useRef(Math.random().toString(36).substring(2, 7));

  const appId = import.meta.env.VITE_AGORA_APP_ID || "e45002fef6cf4f3697eac0f6a1c06c28";

  // Helper to extract clean base user id from a remote UID string (format: {userId}___{session})
  const getBaseUserId = useCallback((rawUid) => {
    if (!rawUid) return '';
    const str = String(rawUid);
    const sepTriple = str.lastIndexOf('___');
    if (sepTriple > 0) return str.substring(0, sepTriple);
    const sepDouble = str.lastIndexOf('__');
    if (sepDouble > 0) return str.substring(0, sepDouble);
    const sepSingle = str.lastIndexOf('_');
    if (sepSingle > 0) return str.substring(0, sepSingle);
    return str;
  }, []);

  // Strict check to determine if a remote UID belongs to the local user
  const isOwnTrack = useCallback((rawUid) => {
    if (!rawUid) return false;
    const uidStr = String(rawUid);
    const myUid = String(clientRef.current?.uid || '');
    const myUniqueUid = String(uniqueUidRef.current || '');
    const myUserId = String(currentUserIdRef.current || user?.id || '');
    const cleanId = myUserId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');

    // 1. Direct match with current Agora client UID or generated UID
    if (myUid && uidStr === myUid) return true;
    if (myUniqueUid && uidStr === myUniqueUid) return true;
    if (myUserId && uidStr === myUserId) return true;
    if (cleanId && uidStr === cleanId) return true;

    // 2. Prefix match with session delimiters
    if (myUserId && (uidStr.startsWith(myUserId + '_') || uidStr.startsWith(myUserId + '__') || uidStr.startsWith(myUserId + '___'))) return true;
    if (cleanId && (uidStr.startsWith(cleanId + '_') || uidStr.startsWith(cleanId + '__') || uidStr.startsWith(cleanId + '___'))) return true;

    // 3. Extracted base ID match
    const baseId = getBaseUserId(uidStr);
    if (baseId && (baseId === myUserId || baseId === cleanId)) return true;

    // 4. Normalized alphanumeric match
    const normUid = uidStr.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const normMyId = myUserId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (normMyId && (normUid === normMyId || normUid.startsWith(normMyId))) return true;

    return false;
  }, [getBaseUserId, user?.id]);

  // Multi-tab same-device audio bus listener
  useEffect(() => {
    if (!localAudioBus) return;
    const handleBusMsg = (event) => {
      const data = event.data;
      if (!data) return;
      if (data.type === 'LOCAL_MIC_ACTIVE' && data.partyId === partyId) {
        if (data.userId) localDeviceActiveSpeakersRef.current.add(String(data.userId));
        if (data.rawUid) localDeviceActiveSpeakersRef.current.add(String(data.rawUid));
        // Immediately silence any active audio track from this speaker on this device
        const activeTrack = remoteAudioTracksRef.current[data.userId] || remoteAudioTracksRef.current[data.rawUid];
        if (activeTrack) {
          try { activeTrack.stop(); } catch (e) {}
        }
      } else if (data.type === 'LOCAL_MIC_INACTIVE') {
        if (data.userId) localDeviceActiveSpeakersRef.current.delete(String(data.userId));
        if (data.rawUid) localDeviceActiveSpeakersRef.current.delete(String(data.rawUid));
      }
    };
    localAudioBus.addEventListener('message', handleBusMsg);
    return () => {
      localAudioBus.removeEventListener('message', handleBusMsg);
    };
  }, [partyId]);

  // Refresh available cameras
  const refreshCameras = useCallback(async () => {
    try {
      const devices = await AgoraRTC.getCameras();
      if (devices && devices.length > 0) {
        setCameras(devices);
      }
    } catch (e) {
      console.warn("[Agora] Failed to enumerate cameras:", e);
    }
  }, []);

  useEffect(() => {
    refreshCameras();
  }, [refreshCameras]);

  // Listen for remote mute/video commands from Party Leader
  useEffect(() => {
    if (!partyId || !user?.id) return;
    const unsub = onSnapshot(doc(db, 'parties', partyId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const myState = data.voice_states?.[user.id];
        if (myState) {
          if (myState.muted !== undefined) {
            if (myState.muted && !remoteMuted) {
              setRemoteMuted(true);
              setIsMuted(true);
              if (localAudioTrackRef.current) {
                localAudioTrackRef.current.setMuted(true).catch(() => {});
              }
              localAudioBus?.postMessage({
                type: 'LOCAL_MIC_INACTIVE',
                userId: String(user.id),
                rawUid: uniqueUidRef.current,
                partyId
              });
              toast.error("You have been muted by the Party Leader", { duration: 3000 });
            } else if (!myState.muted && remoteMuted) {
              setRemoteMuted(false);
              toast.success("Party Leader unmuted you", { duration: 3000 });
            }
          }
          if (myState.videoOff !== undefined) {
            if (myState.videoOff && !remoteVideoOff) {
              setRemoteVideoOff(true);
              if (localVideoTrackRef.current) {
                clientRef.current?.unpublish(localVideoTrackRef.current).catch(e => console.error(e));
                try {
                  localVideoTrackRef.current.stop();
                  localVideoTrackRef.current.close();
                } catch (e) {}
                localVideoTrackRef.current = null;
                setLocalVideoTrack(null);
                setIsVideoOn(false);
              }
              toast.error("Your camera was turned off by the Party Leader", { duration: 3000 });
            } else if (!myState.videoOff && remoteVideoOff) {
              setRemoteVideoOff(false);
              toast.success("Party Leader allowed camera access", { duration: 3000 });
            }
          }
        }
      }
    });
    return () => unsub();
  }, [partyId, user?.id, remoteMuted, remoteVideoOff]);

  // Main Agora Connection Function
  const connectToAgora = useCallback(async () => {
    if (isConnectingRef.current) return;
    if (!partyId || !user?.id || !appId) {
      setJoined(false);
      return;
    }

    // Keep connection if already joined to this party channel
    if (clientRef.current && currentConnectedPartyIdRef.current === partyId && clientRef.current.connectionState === 'CONNECTED') {
      setJoined(true);
      return;
    }

    isConnectingRef.current = true;

    try {
      // Leave old client cleanly if existed
      if (clientRef.current) {
        if (clientRef.current.connectionState === 'CONNECTING') {
          let waited = 0;
          while (clientRef.current && clientRef.current.connectionState === 'CONNECTING' && waited < 2000) {
            await new Promise(r => setTimeout(r, 100));
            waited += 100;
          }
        }
        try {
          await clientRef.current.leave();
        } catch (e) {}
        clientRef.current = null;
      }

      const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
      clientRef.current = client;

      // Autoplay Policy: unblock audio automatically on first interaction
      AgoraRTC.onAudioAutoplayFailed = () => {
        console.warn("[Agora] Audio autoplay blocked, waiting for user interaction...");
        const resume = () => {
          AgoraRTC.resumeAudio?.().catch(() => {});
          window.removeEventListener('click', resume);
          window.removeEventListener('touchstart', resume);
        };
        window.addEventListener('click', resume, { once: true, passive: true });
        window.addEventListener('touchstart', resume, { once: true, passive: true });
      };

      // Connection State Listener: automatically dismisses loading toasts
      client.on("connection-state-change", (curState) => {
        if (curState === 'CONNECTED') {
          if (isMountedRef.current) setJoined(true);
          toast.dismiss("voice-connect");
          toast.dismiss("video-toast");
        } else if (curState === 'DISCONNECTED') {
          if (isMountedRef.current) setJoined(false);
        }
      });

      // Volume indicator for speaking highlights
      client.enableAudioVolumeIndicator();
      client.on("volume-indicator", (volumes) => {
        if (!isMountedRef.current) return;
        const speakers = {};
        volumes.forEach((vol) => {
          if (vol.level > 5) {
            const rawStr = String(vol.uid);
            const isLocal = vol.uid === 0 || vol.uid === '0' || isOwnTrack(vol.uid);
            if (isLocal) {
              speakers['local'] = true;
              if (user?.id) speakers[String(user.id)] = true;
            } else {
              const baseId = getBaseUserId(rawStr);
              if (baseId) speakers[baseId] = true;
              speakers[rawStr] = true;
            }
          }
        });
        setActiveSpeakers(speakers);
      });

      // Remote user published audio or video
      client.on("user-published", async (remoteUser, mediaType) => {
        try {
          const rawUid = String(remoteUser?.uid || '');
          const baseId = getBaseUserId(rawUid);
          const myUserId = String(currentUserIdRef.current || user?.id || '');
          const cleanId = myUserId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');

          // STRICT FILTER: NEVER subscribe to own audio or video tracks!
          // Prevents self-echo (hearing own voice) and ghost self video feeds
          if (isOwnTrack(rawUid) || (myUserId && (baseId === myUserId || baseId === cleanId || rawUid.startsWith(myUserId) || rawUid.startsWith(cleanId)))) {
            console.log("[Agora] Ignored own publication (self):", rawUid, mediaType);
            return;
          }

          // MULTI-TAB SAME-MACHINE ECHO SUPPRESSION:
          if (mediaType === "audio") {
            const isSpeakingOnThisDevice = 
              localDeviceActiveSpeakersRef.current.has(String(baseId)) ||
              localDeviceActiveSpeakersRef.current.has(String(rawUid)) ||
              (myUserId && localDeviceActiveSpeakersRef.current.has(myUserId));

            if (isSpeakingOnThisDevice) {
              console.log("[Agora] Multi-tab local device echo suppressed:", rawUid);
              return;
            }
          }

          await client.subscribe(remoteUser, mediaType);

          // Double check after subscription to ensure we never play self audio
          if (isOwnTrack(rawUid) || (myUserId && (baseId === myUserId || baseId === cleanId))) {
            return;
          }

          if (mediaType === "audio") {
            try {
              remoteAudioTracksRef.current[rawUid] = remoteUser.audioTrack;
              remoteAudioTracksRef.current[baseId] = remoteUser.audioTrack;
              remoteUser.audioTrack?.setVolume?.(100);
              remoteUser.audioTrack?.play();
            } catch (playErr) {
              console.warn("[Agora] Remote audio play error:", playErr);
            }
          }

          if (mediaType === "video") {
            setRemoteVideoTracks(prev => ({
              ...prev,
              [baseId]: remoteUser.videoTrack,
              [rawUid]: remoteUser.videoTrack
            }));
          }
        } catch (subErr) {
          console.error("[Agora] Subscribe error:", subErr);
        }
      });

      client.on("user-unpublished", (remoteUser, mediaType) => {
        const rawUid = String(remoteUser?.uid || '');
        const baseId = getBaseUserId(rawUid);
        if (mediaType === "video") {
          setRemoteVideoTracks(prev => {
            const newState = { ...prev };
            delete newState[baseId];
            delete newState[rawUid];
            return newState;
          });
        }
        if (mediaType === "audio") {
          try {
            remoteUser.audioTrack?.stop();
          } catch (e) {}
          delete remoteAudioTracksRef.current[rawUid];
          delete remoteAudioTracksRef.current[baseId];
        }
      });

      client.on("user-left", (remoteUser) => {
        const rawUid = String(remoteUser?.uid || '');
        const baseId = getBaseUserId(rawUid);
        setRemoteVideoTracks(prev => {
          const newState = { ...prev };
          delete newState[baseId];
          delete newState[rawUid];
          return newState;
        });
        const audioTrack = remoteAudioTracksRef.current[rawUid] || remoteAudioTracksRef.current[baseId];
        if (audioTrack) {
          try { audioTrack.stop(); } catch (e) {}
          delete remoteAudioTracksRef.current[rawUid];
          delete remoteAudioTracksRef.current[baseId];
        }
      });

      // Channel name: sanitized partyId
      const sanitizedChannel = String(partyId).trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
      // UID: clean user ID with session delimiter
      const cleanUserId = String(user.id).trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const uniqueUid = `${cleanUserId}___${sessionTokenRef.current}`;
      uniqueUidRef.current = uniqueUid;

      // Join Agora channel
      await client.join(appId, sanitizedChannel, null, uniqueUid);

      if (!isMountedRef.current) {
        client.leave().catch(() => {});
        return;
      }

      currentConnectedPartyIdRef.current = partyId;

      // Native Android loudspeaker mode
      if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
        try {
          const { getNativeCall } = await import('@/lib/CallContext');
          const nativeCall = getNativeCall?.();
          if (nativeCall?.setAudioModeToCommunication) {
            await nativeCall.setAudioModeToCommunication({ speakerphoneOn: true }).catch(() => {});
          }
        } catch (e) {}
      }

      if (isMountedRef.current) {
        setJoined(true);
        setIsMuted(true);
      }
      toast.dismiss("voice-connect");
    } catch (err) {
      if (isMountedRef.current) {
        console.error("[Agora] Connection failed:", err);
        setJoined(false);
        toast.dismiss("voice-connect");
        // If UID conflict occurs, auto-recover with new session token
        if (err?.code === 'UID_CONFLICT' || String(err?.message).includes('UID_CONFLICT')) {
          console.warn("[Agora] UID conflict detected. Regenerating session token and reconnecting...");
          sessionTokenRef.current = Math.random().toString(36).substring(2, 7);
          setTimeout(() => {
            if (isMountedRef.current) connectToAgora();
          }, 400);
        }
      }
    } finally {
      isConnectingRef.current = false;
    }
  }, [partyId, user?.id, appId, getBaseUserId, isOwnTrack]);

  // Main Agora Connection Lifecycle
  useEffect(() => {
    isMountedRef.current = true;

    connectToAgora();

    return () => {
      isMountedRef.current = false;
      toast.dismiss("voice-connect");
      toast.dismiss("video-toast");
      localAudioBus?.postMessage({
        type: 'LOCAL_MIC_INACTIVE',
        userId: String(user?.id || ''),
        rawUid: uniqueUidRef.current,
        partyId
      });
      if (localAudioTrackRef.current) {
        try {
          localAudioTrackRef.current.stop();
          localAudioTrackRef.current.close();
        } catch (e) {}
        localAudioTrackRef.current = null;
      }
      if (localVideoTrackRef.current) {
        try {
          localVideoTrackRef.current.stop();
          localVideoTrackRef.current.close();
        } catch (e) {}
        localVideoTrackRef.current = null;
      }
      Object.values(remoteAudioTracksRef.current).forEach(track => {
        try { track?.stop?.(); } catch (e) {}
      });
      remoteAudioTracksRef.current = {};
      if (clientRef.current) {
        try {
          clientRef.current.leave().catch(() => {});
        } catch (e) {}
        clientRef.current = null;
      }
      currentConnectedPartyIdRef.current = null;
      setLocalVideoTrack(null);
      setIsVideoOn(false);
      setJoined(false);
      setIsMuted(true);
      setRemoteVideoTracks({});
    };
  }, [connectToAgora, partyId, user?.id]);

  // Dynamic On-Demand Microphone Toggle (Instant, Fail-Safe, Self-Healing)
  const toggleMic = useCallback(async () => {
    if (remoteMuted) {
      toast.error("You are muted by the Party Leader");
      return;
    }

    // Auto-reconnect if client is not connected
    if (!clientRef.current || clientRef.current.connectionState !== 'CONNECTED') {
      if (clientRef.current?.connectionState === 'CONNECTING') {
        let waited = 0;
        while (clientRef.current?.connectionState === 'CONNECTING' && waited < 1500) {
          await new Promise(r => setTimeout(r, 150));
          waited += 150;
        }
      }
      if (!clientRef.current || clientRef.current.connectionState !== 'CONNECTED') {
        await connectToAgora();
        if (!clientRef.current || clientRef.current.connectionState !== 'CONNECTED') {
          toast.error("Could not connect to voice channel. Please check connection.", { id: "voice-connect" });
          return;
        }
      }
    }

    // 1. Microphone is ON -> Turn it OFF (Mute)
    if (!isMuted && localAudioTrackRef.current) {
      try {
        await localAudioTrackRef.current.setMuted(true);
        setIsMuted(true);
        localAudioBus?.postMessage({
          type: 'LOCAL_MIC_INACTIVE',
          userId: String(user.id),
          rawUid: uniqueUidRef.current,
          partyId
        });
        toast.success("Mic is OFF", { id: "voice-connect" });
      } catch (err) {
        console.error("[Agora] Mute error:", err);
        setIsMuted(true);
      }
      return;
    }

    // 2. Microphone is OFF -> Turn it ON (Unmute)
    if (isMuted) {
      // 2a. Track already exists -> Instant unmute (0ms)
      if (localAudioTrackRef.current) {
        try {
          await localAudioTrackRef.current.setMuted(false);
          setIsMuted(false);
          localAudioBus?.postMessage({
            type: 'LOCAL_MIC_ACTIVE',
            userId: String(user.id),
            rawUid: uniqueUidRef.current,
            partyId
          });
          toast.success("Mic is ON", { id: "voice-connect" });
        } catch (err) {
          console.error("[Agora] Unmute error:", err);
        }
        return;
      }

      // 2b. Track not created yet -> Acquire and publish dynamically with aggressive AEC
      try {
        const track = await AgoraRTC.createMicrophoneAudioTrack({
          AEC: true,
          ANS: true,
          AGC: true,
          encoderConfig: "speech_standard"
        });
        localAudioTrackRef.current = track;

        // Publish track (never call track.play() locally to guarantee zero self-echo!)
        await clientRef.current.publish([track]);

        setIsMuted(false);
        localAudioBus?.postMessage({
          type: 'LOCAL_MIC_ACTIVE',
          userId: String(user.id),
          rawUid: uniqueUidRef.current,
          partyId
        });
        toast.success("Mic is ON", { id: "voice-connect" });
      } catch (err) {
        console.error("[Agora] Mic acquisition error:", err);
        toast.error("Microphone access failed. Please allow microphone permission.", { id: "voice-connect" });
      }
    }
  }, [isMuted, remoteMuted, connectToAgora, partyId, user?.id]);

  // Dynamic On-Demand Camera Video Toggle (Instant, Fail-Safe, Self-Healing)
  const toggleVideo = useCallback(async () => {
    if (!clientRef.current || clientRef.current.connectionState !== 'CONNECTED') {
      await connectToAgora();
      if (!clientRef.current || clientRef.current.connectionState !== 'CONNECTED') {
        return toast.error("Could not connect to video. Please try again.", { id: "video-toast" });
      }
    }
    if (!isVideoOn && remoteVideoOff) {
      return toast.error("Camera access is disabled by admin", { id: "video-toast" });
    }

    try {
      if (isVideoOn) {
        // Turn OFF video
        if (localVideoTrackRef.current) {
          try {
            await clientRef.current.unpublish([localVideoTrackRef.current]).catch(() => {});
            localVideoTrackRef.current.stop();
            localVideoTrackRef.current.close();
          } catch (e) {}
          localVideoTrackRef.current = null;
        }
        setLocalVideoTrack(null);
        setIsVideoOn(false);
        toast.success("Camera is OFF", { id: "video-toast" });
      } else {
        // Turn ON video
        if (isScreenSharing) {
          await toggleScreenShare();
        }

        const videoTrack = await AgoraRTC.createCameraVideoTrack({
          encoderConfig: "720p_1",
          optimizationMode: "motion"
        });
        localVideoTrackRef.current = videoTrack;
        setLocalVideoTrack(videoTrack);

        await clientRef.current.publish([videoTrack]);
        setIsVideoOn(true);
        refreshCameras();
        toast.success("Camera is ON", { id: "video-toast" });
      }
    } catch (err) {
      console.error("[Agora] Camera error:", err);
      toast.error("Failed to start camera: " + (err.message || 'Permission denied'), { id: "video-toast" });
    }
  }, [isVideoOn, isScreenSharing, remoteVideoOff, refreshCameras, connectToAgora]);

  // Flip Camera between Front / Back
  const flipCamera = useCallback(async () => {
    if (!localVideoTrackRef.current) return toast.error("Camera is not ON");
    if (cameras.length <= 1) {
      await refreshCameras();
      if (cameras.length <= 1) return toast.error("No other cameras found on this device");
    }

    const nextIndex = (currentCameraIndex + 1) % cameras.length;
    try {
      await localVideoTrackRef.current.setDevice(cameras[nextIndex].deviceId);
      setCurrentCameraIndex(nextIndex);
      toast.success("Camera switched");
    } catch (err) {
      console.error("[Agora] Camera switch error:", err);
      toast.error("Failed to switch camera");
    }
  }, [cameras, currentCameraIndex, refreshCameras]);

  // Screen Share Toggle (Desktop PC)
  const toggleScreenShare = useCallback(async () => {
    if (!clientRef.current || clientRef.current.connectionState !== 'CONNECTED') {
      return toast.error("Connecting to voice chat...");
    }

    if (Capacitor.isNativePlatform()) {
      return toast.error("Screen sharing is only supported on PC/Desktop browsers.", { duration: 4000 });
    }

    try {
      if (isScreenSharing) {
        if (localVideoTrackRef.current) {
          await clientRef.current.unpublish(localVideoTrackRef.current).catch(() => {});
          localVideoTrackRef.current.close();
          localVideoTrackRef.current = null;
        }
        setLocalVideoTrack(null);
        setIsScreenSharing(false);
        toast.success("Screen sharing stopped");
      } else {
        if (isVideoOn) {
          await toggleVideo();
        }
        const screenTrack = await AgoraRTC.createScreenVideoTrack({}, "disable");
        const resolvedTrack = Array.isArray(screenTrack) ? screenTrack[0] : screenTrack;
        localVideoTrackRef.current = resolvedTrack;
        setLocalVideoTrack(resolvedTrack);

        resolvedTrack.on("track-ended", async () => {
          if (localVideoTrackRef.current) {
            await clientRef.current?.unpublish(localVideoTrackRef.current).catch(() => {});
            localVideoTrackRef.current.close();
            localVideoTrackRef.current = null;
          }
          setLocalVideoTrack(null);
          setIsScreenSharing(false);
          toast.success("Screen sharing stopped");
        });

        await clientRef.current.publish(resolvedTrack);
        setIsScreenSharing(true);
        toast.success("Screen sharing started", { id: "screen-toast" });
      }
    } catch (err) {
      console.error("[Agora] Screen share error:", err);
      toast.error("Failed to start screen share", { id: "screen-toast" });
    }
  }, [isScreenSharing, isVideoOn, toggleVideo]);

  const muteUserRemotely = useCallback(async (targetUserId, muteState) => {
    if (!partyId) return;
    try {
      await updateDoc(doc(db, 'parties', partyId), {
        [`voice_states.${targetUserId}.muted`]: muteState
      });
      toast.success(muteState ? "User Muted" : "User Unmuted");
    } catch (err) {
      console.error("Failed to remote mute:", err);
      toast.error("Failed to update user's mic status");
    }
  }, [partyId]);

  const disableVideoRemotely = useCallback(async (targetUserId, videoState) => {
    if (!partyId) return;
    try {
      await updateDoc(doc(db, 'parties', partyId), {
        [`voice_states.${targetUserId}.videoOff`]: videoState
      });
      toast.success(videoState ? "User Camera Disabled" : "User Camera Access Enabled");
    } catch (err) {
      console.error("Failed to remote disable video:", err);
      toast.error("Failed to update user's camera status");
    }
  }, [partyId]);

  const setVoiceEffect = useCallback((effectPreset) => {
    if (localAudioTrackRef.current) {
      try {
        if (typeof localAudioTrackRef.current.setAudioEffectPreset === 'function') {
          if (effectPreset === 'OFF') {
            localAudioTrackRef.current.setAudioEffectPreset(0);
          } else {
            localAudioTrackRef.current.setAudioEffectPreset(effectPreset);
          }
          toast.success(`Voice effect changed`);
        } else {
          toast.error("Voice filters require the Agora Voice Extension on Web.", { duration: 4000 });
        }
      } catch (err) {
        console.error("Voice effect error:", err);
        toast.error("Failed to apply voice effect");
      }
    } else {
      toast.error("Turn ON microphone first to apply voice effect");
    }
  }, []);

  return {
    toggleMic,
    isMuted,
    activeSpeakers,
    muteUserRemotely,
    disableVideoRemotely,
    remoteVideoOff,
    joined,
    setVoiceEffect,
    toggleVideo,
    isVideoOn,
    toggleScreenShare,
    isScreenSharing,
    remoteVideoTracks,
    localVideoTrack,
    flipCamera,
    cameras
  };
}
