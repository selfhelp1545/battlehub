import React, { useRef, useEffect, useState, useCallback } from 'react';
import AgoraRTC from 'agora-rtc-sdk-ng';
import { Mic, MicOff, PhoneOff, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { motion } from 'framer-motion';

export default function PartyGroupVoice({ partyId, user, onLeave }) {
  const [joined, setJoined] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [participants, setParticipants] = useState([]);
  
  const clientRef = useRef(null);
  const localAudioTrackRef = useRef(null);
  const remoteTracksRef = useRef({});
  
  const appId = import.meta.env.VITE_AGORA_APP_ID || "e45002fef6cf4f3697eac0f6a1c06c28";

  const isOwnTrack = useCallback((rawUid) => {
    if (!rawUid) return false;
    const uidStr = String(rawUid);
    const myUid = String(clientRef.current?.uid || '');
    const myUserId = String(user?.id || '');
    const cleanId = myUserId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');

    if (myUid && uidStr === myUid) return true;
    if (myUserId && uidStr === myUserId) return true;
    if (cleanId && uidStr === cleanId) return true;
    if (myUserId && (uidStr.startsWith(myUserId + '_') || uidStr.startsWith(myUserId + '__') || uidStr.startsWith(myUserId + '___'))) return true;
    if (cleanId && (uidStr.startsWith(cleanId + '_') || uidStr.startsWith(cleanId + '__') || uidStr.startsWith(cleanId + '___'))) return true;

    return false;
  }, [user?.id]);

  useEffect(() => {
    if (!partyId || !user) return;
    if (!appId) {
      console.warn("Agora App ID is missing. Group voice is disabled.");
      return;
    }

    let isMounted = true;

    const initAgora = async () => {
      try {
        const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
        clientRef.current = client;

        client.on("user-published", async (remoteUser, mediaType) => {
          if (isOwnTrack(remoteUser.uid)) {
            return;
          }

          await client.subscribe(remoteUser, mediaType);
          if (mediaType === "audio") {
             remoteTracksRef.current[remoteUser.uid] = remoteUser.audioTrack;
             remoteUser.audioTrack?.setVolume?.(100);
             remoteUser.audioTrack?.play();
          }
          setParticipants(prev => {
             if(prev.find(p => p.uid === remoteUser.uid)) return prev;
             return [...prev, remoteUser];
          });
        });

        client.on("user-unpublished", (remoteUser, mediaType) => {
          if (mediaType === "audio") {
            try { remoteUser.audioTrack?.stop(); } catch(e) {}
            delete remoteTracksRef.current[remoteUser.uid];
          }
          setParticipants(prev => prev.filter(p => p.uid !== remoteUser.uid));
        });

        client.on("user-left", (remoteUser) => {
          const track = remoteTracksRef.current[remoteUser.uid];
          if (track) {
            try { track.stop(); } catch(e) {}
            delete remoteTracksRef.current[remoteUser.uid];
          }
          setParticipants(prev => prev.filter(p => p.uid !== remoteUser.uid));
        });

        // Unique UID per session
        const sessionToken = Math.random().toString(36).substring(2, 7);
        const cleanUserId = String(user.id).trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
        const sanitizedChannel = String(partyId).trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);

        await client.join(appId, sanitizedChannel, null, `${cleanUserId}___${sessionToken}`);
        
        // Create local audio track with echo cancellation and noise suppression
        const localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack({
          AEC: true,
          ANS: true,
          AGC: true,
          encoderConfig: "speech_standard"
        });
        localAudioTrackRef.current = localAudioTrack;
        await localAudioTrack.setMuted(true); // start muted
        
        await client.publish([localAudioTrack]);
        
        if (isMounted) {
          setJoined(true);
        }
      } catch (err) {
        console.error("Agora init error:", err);
      }
    };

    initAgora();

    return () => {
      isMounted = false;
      const cleanup = async () => {
        if (localAudioTrackRef.current) {
          try {
            localAudioTrackRef.current.stop();
            localAudioTrackRef.current.close();
          } catch(e) {}
          localAudioTrackRef.current = null;
        }
        Object.values(remoteTracksRef.current).forEach(t => {
          try { t?.stop?.(); } catch(e) {}
        });
        remoteTracksRef.current = {};
        if (clientRef.current) {
          try {
            await clientRef.current.leave();
          } catch(e) {}
          clientRef.current = null;
        }
      };
      cleanup();
    };
  }, [partyId, user, appId, isOwnTrack]);

  const toggleMute = async () => {
    if (localAudioTrackRef.current) {
      const nextMuted = !isMuted;
      await localAudioTrackRef.current.setMuted(nextMuted).catch(() => {});
      setIsMuted(nextMuted);
    }
  };

  const handleLeave = async () => {
    if (localAudioTrackRef.current) {
      try {
        localAudioTrackRef.current.stop();
        localAudioTrackRef.current.close();
      } catch(e) {}
      localAudioTrackRef.current = null;
    }
    Object.values(remoteTracksRef.current).forEach(t => {
      try { t?.stop?.(); } catch(e) {}
    });
    remoteTracksRef.current = {};
    if (clientRef.current) {
      try {
        await clientRef.current.leave();
      } catch(e) {}
      clientRef.current = null;
    }
    setJoined(false);
    if (onLeave) onLeave();
  };

  if (!appId) {
    return (
      <div className="w-full rounded-2xl p-6 text-center border border-red-500/30 bg-black/40 backdrop-blur-xl mt-4">
        <p className="text-red-400">Waiting for Agora App ID configuration...</p>
      </div>
    );
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      className="w-full rounded-2xl overflow-hidden border border-purple-500/30 bg-[#0a0a0f] relative mt-4 p-4"
    >
      {!joined && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3">
            <div className="w-6 h-6 rounded-full border-2 border-purple-500 border-t-transparent animate-spin" />
            <span className="text-xs font-bold text-purple-400 tracking-wider">JOINING VOICE CHANNEL...</span>
          </div>
        </div>
      )}
      
      <div className="flex flex-col h-full gap-4">
        <div className="flex items-center justify-between border-b border-white/5 pb-2">
           <h4 className="text-sm font-bold text-gray-300 flex items-center gap-2">
             <Users className="w-4 h-4 text-purple-400" />
             Party Voice Chat ({participants.length + 1})
           </h4>
        </div>

        <div className="flex-1 flex flex-wrap gap-4 items-center justify-center min-h-[100px]">
           {/* Self */}
           <div className="flex flex-col items-center gap-2">
              <div className={`w-14 h-14 rounded-full flex items-center justify-center ${isMuted ? 'bg-gray-800' : 'bg-purple-900 shadow-[0_0_15px_rgba(168,85,247,0.5)] border-2 border-purple-500'}`}>
                 <span className="text-lg font-bold text-white">{user?.ign?.charAt(0) || 'U'}</span>
              </div>
              <span className="text-xs text-gray-400">You</span>
           </div>

           {/* Remote Participants */}
           {participants.map(p => (
             <div key={p.uid} className="flex flex-col items-center gap-2">
                <div className="w-14 h-14 rounded-full flex items-center justify-center bg-gray-800 border-2 border-gray-600">
                   <span className="text-lg font-bold text-white">{p.uid.toString().charAt(0)}</span>
                </div>
                <span className="text-xs text-gray-400">User {p.uid.toString().substring(0, 4)}</span>
             </div>
           ))}
        </div>

        <div className="flex items-center justify-center gap-4 pt-2 border-t border-white/5">
           <Button 
             variant="ghost"
             onClick={toggleMute}
             className={`w-12 h-12 rounded-full flex items-center justify-center ${isMuted ? 'bg-red-500/20 text-red-500 hover:bg-red-500/30' : 'bg-gray-800 text-white hover:bg-gray-700'}`}
           >
             {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
           </Button>

           <Button 
             variant="destructive"
             onClick={handleLeave}
             className="w-12 h-12 rounded-full flex items-center justify-center shadow-[0_0_15px_rgba(239,68,68,0.4)] hover:bg-red-600"
           >
             <PhoneOff className="w-5 h-5" />
           </Button>
        </div>
      </div>
    </motion.div>
  );
}
