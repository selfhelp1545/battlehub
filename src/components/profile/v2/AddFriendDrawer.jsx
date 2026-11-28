import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Sheet, 
  SheetContent, 
  SheetTitle, 
  SheetTrigger,
  SheetClose
} from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Friendship, User } from '@/api/entities';
import { UserPlus, Check, X, ChevronLeft, Search, QrCode, ScanLine, Clock, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import CustomScanner from '@/components/CustomScanner';
import { Camera } from '@capacitor/camera';
import { toast } from 'sonner';
import { formatUserUid, getUserDisplayName, getUserAvatarUrl, isUserOnline } from '@/lib/utils';
import { supabase } from '@/lib/supabaseClient';
import { sendFriendRequestPush, sendFriendAcceptedPush } from '@/lib/pushNotificationService';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import PlayerProfile from '@/pages/PlayerProfile';

// Premium flat palette inspired by Telegram & standard dark chat UIs (matching MessagesDrawer & FriendsDrawer)
const AVATAR_COLORS = [
  'bg-[#f57c00]', // Warm Orange
  'bg-[#e91e63]', // Magenta / Pink
  'bg-[#0288d1]', // Sky Blue
  'bg-[#7b1fa2]', // Purple
  'bg-[#00897b]', // Teal
  'bg-[#e65100]', // Burnt Orange
  'bg-[#3949ab]', // Indigo
  'bg-[#d81b60]', // Rose Pink
  'bg-[#ef6c00]', // Deep Orange
  'bg-[#c2185b]', // Deep Magenta
];

const getAvatarBg = (name = '') => {
  if (!name) return 'bg-[#f57c00]';
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

const RealtimeUserWrapper = ({ initialUser, children }) => {
  const [user, setUser] = useState(initialUser);
  
  useEffect(() => {
    if (!initialUser?.id) return;
    let isCancelled = false;
    
    // Fetch fresh user profile
    supabase.from('users').select('*').eq('id', initialUser.id).maybeSingle().then(({ data }) => {
      if (!isCancelled && data) setUser(data);
    });

    const ch = supabase.channel(`user_rt_${initialUser.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'users',
        filter: `id=eq.${initialUser.id}`
      }, (payload) => {
        if (!isCancelled && payload.new) setUser(payload.new);
      })
      .subscribe();

    return () => {
      isCancelled = true;
      supabase.removeChannel(ch);
    };
  }, [initialUser?.id]);

  return children(user);
};

const scanStyle = `
@keyframes scanLine {
  0% { top: 0%; }
  50% { top: 100%; }
  100% { top: 0%; }
}
.animate-scan-line {
  animation: scanLine 2.5s ease-in-out infinite;
}
`;

export default function AddFriendDrawer({ children, user }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const [scannedProfile, setScannedProfile] = useState(null);
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [activeTab, setActiveTab] = useState('received');

  // Search state matching Chat list top-tier fluidity
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  const focusTimeoutRef = useRef(null);

  useEffect(() => {
    if (open) {
      window.dispatchEvent(new CustomEvent('bh-sheet-toggle', { detail: { open: true } }));
      setIsSearchOpen(false);
      setSearchQuery('');
    } else {
      window.dispatchEvent(new CustomEvent('bh-sheet-toggle', { detail: { open: false } }));
    }
  }, [open]);

  const handleCloseSearch = () => {
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    searchInputRef.current?.blur();
    setIsSearchOpen(false);
    setTimeout(() => {
      setSearchQuery('');
    }, 280);
  };

  const handleOpenSearch = () => {
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    setIsSearchOpen(true);
    focusTimeoutRef.current = setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 285);
  };

  const toggleSearch = () => {
    if (isSearchOpen) {
      handleCloseSearch();
    } else {
      handleOpenSearch();
    }
  };

  const handleScanClick = async () => {
    setQrModalTab('scan');
    try {
      const status = await Camera.checkPermissions();
      if (status.camera !== 'granted') {
        const reqStatus = await Camera.requestPermissions({ permissions: ['camera'] });
        if (reqStatus.camera !== 'granted') {
          alert('Camera permission is required to scan QR codes.');
          return;
        }
      }
    } catch (e) {
      console.log('Web environment or permission check failed, proceeding to scan...', e);
    }
    setQrModalOpen(true);
  };
  
  const [requestsReceived, setRequestsReceived] = useState([]);
  const [requestsSent, setRequestsSent] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [myIdsState, setMyIdsState] = useState([]);
  const [suggestionsRefreshing, setSuggestionsRefreshing] = useState(false);
  const [suggestionRefreshNonce, setSuggestionRefreshNonce] = useState(0);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrModalTab, setQrModalTab] = useState('scan');
  const [allUsersCache, setAllUsersCache] = useState([]);
  const [smartPoolCache, setSmartPoolCache] = useState([]);
  const [allRelationsCache, setAllRelationsCache] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open || !user?.id) return;

    let isMounted = true;

    const resolveMyIds = async () => {
      const base = new Set([
        user?.id,
        user?.auth_id,
        user?.uid,
        (user?.id === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : null),
        (user?.id === 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' ? '68ee96b7cabd2c2d7af587d1' : null),
      ].filter(Boolean));
      try {
        const authAlias = user?.auth_id;
        const emailAlias = (user?.email || '').trim().toLowerCase();
        if (authAlias || emailAlias) {
          let q = supabase.from('users').select('id, auth_id');
          if (authAlias && emailAlias) q = q.or(`auth_id.eq.${authAlias},email.ilike.${emailAlias}`);
          else if (authAlias) q = q.eq('auth_id', authAlias);
          else q = q.ilike('email', emailAlias);
          const { data: siblings } = await q.limit(10);
          (siblings || []).forEach(r => {
            if (r?.id) base.add(r.id);
            if (r?.auth_id) base.add(r.auth_id);
          });
        }
      } catch (_) {}
      return Array.from(base);
    };

    const loadAllFriendData = async () => {
      setLoading(true);
      try {
        const myIds = await resolveMyIds();
        if (!isMounted) return;
        setMyIdsState(myIds);
        const myIdsSet = new Set(myIds);

        // 1. Fetch ALL friendships involving any sibling ID of current user
        const orFilter = myIds.map(id => `user_id.eq.${id},friend_id.eq.${id}`).join(',');
        const { data: rels, error: relErr } = await supabase
          .from('friendships')
          .select('*')
          .or(orFilter);

        const allRels = (!relErr && Array.isArray(rels)) ? rels : [];
        if (!isMounted) return;
        setAllRelationsCache(allRels);

        const acceptedFriendIds = [];
        const pendingOtherIds = [];
        const excludedUserIds = new Set(myIds);
        (Array.isArray(user?.blocked_users) ? user.blocked_users : []).forEach(bid => excludedUserIds.add(bid));

        allRels.forEach(rel => {
          const otherId = myIdsSet.has(rel.user_id) ? rel.friend_id : rel.user_id;
          if (!otherId || myIdsSet.has(otherId)) return;
          excludedUserIds.add(otherId);
          if (rel.status?.toLowerCase() === 'accepted') {
            acceptedFriendIds.push(otherId);
          } else {
            pendingOtherIds.push(otherId);
          }
        });

        // 2. Fetch profiles for pending requests + smart signals in parallel
        const mutualCountMap = new Map();
        const coPlayerIds = new Set();

        const [pendingProfilesRes, mutualRelsRes, myRegsRes, activeUsersRes] = await Promise.all([
          pendingOtherIds.length > 0
            ? supabase
                .from('users')
                .select('id, auth_id, unique_id, ign, full_name, avatar_url, role, activity_status, last_active, is_banned')
                .or(`id.in.(${pendingOtherIds.slice(0, 30).join(',')}),auth_id.in.(${pendingOtherIds.slice(0, 30).join(',')})`)
            : Promise.resolve({ data: [] }),
          acceptedFriendIds.length > 0
            ? supabase
                .from('friendships')
                .select('user_id, friend_id')
                .eq('status', 'accepted')
                .or(acceptedFriendIds.slice(0, 20).map(fid => `user_id.eq.${fid},friend_id.eq.${fid}`).join(','))
                .limit(200)
            : Promise.resolve({ data: [] }),
          supabase
            .from('registrations')
            .select('tournament_id')
            .or(myIds.map(id => `user_id.eq.${id},team_leader_id.eq.${id}`).join(','))
            .order('created_date', { ascending: false })
            .limit(8),
          supabase
            .from('users')
            .select('id, auth_id, unique_id, ign, full_name, avatar_url, role, activity_status, last_active, level, total_matches, is_banned')
            .neq('id', user.id)
            .order('last_active', { ascending: false, nullsFirst: false })
            .limit(80)
        ]);

        if (!isMounted) return;

        // Build pending requests cleanly
        const pendingProfiles = pendingProfilesRes?.data || [];
        const pendingRecv = [];
        const pendingSent = [];
        allRels.forEach(rel => {
          if (rel.status?.toLowerCase() === 'accepted') return;
          const otherId = myIdsSet.has(rel.user_id) ? rel.friend_id : rel.user_id;
          if (!otherId || myIdsSet.has(otherId)) return;
          const otherUser = pendingProfiles.find(u => u.id === otherId)
            || pendingProfiles.find(u => u.auth_id === otherId)
            || { id: otherId, ign: 'Player', full_name: 'Player' };
          const enriched = { ...rel, otherUser };
          if (myIdsSet.has(rel.friend_id)) pendingRecv.push(enriched);
          else pendingSent.push(enriched);
        });
        setRequestsReceived(pendingRecv);
        setRequestsSent(pendingSent);

        // Process mutual friends signal (friends-of-friends)
        const acceptedSet = new Set(acceptedFriendIds);
        (mutualRelsRes?.data || []).forEach(r => {
          const uIsFriend = acceptedSet.has(r.user_id);
          const fIsFriend = acceptedSet.has(r.friend_id);
          if (uIsFriend && r.friend_id && !excludedUserIds.has(r.friend_id)) {
            mutualCountMap.set(r.friend_id, (mutualCountMap.get(r.friend_id) || 0) + 1);
          }
          if (fIsFriend && r.user_id && !excludedUserIds.has(r.user_id)) {
            mutualCountMap.set(r.user_id, (mutualCountMap.get(r.user_id) || 0) + 1);
          }
        });

        // Process tournament co-players signal
        const tourneyIds = Array.from(new Set((myRegsRes?.data || []).map(r => r.tournament_id).filter(Boolean)));
        if (tourneyIds.length > 0) {
          try {
            const { data: coRegs } = await supabase
              .from('registrations')
              .select('user_id, team_leader_id')
              .in('tournament_id', tourneyIds.slice(0, 6))
              .limit(120);
            (coRegs || []).forEach(r => {
              if (r.user_id && !excludedUserIds.has(r.user_id)) coPlayerIds.add(r.user_id);
              if (r.team_leader_id && !excludedUserIds.has(r.team_leader_id)) coPlayerIds.add(r.team_leader_id);
            });
          } catch (_) {}
        }

        // Fetch any mutual/co-player profiles missing from the activeUsers pool
        const activePool = activeUsersRes?.data || [];
        const activePoolIds = new Set(activePool.flatMap(u => [u.id, u.auth_id].filter(Boolean)));
        const priorityMissingIds = Array.from(new Set([
          ...mutualCountMap.keys(),
          ...coPlayerIds
        ])).filter(id => id && !excludedUserIds.has(id) && !activePoolIds.has(id)).slice(0, 25);

        let extraPriorityUsers = [];
        if (priorityMissingIds.length > 0) {
          try {
            const { data: pUsers } = await supabase
              .from('users')
              .select('id, auth_id, unique_id, ign, full_name, avatar_url, role, activity_status, last_active, level, total_matches, is_banned')
              .or(`id.in.(${priorityMissingIds.join(',')}),auth_id.in.(${priorityMissingIds.join(',')})`);
            if (Array.isArray(pUsers)) extraPriorityUsers = pUsers;
          } catch (_) {}
        }

        if (!isMounted) return;

        // Combine candidates, deduplicate, score and rank (Instagram/BGMI-style)
        const candidateMap = new Map();
        [...extraPriorityUsers, ...activePool].forEach(u => {
          if (!u?.id || u.is_banned) return;
          if (excludedUserIds.has(u.id) || (u.auth_id && excludedUserIds.has(u.auth_id))) return;
          if (!candidateMap.has(u.id)) candidateMap.set(u.id, u);
        });

        const nowMs = Date.now();
        const isGenericIgn = (val) => {
          const s = String(val || '').trim().toLowerCase();
          return !s || s === 'player' || s === 'user' || s.startsWith('player_') || s.startsWith('user_');
        };

        const scored = Array.from(candidateMap.values()).map(u => {
          const mutuals = (mutualCountMap.get(u.id) || 0) + (u.auth_id ? (mutualCountMap.get(u.auth_id) || 0) : 0);
          const isCoPlayer = coPlayerIds.has(u.id) || (u.auth_id && coPlayerIds.has(u.auth_id));
          const onlineNow = isUserOnline(u);
          const lastActMs = u.last_active ? new Date(u.last_active).getTime() : 0;
          const ageHours = lastActMs > 0 ? (nowMs - lastActMs) / (1000 * 60 * 60) : 9999;

          let score = 0;
          if (mutuals > 0) score += mutuals * 45;
          if (isCoPlayer) score += 30;
          if (onlineNow) score += 20;
          else if (ageHours <= 24) score += 14;
          else if (ageHours <= 168) score += 8;

          if (getUserAvatarUrl(u)) score += 10;
          if (!isGenericIgn(u.ign)) score += 8;
          if ((u.total_matches || 0) > 0 || (u.level || 0) > 1) score += 6;
          if (u.role === 'organiser' || u.role === 'admin') score += 5;

          // Subtle tie-breaking rotation so recommendations feel fresh on refresh/re-open
          score += Math.random() * 9;

          let suggestionReason = '';
          if (mutuals > 0) {
            suggestionReason = `${mutuals} mutual friend${mutuals > 1 ? 's' : ''}`;
          } else if (isCoPlayer) {
            suggestionReason = 'Played same tournament';
          } else if (onlineNow) {
            suggestionReason = 'Online now';
          } else if ((u.total_matches || 0) > 0) {
            suggestionReason = `${u.total_matches} match${u.total_matches > 1 ? 'es' : ''} played`;
          } else if (u.role === 'organiser') {
            suggestionReason = 'Tournament Organiser';
          }

          return { ...u, _score: score, suggestionReason };
        });

        scored.sort((a, b) => b._score - a._score);
        setSmartPoolCache(scored);
        setSuggestions(scored.slice(0, 25));

        setAllUsersCache(prev => {
          const combined = [...prev];
          [...pendingProfiles, ...scored].forEach(nu => {
            if (nu?.id && !combined.some(ex => ex.id === nu.id)) combined.push(nu);
          });
          return combined;
        });

        setLoading(false);
      } catch (err) {
        console.warn('[AddFriendDrawer] loadAllFriendData error:', err);
        if (isMounted) setLoading(false);
      }
    };

    loadAllFriendData();

    // Supabase Realtime subscription on friendships
    const channel = supabase.channel(`add_friend_drawer_rt_${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friendships'
      }, () => {
        loadAllFriendData();
      })
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [open, user?.id, user?.auth_id, user?.email, suggestionRefreshNonce]);

  // Keep suggestions immediately in sync if a relation changes locally
  useEffect(() => {
    if (!user || loading) return;
    const mySet = new Set(myIdsState.length > 0 ? myIdsState : [user.id, user.auth_id].filter(Boolean));
    const blocked = new Set(Array.isArray(user?.blocked_users) ? user.blocked_users : []);
    const relatedIds = new Set();
    allRelationsCache.forEach(r => {
      if (r.user_id && !mySet.has(r.user_id)) relatedIds.add(r.user_id);
      if (r.friend_id && !mySet.has(r.friend_id)) relatedIds.add(r.friend_id);
    });

    const filtered = smartPoolCache.filter(u =>
      !mySet.has(u.id) &&
      (!u.auth_id || !mySet.has(u.auth_id)) &&
      !blocked.has(u.id) &&
      !relatedIds.has(u.id) &&
      (!u.auth_id || !relatedIds.has(u.auth_id))
    ).slice(0, 25);

    setSuggestions(filtered);
  }, [smartPoolCache, allRelationsCache, myIdsState, user, loading]);

  const handleShuffleSuggestions = () => {
    setSuggestionsRefreshing(true);
    setSuggestionRefreshNonce(prev => prev + 1);
    setTimeout(() => setSuggestionsRefreshing(false), 600);
  };

  useEffect(() => {
    if (open && requestsReceived.length > 0) {
      try {
        const newIds = requestsReceived.map(r => r.id);
        const existing = JSON.parse(localStorage.getItem('viewed_requests') || '[]');
        const combined = [...new Set([...existing, ...newIds])];
        localStorage.setItem('viewed_requests', JSON.stringify(combined));
        window.dispatchEvent(new Event('requestsRead'));
      } catch(e) {}
    }
  }, [open, requestsReceived]);

  // Live Supabase User search by IGN, Full Name, or Unique ID
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length > 1) {
      const searchLive = async () => {
        try {
          const { data: matchedUsers } = await supabase
            .from('users')
            .select('id, auth_id, unique_id, ign, full_name, avatar_url, role')
            .neq('id', user?.id || '')
            .or(`ign.ilike.%${q}%,full_name.ilike.%${q}%,unique_id.ilike.%${q}%`)
            .limit(30);

          if (matchedUsers && matchedUsers.length > 0) {
            setAllUsersCache(prev => {
              const newUsers = [...prev];
              let added = false;
              matchedUsers.forEach(eu => {
                if (eu && !newUsers.some(u => u.id === eu.id)) {
                  newUsers.push(eu);
                  added = true;
                }
              });
              return added ? newUsers : prev;
            });
          }
        } catch (e) {
          console.error('[AddFriendDrawer] searchLive error:', e);
        }
      };
      const timer = setTimeout(() => searchLive(), 250);
      return () => clearTimeout(timer);
    }
  }, [searchQuery, user?.id]);

  const handleAccept = async (relId) => {
    try {
      // Find relation to know the other party
      const rel = allRelationsCache.find(r => r.id === relId);
      const mySet = new Set(myIdsState.length > 0 ? myIdsState : [user.id, user.auth_id].filter(Boolean));
      const otherId = rel ? (mySet.has(rel.user_id) ? rel.friend_id : rel.user_id) : null;

      await Friendship.update(relId, { status: 'accepted' });
      toast.success("Friend request accepted!");

      if (otherId) {
        sendFriendAcceptedPush({
          recipientId: otherId,
          senderName: user.ign || user.full_name || 'Player',
          senderAvatar: user.avatar_url || '',
          senderId: user.id
        }).catch(() => {});
      }
    } catch (e) { toast.error("Error accepting request"); }
  };

  const handleReject = async (relId) => {
    try {
      await Friendship.delete(relId);
      toast.success("Request removed");
    } catch (e) { toast.error("Error rejecting request"); }
  };

  const handleAddFriend = async (friendId) => {
    const mySet = new Set(myIdsState.length > 0 ? myIdsState : [user?.id, user?.auth_id].filter(Boolean));
    if (mySet.has(friendId)) {
      toast.error("You cannot send a friend request to yourself.");
      return;
    }
    const existing = allRelationsCache.find(r =>
      (mySet.has(r.user_id) && r.friend_id === friendId) ||
      (mySet.has(r.friend_id) && r.user_id === friendId)
    );
    if (existing) {
      if (existing.status?.toLowerCase() === 'accepted') toast.error("Already friends!");
      else toast.error("Request already pending!");
      return;
    }

    try {
      await Friendship.create({
        user_id: user.id,
        friend_id: friendId,
        status: 'pending'
      });
      toast.success("Friend request sent!");

      sendFriendRequestPush({
        recipientId: friendId,
        senderName: user.ign || user.full_name || 'Player',
        senderAvatar: user.avatar_url || '',
        senderId: user.id
      }).catch(() => {});
    } catch (e) {
      toast.error("Error sending request");
    }
  };

  const handleProfileClick = (target) => {
    setSelectedProfile(typeof target === 'object' ? target : { id: target });
  };

  const searchResults = searchQuery.trim() === "" ? [] : allUsersCache.filter(u =>
    u.id !== user?.id &&
    !(myIdsState.length > 0 && myIdsState.includes(u.id)) &&
    (
      (u.ign && u.ign.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (u.name && u.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (u.full_name && u.full_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (u.unique_id && u.unique_id.toLowerCase().includes(searchQuery.toLowerCase()))
    )
  ).slice(0, 25);

  // Ultra-Clean Chat List Row (Edge-to-Edge flat, no boxes, Telegram/MessagesDrawer style)
  const renderChatStyleRow = (targetUser, extraAction) => {
    const displayName = getUserDisplayName(targetUser);
    const uid = formatUserUid(targetUser);
    const initial = (displayName.charAt(0) || 'P').toUpperCase();
    const online = isUserOnline(targetUser);

    const mySet = new Set(myIdsState.length > 0 ? myIdsState : [user?.id, user?.auth_id].filter(Boolean));
    const relation = allRelationsCache.find(r =>
      (mySet.has(r.user_id) && (r.friend_id === targetUser.id || r.friend_id === targetUser.auth_id)) ||
      (mySet.has(r.friend_id) && (r.user_id === targetUser.id || r.user_id === targetUser.auth_id))
    );
    const isFriend = relation?.status?.toLowerCase() === 'accepted';
    const isPending = relation && !isFriend;
    const isSentByMe = isPending && mySet.has(relation?.user_id);

    return (
      <div 
        key={targetUser.id}
        onClick={() => handleProfileClick(targetUser)}
        className="w-full px-4 py-3 flex items-center gap-3.5 hover:bg-white/[0.04] active:bg-white/[0.08] transition-colors cursor-pointer select-none group"
      >
        {/* Left: Avatar - Ultra Clean Telegram/Chat style with vibrant fallbacks */}
        <div className="relative shrink-0">
          <Avatar className="w-12 h-12 rounded-full border-0 ring-0 shadow-none overflow-hidden">
            <AvatarImage src={getUserAvatarUrl(targetUser) || targetUser.avatar_url} className="object-cover w-full h-full" />
            <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-lg border-0 select-none`}>
              {initial}
            </AvatarFallback>
          </Avatar>
          {online && (
            <div className="absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-black bg-[#00e676]" />
          )}
        </div>

        {/* Middle: Details (Matching Chat typography) */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <p className="font-bold truncate text-[14.5px] leading-tight text-white group-hover:text-[#F35F03] transition-colors">
              {displayName}
            </p>
            {(targetUser.is_verified || targetUser.role === 'admin' || targetUser.role === 'organiser') && (
              <VerifiedBadge className="w-3.5 h-3.5 shrink-0" />
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate">
            <span className="font-mono text-[11.5px] text-zinc-500">UID: {uid}</span>
            {targetUser.suggestionReason && (
              <span className={`text-[11px] font-medium truncate ${
                targetUser.suggestionReason === 'Online now' ? 'text-[#00e676]' : 'text-[#F35F03]/90'
              }`}>
                • {targetUser.suggestionReason}
              </span>
            )}
          </div>
        </div>

        {/* Right: Instant Action Button */}
        <div className="shrink-0 pl-2" onClick={(e) => e.stopPropagation()}>
          {extraAction ? extraAction({ relation, isFriend, isPending, isSentByMe }) : (
            isFriend ? (
              <span className="px-3.5 py-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 text-xs font-bold flex items-center gap-1 min-w-[76px] justify-center">
                <Check className="w-3.5 h-3.5" /> Friends
              </span>
            ) : isPending && isSentByMe ? (
              <button
                type="button"
                onClick={() => handleReject(relation.id)}
                className="px-3.5 py-1.5 rounded-full border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white text-xs font-bold transition-all min-w-[76px] text-center cursor-pointer"
                title="Cancel request"
              >
                Requested
              </button>
            ) : isPending && !isSentByMe ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAccept(relation.id)}
                  className="px-3.5 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black transition-all active:scale-95 shadow-[0_0_10px_rgba(16,185,129,0.3)] cursor-pointer flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" /> Accept
                </button>
                <button
                  type="button"
                  onClick={() => handleReject(relation.id)}
                  className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 flex items-center justify-center transition-colors cursor-pointer"
                  title="Decline"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleAddFriend(targetUser.id)}
                className="px-3.5 py-1.5 rounded-full bg-[#F35F03] hover:bg-[#ff6f1a] text-white text-xs font-black transition-all active:scale-95 shadow-[0_0_14px_rgba(243,95,3,0.35)] cursor-pointer flex items-center gap-1.5 min-w-[76px] justify-center whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5 text-white shrink-0" />
                <span>Add Friend</span>
              </button>
            )
          )}
        </div>
      </div>
    );
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {children}
      </SheetTrigger>
      
      <SheetContent 
        side="right" 
        className="w-full sm:w-[460px] sm:max-w-md h-full bg-black border-l border-white/10 p-0 flex flex-col gap-0 overflow-hidden [&>button]:hidden shadow-2xl z-[700] pointer-events-auto"
      >
        {/* 1. Header Bar: h-14, Pure Black, with Horizontal Sliding Search Bar matching MessagesDrawer */}
        <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 relative overflow-hidden border-b border-white/5">
          {/* Left: Back Button */}
          <div className="flex items-center shrink-0 z-10">
            <SheetClose asChild>
              <button 
                type="button"
                onClick={() => setOpen(false)}
                className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                title="Close"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            </SheetClose>
          </div>

          {/* Middle: Title & Sliding Search Bar expanding from Search Button towards Left */}
          <div className="flex-1 relative flex items-center h-full mx-2 overflow-hidden">
            {/* Base Title */}
            <div 
              className="flex items-center gap-2 select-none"
              style={{
                opacity: isSearchOpen ? 0 : 1,
                transform: isSearchOpen ? 'translateX(-8px)' : 'translateX(0px)',
                transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
                pointerEvents: isSearchOpen ? 'none' : 'auto'
              }}
            >
              <UserPlus className="w-5 h-5 text-[#F35F03] shrink-0" />
              <SheetTitle className="text-base font-black text-white uppercase tracking-wider truncate m-0 p-0">
                ADD FRIEND
              </SheetTitle>
            </div>

            {/* Sliding Search Bar */}
            <div 
              className="absolute inset-y-2.5 left-0 right-0 flex items-center bg-[#0e0e11] hover:bg-[#141418] focus-within:bg-[#141418] border border-white/15 focus-within:border-[#F35F03] rounded-full overflow-hidden shadow-lg z-20"
              style={{
                clipPath: isSearchOpen ? 'inset(0 0 0 0% round 9999px)' : 'inset(0 0 0 100% round 9999px)',
                opacity: isSearchOpen ? 1 : 0,
                pointerEvents: isSearchOpen ? 'auto' : 'none',
                transition: 'clip-path 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out',
                willChange: 'clip-path, opacity'
              }}
            >
              <Search className="w-3.5 h-3.5 text-[#F35F03] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by Username or UID..."
                className="w-full h-full bg-transparent pl-8 pr-8 text-xs text-white placeholder:text-zinc-500 outline-none"
              />
              {searchQuery && (
                <button 
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus({ preventScroll: true });
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title="Clear text"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right: Search Toggle Button + Scanner Button */}
          <div className="flex items-center gap-2 shrink-0 z-10">
            <button
              type="button"
              onClick={toggleSearch}
              className={`w-9 h-9 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 ${
                isSearchOpen
                  ? 'text-white border-white/20 bg-zinc-800'
                  : 'text-zinc-400 hover:text-white border-white/10 bg-zinc-900/90 hover:bg-zinc-800'
              }`}
              title={isSearchOpen ? "Close search" : "Search"}
            >
              <Search 
                className={`w-4 h-4 absolute transition-all duration-200 ease-out ${
                  isSearchOpen 
                    ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                    : 'opacity-100 rotate-0 scale-100'
                }`} 
              />
              <X 
                className={`w-4 h-4 absolute transition-all duration-200 ease-out ${
                  isSearchOpen 
                    ? 'opacity-100 rotate-0 scale-100 text-white' 
                    : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                }`} 
              />
            </button>

            <button 
              type="button"
              onClick={handleScanClick}
              className="w-9 h-9 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
              title="Scan QR Code"
            >
              <ScanLine className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2. Unified Triple-Tabs (Flush directly under header) */}
        <div className="grid grid-cols-3 bg-black shrink-0 relative border-b border-white/[0.08]">
          <button
            type="button"
            onClick={() => setActiveTab('received')}
            className={`py-3 text-center text-xs font-bold tracking-wide transition-colors relative cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'received' ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span>RECEIVED</span>
            <span className="text-[11px] font-bold text-zinc-400">{requestsReceived.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sent')}
            className={`py-3 text-center text-xs font-bold tracking-wide transition-colors relative cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'sent' ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span>SENT</span>
            <span className="text-[11px] font-bold text-zinc-400">{requestsSent.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('suggestions')}
            className={`py-3 text-center text-xs font-bold tracking-wide transition-colors relative cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'suggestions' ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span>SUGGESTIONS</span>
          </button>

          {/* Pure GPU-accelerated active tab indicator bar */}
          <div 
            className="absolute -bottom-[1px] left-0 w-1/3 h-[2px] bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.5)] transition-transform duration-200 ease-out will-change-transform pointer-events-none"
            style={{
              transform: activeTab === 'received' 
                ? 'translateX(0%)' 
                : activeTab === 'sent' 
                  ? 'translateX(100%)' 
                  : 'translateX(200%)'
            }}
          />
        </div>

        {/* 3. Edge-to-Edge Chat List Style (Zero boxes, Telegram/MessagesDrawer style) */}
        <div className="flex-1 overflow-y-auto scrollbar-none bg-black">
          {searchQuery.trim() !== "" ? (
            <div>
              <div className="px-4 py-2 border-b border-white/5 bg-zinc-950/40">
                <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Search Results</h3>
              </div>
              {searchResults.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                  <div className="w-14 h-14 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-3">
                    <Search className="w-6 h-6 text-zinc-500" />
                  </div>
                  <p className="font-bold text-white text-sm mb-1">No users found</p>
                  <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                    Try searching with exact username or BattleHub UID.
                  </p>
                </div>
              ) : (
                searchResults.map(s => (
                  <RealtimeUserWrapper key={s.id} initialUser={s}>
                    {(realtimeUser) => renderChatStyleRow(realtimeUser)}
                  </RealtimeUserWrapper>
                ))
              )}
            </div>
          ) : (
            <div>
              {/* Tab: Received */}
              {activeTab === 'received' && (
                <div>
                  {loading ? (
                    <div>
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div key={i} className="px-4 py-3 flex items-center gap-3.5 animate-pulse">
                          <div className="w-12 h-12 rounded-full bg-zinc-900 shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-4 bg-zinc-900 rounded w-1/3" />
                            <div className="h-3 bg-zinc-900/60 rounded w-1/2" />
                          </div>
                          <div className="w-16 h-7 rounded-full bg-zinc-900 shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : requestsReceived.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                      <div className="w-14 h-14 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-3">
                        <UserPlus className="w-6 h-6 text-zinc-500" />
                      </div>
                      <p className="font-bold text-white text-sm mb-1">No pending requests</p>
                      <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                        Incoming friend requests from other players will appear here.
                      </p>
                    </div>
                  ) : (
                    requestsReceived.map(req => (
                      <RealtimeUserWrapper key={req.id} initialUser={req.otherUser}>
                        {(realtimeUser) => renderChatStyleRow(realtimeUser, () => (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAccept(req.id)}
                              className="px-3.5 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black transition-all active:scale-95 shadow-[0_0_10px_rgba(16,185,129,0.3)] cursor-pointer flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" /> Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReject(req.id)}
                              className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 flex items-center justify-center transition-colors cursor-pointer"
                              title="Decline"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </RealtimeUserWrapper>
                    ))
                  )}
                </div>
              )}

              {/* Tab: Sent */}
              {activeTab === 'sent' && (
                <div>
                  {loading ? (
                    <div>
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div key={i} className="px-4 py-3 flex items-center gap-3.5 animate-pulse">
                          <div className="w-12 h-12 rounded-full bg-zinc-900 shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-4 bg-zinc-900 rounded w-1/3" />
                            <div className="h-3 bg-zinc-900/60 rounded w-1/2" />
                          </div>
                          <div className="w-16 h-7 rounded-full bg-zinc-900 shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : requestsSent.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                      <div className="w-14 h-14 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-3">
                        <Clock className="w-6 h-6 text-zinc-500" />
                      </div>
                      <p className="font-bold text-white text-sm mb-1">No requests sent</p>
                      <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                        Requests you send to other players will show here until accepted.
                      </p>
                    </div>
                  ) : (
                    requestsSent.map(req => (
                      <RealtimeUserWrapper key={req.id} initialUser={req.otherUser}>
                        {(realtimeUser) => renderChatStyleRow(realtimeUser, () => (
                          <button
                            type="button"
                            onClick={() => handleReject(req.id)}
                            className="px-3.5 py-1.5 rounded-full border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white text-xs font-bold transition-all min-w-[76px] text-center cursor-pointer"
                            title="Cancel request"
                          >
                            Cancel
                          </button>
                        ))}
                      </RealtimeUserWrapper>
                    ))
                  )}
                </div>
              )}

              {/* Tab: Suggestions */}
              {activeTab === 'suggestions' && (
                <div>
                  {!loading && suggestions.length > 0 && (
                    <div className="px-4 py-2 border-b border-white/[0.06] bg-zinc-950/60 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Recommended For You</span>
                      <button
                        type="button"
                        onClick={handleShuffleSuggestions}
                        className="flex items-center gap-1 text-[11px] font-bold text-[#F35F03] hover:text-[#ff7a29] cursor-pointer transition-colors"
                      >
                        <RefreshCw className={`w-3 h-3 ${suggestionsRefreshing ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                      </button>
                    </div>
                  )}
                  {loading ? (
                    <div>
                      {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div key={i} className="px-4 py-3 flex items-center gap-3.5 animate-pulse">
                          <div className="w-12 h-12 rounded-full bg-zinc-900 shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-4 bg-zinc-900 rounded w-1/3" />
                            <div className="h-3 bg-zinc-900/60 rounded w-1/2" />
                          </div>
                          <div className="w-16 h-7 rounded-full bg-zinc-900 shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : suggestions.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                      <div className="w-14 h-14 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-3">
                        <UserPlus className="w-6 h-6 text-zinc-500" />
                      </div>
                      <p className="font-bold text-white text-sm mb-1">No suggestions available</p>
                      <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                        Search for friends by username or BattleHub UID using the search button above.
                      </p>
                    </div>
                  ) : (
                    suggestions.map(s => renderChatStyleRow(s))
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Unified Scanner & My QR Modal */}
        {qrModalOpen && (
          <div className="absolute inset-0 bg-black z-50 flex flex-col">
            {/* Modal Header */}
            <div className="h-14 bg-black px-4 flex items-center justify-between border-b border-white/[0.08] relative z-10 shrink-0">
              <button 
                type="button"
                onClick={() => setQrModalOpen(false)}
                className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                title="Back"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2">
                {qrModalTab === 'scan' ? (
                  <>
                    <ScanLine className="w-5 h-5 text-[#F35F03]" />
                    <h2 className="text-base font-black tracking-wider text-white uppercase m-0">Scan QR Code</h2>
                  </>
                ) : (
                  <>
                    <QrCode className="w-5 h-5 text-[#F35F03]" />
                    <h2 className="text-base font-black tracking-wider text-white uppercase m-0">My QR Code</h2>
                  </>
                )}
              </div>
              <div className="w-9" />
            </div>

            {/* Modal Content */}
            {qrModalTab === 'scan' ? (
              <div className="flex-1 relative bg-black flex flex-col items-center justify-start pt-6 sm:pt-8 p-4 min-h-0 overflow-y-auto">
                <div className="w-[250px] h-[250px] sm:w-[270px] sm:h-[270px] rounded-3xl overflow-hidden relative shadow-[0_0_50px_rgba(243,95,3,0.2)] ring-4 ring-[#F35F03]/30 ring-offset-4 ring-offset-black shrink-0">
                  <CustomScanner 
                    onScan={async (result) => {
                      if (result && result.length > 0) {
                        const scannedUid = result[0].rawValue.trim();
                        setQrModalOpen(false);
                        
                        let foundUser = allUsersCache.find(u => u.unique_id?.toUpperCase() === scannedUid.toUpperCase());
                        
                        if (!foundUser) {
                          try {
                             const fetched = await User.filter({ unique_id: scannedUid.toUpperCase() }).catch(() => []);
                             if (fetched.length > 0) foundUser = fetched[0];
                          } catch(e) {}
                        }
                        
                        if (foundUser) {
                          setScannedProfile(foundUser);
                        } else {
                          setSearchQuery(scannedUid);
                          setIsSearchOpen(true);
                          toast.error("User not found directly, checking search...");
                        }
                      }
                    }}
                    onError={(error) => {
                      console.error("Scanner Error:", error);
                    }}
                  />
                  
                  {/* Custom Corner Accents in Brand Orange */}
                  <div className="absolute inset-0 pointer-events-none z-10">
                    <div className="absolute top-0 left-0 w-10 h-10 border-t-4 border-l-4 border-[#F35F03] rounded-tl-2xl" />
                    <div className="absolute top-0 right-0 w-10 h-10 border-t-4 border-r-4 border-[#F35F03] rounded-tr-2xl" />
                    <div className="absolute bottom-0 left-0 w-10 h-10 border-b-4 border-l-4 border-[#F35F03] rounded-bl-2xl" />
                    <div className="absolute bottom-0 right-0 w-10 h-10 border-b-4 border-r-4 border-[#F35F03] rounded-br-2xl" />
                    <div className="absolute left-4 right-4 h-0.5 bg-[#F35F03] shadow-[0_0_15px_#F35F03] animate-scan-line" />
                  </div>
                </div>
                
                <div className="mt-5 text-center px-6 shrink-0">
                  <p className="text-white font-bold tracking-wider mb-1 text-sm uppercase">SCAN TO ADD FRIEND</p>
                  <p className="text-zinc-500 text-xs max-w-[250px] mx-auto leading-relaxed">
                    Align your friend's QR code within the frame above.
                  </p>
                </div>

                {/* Tab Switcher directly below content */}
                <div className="mt-5 flex justify-center shrink-0">
                  <div className="flex items-center bg-zinc-900 border border-white/10 rounded-full p-1 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => setQrModalTab('scan')}
                      className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                        qrModalTab === 'scan' ? 'bg-[#F35F03] text-black shadow-md' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <ScanLine className="w-3.5 h-3.5" />
                      <span>Scan QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrModalTab('myqr')}
                      className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                        qrModalTab === 'myqr' ? 'bg-[#F35F03] text-black shadow-md' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>My QR Code</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 relative bg-black flex flex-col items-center justify-start pt-4 sm:pt-6 p-4 min-h-0 overflow-y-auto">
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <Avatar className="w-14 h-14 border-2 border-[#F35F03]/40 shadow-[0_0_20px_rgba(243,95,3,0.25)]">
                    <AvatarImage src={user?.avatar_url} className="object-cover" />
                    <AvatarFallback className="bg-zinc-800 text-white font-bold text-lg">{user?.ign?.[0] || 'U'}</AvatarFallback>
                  </Avatar>
                  <div className="text-center mt-0.5">
                    <p className="font-black text-lg text-white tracking-wider leading-tight">{user?.ign || user?.name || 'Player'}</p>
                    <p className="text-zinc-400 font-mono text-xs mt-0.5">UID: {user?.unique_id}</p>
                  </div>
                </div>

                {/* Beautiful White Rounded QR Card with 20px padding (p-5) */}
                <div className="bg-white p-5 rounded-3xl shadow-[0_0_40px_rgba(243,95,3,0.25)] shrink-0 my-3">
                  <QRCodeSVG 
                    value={user?.unique_id || ""} 
                    size={175}
                    level="H"
                  />
                </div>

                <p className="text-zinc-500 text-xs max-w-[260px] text-center leading-relaxed shrink-0">
                  Let your friends scan this QR code to instantly send you a friend request.
                </p>

                {/* Tab Switcher directly below content */}
                <div className="mt-4 flex justify-center shrink-0">
                  <div className="flex items-center bg-zinc-900 border border-white/10 rounded-full p-1 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => setQrModalTab('scan')}
                      className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                        qrModalTab === 'scan' ? 'bg-[#F35F03] text-black shadow-md' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <ScanLine className="w-3.5 h-3.5" />
                      <span>Scan QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrModalTab('myqr')}
                      className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                        qrModalTab === 'myqr' ? 'bg-[#F35F03] text-black shadow-md' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>My QR Code</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

                {/* Scanned Profile Nested Sheet */}
        <Sheet open={!!scannedProfile} onOpenChange={(val) => !val && setScannedProfile(null)}>
          <SheetContent className="bg-black border-l border-white/10 p-0 flex flex-col w-full sm:max-w-md z-[800]">
            <div className="h-14 bg-black px-4 flex items-center justify-between border-b border-white/[0.08]">
              <SheetTitle className="text-base font-black tracking-wider text-white uppercase m-0">Player Found</SheetTitle>
              <SheetClose asChild>
                <button 
                  type="button"
                  className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </SheetClose>
            </div>
            <div className="flex-1 flex flex-col items-center justify-center p-6 space-y-6">
              <Avatar className="w-24 h-24 border-2 border-[#F35F03]/40 shadow-[0_0_25px_rgba(243,95,3,0.25)]">
                <AvatarImage src={scannedProfile?.avatar_url} className="object-cover" />
                <AvatarFallback className="bg-zinc-800 text-white font-bold text-2xl">{scannedProfile?.ign?.[0] || 'P'}</AvatarFallback>
              </Avatar>
              <div className="text-center w-full">
                <p className="font-black text-2xl text-white tracking-wider">{scannedProfile?.ign || scannedProfile?.name || scannedProfile?.full_name}</p>
                <p className="text-[#F35F03] font-mono text-sm mt-1">UID: {scannedProfile?.unique_id}</p>
                
                {(() => {
                  if (scannedProfile?.id === user?.id) {
                    return (
                      <div className="w-full bg-zinc-900 border border-white/10 text-zinc-400 font-bold py-3 px-4 rounded-full flex items-center justify-center gap-2 mt-6">
                        <Check className="w-5 h-5" />
                        YOUR ACCOUNT
                      </div>
                    );
                  }
                  const relation = allRelationsCache.find(r => 
                    (r.user_id === user?.id && r.friend_id === scannedProfile?.id) ||
                    (r.friend_id === user?.id && r.user_id === scannedProfile?.id)
                  );
                  if (relation?.status?.toLowerCase() === 'accepted') {
                    return (
                      <div className="w-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-bold py-3 px-4 rounded-full flex items-center justify-center gap-2 mt-6">
                        <Check className="w-5 h-5" />
                        ALREADY FRIENDS
                      </div>
                    );
                  }
                  if (relation && relation?.status?.toLowerCase() !== 'accepted') {
                    return (
                      <div className="w-full bg-amber-500/15 border border-amber-500/30 text-amber-400 font-bold py-3 px-4 rounded-full flex items-center justify-center gap-2 mt-6">
                        <Check className="w-5 h-5" />
                        REQUEST PENDING
                      </div>
                    );
                  }
                  return (
                    <button 
                      type="button"
                      onClick={() => {
                        handleAddFriend(scannedProfile?.id);
                        setScannedProfile(null);
                      }}
                      className="w-full bg-[#F35F03] hover:bg-[#ff6f1a] text-black font-black py-3 px-4 rounded-full transition-all shadow-[0_0_20px_rgba(243,95,3,0.35)] flex items-center justify-center gap-2 mt-6 cursor-pointer active:scale-95"
                    >
                      <UserPlus className="w-5 h-5" />
                      SEND FRIEND REQUEST
                    </button>
                  );
                })()}
              </div>
            </div>
          </SheetContent>
        </Sheet>

        {/* Full Player Profile Nested Slider */}
        <Sheet open={!!selectedProfile} onOpenChange={(val) => !val && setSelectedProfile(null)}>
          <SheetContent 
            side="right"
            overlayClassName="z-[750]"
            className="bg-black border-l border-white/10 p-0 flex flex-col w-full max-w-full sm:max-w-full md:max-w-full overflow-hidden z-[800]"
            onInteractOutside={(e) => e.preventDefault()}
          >
            {selectedProfile && (
              <PlayerProfile 
                inlineUid={selectedProfile.id || selectedProfile} 
                isDrawer={true} 
                onClose={() => setSelectedProfile(null)} 
              />
            )}
          </SheetContent>
        </Sheet>
      </SheetContent>
      <style>{scanStyle}</style>
    </Sheet>
  );
}
