import { sendAppPushNotification } from '@/lib/pushNotificationService';
import { Notification } from '@/api/entities';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Party, User, Friendship, PartyInvite } from '@/api/entities';
import { useAuth } from '@/lib/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import {
  Users, Copy, Gamepad2, Check, Search, UserPlus, Plus, Settings,
  Crown, ChevronLeft, RefreshCw, Send, Zap, Share2, QrCode, MessageSquare, MessageCircle, X, LogOut, Lock, Mic2, MicOff, Volume2, Map, Camera, CameraOff, Megaphone, SmilePlus, MonitorUp, Maximize, Minimize, ChevronUp, ChevronDown
} from 'lucide-react';
import { toast } from 'sonner';
import { formatUserUid, getUserDisplayName } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import SharedChatInterface from '@/components/chat/SharedChatInterface';
import { Share } from '@capacitor/share';
import { db } from '@/lib/supabaseAdapter';
import { supabase } from '@/lib/supabaseClient';
import { collection, query, where, onSnapshot, doc, setDoc, getDocs, updateDoc, deleteDoc } from '@/lib/supabaseAdapter';
import { useCall } from '@/lib/CallContext';
import { useAgoraVoice } from '@/hooks/useAgoraVoice';
import StrategyMap from '@/components/party/StrategyMap';
import PartyIcon from '@/components/ui/PartyIcon';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import ShareDrawer from '@/components/shared/ShareDrawer';
import VideoPlayer from '@/components/party/VideoPlayer';
import PlayerProfile from '@/pages/PlayerProfile';
import { useHideBottomNav } from '@/utils/bottomNavManager';
import { useRegisterBackHandler } from '@/lib/backNavigation';

// ─── Avatar Colors & Helper (matching FriendsDrawer & MessagesDrawer) ───
const AVATAR_COLORS = [
  'bg-[#f57c00]', // Warm Orange
  'bg-[#e91e63]', // Magenta / Pink
  'bg-[#0288d1]', // Sky Blue
  'bg-[#7b1fa2]', // Purple
  'bg-[#00897b]', // Teal
  'bg-[#e65100]', // Burnt Orange
];

const getAvatarBg = (name = '') => {
  if (!name) return 'bg-[#f57c00]';
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

// ─── helpers ──────────────────────────────────────────────────────────────────
function generateCode() {
  const chars = '0123456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

// ─── member slot ──────────────────────────────────────────────────────────────
function MemberSlot({ member, isLeader, isYou, canKick, onKick, onClick }) {
  if (!member) return null;

  const displayName = member.ign || member.name || member.full_name || 'Player';
  return (
    <motion.div
      initial={{ scale: 0.7, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 500, damping: 28 }}
      className="flex flex-col items-center gap-1.5 relative group cursor-pointer"
      onClick={() => onClick && onClick(member)}
    >
      {canKick && !isLeader && !isYou && (
        <button 
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (window.confirm(`Are you sure you want to kick ${displayName}?`)) {
              onKick(member);
            }
          }}
          className="absolute -top-2 -right-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 border border-red-500/40 rounded-full px-1.5 py-0.5 text-[8px] font-black uppercase opacity-0 group-hover:opacity-100 transition-opacity z-10 shadow-sm"
        >
          KICK
        </button>
      )}
      <div className="relative flex justify-center">
        <Avatar className={`w-12 h-12 rounded-full border-2 ring-2 ring-offset-2 ring-offset-black transition-all ${
          isLeader ? 'border-[#F35F03] ring-[#F35F03]/30' : 'border-white/10 ring-white/5'
        }`}>
          <AvatarImage src={member.avatar_url} className="object-cover w-full h-full" />
          <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-sm border-0 select-none`}>
            {displayName?.[0]?.toUpperCase() || 'P'}
          </AvatarFallback>
        </Avatar>
        {isLeader && (
          <div className="absolute -top-3 left-1/2 -translate-x-1/2">
            <Crown className="w-4 h-4 text-[#F35F03] fill-[#F35F03] drop-shadow-[0_0_8px_rgba(243,95,3,0.8)]" />
          </div>
        )}
      </div>
      <div className="text-center w-full flex flex-col items-center justify-center">
        <p className="text-[11px] font-bold text-white leading-tight break-words text-center w-full px-0.5">
          {displayName}
        </p>
        {isLeader && <p className="text-[8px] text-[#F35F03] font-black uppercase tracking-wider mt-0.5">Leader</p>}
        {isYou && !isLeader && <p className="text-[8px] text-[#00e676] font-black uppercase tracking-wider mt-0.5">You</p>}
      </div>
    </motion.div>
  );
}

// ─── friend row ───────────────────────────────────────────────────────────────
function FriendRow({ friend: initialFriend, currentParty, onInvite, onProfileClick, isPartyFull = false }) {
  const [friend, setFriend] = useState(initialFriend);
  const [invited, setInvited] = useState(false);
  const [loading, setLoading] = useState(false);
  const [, setTick] = useState(0);
  const isInParty = currentParty?.members?.includes(friend.id);

  useEffect(() => {
    const timer = setInterval(() => setTick(t => t + 1), 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!initialFriend?.id) return;
    setFriend(initialFriend);
    const unsubscribe = onSnapshot(doc(db, 'users', initialFriend.id), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setFriend(prev => ({ ...prev, ...data }));
      }
    });
    return () => unsubscribe();
  }, [initialFriend?.id, initialFriend]);

  const handleInvite = async () => {
    if (isInParty || invited || isPartyFull) return;
    setLoading(true);
    await onInvite(friend);
    setInvited(true);
    setLoading(false);
  };

  const getStatus = () => {
    if (!friend) return { color: 'bg-zinc-600' };
    const status = friend.activity_status || 'Offline';
    if (status === 'In Match') return { color: 'bg-[#0ea5e9]' };
    if (status === 'Online') {
      const diff = new Date() - new Date(friend.last_active || 0);
      if (diff < 15 * 60 * 1000) return { color: 'bg-[#00e676]' };
    }
    return { color: 'bg-zinc-600' };
  };

  const currentStatus = getStatus();
  const displayName = getUserDisplayName(friend);
  const uid = formatUserUid(friend);

  return (
    <div
      onClick={onProfileClick}
      className="w-full px-4 py-3 flex items-center gap-3.5 hover:bg-white/[0.04] active:bg-white/[0.08] transition-colors cursor-pointer select-none group border-b border-white/[0.03]"
    >
      <div className="relative shrink-0">
        <Avatar className="w-12 h-12 rounded-full border-0 ring-0 shadow-none overflow-hidden">
          <AvatarImage src={friend.avatar_url} className="object-cover w-full h-full" />
          <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-lg border-0 select-none`}>
            {displayName?.[0]?.toUpperCase() || 'U'}
          </AvatarFallback>
        </Avatar>
        <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-black ${currentStatus.color}`} />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 mb-0.5">
          <p className="font-bold truncate text-[14.5px] leading-tight text-white group-hover:text-[#F35F03] transition-colors">
            {displayName}
          </p>
          {(friend.is_verified || friend.role === 'admin' || friend.role === 'organiser') && (
            <VerifiedBadge className="w-3.5 h-3.5 shrink-0" />
          )}
        </div>
        <p className="font-mono text-[11.5px] text-zinc-500">UID: {uid}</p>
      </div>

      <div className="shrink-0 pl-2" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={handleInvite}
          disabled={isInParty || invited || loading || isPartyFull}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all active:scale-95 flex items-center gap-1.5 min-w-[76px] justify-center cursor-pointer ${
            isInParty
              ? 'bg-zinc-900 border border-white/10 text-zinc-500 cursor-not-allowed'
              : invited
                ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-400'
                : isPartyFull
                  ? 'bg-zinc-900 border border-white/10 text-zinc-500 cursor-not-allowed'
                  : 'bg-[#F35F03] hover:bg-[#ff6e1a] text-white shadow-[0_0_12px_rgba(243,95,3,0.35)]'
          }`}
        >
          {loading ? (
            <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : isInParty ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>In Party</span>
            </>
          ) : invited ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Invited</span>
            </>
          ) : isPartyFull ? (
            <span>Full</span>
          ) : (
            <>
              <UserPlus className="w-3.5 h-3.5 text-white" />
              <span>Invite</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

// ─── code card ────────────────────────────────────────────────────────────────
function PartyCodeCard({ code, onCopy, copied, onShare, onFriends, isFull = false }) {
  // Sanitize code to guarantee a clean 6-character code
  const cleanCode = (code && code.length === 6 && !code.includes('-'))
    ? code
    : (code ? code.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase() : '------');

  return (
    <div className="space-y-3 pt-1 select-none">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-black text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
          <PartyIcon className="w-3.5 h-3.5 text-[#F35F03]" />
          <span>Party Join Code</span>
        </span>
      </div>

      {/* Seamless single-line code bar with small copy icon */}
      <div 
        onClick={() => onCopy(cleanCode)}
        className="flex items-center justify-between bg-zinc-900/90 hover:bg-zinc-850 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 cursor-pointer transition-all active:scale-[0.99] group"
      >
        <span className="font-mono text-xl sm:text-2xl font-black tracking-[0.25em] text-white group-hover:text-[#F35F03] transition-colors">
          {cleanCode}
        </span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onCopy(cleanCode); }}
          className={`p-2 rounded-lg transition-all active:scale-90 flex items-center justify-center cursor-pointer shrink-0 ml-3 ${
            copied 
              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40' 
              : 'bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white border border-white/10'
          }`}
          title="Copy Join Code"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>

      {/* Below: Share & Friends buttons or Full notice */}
      {isFull ? (
        <div className="py-3 px-4 rounded-xl bg-red-500/10 border border-red-500/20 text-center flex items-center justify-center gap-2">
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          <span className="text-xs font-bold text-red-400 uppercase tracking-wider">Party is full (10/10)</span>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
          <button
            type="button"
            onClick={onShare}
            className="py-3 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white text-xs font-bold transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:border-white/20"
          >
            <Share2 className="w-4 h-4 text-zinc-300" />
            <span>Share</span>
          </button>
          <button
            type="button"
            onClick={onFriends}
            className="py-3 px-4 rounded-xl bg-[#F35F03] hover:bg-[#ff6e1a] text-white text-xs font-black transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_15px_rgba(243,95,3,0.3)]"
          >
            <UserPlus className="w-4 h-4 text-white" />
            <span>Friends</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ─── MAIN DRAWER COMPONENT ────────────────────────────────────────────────────
export default function PartyInviteDrawer({ children, user: propUser }) {
  const { user: authUser } = useAuth();
  const user = propUser || authUser;
  const [open, setOpen] = useState(false);

  // Instant 0ms Cache: Prevents "Create Party" screen from flashing when opening party drawer
  const [currentParty, setCurrentParty] = useState(() => {
    try {
      const activeUId = propUser?.id || authUser?.id;
      if (activeUId) {
        const cached = localStorage.getItem(`bh_active_party_${activeUId}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && parsed.id && parsed.status !== 'disbanded') return parsed;
        }
      }
    } catch {}
    return null;
  });

  const currentPartyRef = useRef(null);
  useEffect(() => {
    currentPartyRef.current = currentParty;
    const activeUId = user?.id;
    if (currentParty?.id && activeUId) {
      localStorage.setItem('current_party_id', currentParty.id);
      localStorage.setItem(`bh_active_party_${activeUId}`, JSON.stringify(currentParty));
    } else if (activeUId && !currentParty) {
      localStorage.removeItem(`bh_active_party_${activeUId}`);
    }
  }, [currentParty, user?.id]);

  const [partyMembers, setPartyMembers] = useState(() => {
    try {
      const activeUId = propUser?.id || authUser?.id;
      if (activeUId) {
        const cached = localStorage.getItem(`bh_active_party_members_${activeUId}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    const activeUId = user?.id;
    if (partyMembers && partyMembers.length > 0 && activeUId) {
      localStorage.setItem(`bh_active_party_members_${activeUId}`, JSON.stringify(partyMembers));
    } else if (activeUId && (!currentParty || partyMembers.length === 0)) {
      localStorage.removeItem(`bh_active_party_members_${activeUId}`);
    }
  }, [partyMembers, user?.id, currentParty]);

  const [isPartyChecked, setIsPartyChecked] = useState(false);

  // Resolve member objects from IDs with robust fallbacks
  const resolvePartyMembers = useCallback(async (membersList, leaderId) => {
    if (!membersList || !Array.isArray(membersList) || membersList.length === 0) {
      return [];
    }
    const resolved = await Promise.all(
      membersList.map(async (uid) => {
        if (!uid) return null;
        if (typeof uid === 'object' && uid !== null && uid.id) return uid;
        if (user && uid === user.id) return user;
        const fetched = await User.get(uid).catch(() => null);
        if (fetched) return fetched;
        return {
          id: uid,
          ign: uid === leaderId ? 'Party Leader' : 'Player',
          name: uid === leaderId ? 'Party Leader' : 'Player',
          avatar_url: null
        };
      })
    );
    return resolved.filter(Boolean);
  }, [user]);

  // Keep partyMembers in sync with currentParty.members automatically
  useEffect(() => {
    let isCancelled = false;
    if (!currentParty?.members || currentParty.members.length === 0) {
      setPartyMembers([]);
      return;
    }

    resolvePartyMembers(currentParty.members, currentParty.leader_id).then((resolved) => {
      if (!isCancelled && resolved && resolved.length > 0) {
        setPartyMembers(resolved);
      }
    });

    return () => { isCancelled = true; };
  }, [JSON.stringify(currentParty?.members), currentParty?.leader_id, resolvePartyMembers]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showFriendsPanel, setShowFriendsPanel] = useState(false);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [editPartyName, setEditPartyName] = useState('');
  const [editPartyPrivacy, setEditPartyPrivacy] = useState('public');
  const [editPartyVoice, setEditPartyVoice] = useState(true);
  const [editPartyEmojiSound, setEditPartyEmojiSound] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [activeTab, setActiveTab] = useState('code');
  const [emptyTab, setEmptyTab] = useState('create'); // 'create' | 'join' // lobby | chat | voice | strategy
  const [voiceEffectIndex, setVoiceEffectIndex] = useState(0);
  const [expandedVideoId, setExpandedVideoId] = useState(null);
  const [showVoicePanel, setShowVoicePanel] = useState(false);
  const [showShareDrawer, setShowShareDrawer] = useState(false);
  const [viewProfileId, setViewProfileId] = useState(null);
  const voiceEffects = [
    { id: 'OFF', label: 'Normal Voice' },
    { id: 'ROOM_ACOUSTICS_KTV', label: 'KTV Echo' },
    { id: 'VOICE_CHANGER_EFFECT_HULK', label: 'Monster Voice' },
    { id: 'VOICE_CHANGER_EFFECT_UNCLE', label: 'Deep Voice' }
  ];

  const handleVoiceChanger = () => {
    if (!voiceController || !voiceController.setVoiceEffect) {
      toast.error("Voice controller not ready");
      return;
    }
    const nextIndex = (voiceEffectIndex + 1) % voiceEffects.length;
    setVoiceEffectIndex(nextIndex);
    voiceController.setVoiceEffect(voiceEffects[nextIndex].id);
    toast.success(`Voice Effect: ${voiceEffects[nextIndex].label}`);
  };

  // local state for tabs
  // friends logic
  const [friends, setFriends] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  
  const [unreadMap, setUnreadMap] = useState({});

  const loadParty = useCallback(async () => {
    if (!user?.id) return;
    try {
      // 1. Direct fast-path: Check saved current_party_id directly in Supabase (15ms!)
      const savedPartyId = localStorage.getItem('current_party_id');
      if (savedPartyId) {
        const { data: directParty } = await supabase
          .from('parties')
          .select('*')
          .eq('id', savedPartyId)
          .maybeSingle();

        if (directParty && directParty.status !== 'disbanded') {
          const members = Array.isArray(directParty.members) ? directParty.members : [];
          if (directParty.leader_id === user.id || members.includes(user.id)) {
            let validCode = directParty.join_code;
            if (!validCode || validCode.length !== 6 || validCode.includes('-')) {
              validCode = (validCode && validCode.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase()) || generateCode();
            }
            const myParty = { ...directParty, join_code: validCode };
            setCurrentParty(myParty);
            const resolved = await resolvePartyMembers(myParty.members, myParty.leader_id);
            setPartyMembers(resolved);
            return;
          }
        }
      }

      // 2. Query Supabase for any active party containing this user
      const { data: allParties } = await supabase.from('parties').select('*').neq('status', 'disbanded');
      
      const candidates = (allParties || []).filter(p => 
        p.leader_id === user.id || (Array.isArray(p.members) && p.members.includes(user.id))
      );

      if (candidates.length > 0) {
        // Sort to get the most relevant active party
        candidates.sort((a, b) => {
          const savedId = localStorage.getItem('current_party_id');
          if (savedId && a.id === savedId) return -1;
          if (savedId && b.id === savedId) return 1;

          // Prefer parties with > 1 members
          const aCount = (Array.isArray(a.members) ? a.members.length : 1);
          const bCount = (Array.isArray(b.members) ? b.members.length : 1);
          if (aCount !== bCount && (aCount > 1 || bCount > 1)) {
            return bCount - aCount;
          }

          const timeA = new Date(a.updated_date || a.created_date || 0).getTime();
          const timeB = new Date(b.updated_date || b.created_date || 0).getTime();
          return timeB - timeA;
        });

        const myParty = candidates[0];
        localStorage.setItem('current_party_id', myParty.id);

        // Auto-clean old abandoned solo parties
        candidates.slice(1).forEach(stale => {
          if (stale.leader_id === user.id && (!stale.members || stale.members.length <= 1)) {
            supabase.from('parties').update({ status: 'disbanded' }).eq('id', stale.id).catch(() => {});
          }
        });

        let validCode = myParty.join_code;
        if (!validCode || validCode.length !== 6 || validCode.includes('-')) {
          validCode = (validCode && validCode.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase()) || generateCode();
          if (validCode.length !== 6) validCode = generateCode();
          myParty.join_code = validCode;
          Party.update(myParty.id, { join_code: validCode }).catch(() => {});
        }
        setCurrentParty(myParty);
        const resolved = await resolvePartyMembers(myParty.members, myParty.leader_id);
        setPartyMembers(resolved);
        return;
      }

      // 3. Fallback check Firestore
      const q = query(
        collection(db, 'parties'),
        where('members', 'array-contains', user.id)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const partyDoc = snap.docs[0];
        const partyData = partyDoc.data();
        let validCode = partyData.join_code;
        if (!validCode || validCode.length !== 6 || validCode.includes('-')) {
          validCode = (validCode && validCode.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase()) || generateCode();
          if (validCode.length !== 6) validCode = generateCode();
        }
        const found = { id: partyDoc.id, ...partyData, join_code: validCode };
        localStorage.setItem('current_party_id', found.id);
        setCurrentParty(found);
        const resolved = await resolvePartyMembers(found.members, found.leader_id);
        setPartyMembers(resolved);
      } else {
        localStorage.removeItem('current_party_id');
        if (user?.id) {
          localStorage.removeItem(`bh_active_party_${user.id}`);
          localStorage.removeItem(`bh_active_party_members_${user.id}`);
        }
        setCurrentParty(null);
        setPartyMembers([]);
      }
    } catch (e) {
      console.error("Error in loadParty:", e);
    } finally {
      setIsPartyChecked(true);
      setLoading(false);
    }
  }, [user?.id, resolvePartyMembers]);

  const [swipeOffset, setSwipeOffset] = useState(0);

  const voiceController = useAgoraVoice({ 
    partyId: currentParty?.id, 
    user,
    partyMembers
  });

  const cleanUserId = String(user?.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const hasActiveVideo = Boolean(
    (voiceController?.localVideoTrack && voiceController?.isVideoOn) || 
    (voiceController?.remoteVideoTracks && Object.entries(voiceController.remoteVideoTracks).some(([uid, track]) => {
      const isSelf = String(uid) === String(user?.id) || 
                     String(uid) === cleanUserId || 
                     String(uid).startsWith(cleanUserId + '_') || 
                     String(uid).startsWith(cleanUserId + '___') || 
                     String(uid).startsWith(String(user?.id) + '_') || 
                     String(uid).startsWith(String(user?.id) + '___') || 
                     uid === 'local';
      if (isSelf) return false;
      const member = partyMembers.find(m => String(m.id) === String(uid) || String(uid).startsWith(String(m.id) + '___') || String(uid).startsWith(String(m.id) + '_'));
      if (member && String(member.id) === String(user?.id)) return false;
      return Boolean(track);
    }))
  );

  useRegisterBackHandler(Boolean(open), () => setOpen(false));
  useRegisterBackHandler(Boolean(open && activeTab === 'strategy'), () => setActiveTab('code'));
  useRegisterBackHandler(Boolean(open && activeTab === 'voice' && expandedVideoId), () => setExpandedVideoId(null));
  useRegisterBackHandler(Boolean(open && activeTab === 'voice' && hasActiveVideo && showVoicePanel), () => setShowVoicePanel(false));
  useRegisterBackHandler(Boolean(open && showFriendsPanel), () => setShowFriendsPanel(false));
  useRegisterBackHandler(Boolean(open && showSettingsPanel), () => setShowSettingsPanel(false));
  useRegisterBackHandler(Boolean(open && viewProfileId), () => setViewProfileId(null));


  const [copied, setCopied] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyPrivacy, setNewPartyPrivacy] = useState('public');
  const [newPartyVoice, setNewPartyVoice] = useState(true);
  const prevMemberIdsRef = useRef([]);
  const userActionRef = useRef(false);
  const [kickInProgress, setKickInProgress] = useState(null);
  
  const navigate = useNavigate();
  const location = useLocation();

  useHideBottomNav(open, "party-invite-drawer");
  useEffect(() => {
    window.IS_PARTY_DRAWER_OPEN = open;
    window.dispatchEvent(new CustomEvent('party-drawer-status', { detail: { open } }));
    return () => { 
      window.IS_PARTY_DRAWER_OPEN = false; 
      window.dispatchEvent(new CustomEvent('party-drawer-status', { detail: { open: false } }));
    };
  }, [open]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('openDrawer') === 'party') {
      setOpen(true);
      
      const incomingCode = params.get('joinCode');
      if (incomingCode) {
        setActiveTab('lobby');
        setTimeout(() => {
          handleJoinParty(null, incomingCode);
        }, 500); // small delay to ensure states are ready
      } else {
        setActiveTab('chat');
      }

      // Clear URL params
      navigate(location.pathname, { replace: true });
    } else if (params.get('openDrawer') && params.get('openDrawer') !== 'party') {
      // If URL wants to open a different drawer (e.g. message), close this one
      setOpen(false);
    }
  }, [location.search, navigate]);

  useEffect(() => {
    const handleOpen = () => {
      setActiveTab('code');
      setOpen(true);
    };
    window.addEventListener('open-party-drawer', handleOpen);
    
    const handleUnreadUpdate = (e) => {
      if (e.detail?.unreadMap) {
        setUnreadMap(e.detail.unreadMap);
      }
    };
    window.addEventListener('profileUnreadUpdated', handleUnreadUpdate);
    
    return () => {
      window.removeEventListener('open-party-drawer', handleOpen);
      window.removeEventListener('profileUnreadUpdated', handleUnreadUpdate);
    };
  }, []);

  useEffect(() => {
    if (currentParty?.settings?.voice_enabled === false && activeTab === 'voice') {
      setActiveTab('code');
    }
  }, [currentParty?.settings?.voice_enabled, activeTab]);

  useEffect(() => {
    if (!user || !user.id) return;

    setLoading(true);
    const q = query(
      collection(db, 'parties'),
      where('members', 'array-contains', user.id)
    );

    const unsubscribe = onSnapshot(q, async (snap) => {
      try {
        if (!snap.empty) {
        // Assume user is in at most one party
        const partyDoc = snap.docs[0];
        const partyData = partyDoc.data();
        let validCode = partyData.join_code;
        if (!validCode || validCode.length !== 6 || validCode.includes('-')) {
          validCode = (validCode && validCode.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase()) || generateCode();
          if (validCode.length !== 6) validCode = generateCode();
          setDoc(doc(db, 'parties', partyDoc.id), { join_code: validCode }, { merge: true }).catch(() => {});
          Party.update(partyDoc.id, { join_code: validCode }).catch(() => {});
        }
        const myParty = { id: partyDoc.id, ...partyData, join_code: validCode };
        setCurrentParty(myParty);
        
        const membersData = await Promise.all(
          (myParty.members || []).map(async (uid) => await User.get(uid).catch(() => null))
        );
        const validMembers = membersData.filter(Boolean);
        setPartyMembers(validMembers);
        
        // Check for new members to play sound
        const newIds = validMembers.map(m => m.id);
        const oldIds = prevMemberIdsRef.current;
        if (oldIds.length > 0) {
          if (oldIds.length < newIds.length) {
            const addedMembers = validMembers.filter(m => !oldIds.includes(m.id));
            if (addedMembers.length > 0) {
              const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
              audio.volume = 0.5;
              audio.play().catch(() => {});
              addedMembers.forEach(m => {
                const name = m.ign || m.full_name || 'A user';
                toast.custom((t) => (
                  <div className="bg-emerald-950/90 backdrop-blur-xl border border-emerald-500/30 rounded-full px-4 py-2 flex items-center gap-3 shadow-2xl animate-in zoom-in-95 fade-in duration-300">
                    <div className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    <span className="text-emerald-100 text-xs font-bold tracking-wide">{name} joined</span>
                  </div>
                ), { duration: 2500, id: `join-${m.id}` });
              });
            }
          } else if (oldIds.length > newIds.length) {
            const removed = oldIds.filter(id => !newIds.includes(id));
            if (removed.length > 0) {
              const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3'); 
              audio.volume = 0.5;
              audio.play().catch(() => {});
              removed.forEach(async (id) => {
                const u = await User.get(id).catch(() => null);
                const name = u?.ign || u?.full_name || 'A user';
                toast.custom((t) => (
                  <div className="bg-red-950/90 backdrop-blur-xl border border-red-500/30 rounded-full px-4 py-2 flex items-center gap-3 shadow-2xl animate-in zoom-in-95 fade-in duration-300">
                    <div className="w-2 h-2 rounded-full bg-red-400" />
                    <span className="text-red-100 text-xs font-bold tracking-wide">{name} left</span>
                  </div>
                ), { duration: 2500, id: `leave-${id}` });
              });
            }
          }
        }
        prevMemberIdsRef.current = newIds;
      } else {
        // Not in any party in Firestore
        // Only clear if we don't already have an active verified party from Supabase or cache
        if (!currentPartyRef.current && !localStorage.getItem('current_party_id')) {
          const wasInParty = prevMemberIdsRef.current.length > 0;
          setCurrentParty(null);
          setPartyMembers([]);
          prevMemberIdsRef.current = [];
          
          if (wasInParty && !userActionRef.current) {
            setOpen(false);
          }
          userActionRef.current = false;
        }
      }
    } catch (err) {
      console.warn("onSnapshot party processing error:", err);
    } finally {
      setLoading(false);
    }
  }, (error) => {
    console.warn("Firestore party onSnapshot error:", error);
    setLoading(false);
  });

    return () => unsubscribe();
  }, [user?.id]);

  // Supabase Realtime Party Subscription for 0ms cross-device sync
  useEffect(() => {
    if (!user || !user.id) return;

    const channel = supabase.channel(`party_realtime_sync_${user.id}_${Date.now()}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'parties'
      }, async (payload) => {
        const newParty = payload.new;
        if (!newParty) return;

        const members = Array.isArray(newParty.members) ? newParty.members : [];
        const isMyParty = newParty.id === currentPartyRef.current?.id || 
                          newParty.leader_id === user.id || 
                          members.includes(user.id);

        if (newParty.status === 'disbanded' && isMyParty) {
          setCurrentParty(null);
          setPartyMembers([]);
          return;
        }

        if (isMyParty) {
          let validCode = newParty.join_code;
          if (!validCode || validCode.length !== 6 || validCode.includes('-')) {
            validCode = (validCode && validCode.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase()) || generateCode();
          }
          const formattedParty = { ...newParty, join_code: validCode };
          setCurrentParty(formattedParty);
          const resolved = await resolvePartyMembers(members, newParty.leader_id);
          setPartyMembers(resolved);
        }
      })
      .on('broadcast', { event: 'party_update' }, async ({ payload }) => {
        if (payload?.partyId && (payload.partyId === currentPartyRef.current?.id || !currentPartyRef.current)) {
          loadParty();
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, resolvePartyMembers]);

  const SOUND_URLS = {
    airhorn: 'https://www.myinstants.com/media/sounds/mlg-airhorn.mp3',
    laugh: 'https://www.myinstants.com/media/sounds/laugh-track.mp3',
    op: 'https://www.myinstants.com/media/sounds/anime-wow-sound-effect.mp3',
    oof: 'https://www.myinstants.com/media/sounds/roblox-death-sound_1.mp3',
    vine_boom: 'https://www.myinstants.com/media/sounds/vine-boom.mp3',
    fart: 'https://www.myinstants.com/media/sounds/fart-with-reverb.mp3',
    bruh: 'https://www.myinstants.com/media/sounds/movie_1.mp3',
    nani: 'https://www.myinstants.com/media/sounds/dun-dun-dun.mp3'
  };

  const playSoundEffect = useCallback((soundId) => {
    if (currentPartyRef.current?.settings?.emoji_sound_enabled === false) return;
    const url = SOUND_URLS[soundId];
    if (!url) return;
    try {
      const audio = new Audio(url);
      audio.volume = 0.75;
      const promise = audio.play();
      if (promise !== undefined) {
        promise.catch(err => {
          console.warn("[Soundboard] Play failed:", err);
        });
      }
    } catch (err) {
      console.warn("[Soundboard] Audio init error:", err);
    }
  }, []);

  const partyRoomChannelRef = useRef(null);
  const lastSoundTimestampRef = useRef(0);

  // Dedicated Party Room Realtime Channel (for soundboard & instant member sync)
  useEffect(() => {
    if (!currentParty?.id) return;

    const channel = supabase.channel(`party_room_broadcaster_${currentParty.id}`, {
      config: { broadcast: { self: false } }
    });

    channel
      .on('broadcast', { event: 'sound_effect' }, ({ payload }) => {
        if (!payload?.soundId) return;
        if (payload.senderId && payload.senderId === user?.id) return;

        if (payload.triggeredBy) {
          toast(`${payload.triggeredBy} played a sound! 🔊`, {
            duration: 2000,
            position: 'top-center'
          });
        }
        playSoundEffect(payload.soundId);
      })
      .on('broadcast', { event: 'party_members_changed' }, () => {
        loadParty();
      })
      .subscribe();

    partyRoomChannelRef.current = channel;

    // Fallback Firestore listener for party sounds
    const unsub = onSnapshot(doc(db, 'party_sounds', currentParty.id), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && data.timestamp > Date.now() - 5000 && data.timestamp > lastSoundTimestampRef.current) {
          lastSoundTimestampRef.current = data.timestamp;
          if (data.senderId && data.senderId === user?.id) return;
          if (data.triggeredBy && data.triggeredBy !== (user?.ign || user?.username)) {
            toast(`${data.triggeredBy} played a sound! 🔊`, { duration: 2000, position: 'top-center' });
          }
          playSoundEffect(data.soundId);
        }
      }
    });

    return () => {
      supabase.removeChannel(channel);
      partyRoomChannelRef.current = null;
      unsub();
    };
  }, [currentParty?.id, user?.id, playSoundEffect, loadParty]);

  const triggerSound = async (soundId) => {
    if (!currentParty?.id) return;
    if (currentParty.settings?.emoji_sound_enabled === false) {
      toast.error("Emoji sounds are disabled by host");
      return;
    }

    // 1. Play sound locally immediately so sender hears it right away!
    playSoundEffect(soundId);

    // 2. Broadcast via Supabase Realtime to EVERY other member in the party room
    if (partyRoomChannelRef.current) {
      partyRoomChannelRef.current.send({
        type: 'broadcast',
        event: 'sound_effect',
        payload: {
          soundId,
          timestamp: Date.now(),
          senderId: user?.id,
          triggeredBy: user?.ign || user?.username || 'Teammate'
        }
      }).catch(err => console.warn('[Soundboard] Broadcast failed:', err));
    }

    // 3. Fallback write to Firestore party_sounds
    try {
      setDoc(doc(db, 'party_sounds', currentParty.id), {
        soundId,
        timestamp: Date.now(),
        senderId: user?.id,
        triggeredBy: user?.ign || user?.username || 'Teammate'
      }).catch(() => {});
    } catch (err) {
      console.warn("Failed to trigger fallback sound", err);
    }
  };

  useEffect(() => {
    if (open) {
      loadFriends();
      loadParty();
      setActiveTab('code'); // reset to code tab on open
    }
  }, [open]);

  useEffect(() => {
    if (activeTab === 'chat' && currentParty?.id) {
      localStorage.setItem(`chat_read_${currentParty.id}`, Date.now().toString());
      window.dispatchEvent(new CustomEvent('chatRead', { detail: { chatId: currentParty.id } }));
    }
  }, [activeTab, currentParty?.id]);

  const loadFriends = async () => {
    setFriendsLoading(true);
    try {
      const [sent, received] = await Promise.all([
        Friendship.filter({ user_id: user.id }),
        Friendship.filter({ friend_id: user.id })
      ]);
      const allRelations = [...sent, ...received].filter(rel => rel.status === 'accepted');
      const uniqueConvos = [];
      const seen = new Set();
      for (const rel of allRelations) {
        const otherId = rel.user_id === user.id ? rel.friend_id : rel.user_id;
        if (!seen.has(otherId)) {
          seen.add(otherId);
          uniqueConvos.push(otherId);
        }
      }
      if (uniqueConvos.length > 0) {
        const friendData = await Promise.all(uniqueConvos.map(id => User.get(id).catch(() => null)));
        setFriends(friendData.filter(Boolean));
      } else {
        setFriends([]);
      }
    } catch (e) { console.error(e); }
    setFriendsLoading(false);
  };

  const handleCreateParty = async (e) => {
    if (e) e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const code = generateCode();
      const partyId = (typeof crypto !== 'undefined' && crypto.randomUUID) 
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 20) 
        : 'pty_' + Date.now() + Math.random().toString(36).slice(2, 7);

      const newPartyData = {
        id: partyId,
        name: newPartyName.trim() || `${user.ign || 'My'} Squad`,
        leader_id: user.id,
        members: [user.id],
        join_code: code,
        status: 'waiting',
        settings: {
          privacy: newPartyPrivacy,
          max_members: 10,
          voice_chat: newPartyVoice,
          party_chat: true
        },
        voice_states: {},
        activities: [],
        created_date: new Date().toISOString(),
        updated_date: new Date().toISOString()
      };

      // 1. Primary: Save to Supabase (robust database persistence)
      await Party.create(newPartyData);

      // 2. Non-blocking mirror to Firestore (for any client listening via onSnapshot)
      setDoc(doc(db, 'parties', partyId), newPartyData).catch(err => {
        console.warn("Firestore party mirror notice (non-fatal):", err);
      });

      // 3. Immediately set state for instantaneous 0ms transition
      setCurrentParty(newPartyData);
      setPartyMembers([user]);
      setActiveTab('code');

      toast.success("Party created!");
      setShowCreateForm(false);
    } catch (e) {
      console.error("Failed to create party:", e);
      toast.error("Failed to create party. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  const handleJoinParty = async (e, specificCode = null) => {
    if (e && e.preventDefault) e.preventDefault();
    const codeToUse = specificCode || joinCode;
    if (!codeToUse || !codeToUse.trim()) return;
    try {
      const cleanCode = codeToUse.trim().toUpperCase();
      let targetParty = null;

      // 1. Query Supabase for party with this join_code
      try {
        const { data: foundParties } = await supabase
          .from('parties')
          .select('*')
          .eq('join_code', cleanCode)
          .neq('status', 'disbanded');
        if (foundParties && foundParties.length > 0) {
          targetParty = foundParties[0];
        }
      } catch (err) {
        console.warn("Supabase join code query error:", err);
      }

      // 2. Fallback check Firestore
      if (!targetParty) {
        try {
          const qParty = query(collection(db, 'parties'), where('join_code', '==', cleanCode));
          const snap = await getDocs(qParty);
          if (!snap.empty) {
            targetParty = { id: snap.docs[0].id, ...snap.docs[0].data() };
          }
        } catch (err) {
          console.warn("Firestore join code query error:", err);
        }
      }

      if (!targetParty) {
        const parties = await Party.filter({ join_code: cleanCode }).catch(() => []);
        if (parties && parties.length > 0) {
          targetParty = parties[0];
        }
      }

      if (!targetParty) {
        toast.error("Invalid join code");
        return;
      }
      
      if (targetParty.members?.includes(user.id)) {
        toast.info("You are already joined in this party!");
        setCurrentParty(targetParty);
        const resolved = await resolvePartyMembers(targetParty.members, targetParty.leader_id);
        setPartyMembers(resolved);
        setJoinCode('');
        setActiveTab('code');
        return;
      }
      
      if (targetParty.members?.length >= (targetParty.settings?.max_members || 10)) {
        toast.error("Party is full (10/10)");
        return;
      }
      
      const newMembers = [...(targetParty.members || []), user.id];
      const newActivity = {
        id: Date.now().toString(),
        type: 'join',
        text: `${user.ign || 'User'} joined the party`,
        timestamp: Date.now()
      };
      const updatedActivities = [...(targetParty.activities || []), newActivity];

      // Immediate optimistic update with resolved members
      const resolved = await resolvePartyMembers(newMembers, targetParty.leader_id);
      setPartyMembers(resolved);
      setCurrentParty({ ...targetParty, members: newMembers, activities: updatedActivities });
      setJoinCode('');
      setActiveTab('code');

      // 1. Primary: Update Supabase
      await Party.update(targetParty.id, { 
        members: newMembers,
        activities: updatedActivities
      }).catch(err => console.warn("Supabase party join update error:", err));

      // 2. Broadcast on Supabase channel for 0ms cross-device sync
      try {
        const syncChannel = supabase.channel(`party_broadcast_${targetParty.id}`);
        syncChannel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            syncChannel.send({
              type: 'broadcast',
              event: 'party_update',
              payload: { partyId: targetParty.id, joinedUser: user.id }
            });
          }
        });
      } catch (_) {}

      // 3. Non-blocking mirror to Firestore
      setDoc(doc(db, 'parties', targetParty.id), {
        ...targetParty,
        members: newMembers,
        activities: updatedActivities
      }, { merge: true }).catch(() => {});
      
      toast.success("Joined party!");
    } catch (err) { 
      console.error(err);
      toast.error("Failed to join party. Please try again."); 
    }
  };

  const copyCode = (explicitCode = null) => {
    const raw = explicitCode || currentParty?.join_code;
    if (raw) {
      const clean = (raw.length === 6 && !raw.includes('-'))
        ? raw
        : (raw.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase() || raw);
      navigator.clipboard.writeText(clean);
      setCopied(true);
      toast.success("Code copied!");
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const sharePartyLink = () => {
    setShowShareDrawer(true);
  };

  const handleInviteFriend = async (friend) => {
    if (!currentParty) return;
    if (partyMembers.length >= (currentParty.settings?.max_members || 10)) {
      toast.error("Party is full (10/10)");
      return;
    }
    try {
      const nowIso = new Date().toISOString();
      const inviteId = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
        : 'pinv_' + Date.now() + Math.random().toString(36).slice(2, 6);

      const invitePayload = {
        id: inviteId,
        sender_id: user.id,
        sender_name: user.ign || user.full_name || 'Someone',
        recipient_id: friend.id,
        party_id: currentParty.id,
        status: 'pending',
        timestamp: Date.now(),
        created_date: nowIso,
        updated_date: nowIso
      };

      // 1. Create in Supabase party_invites
      await PartyInvite.create(invitePayload);

      // 2. Also write to Firestore for dual persistence
      setDoc(doc(db, 'party_invites', inviteId), invitePayload).catch(() => {});

      // 3. Instant Realtime broadcast to friend's personal channel
      const inviteChannel = supabase.channel(`user_party_invites_${friend.id}`);
      inviteChannel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          inviteChannel.send({
            type: 'broadcast',
            event: 'party_invite',
            payload: invitePayload
          }).then(() => {
            setTimeout(() => supabase.removeChannel(inviteChannel), 1500);
          });
        }
      });

      // 4. Send FCM Push Notification with deep link
      sendAppPushNotification({
        recipientId: friend.id,
        title: 'Squad Party Invite! 🎮',
        message: `${user.ign || 'Your friend'} invited you to join their squad party!`,
        type: 'party_invite',
        actionUrl: `battlehub://app/profile?openDrawer=party&joinCode=${currentParty.join_code}`
      }).catch(e => console.warn('Party invite push failed:', e));

      // 5. In-App Notification entry in notifications table
      Notification.create({
        user_id: friend.id,
        title: 'Squad Party Invite! 🎮',
        message: `${user.ign || 'Your friend'} invited you to join their squad party (${currentParty.name || 'Party'})`,
        type: 'party_invite',
        action_url: `/Profile?openDrawer=party&joinCode=${currentParty.join_code}`,
        is_read: false
      }).catch(() => {});

      toast.success(`Invite sent to ${friend.ign}`);
    } catch (err) {
      console.error("handleInviteFriend error:", err);
      toast.error("Failed to send invite");
    }
  };

  const filteredFriends = friends.filter(f => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    return (f.ign && f.ign.toLowerCase().includes(query)) ||
           (f.username && f.username.toLowerCase().includes(query)) ||
           (f.name && f.name.toLowerCase().includes(query));
  });

  const handleDisband = async () => {
    if (!currentParty || currentParty.leader_id !== user.id) return;
    if (!window.confirm("Are you sure you want to delete this party?")) return;
    userActionRef.current = true;
    try {
      localStorage.removeItem('current_party_id');
      await updateDoc(doc(db, 'parties', currentParty.id), { status: 'disbanded' }).catch(() => {});
      await deleteDoc(doc(db, 'parties', currentParty.id)).catch(() => {});
      Party.update(currentParty.id, { status: 'disbanded' }).catch(() => {});
      Party.delete(currentParty.id).catch(() => {});
      setCurrentParty(null);
      setPartyMembers([]);
      toast.success("Party disbanded successfully!");
      setOpen(false);
    } catch(e) {
      toast.error("Failed to disband party");
    }
  };

  const handleLeaveParty = async () => {
    if (!currentParty || currentParty.leader_id === user.id) return;
    if (!window.confirm("Are you sure you want to leave the party?")) return;
    userActionRef.current = true;
    window.__partyLeaveVoluntary = true; // prevent kicked popup
    try {
      localStorage.removeItem('current_party_id');
      const newMembers = currentParty.members.filter(id => id !== user.id);
      const newActivity = {
        id: Date.now().toString(),
        type: 'leave',
        text: `${user.ign || 'User'} left the party`,
        timestamp: Date.now()
      };
      const updatedActivities = [...(currentParty.activities || []), newActivity];

      await updateDoc(doc(db, 'parties', currentParty.id), { 
        members: newMembers,
        activities: updatedActivities
      }).catch(() => {});
      Party.update(currentParty.id, { 
        members: newMembers,
        activities: updatedActivities
      }).catch(() => {});
      
      setCurrentParty(null);
      setPartyMembers([]);
      toast.success("You left the party.");
      setOpen(false);
    } catch (err) { 
      window.__partyLeaveVoluntary = false;
      toast.error("Failed to leave party"); 
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!currentParty || currentParty.leader_id !== user.id) return;
    
    setSavingSettings(true);
    try {
      const updatedData = {
        name: editPartyName || 'PARTY',
        settings: {
          ...currentParty.settings,
          privacy: editPartyPrivacy,
          voice_enabled: editPartyVoice,
          emoji_sound_enabled: editPartyEmojiSound
        }
      };
      await updateDoc(doc(db, 'parties', currentParty.id), updatedData).catch(() => {});
      Party.update(currentParty.id, updatedData).catch(() => {});
      setCurrentParty(prev => prev ? ({ ...prev, ...updatedData }) : null);
      toast.success("Party settings updated");
      setShowSettingsPanel(false);
    } catch(err) {
      toast.error("Failed to update settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleKickMember = async (targetUser) => {
    if (!currentParty || currentParty.leader_id !== user.id) return;
    try {
      const newMembers = currentParty.members.filter(id => id !== targetUser.id);
      const newActivity = {
        id: Date.now().toString(),
        type: 'kick',
        text: `${targetUser.ign || 'User'} was kicked by the leader`,
        timestamp: Date.now()
      };
      const updatedActivities = [...(currentParty.activities || []), newActivity];

      await updateDoc(doc(db, 'parties', currentParty.id), { 
        members: newMembers,
        activities: updatedActivities
      }).catch(() => {});
      Party.update(currentParty.id, { 
        members: newMembers,
        activities: updatedActivities
      }).catch(() => {});
      
      setCurrentParty(prev => prev ? ({ ...prev, members: newMembers, activities: updatedActivities }) : null);
      setPartyMembers(prev => prev.filter(m => m.id !== targetUser.id));
      toast.success(`${targetUser.ign || 'User'} was kicked.`);
    } catch (err) { toast.error("Failed to kick member"); }
  };

  const baseTabs = [
    { id: 'code', icon: Users, label: 'Lobby' },
    { id: 'chat', icon: MessageCircle, label: 'Chat' }
  ];
  
  const tabs = currentParty?.settings?.voice_enabled === false 
    ? baseTabs 
    : [...baseTabs, { id: 'voice', icon: Mic2, label: 'Voice & Video' }, { id: 'strategy', icon: Map, label: 'Strategy' }];

  if (!user) {
    if (!open) return null;
    return (
      <div className="fixed inset-y-0 right-0 w-full sm:w-[480px] sm:max-w-md h-full bg-black border-l border-white/10 flex flex-col z-[1000] items-center justify-center p-8">
        <div className="w-10 h-10 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest animate-pulse">Loading BattleHub...</p>
      </div>
    );
  }

  return (
    <>
      {children && React.cloneElement(children, {
        onClick: (e) => {
          if (children.props.onClick) children.props.onClick(e);
          setOpen(true);
        }
      })}

      {open && (
        <div className="fixed inset-y-0 right-0 w-full sm:w-[480px] sm:max-w-md h-full bg-black border-l border-white/10 !p-0 flex flex-col z-[1000] overflow-hidden [&>button]:hidden gap-0 animate-in slide-in-from-right-full duration-200 shadow-2xl">

          {/* ── Modern BattleHub Header ── */}
          {activeTab !== 'strategy' && (
            <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 relative overflow-hidden border-b border-white/[0.08] z-20">
              {/* Left: Back button + Title */}
              <div className="flex items-center gap-2.5 min-w-0">
                <button 
                  type="button"
                  onClick={() => setOpen(false)} 
                  className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
                  title="Close"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="flex items-center gap-2 min-w-0 select-none">
                  <PartyIcon className="w-5 h-5 text-[#F35F03] shrink-0" />
                  <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight truncate">
                    PARTY
                  </h2>
                </div>
              </div>

              {/* Right: Actions */}
              <div className="flex items-center gap-2 shrink-0">
                {currentParty && currentParty.leader_id === user.id ? (
                  <>
                    <button 
                      type="button"
                      onClick={() => {
                        setEditPartyName(currentParty.name);
                        setEditPartyPrivacy(currentParty.settings?.privacy || 'public');
                        setEditPartyVoice(currentParty.settings?.voice_enabled ?? true);
                        setEditPartyEmojiSound(currentParty.settings?.emoji_sound_enabled ?? true);
                        setShowSettingsPanel(true);
                      }}
                      className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
                      title="Party Settings"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                    <button 
                      type="button"
                      onClick={handleDisband}
                      className="px-3.5 py-1.5 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 rounded-full text-xs font-bold transition-all active:scale-95 cursor-pointer flex items-center gap-1.5 shadow-sm"
                      title="Disband Party"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Delete</span>
                    </button>
                  </>
                ) : currentParty && currentParty.leader_id !== user.id ? (
                  <button 
                    type="button"
                    onClick={handleLeaveParty}
                    className="px-3.5 py-1.5 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 rounded-full text-xs font-bold transition-all active:scale-95 cursor-pointer flex items-center gap-1.5 shadow-sm"
                    title="Leave Party"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Leave</span>
                  </button>
                ) : null}
              </div>
            </div>
          )}

          <div className="flex-1 relative z-10 flex flex-col overflow-hidden bg-black">
          {(!currentParty && (!isPartyChecked || loading)) ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center select-none">
              <div className="w-10 h-10 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest animate-pulse">Loading Squad Party...</p>
            </div>
          ) : !currentParty ? (
            <div className="p-6 h-full flex flex-col items-center justify-start pt-8 text-center overflow-y-auto scrollbar-none">
              <div className="w-16 h-16 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-3 shadow-[0_0_25px_rgba(243,95,3,0.15)] shrink-0">
                <PartyIcon className="w-8 h-8 text-[#F35F03]" />
              </div>
              <h3 className="text-xl font-black text-white tracking-wider uppercase mb-1">NO ACTIVE PARTY</h3>
              <p className="text-xs text-zinc-500 max-w-xs leading-relaxed mb-6">
                Create a squad party or enter a 6-digit code to hangout, voice chat, and strategize with friends.
              </p>

              {/* Dual Toggle Switcher */}
              <div className="flex items-center bg-zinc-900 border border-white/10 rounded-full p-1 shadow-2xl mb-6 shrink-0">
                <button
                  type="button"
                  onClick={() => setEmptyTab('create')}
                  className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    emptyTab === 'create' ? 'bg-[#F35F03] text-black shadow-md' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Party</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEmptyTab('join')}
                  className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    emptyTab === 'join' ? 'bg-[#F35F03] text-black shadow-md' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Join</span>
                </button>
              </div>

              {emptyTab === 'create' ? (
                <form onSubmit={handleCreateParty} className="w-full max-w-xs space-y-4 text-left">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-zinc-400 uppercase tracking-wider">Party Name</label>
                    <input
                      placeholder="My Squad"
                      value={newPartyName || `${user.ign || 'My'} Squad`}
                      onChange={e => setNewPartyName(e.target.value)}
                      maxLength={30}
                      className="w-full bg-zinc-900 border border-white/10 text-white rounded-xl px-4 py-3 text-xs font-bold placeholder:text-zinc-600 focus:border-[#F35F03] outline-none transition-colors"
                    />
                  </div>
                  <div className="flex items-center justify-between p-3.5 bg-zinc-900/60 rounded-xl border border-white/10">
                    <div>
                      <h4 className="text-xs font-bold text-white">Privacy</h4>
                      <p className="text-[10px] text-zinc-500">Who can join your party</p>
                    </div>
                    <select 
                      value={newPartyPrivacy}
                      onChange={e => setNewPartyPrivacy(e.target.value)}
                      className="bg-black border border-white/10 text-white text-xs font-bold rounded-lg px-3 py-1.5 outline-none focus:border-[#F35F03] cursor-pointer"
                    >
                      <option value="public">Public</option>
                      <option value="private">Private</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between p-3.5 bg-zinc-900/60 rounded-xl border border-white/10">
                    <div>
                      <h4 className="text-xs font-bold text-white">Voice Chat</h4>
                      <p className="text-[10px] text-zinc-500">Enable squad voice channel</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNewPartyVoice(!newPartyVoice)}
                      className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${newPartyVoice ? 'bg-[#F35F03]' : 'bg-zinc-800'}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${newPartyVoice ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={creating}
                    className="w-full py-3.5 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-[0_0_15px_rgba(243,95,3,0.35)] active:scale-95 disabled:opacity-50 cursor-pointer mt-2"
                  >
                    {creating ? 'Creating...' : 'Create Party'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleJoinParty} className="w-full max-w-xs space-y-4 text-center">
                  <div className="space-y-1.5 text-left">
                    <label className="text-[11px] font-black text-zinc-400 uppercase tracking-wider">6-Digit Party Code</label>
                    <input
                      placeholder="000000"
                      value={joinCode}
                      onChange={e => setJoinCode(e.target.value.toUpperCase())}
                      maxLength={6}
                      className="w-full bg-zinc-900 border border-white/10 text-center text-xl tracking-[0.25em] font-mono uppercase text-white rounded-xl h-12 placeholder:text-zinc-700 focus:border-[#F35F03] outline-none transition-colors"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={joinCode.length < 6}
                    className="w-full py-3.5 bg-[#F35F03] hover:bg-[#ff6e1a] disabled:opacity-40 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-[0_0_15px_rgba(243,95,3,0.35)] transition-all active:scale-95 cursor-pointer"
                  >
                    Join Party
                  </button>
                </form>
              )}
            </div>
          ) : (
            /* Party Content */
            <div className="flex flex-col flex-1 overflow-hidden">
              {/* Tab Bar */}
              <div 
                className="grid bg-black shrink-0 relative border-b border-white/[0.08]"
                style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
              >
                {tabs.map((tab) => {
                  const hasUnread = tab.id === 'chat' && currentParty?.id && unreadMap[currentParty.id] > 0;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`py-3 text-center text-xs font-bold tracking-wide transition-colors relative cursor-pointer flex items-center justify-center gap-1.5 ${
                        isActive ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      <tab.icon className={`w-3.5 h-3.5 ${isActive ? 'text-[#F35F03]' : 'text-zinc-500'}`} />
                      <span>{tab.label}</span>
                      {hasUnread && (
                        <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse shrink-0" />
                      )}
                    </button>
                  );
                })}

                {/* Pure GPU-accelerated active tab indicator bar */}
                <div 
                  className="absolute -bottom-[1px] left-0 h-[2px] bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.5)] transition-transform duration-200 ease-out will-change-transform pointer-events-none"
                  style={{
                    width: `${100 / tabs.length}%`,
                    transform: `translateX(${Math.max(0, tabs.findIndex(t => t.id === activeTab)) * 100}%)`
                  }}
                />
              </div>

              <div className="flex flex-col flex-1 relative overflow-hidden bg-black/20">
                  <div
                    className={`absolute inset-0 p-5 space-y-6 overflow-y-auto custom-scrollbar transition-all duration-200 ${activeTab === 'code' ? 'opacity-100 z-10 pointer-events-auto translate-x-0' : 'opacity-0 z-0 pointer-events-none -translate-x-4'}`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">PARTY LOBBY</h4>
                        {partyMembers.length >= 10 && (
                          <span className="text-[9px] font-black tracking-wider uppercase px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/30 animate-pulse">
                            Party Full
                          </span>
                        )}
                      </div>

                      {/* Active joined members only */}
                      <div className="grid grid-cols-4 sm:grid-cols-5 gap-y-4 gap-x-2">
                        {partyMembers.map((member) => {
                          const isLeader = member && member.id === currentParty.leader_id;
                          const isYou = member && member.id === user.id;
                          const iAmLeader = currentParty.leader_id === user.id;
                          return (
                            <MemberSlot 
                              key={member.id} 
                              member={member} 
                              isLeader={isLeader} 
                              isYou={isYou} 
                              canKick={iAmLeader}
                              onKick={handleKickMember}
                              onClick={(m) => m.id !== user.id && setViewProfileId(m.id)}
                            />
                          );
                        })}
                      </div>
                    </div>

                    <div className="h-px bg-white/10" />

                    {currentParty.settings?.privacy === 'private' && currentParty.leader_id !== user.id ? (
                      <div className="bg-white/5 border border-white/10 rounded-2xl p-6 text-center space-y-2">
                        <Lock className="w-8 h-8 text-gray-500 mx-auto mb-2" />
                        <h4 className="text-sm font-black text-white uppercase tracking-widest">PRIVATE PARTY</h4>
                        <p className="text-xs text-gray-400">Only the party leader can see the join code and invite friends.</p>
                      </div>
                    ) : (
                      <PartyCodeCard
                        code={currentParty.join_code}
                        onCopy={copyCode}
                        copied={copied}
                        onShare={sharePartyLink}
                        onFriends={() => setShowFriendsPanel(true)}
                        isFull={partyMembers.length >= 10}
                      />
                    )}

                    {/* Centered Party Name */}
                    {currentParty.name && (
                      <div className="pt-4 text-center select-none">
                        <span className="text-sm sm:text-base font-black tracking-widest text-zinc-400 uppercase">
                          {currentParty.name}
                        </span>
                      </div>
                    )}
                  </div>
                
                  <div
                    className={`absolute inset-0 flex flex-col bg-black/20 overflow-hidden transition-all duration-200 ${activeTab === 'chat' ? 'opacity-100 z-10 pointer-events-auto translate-x-0' : 'opacity-0 z-0 pointer-events-none translate-x-4'}`}
                  >
                    <SharedChatInterface 
                      roomType="group" 
                      groupId={currentParty.id} 
                      roomTitle={currentParty.name ? `${currentParty.name} Party` : "Party Chat"}
                      propGroup={{
                        id: currentParty.id,
                        name: currentParty.name ? `${currentParty.name} Party` : "Party Chat",
                        members: Array.isArray(currentParty.members) ? currentParty.members : [],
                        admin_id: currentParty.leader_id,
                        admins: [currentParty.leader_id],
                        is_party: true
                      }}
                      isGlobal={false}
                      user={user}
                      hideHeader={true}
                      onViewProfile={(targetUid) => setViewProfileId(targetUid)}
                    />
                  </div>
                  
                  <div
                    className={`absolute inset-0 flex flex-col bg-black/20 overflow-hidden transition-all duration-200 ${activeTab === 'voice' ? 'opacity-100 z-10 pointer-events-auto translate-x-0' : 'opacity-0 z-0 pointer-events-none translate-x-4'}`}
                  >
                    {/* Main Content Area (Video Grid + Members Panel overlay) */}
                    <div className="flex-1 flex relative overflow-hidden">
                      {/* Grid Layout (Takes available space) */}
                      <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col relative z-10">
                        {(() => {
                          if (!hasActiveVideo) {
                            // AUDIO-ONLY LAYOUT (No videos active)
                            return (
                              <div className="p-4 grid gap-3 flex-1 min-h-[300px] grid-cols-2 sm:grid-cols-3 md:grid-cols-4 content-start">
                                {partyMembers.map(member => {
                                  const isSpeakingMember = voiceController.activeSpeakers[member.id] === true || voiceController.activeSpeakers[String(member.id)] === true || (member.id === user.id && voiceController.activeSpeakers['local'] === true);
                                  return (
                                    <div key={member.id} className={`relative flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all bg-gray-900/50 group ${isSpeakingMember ? 'border-green-400 shadow-[0_0_20px_rgba(74,222,128,0.2)]' : 'border-white/5 hover:border-white/20'}`}>
                                      <div className="relative">
                                        <Avatar className={`w-20 h-20 ring-4 transition-all duration-300 ${isSpeakingMember ? 'ring-green-400 shadow-[0_0_15px_rgba(74,222,128,0.4)] scale-110' : 'ring-white/10'}`}>
                                          <AvatarImage src={member.avatar_url} className="object-cover" />
                                          <AvatarFallback className="bg-gray-800 text-2xl font-black">{member.ign?.[0]}</AvatarFallback>
                                        </Avatar>
                                        {member.id === currentParty.leader_id && (
                                          <div className="absolute -bottom-1 -right-1 w-7 h-7 bg-yellow-500 rounded-full flex items-center justify-center z-10 border-4 border-gray-900">
                                            <Crown className="w-4 h-4 text-black" />
                                          </div>
                                        )}
                                      </div>
                                      <div className="mt-4 text-center w-full">
                                        <p className="text-sm font-bold text-white truncate px-2">{member.ign || 'Player'} {member.id === user.id && <span className="text-[#F35F03] text-[10px] font-black">(YOU)</span>}</p>
                                        {((member.id === user.id && voiceController.isMuted) || currentParty.voice_states?.[member.id]?.muted) && (
                                           <div className="flex items-center justify-center gap-1 mt-1.5 text-red-500 bg-red-500/10 w-max mx-auto px-2 py-0.5 rounded-full">
                                              <MicOff className="w-3 h-3" />
                                              <span className="text-[10px] font-black uppercase tracking-wider">Muted</span>
                                           </div>
                                        )}
                                      </div>
                                      {/* Admin Controls on Hover */}
                                      {currentParty.leader_id === user.id && member.id !== user.id && (
                                        <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                          <button 
                                            onClick={() => {
                                              const currentlyVideoOff = currentParty.voice_states?.[member.id]?.videoOff || false;
                                              voiceController.disableVideoRemotely(member.id, !currentlyVideoOff);
                                            }}
                                            className={`p-1.5 rounded-full transition-colors ${currentParty.voice_states?.[member.id]?.videoOff ? 'bg-red-500/20 text-red-500' : 'bg-black/60 text-gray-400 hover:text-white hover:bg-white/20'}`}
                                            title={currentParty.voice_states?.[member.id]?.videoOff ? "Allow Camera Access" : "Disable Camera"}
                                          >
                                            {currentParty.voice_states?.[member.id]?.videoOff ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                                          </button>
                                          <button 
                                            onClick={() => {
                                              const currentlyMuted = currentParty.voice_states?.[member.id]?.muted || false;
                                              voiceController.muteUserRemotely(member.id, !currentlyMuted);
                                            }}
                                            className={`p-1.5 rounded-full transition-colors ${currentParty.voice_states?.[member.id]?.muted ? 'bg-red-500/20 text-red-500' : 'bg-black/60 text-gray-400 hover:text-white hover:bg-white/20'}`}
                                            title={currentParty.voice_states?.[member.id]?.muted ? "Unmute" : "Mute"}
                                          >
                                            {currentParty.voice_states?.[member.id]?.muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic2 className="w-3.5 h-3.5" />}
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          }

                          // VIDEO LAYOUT (At least 1 active video)
                          const activeVideos = [];
                          if (voiceController.localVideoTrack && voiceController.isVideoOn) {
                            activeVideos.push({ id: 'local', track: voiceController.localVideoTrack, name: 'You' });
                          }
                          if (voiceController.remoteVideoTracks) {
                            const cleanUserId = String(user?.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
                            Object.entries(voiceController.remoteVideoTracks).forEach(([uid, track]) => {
                              if (!track) return;
                              const isSelf = String(uid) === String(user?.id) || 
                                             String(uid) === cleanUserId || 
                                             String(uid).startsWith(cleanUserId + '_') || 
                                             String(uid).startsWith(cleanUserId + '___') || 
                                             String(uid).startsWith(String(user?.id) + '_') || 
                                             String(uid).startsWith(String(user?.id) + '___') || 
                                             uid === 'local';
                              if (isSelf) return;

                              const member = partyMembers.find(m => String(m.id) === String(uid) || String(uid).startsWith(String(m.id) + '___') || String(uid).startsWith(String(m.id) + '_'));
                              // STRICT GUARD: Remote video can NEVER be the current user
                              if (member && String(member.id) !== String(user?.id) && !activeVideos.some(v => String(v.id) === String(member.id))) {
                                activeVideos.push({ id: member.id, track, name: member?.ign || 'Player' });
                              }
                            });
                          }
                          
                          // Strict Speaking Indicator: only active when actual volume is high
                          const isSpeaking = (uid) => {
                             const targetUid = uid === 'local' ? user.id.toString() : uid;
                             return voiceController.activeSpeakers[targetUid] === true;
                          };

                          const expandedVideo = expandedVideoId 
                            ? activeVideos.find(v => v.id === expandedVideoId)
                            : null;

                          if (!expandedVideo) {
                            // WHATSAPP STYLE GROUP CALL LAYOUT
                            const count = activeVideos.length;
                            
                            let gridClass = "";
                            let overflowClass = "overflow-hidden";
                            
                            if (count === 1) {
                              gridClass = "grid-cols-1 grid-rows-1";
                            } else if (count === 2) {
                              gridClass = "grid-cols-1 grid-rows-2";
                            } else if (count === 3 || count === 4) {
                              gridClass = "grid-cols-2 grid-rows-2";
                            } else if (count === 5 || count === 6) {
                              gridClass = "grid-cols-2 grid-rows-3";
                            } else {
                              // 7 to 10 people: scrollable grid
                              gridClass = "grid-cols-2 auto-rows-[180px] sm:auto-rows-[220px]";
                              overflowClass = "overflow-y-auto custom-scrollbar";
                            }

                            return (
                              <div className={`p-1 sm:p-2 grid gap-1 sm:gap-2 flex-1 w-full h-full bg-black ${gridClass} ${overflowClass}`}>
                                {activeVideos.map((v, index) => {
                                  // For 3 people, make the first one span 2 columns if we want true WhatsApp style (optional, let's keep it simple grid for now, or wait, WhatsApp puts 1 on top, 2 on bottom)
                                  // We will just let CSS grid handle it (the last item in a 3-item grid might not span, leaving an empty spot, which is standard).
                                  const isThreePeopleAndFirst = count === 3 && index === 0;
                                  
                                  return (
                                    <div key={v.id} className={`relative rounded-xl overflow-hidden bg-gray-900 border ${isSpeaking(v.id) ? 'border-green-400 shadow-[0_0_15px_rgba(74,222,128,0.3)]' : 'border-white/10'} ${isThreePeopleAndFirst ? 'col-span-2' : ''} group flex items-center justify-center`}>
                                      <VideoPlayer track={v.track} />
                                      <div className="absolute bottom-2 left-2 bg-black/60 backdrop-blur-md px-2 py-1 rounded text-[10px] sm:text-xs font-bold text-white shadow-lg flex items-center gap-1.5 z-10">
                                        {v.name}
                                        {isSpeaking(v.id) && (
                                           <div className="flex items-end gap-[2px] h-2.5 w-3 overflow-hidden">
                                              {[...Array(3)].map((_, j) => (
                                                <motion.div key={j} className="w-[2.5px] bg-green-400 rounded-full" animate={{ height: ['2px', `${4 + Math.random() * 5}px`, '2px'] }} transition={{ duration: 0.3 + Math.random() * 0.2, repeat: Infinity, ease: 'easeInOut' }} />
                                              ))}
                                           </div>
                                        )}
                                      </div>
                                      
                                      {/* Controls overlay */}
                                      <div className="absolute top-2 right-2 flex gap-1 z-20">
                                        {activeVideos.length > 1 && (
                                          <button onClick={() => setExpandedVideoId(v.id)} className="p-1.5 sm:p-2 bg-black/50 hover:bg-black/80 rounded-full text-white backdrop-blur-md transition-colors opacity-0 group-hover:opacity-100 sm:opacity-100 shadow" title="Expand Video">
                                            <Maximize className="w-3 h-3 sm:w-4 sm:h-4" />
                                          </button>
                                        )}
                                        {v.id === 'local' && voiceController.cameras?.length > 1 && (
                                          <button onClick={voiceController.flipCamera} className="p-1.5 sm:p-2 bg-black/50 hover:bg-black/80 rounded-full text-white backdrop-blur-md transition-colors opacity-0 group-hover:opacity-100 sm:opacity-100 shadow" title="Flip Camera">
                                            <RefreshCw className="w-3 h-3 sm:w-4 sm:h-4" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          }

                          // HERO LAYOUT
                          const thumbnailVideos = activeVideos.filter(v => v.id !== expandedVideo.id);

                          return (
                            <div className="p-3 flex flex-col flex-1 gap-2 min-h-[300px]">
                               <div className={`relative flex-1 min-h-[220px] rounded-xl overflow-hidden border-2 transition-all ${isSpeaking(expandedVideo.id) ? 'border-green-400 shadow-[0_0_15px_rgba(74,222,128,0.3)]' : 'border-white/10'} bg-gray-900 group`}>
                                  <VideoPlayer track={expandedVideo.track} />
                                  <div className="absolute bottom-2 left-2 bg-black/70 backdrop-blur-md px-2 py-1 rounded-lg text-xs font-bold text-white shadow flex items-center gap-2">
                                    {expandedVideo.name}
                                    {isSpeaking(expandedVideo.id) && (
                                       <div className="flex items-end gap-[2px] h-3 w-4 overflow-hidden">
                                          {[...Array(3)].map((_, j) => (
                                            <motion.div key={j} className="w-[3px] bg-green-400 rounded-full" animate={{ height: ['3px', `${6 + Math.random() * 6}px`, '3px'] }} transition={{ duration: 0.3 + Math.random() * 0.2, repeat: Infinity, ease: 'easeInOut' }} />
                                          ))}
                                       </div>
                                    )}
                                  </div>
                                  <button onClick={() => setExpandedVideoId(null)} className="absolute top-2 left-2 p-2 bg-black/50 hover:bg-black/80 rounded-full text-white backdrop-blur-md transition-colors opacity-0 group-hover:opacity-100 sm:opacity-100 z-10" title="Minimize Video">
                                    <Minimize className="w-4 h-4" />
                                  </button>
                                  {expandedVideo.id === 'local' && voiceController.cameras?.length > 1 && (
                                    <button onClick={voiceController.flipCamera} className="absolute top-2 right-2 p-2 bg-black/50 hover:bg-black/80 rounded-full text-white backdrop-blur-md transition-colors opacity-0 group-hover:opacity-100 sm:opacity-100 z-10" title="Flip Camera">
                                      <RefreshCw className="w-4 h-4" />
                                    </button>
                                  )}
                               </div>

                               {thumbnailVideos.length > 0 && (
                                 <div className="flex gap-2 overflow-x-auto h-20 flex-shrink-0 custom-scrollbar pb-1">
                                   {thumbnailVideos.map(v => (
                                      <div 
                                        key={v.id} 
                                        onClick={() => setExpandedVideoId(v.id)}
                                        className={`relative w-28 h-full rounded-lg overflow-hidden border-2 cursor-pointer transition-all ${isSpeaking(v.id) ? 'border-green-400 shadow-[0_0_10px_rgba(74,222,128,0.3)]' : 'border-white/10 hover:border-white/30'} bg-gray-900`}
                                      >
                                        <VideoPlayer track={v.track} />
                                        <div className="absolute bottom-1 left-1 bg-black/70 backdrop-blur-md px-1.5 py-0.5 rounded text-[9px] font-bold text-white max-w-[90%] truncate">
                                          {v.name}
                                        </div>
                                      </div>
                                   ))}
                                 </div>
                               )}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Right-Side Members Sliding Panel (Only shown if video is active) */}
                      <AnimatePresence>
                        {hasActiveVideo && showVoicePanel && (
                          <motion.div
                            key="overlay"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setShowVoicePanel(false)}
                            className="absolute inset-0 z-40 bg-black/10 backdrop-blur-[2px] cursor-pointer"
                            title="Close Members"
                          />
                        )}
                        {hasActiveVideo && showVoicePanel && (
                          <motion.div
                            key="panel"
                            initial={{ x: '100%' }}
                            animate={{ x: 0 }}
                            exit={{ x: '100%' }}
                            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                            className="absolute top-0 right-0 w-3/4 sm:w-[50%] h-full bg-black/95 backdrop-blur-3xl border-l border-white/10 flex flex-col z-50 shadow-[-20px_0_40px_rgba(0,0,0,0.8)]"
                          >
                            <div className="px-4 py-3 flex justify-between items-center border-b border-white/10">
                              <h3 className="text-white font-black uppercase tracking-widest text-sm flex items-center gap-2">
                                <Users className="w-4 h-4 text-[#F35F03]" /> Members
                              </h3>
                              <button onClick={() => setShowVoicePanel(false)} className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors">
                                <X className="w-4 h-4" />
                              </button>
                            </div>

                            {/* Voice Members (Compact List) */}
                            <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scrollbar">
                              {partyMembers.map((member, i) => {
                                const isSpeakingMember = voiceController.activeSpeakers[member.id] === true || voiceController.activeSpeakers[String(member.id)] === true || (member.id === user.id && voiceController.activeSpeakers['local'] === true);
                                
                                return (
                                  <motion.div
                                    key={member.id}
                                    initial={{ opacity: 0, x: 10 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: i * 0.02 }}
                                    className="flex items-center gap-2.5 hover:bg-white/5 rounded-lg p-2 transition-colors group"
                                  >
                                    <div className="relative flex-shrink-0">
                                      <Avatar className={`w-8 h-8 ring-2 transition-all duration-300 ${isSpeakingMember ? 'ring-green-400 shadow-[0_0_10px_rgba(74,222,128,0.3)] scale-110' : 'ring-white/10'}`}>
                                        <AvatarImage src={member.avatar_url} className="object-cover" />
                                        <AvatarFallback className="bg-gray-800 text-[10px] font-black">{member.ign?.[0]}</AvatarFallback>
                                      </Avatar>
                                      {member.id === currentParty.leader_id && (
                                        <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-yellow-500 rounded-full flex items-center justify-center z-10 border border-black">
                                          <Crown className="w-[8px] h-[8px] text-black" />
                                        </div>
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className={`text-sm font-semibold truncate flex items-center gap-1.5 ${isSpeakingMember ? 'text-white' : 'text-gray-300'}`}>
                                        {member.ign || 'Player'}
                                        {member.id === user.id && <span className="text-[#F35F03] text-[9px] font-bold">(YOU)</span>}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 opacity-80 group-hover:opacity-100 transition-opacity">
                                      {currentParty.leader_id === user.id && member.id !== user.id && (
                                        <>
                                          <button 
                                            onClick={() => {
                                              const currentlyVideoOff = currentParty.voice_states?.[member.id]?.videoOff || false;
                                              voiceController.disableVideoRemotely(member.id, !currentlyVideoOff);
                                            }}
                                            className={`p-1 rounded-full transition-colors ${currentParty.voice_states?.[member.id]?.videoOff ? 'bg-red-500/20 text-red-500' : 'hover:bg-white/10 text-gray-400 hover:text-white'}`}
                                            title={currentParty.voice_states?.[member.id]?.videoOff ? "Allow Camera Access" : "Disable Camera"}
                                          >
                                            {currentParty.voice_states?.[member.id]?.videoOff ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                                          </button>
                                          <button 
                                            onClick={() => {
                                              const currentlyMuted = currentParty.voice_states?.[member.id]?.muted || false;
                                              voiceController.muteUserRemotely(member.id, !currentlyMuted);
                                            }}
                                            className={`p-1 rounded-full transition-colors ${currentParty.voice_states?.[member.id]?.muted ? 'bg-red-500/20 text-red-500' : 'hover:bg-white/10 text-gray-400 hover:text-white'}`}
                                            title={currentParty.voice_states?.[member.id]?.muted ? "Unmute" : "Mute"}
                                          >
                                            {currentParty.voice_states?.[member.id]?.muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic2 className="w-3.5 h-3.5" />}
                                          </button>
                                        </>
                                      )}
                                      <div className="flex items-end gap-[1.5px] h-3 w-4 overflow-hidden mr-1">
                                        {isSpeakingMember ? (
                                          [...Array(3)].map((_, j) => (
                                            <motion.div
                                              key={j}
                                              className="w-[2px] bg-green-400 rounded-full"
                                              animate={{ height: ['2px', `${4 + Math.random() * 6}px`, '2px'] }}
                                              transition={{ duration: 0.3 + Math.random() * 0.2, repeat: Infinity, ease: 'easeInOut' }}
                                            />
                                          ))
                                        ) : (
                                          <div className="w-full h-[2px] bg-white/10 rounded-full mb-0.5" />
                                        )}
                                      </div>
                                    </div>
                                  </motion.div>
                                );
                              })}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {/* Toggle Members Button (Only shown if video is active) */}
                      <AnimatePresence>
                        {hasActiveVideo && !showVoicePanel && (
                          <motion.button
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: 20 }}
                            onClick={() => setShowVoicePanel(true)}
                            className="absolute bottom-4 right-4 bg-black/60 hover:bg-black/80 text-white p-2.5 rounded-full border border-white/10 z-30 transition-colors shadow-lg backdrop-blur-md"
                            title="Show Members"
                          >
                            <Users className="w-4 h-4" />
                          </motion.button>
                        )}
                      </AnimatePresence>
                    </div>

                    {/* Fixed Voice Controls & Soundboard at Bottom */}
                    <div className="p-3 border-t border-white/10 bg-black/95 flex flex-col items-center gap-3 relative z-20 shrink-0 shadow-[0_-10px_30px_rgba(0,0,0,0.5)]">
                      {/* Top Tier: Camera & Mic (Equal Size, Centered) */}
                      <div className="flex items-center justify-center gap-4">
                        <button 
                          type="button"
                          onClick={voiceController.toggleVideo} 
                          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                            voiceController.isVideoOn 
                              ? 'bg-green-500 text-white shadow-[0_0_15px_rgba(34,197,94,0.5)]' 
                              : 'bg-red-500/20 text-red-500 border border-red-500/50 hover:bg-red-500/30'
                          }`}
                          title={voiceController.isVideoOn ? "Turn Camera OFF" : "Turn Camera ON"}
                        >
                          {voiceController.isVideoOn ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
                        </button>
                        <button 
                          type="button"
                          onClick={voiceController.toggleMic} 
                          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                            voiceController.isMuted 
                              ? 'bg-red-500/20 text-red-500 border border-red-500/50 hover:bg-red-500/30' 
                              : 'bg-green-500 text-white shadow-[0_0_15px_rgba(34,197,94,0.5)]'
                          }`}
                          title="Toggle Microphone"
                        >
                          {voiceController.isMuted ? <MicOff className="w-5 h-5" /> : <Mic2 className="w-5 h-5" />}
                        </button>
                      </div>

                      {/* Bottom Tier: All 8 Sound Emojis - Bold, Clear & Centered */}
                      <div className="flex items-center gap-1.5 sm:gap-2 bg-zinc-900/90 backdrop-blur-xl border border-white/10 px-2.5 py-1.5 rounded-full shadow-lg max-w-full overflow-x-auto scrollbar-none">
                        {[
                          { id: 'airhorn', emoji: '📯', color: 'hover:bg-yellow-500/20 active:bg-yellow-500/30' },
                          { id: 'laugh', emoji: '😂', color: 'hover:bg-amber-500/20 active:bg-amber-500/30' },
                          { id: 'op', emoji: '🔥', color: 'hover:bg-orange-500/20 active:bg-orange-500/30' },
                          { id: 'oof', emoji: '💀', color: 'hover:bg-red-500/20 active:bg-red-500/30' },
                          { id: 'vine_boom', emoji: '💥', color: 'hover:bg-orange-600/20 active:bg-orange-600/30' },
                          { id: 'fart', emoji: '💨', color: 'hover:bg-green-500/20 active:bg-green-500/30' },
                          { id: 'bruh', emoji: '😑', color: 'hover:bg-[#ff6e1a]/20 active:bg-[#ff6e1a]/30' },
                          { id: 'nani', emoji: '❓', color: 'hover:bg-pink-500/20 active:bg-pink-500/30' }
                        ].map(snd => (
                          <button 
                            key={snd.id} 
                            type="button"
                            onClick={() => triggerSound(snd.id)} 
                            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-sm sm:text-base transition-all duration-150 active:scale-75 shrink-0 hover:scale-110 shadow-sm cursor-pointer ${snd.color}`}
                            title={snd.id}
                          >
                            {snd.emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  
                  <div
                    className={`absolute inset-0 flex flex-col bg-[#0c0c11] overflow-hidden transition-all duration-200 ${activeTab === 'strategy' ? 'opacity-100 z-10 pointer-events-auto translate-x-0' : 'opacity-0 z-0 pointer-events-none translate-x-4'}`}
                  >
                    {activeTab === 'strategy' && (
                      <StrategyMap partyId={currentParty.id} user={user} partyMembers={partyMembers} />
                    )}
                  </div>
              </div>
            </div>
          )}
        </div>

        {/* Friends Slide-over Panel */}
        <AnimatePresence>
          {showFriendsPanel && (
            <>
              {/* Overlay for clicking outside */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowFriendsPanel(false)}
                className="absolute inset-0 z-[140] bg-black/60 backdrop-blur-xs"
              />
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 400 }}
                className="absolute inset-0 z-[150] bg-black border-l border-white/10 flex flex-col shadow-2xl"
              >
                {/* Header */}
                <div className="h-14 bg-black px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-2.5">
                    <button 
                      type="button"
                      onClick={() => setShowFriendsPanel(false)}
                      className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-5 h-5 text-[#F35F03]" />
                      <h3 className="text-base font-black text-white uppercase tracking-wider">Invite Friends</h3>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-zinc-500">{filteredFriends.length} Friends</span>
                </div>
              
                {/* Search Bar */}
                <div className="px-4 py-2.5 border-b border-white/5 bg-zinc-950/40">
                  <div className="relative flex items-center">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
                    <input
                      type="text"
                      placeholder="Search friends by IGN or UID..."
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      className="w-full bg-zinc-900 border border-white/10 focus:border-[#F35F03] text-white placeholder:text-zinc-500 rounded-full py-2 pl-9 pr-4 text-xs outline-none transition-colors"
                    />
                  </div>
                </div>

                {partyMembers.length >= 10 && (
                  <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/20 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
                    <p className="text-[11px] font-bold text-red-400">Party is full (10/10). No more slots available.</p>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto scrollbar-none bg-black">

                {friendsLoading ? (
                  <div className="flex justify-center py-10">
                    <div className="w-8 h-8 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : filteredFriends.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                    <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center mb-4">
                      <Users className="w-8 h-8 text-zinc-600" />
                    </div>
                    <p className="text-zinc-400 font-black text-sm uppercase tracking-wider">
                      {searchQuery ? 'No results' : 'No friends yet'}
                    </p>
                    <p className="text-zinc-600 text-xs mt-1">
                      {searchQuery ? 'Try a different name' : 'Add friends to invite them!'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.04]">
                    {filteredFriends.map(friend => (
                      <FriendRow
                        key={friend.id}
                        friend={friend}
                        currentParty={currentParty}
                        onInvite={handleInviteFriend}
                        onProfileClick={() => setViewProfileId(friend.id)}
                        isPartyFull={partyMembers.length >= 10}
                      />
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
            </>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {showSettingsPanel && (
            <>
              {/* Overlay for clicking outside */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowSettingsPanel(false)}
                className="absolute inset-0 z-[140] bg-black/60 backdrop-blur-xs"
              />
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 400 }}
                className="absolute inset-0 z-[150] bg-black border-l border-white/10 flex flex-col shadow-2xl"
              >
                {/* Header */}
                <div className="h-14 bg-black px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-2.5">
                    <button 
                      type="button"
                      onClick={() => setShowSettingsPanel(false)}
                      className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <div className="flex items-center gap-2">
                      <Settings className="w-5 h-5 text-[#F35F03]" />
                      <h3 className="text-base font-black text-white uppercase tracking-wider">Party Settings</h3>
                    </div>
                  </div>
                </div>
                
                <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                  <form onSubmit={handleSaveSettings} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-zinc-400 uppercase tracking-wider">Party Name</label>
                      <Input
                        value={editPartyName}
                        onChange={e => setEditPartyName(e.target.value)}
                        maxLength={30}
                        className="bg-zinc-900 border-white/10 text-white rounded-xl focus:border-[#F35F03] h-12 text-sm font-bold placeholder:text-zinc-600 outline-none transition-colors"
                      />
                    </div>
                    
                    <div className="flex items-center justify-between p-3.5 bg-zinc-900/60 rounded-xl border border-white/10">
                      <div>
                        <h4 className="text-xs font-bold text-white">Privacy</h4>
                        <p className="text-[10px] text-zinc-500">Who can join your party</p>
                      </div>
                      <select 
                        value={editPartyPrivacy}
                        onChange={e => setEditPartyPrivacy(e.target.value)}
                        className="bg-black border border-white/10 text-white text-xs font-bold rounded-lg px-3 py-1.5 outline-none focus:border-[#F35F03] cursor-pointer"
                      >
                        <option value="public">Public</option>
                        <option value="private">Private</option>
                      </select>
                    </div>

                    <div className="flex items-center justify-between p-3.5 bg-zinc-900/60 rounded-xl border border-white/10">
                      <div>
                        <h4 className="text-xs font-bold text-white">Voice Chat</h4>
                        <p className="text-[10px] text-zinc-500">Enable squad voice channel</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditPartyVoice(!editPartyVoice)}
                        className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${editPartyVoice ? 'bg-[#F35F03]' : 'bg-zinc-800'}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${editPartyVoice ? 'translate-x-5' : 'translate-x-0'}`} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between p-3.5 bg-zinc-900/60 rounded-xl border border-white/10">
                      <div>
                        <h4 className="text-xs font-bold text-white">Emoji Sounds</h4>
                        <p className="text-[10px] text-zinc-500">Allow funny soundboard effects</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditPartyEmojiSound(!editPartyEmojiSound)}
                        className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${editPartyEmojiSound ? 'bg-[#F35F03]' : 'bg-zinc-800'}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${editPartyEmojiSound ? 'translate-x-5' : 'translate-x-0'}`} />
                      </button>
                    </div>

                    <div className="pt-2">
                      <button
                        type="submit"
                        disabled={savingSettings}
                        className="w-full py-3.5 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-[0_0_15px_rgba(243,95,3,0.35)] active:scale-95 disabled:opacity-50 cursor-pointer"
                      >
                        {savingSettings ? 'Saving...' : 'Save Settings'}
                      </button>
                    </div>
                  </form>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>


        {currentParty && (() => {
          const raw = currentParty.join_code;
          const cleanShareCode = (raw && raw.length === 6 && !raw.includes('-'))
            ? raw
            : (raw ? raw.replace(/[^0-9A-Z]/gi, '').slice(0, 6).toUpperCase() : '');
          return (
            <ShareDrawer 
              open={showShareDrawer}
              shareUrl={`battlehub://app/profile?openDrawer=party&joinCode=${cleanShareCode}`}
              shareText={`Join my BATTLEHUB party using code: ${cleanShareCode} or click the link below!`}
              shareType="party_invite"
              user={user} 
              onClose={() => setShowShareDrawer(false)}
              hideMoreOptions={true} 
            />
          );
        })()}

        {viewProfileId && (
          <div className="absolute inset-0 z-[1200] bg-black overflow-y-auto animate-in slide-in-from-right-full duration-200">
             <PlayerProfile 
               inlineUid={viewProfileId} 
               isDrawer={true} 
               onClose={() => setViewProfileId(null)} 
             />
          </div>
        )}
        </div>
      )}
      </>
    );
}

