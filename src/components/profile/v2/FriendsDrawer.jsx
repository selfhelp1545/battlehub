import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { 
  Sheet, 
  SheetContent, 
  SheetHeader, 
  SheetTitle, 
  SheetTrigger,
  SheetClose
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Friendship, User } from '@/api/entities';
import { 
  Search, 
  Users, 
  UserPlus, 
  X, 
  ChevronLeft, 
  MoreVertical,
  User as UserIcon,
  Copy,
  Check,
  Trophy,
  Swords,
  Gamepad2,
  MessageSquare
} from 'lucide-react';
import { toast } from 'sonner';
import PlayerProfile from "@/pages/PlayerProfile";
import { isUserOnline, formatUserUid, getUserDisplayName, getUserAvatarUrl } from '@/lib/utils';
import { supabase } from '@/lib/supabaseClient';
import AddFriendDrawer from './AddFriendDrawer';
import { DirectChatWrapper } from './MessagesDrawer';
import VerifiedBadge from '@/components/ui/VerifiedBadge';

// Premium flat palette inspired by Telegram & standard dark chat UIs (matching MessagesDrawer)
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

export default function FriendsDrawer({ children, user, isMe = true, open: controlledOpen, onOpenChange }) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (val) => {
    if (controlledOpen === undefined) setInternalOpen(val);
    onOpenChange?.(val);
  };
  const navigate = useNavigate();
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [activeChatFriend, setActiveChatFriend] = useState(null);
  const [profileInitialPanel, setProfileInitialPanel] = useState(null);
  const [infoFriend, setInfoFriend] = useState(null);
  const [isInfoSheetOpen, setIsInfoSheetOpen] = useState(false);
  const [friendStats, setFriendStats] = useState({
    tournamentsPlayed: 0,
    wins: 0,
    currentlyRegistered: 0,
    loading: false
  });
  const [copiedKey, setCopiedKey] = useState(null);

  const handleOpenFriendInfo = (otherUser) => {
    if (!otherUser) return;
    setInfoFriend(otherUser);
    setIsInfoSheetOpen(false);
    setTimeout(() => {
      setIsInfoSheetOpen(true);
    }, 20);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsInfoSheetOpen(true);
      });
    });
    loadFriendDetailedStats(otherUser);
  };

  const handleCloseFriendSheet = () => {
    setIsInfoSheetOpen(false);
    setTimeout(() => {
      setInfoFriend(null);
    }, 260);
  };

  const handleCopy = (text, key) => {
    if (!text || text === '-') return;
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text);
      } else {
        const el = document.createElement('textarea');
        el.value = text;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedKey(key);
      toast.success(`Copied ${key === 'bh' ? 'BH ID' : 'IG UID'}!`);
      setTimeout(() => {
        setCopiedKey(null);
      }, 2000);
    } catch (err) {
      toast.error('Failed to copy');
    }
  };

  const loadFriendDetailedStats = async (friendUser) => {
    if (!friendUser?.id) return;
    setFriendStats({ tournamentsPlayed: 0, wins: 0, currentlyRegistered: 0, loading: true });
    try {
      const targetId = friendUser.id;
      const targetAuthId = friendUser.auth_id || targetId;

      // 1. Fetch fresh user details (game_uid, unique_id)
      const { data: latestUser } = await supabase
        .from('users')
        .select('id, auth_id, ign, full_name, avatar_url, unique_id, game_uid, ff_uid, role, activity_status, last_active')
        .or(`id.eq.${targetId},auth_id.eq.${targetId}`)
        .maybeSingle();

      if (latestUser) {
        setInfoFriend(prev => prev ? ({ ...prev, ...latestUser }) : latestUser);
      }

      // 2. Query tournament leaderboard for wins and matches played
      let wins = 0;
      let playedMatches = 0;
      const { data: lbData } = await supabase
        .from('tournament_leaderboard')
        .select('wins, matches_played')
        .or(`user_id.eq.${targetId},user_id.eq.${targetAuthId}`);

      if (lbData && lbData.length > 0) {
        lbData.forEach(entry => {
          wins += (entry.wins || 0);
          playedMatches += (entry.matches_played || 1);
        });
      }

      // 3. Query registrations for tournament count and active status
      const { data: regsData } = await supabase
        .from('registrations')
        .select('id, tournament_id, status, wins')
        .or(`team_leader_id.eq.${targetId},team_leader_id.eq.${targetAuthId}`);

      const { data: tourneyRegs } = await supabase
        .from('tournament_registrations')
        .select('id, tournament_id')
        .or(`user_id.eq.${targetId},user_id.eq.${targetAuthId}`);

      const allRegTourneyIds = new Set();
      (regsData || []).forEach(r => {
        if (r.tournament_id) allRegTourneyIds.add(r.tournament_id);
        if (r.wins && !lbData?.length) wins += (r.wins || 0);
      });
      (tourneyRegs || []).forEach(r => {
        if (r.tournament_id) allRegTourneyIds.add(r.tournament_id);
      });

      const totalTourneysCount = Math.max(playedMatches, allRegTourneyIds.size);

      // 4. Active/registered tournaments (not completed or cancelled)
      let activeCount = 0;
      if (allRegTourneyIds.size > 0) {
        const { data: activeTourneys } = await supabase
          .from('tournaments')
          .select('id, status')
          .in('id', Array.from(allRegTourneyIds).slice(0, 30))
          .neq('status', 'Completed')
          .neq('status', 'Cancelled');

        activeCount = activeTourneys?.length || 0;
      }

      setFriendStats({
        tournamentsPlayed: totalTourneysCount,
        wins: wins,
        currentlyRegistered: activeCount,
        loading: false
      });
    } catch (err) {
      console.error("Error loading friend detailed stats:", err);
      setFriendStats({ tournamentsPlayed: 0, wins: 0, currentlyRegistered: 0, loading: false });
    }
  };
  
  // Data states
  const activeUserId = user?.id || 'me';
  const CACHE_VER = 'v6';
  const [friends, setFriends] = useState(() => {
    try {
      const ver = localStorage.getItem(`bh_friends_cache_${activeUserId}_ver`);
      if (ver !== CACHE_VER) {
        localStorage.removeItem(`bh_friends_cache_${activeUserId}`);
        return [];
      }
      const c = localStorage.getItem(`bh_friends_cache_${activeUserId}`) || localStorage.getItem("bh_friends_cache_me");
      if (c) {
        const parsed = JSON.parse(c);
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (parsed.some(f => f.otherUser?.ign === 'BattleHub Player' || f.otherUser?.ign === 'Player')) {
            localStorage.removeItem(`bh_friends_cache_${activeUserId}`);
            localStorage.removeItem("bh_friends_cache_me");
            return [];
          }
          return parsed;
        }
      }
    } catch {}
    return [];
  });
  const [loading, setLoading] = useState(() => friends.length === 0);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | ONLINE
  const searchInputRef = useRef(null);
  const focusTimeoutRef = useRef(null);

  // Search Open/Close Handlers for Top-Tier 120 FPS Fluidity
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

  useEffect(() => {
    if (!open) {
      handleCloseSearch();
    }
  }, [open]);

  useEffect(() => {
    let isMounted = true;

    const resolveMyIds = async () => {
      const baseIds = new Set([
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
          let siblingQuery = supabase.from('users').select('id, auth_id, unique_id');
          if (authAlias && emailAlias) {
            siblingQuery = siblingQuery.or(`auth_id.eq.${authAlias},email.ilike.${emailAlias}`);
          } else if (authAlias) {
            siblingQuery = siblingQuery.eq('auth_id', authAlias);
          } else {
            siblingQuery = siblingQuery.ilike('email', emailAlias);
          }
          const { data: siblings } = await siblingQuery.limit(10);
          (siblings || []).forEach(row => {
            if (row?.id) baseIds.add(row.id);
            if (row?.auth_id) baseIds.add(row.auth_id);
          });
        }
      } catch (_) {}

      return Array.from(baseIds);
    };

    const fetchUserDetails = async (friendships, resolvedMyIds) => {
      if (!isMounted) return;
      const myIds = new Set(resolvedMyIds || [user?.id, user?.auth_id, user?.uid].filter(Boolean));

      const getFriendId = (f) => {
        if (myIds.has(f.user_id) && !myIds.has(f.friend_id)) return f.friend_id;
        if (myIds.has(f.friend_id) && !myIds.has(f.user_id)) return f.user_id;
        return f.user_id === user.id ? f.friend_id : f.user_id;
      };

      const newFriendsMap = new Map();
      friendships.forEach(f => {
        const otherId = getFriendId(f);
        if (otherId && !myIds.has(otherId) && !newFriendsMap.has(otherId)) {
          newFriendsMap.set(otherId, {
            ...f,
            friendId: otherId,
            hasProfile: false,
            otherUser: { id: otherId, ign: 'Player', full_name: 'Player', avatar_url: '' },
            richStatus: 'OFFLINE'
          });
        }
      });

      const otherIds = Array.from(newFriendsMap.keys());
      const chunks = [];
      for (let i = 0; i < otherIds.length; i += 15) chunks.push(otherIds.slice(i, i + 15));

      let usersFetchOk = true;
      await Promise.all(chunks.map(async (chunk) => {
        if (chunk.length === 0) return;
        try {
          const cleanChunk = chunk.map(id => String(id).replace(/[(),]/g, ''));
          const { data: usersData, error: uErr } = await supabase
            .from('users')
            .select('id, auth_id, ign, full_name, avatar_url, unique_id, game_uid, ff_uid, role, activity_status, last_active')
            .or(`id.in.(${cleanChunk.join(',')}),auth_id.in.(${cleanChunk.join(',')})`);
          if (uErr) usersFetchOk = false;

          // Pass 1: exact id matches first (prevents shared auth_id from overwriting a distinct user row)
          (usersData || []).forEach(otherUser => {
            let realStatus = 'OFFLINE';
            if (otherUser.activity_status === 'In Match') realStatus = 'IN_MATCH';
            else if (isUserOnline(otherUser)) realStatus = 'ONLINE';

            for (const [key, current] of newFriendsMap.entries()) {
              if (current.friendId === otherUser.id) {
                const resolvedName = getUserDisplayName(otherUser);
                newFriendsMap.set(key, {
                  ...current,
                  hasProfile: true,
                  otherUser: {
                    ...current.otherUser,
                    ...otherUser,
                    ign: resolvedName || otherUser.ign || otherUser.full_name || 'Player'
                  },
                  richStatus: realStatus
                });
              }
            }
          });

          // Pass 2: fallback match by auth_id only for entries not yet matched by primary id
          (usersData || []).forEach(otherUser => {
            let realStatus = 'OFFLINE';
            if (otherUser.activity_status === 'In Match') realStatus = 'IN_MATCH';
            else if (isUserOnline(otherUser)) realStatus = 'ONLINE';

            for (const [key, current] of newFriendsMap.entries()) {
              if (!current.hasProfile && current.friendId === otherUser.auth_id) {
                const resolvedName = getUserDisplayName(otherUser);
                newFriendsMap.set(key, {
                  ...current,
                  hasProfile: true,
                  otherUser: {
                    ...current.otherUser,
                    ...otherUser,
                    ign: resolvedName || otherUser.ign || otherUser.full_name || 'Player'
                  },
                  richStatus: realStatus
                });
              }
            }
          });
        } catch(e) {
          usersFetchOk = false;
          console.error("Error fetching friends chunk:", e);
        }
      }));

      if (isMounted) {
        // Filter out ghost friendships whose users no longer exist & deduplicate by canonical user ID
        const deduped = new Map();
        for (const f of newFriendsMap.values()) {
          if (usersFetchOk && !f.hasProfile) continue;
          const canonId = f.otherUser?.id || f.friendId;
          if (!canonId || myIds.has(canonId)) continue;
          if (!deduped.has(canonId)) {
            deduped.set(canonId, f);
          }
        }

        const friendList = Array.from(deduped.values()).sort((a, b) => {
          const rank = (s) => (s === 'ONLINE' || s === 'IN_MATCH' ? 0 : 1);
          if (rank(a.richStatus) !== rank(b.richStatus)) return rank(a.richStatus) - rank(b.richStatus);
          return String(getUserDisplayName(a.otherUser)).localeCompare(String(getUserDisplayName(b.otherUser)));
        });

        setFriends(friendList);
        setLoading(false);
        try {
          localStorage.setItem(`bh_friends_cache_${activeUserId}`, JSON.stringify(friendList));
          localStorage.setItem(`bh_friends_cache_${activeUserId}_ver`, CACHE_VER);
          localStorage.setItem('bh_friends_cache_me', JSON.stringify(friendList));
          localStorage.setItem('bh_friends_cache_me_ver', CACHE_VER);
        } catch {}
      }
    };

    if (!user || !open) return;
    // Only show loading if we have no cached friends
    setLoading(prev => friends.length === 0 ? true : false);

    const loadFriendsFromSupabase = async () => {
      const uId = user?.id;
      if (!uId) return;

      try {
        const allMyIds = await resolveMyIds();
        const orFilter = allMyIds.map(id => `user_id.eq.${id},friend_id.eq.${id}`).join(',');
        const { data: friendships, error } = await supabase
          .from('friendships')
          .select('*')
          .or(orFilter)
          .eq('status', 'accepted');

        if (!error && friendships) {
          fetchUserDetails(friendships, allMyIds);
        } else {
          setLoading(false);
        }
      } catch (err) {
        console.warn('FriendsDrawer load error:', err);
        setLoading(false);
      }
    };

    loadFriendsFromSupabase();

    // Supabase Realtime subscription on friendships so newly accepted friends show instantly
    const channel = supabase.channel(`friends_drawer_rt_${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friendships'
      }, () => {
        loadFriendsFromSupabase();
      })
      .subscribe();

    const refreshInterval = setInterval(() => {
      loadFriendsFromSupabase();
    }, 30000);

    return () => {
      isMounted = false;
      clearInterval(refreshInterval);
      supabase.removeChannel(channel);
    };
  }, [open, user?.id, user?.auth_id, user?.email]);

  const handleProfileClick = (profileData, initialPanel = null) => {
    setProfileInitialPanel(initialPanel);
    setSelectedProfile(profileData);
  };

  const handleStartChat = (e, otherUser) => {
    e?.stopPropagation?.();
    const currentUserId = user?.id;
    const cachedChats = typeof window !== 'undefined' ? (window.__MESSAGES_DRAWER_CHATS__ || []) : [];
    const existing = cachedChats.find(c => c.friendId === otherUser.id || c.otherUser?.id === otherUser.id || (otherUser.auth_id && c.otherUser?.auth_id === otherUser.auth_id));
    const cId = existing?.chatId || `direct_${[currentUserId, otherUser.id].sort().join('_')}`;
    setActiveChatFriend({
      ...otherUser,
      id: otherUser.id,
      ign: otherUser.ign || otherUser.full_name || 'Player',
      full_name: otherUser.full_name || '',
      avatar_url: otherUser.avatar_url || '',
      chatId: cId
    });
  };

  // Stats calculation
  const stats = useMemo(() => ({
    total: friends.length,
    online: friends.filter(f => f.richStatus === 'ONLINE' || f.richStatus === 'IN_MATCH').length,
    offline: friends.filter(f => f.richStatus === 'OFFLINE').length,
  }), [friends]);

  // Filtered friends
  const filteredFriends = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return friends.filter(f => {
      const matchesSearch = q === '' || 
                            f.otherUser?.ign?.toLowerCase().includes(q) || 
                            f.otherUser?.full_name?.toLowerCase().includes(q) ||
                            f.otherUser?.unique_id?.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'ALL' || 
                            (statusFilter === 'ONLINE' && (f.richStatus === 'ONLINE' || f.richStatus === 'IN_MATCH'));
      return matchesSearch && matchesStatus;
    });
  }, [friends, searchQuery, statusFilter]);

  const getStatusColor = (status) => {
    if (status === 'ONLINE') return 'bg-[#00e676]';
    if (status === 'IN_MATCH') return 'bg-[#0ea5e9]';
    return 'bg-zinc-600';
  };
  
  const getStatusText = (status) => {
    if (status === 'ONLINE') return 'Online';
    if (status === 'IN_MATCH') return 'In Match';
    return 'Offline';
  };

  const handleRemoveFriend = async (e, relId, friendId) => {
    e.stopPropagation();
    if (!window.confirm("Are you sure you want to remove this friend? All chat history will be deleted.")) return;
    try {
      await Friendship.delete(relId);
      
      const chatId = `direct_${[user.id, friendId].sort().join('_')}`;
      await supabase.from("direct_chats").delete().eq("id", chatId).then(() => {}, () => {});
      await supabase.from("group_chat_messages").delete().eq("group_id", chatId).then(() => {}, () => {});

      toast.success('Friend removed successfully');
      setFriends(prev => prev.filter(f => f.id !== relId));
    } catch (error) {
      console.error("Error removing friend:", error);
      toast.error('Failed to remove friend');
    }
  };

  const handleBlockUser = async (e, otherUser) => {
    e.stopPropagation();
    const isBlocked = user?.blocked_users?.includes(otherUser.id);
    if (isBlocked) {
      if (window.confirm(`Are you sure you want to unblock ${otherUser.ign || otherUser.username || "User"}?`)) {
        const newBlockedList = (user?.blocked_users || []).filter(id => id !== otherUser.id);
        await User.update(user.id, { blocked_users: newBlockedList });
        if (user) user.blocked_users = newBlockedList;
        setFriends(prev => [...prev]);
        toast.success("User unblocked");
      }
    } else {
      if (window.confirm(`Are you sure you want to block ${otherUser.ign || otherUser.username || "User"}?`)) {
        const blockedList = user?.blocked_users || [];
        await User.update(user.id, { blocked_users: [...blockedList, otherUser.id] });
        if (user) user.blocked_users = [...blockedList, otherUser.id];
        setFriends(prev => [...prev]);
        toast.success("User blocked");
      }
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {children}
      </SheetTrigger>
      
      <SheetContent 
        side="right" 
        className="fixed inset-y-0 right-0 w-full sm:w-[460px] sm:max-w-md h-full bg-black border-l border-white/10 p-0 flex flex-col gap-0 overflow-hidden [&>button]:hidden shadow-2xl z-[600] pointer-events-auto"
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* 1. Header Bar: h-14, Pure Black, with Horizontal Sliding Search Bar */}
        <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 relative overflow-hidden border-b border-white/[0.08]">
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

          {/* Middle: Title ("MY FRIENDS") & Sliding Search Bar */}
          <div className="flex-1 relative flex items-center h-full mx-2 overflow-hidden">
            {/* Base Title: Swept over & erased as search bar slides from right to left */}
            <div 
              className="flex items-center gap-2 select-none"
              style={{
                opacity: isSearchOpen ? 0 : 1,
                transform: isSearchOpen ? 'translateX(-8px)' : 'translateX(0px)',
                transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
                pointerEvents: isSearchOpen ? 'none' : 'auto'
              }}
            >
              <Users className="w-5 h-5 text-[#F35F03] shrink-0" />
              <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight truncate">
                {isMe ? 'MY FRIENDS' : `${user?.ign?.split(' ')[0] || 'PLAYER'}'S FRIENDS`}
              </h2>
            </div>

            {/* Sliding Search Bar: Expands from Search Button (Right) to the Left */}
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
                placeholder="Search friends by IGN or UID..."
                className="w-full h-full bg-transparent pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 outline-none"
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

          {/* Right: Search Toggle & Add Friend Pill Button */}
          <div className="flex items-center gap-2 shrink-0 z-10">
            {/* Morphing Search/Cut Button */}
            <button
              type="button"
              onClick={toggleSearch}
              className={`w-8 h-8 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 ${
                isSearchOpen
                  ? 'text-white border-white/20 bg-zinc-800'
                  : 'text-zinc-400 hover:text-white border-white/10 bg-zinc-900/90 hover:bg-zinc-800'
              }`}
              title={isSearchOpen ? "Close search" : "Search friends"}
            >
              <Search 
                className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                  isSearchOpen 
                    ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                    : 'opacity-100 rotate-0 scale-100'
                }`} 
              />
              <X 
                className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                  isSearchOpen 
                    ? 'opacity-100 rotate-0 scale-100 text-white' 
                    : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                }`} 
              />
            </button>

            {isMe && (
              <AddFriendDrawer user={user}>
                <button 
                  type="button"
                  className="flex items-center gap-1.5 bg-[#F35F03] hover:bg-[#ff6e1a] text-white px-3.5 py-1.5 rounded-full text-xs font-bold transition-all active:scale-95 cursor-pointer shadow-[0_0_12px_rgba(243,95,3,0.35)] shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span className="text-xs font-bold whitespace-nowrap">Add Friend</span>
                </button>
              </AddFriendDrawer>
            )}
          </div>
        </div>

        {/* 2. Unified Status Filter Tabs (ALL, ONLINE) */}
        {isMe && (
          <div className="grid grid-cols-2 bg-black shrink-0 relative border-b border-white/[0.08]">
            {[
              { id: 'ALL', label: 'ALL', count: stats.total },
              { id: 'ONLINE', label: 'ONLINE', count: stats.online }
            ].map((tab) => {
              const isActive = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`py-3 text-center transition-all relative cursor-pointer flex items-center justify-center gap-2 select-none group ${
                    isActive ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <span className="font-extrabold text-xs sm:text-[13px] tracking-wider uppercase">
                    {tab.label}
                  </span>
                  <span className={`text-xs font-semibold tabular-nums transition-colors ${
                    isActive ? 'text-zinc-300' : 'text-zinc-600'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}

            {/* Pure GPU-accelerated active tab indicator bar */}
            <div 
              className="absolute -bottom-[1px] left-0 w-1/2 h-[2px] bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.5)] transition-transform duration-200 ease-out will-change-transform pointer-events-none"
              style={{
                transform: statusFilter === 'ALL' ? 'translateX(0%)' : 'translateX(100%)'
              }}
            />
          </div>
        )}

        {/* 3. Friend List - Edge-to-Edge Seamless (Identical to MessagesDrawer Chat List) */}
        <div className="flex-1 overflow-y-auto scrollbar-none bg-black">
          {loading ? (
            /* Loading Skeletons - Edge-to-Edge matching Chat List */
            <>
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="px-4 py-3 flex items-center gap-3.5 animate-pulse">
                  <div className="w-12 h-12 rounded-full bg-zinc-900 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-zinc-900 rounded w-1/3" />
                    <div className="h-3 bg-zinc-900/60 rounded w-1/2" />
                  </div>
                  <div className="w-8 h-8 rounded-full bg-zinc-900 shrink-0" />
                </div>
              ))}
            </>
          ) : filteredFriends.length === 0 ? (
            /* Empty State */
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
              <div className="w-14 h-14 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-3">
                {searchQuery ? (
                  <Search className="w-6 h-6 text-zinc-500" />
                ) : (
                  <Users className="w-6 h-6 text-zinc-500" />
                )}
              </div>
              <p className="font-bold text-white text-sm mb-1">
                {searchQuery 
                  ? `No friends match "${searchQuery}"` 
                  : statusFilter === 'ONLINE'
                    ? 'No friends online right now'
                    : 'No friends added yet'}
              </p>
              <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                {searchQuery 
                  ? 'Try searching with another IGN or UID.' 
                  : 'Add tournament friends or clan mates to play and chat together!'}
              </p>
            </div>
          ) : (
            /* Friend Rows (Edge-to-Edge Flat Rows, No Cards, No Boxy Hover) */
            filteredFriends.map((f) => {
              const otherUser = f.otherUser || {};
              const displayName = getUserDisplayName(otherUser);
              const avatar = getUserAvatarUrl(otherUser);
              const uid = formatUserUid(otherUser);
              const isUserBlocked = user?.blocked_users?.includes(otherUser.id);
              const isVerified = otherUser.role === 'admin' || 
                (otherUser.ign && otherUser.ign.toUpperCase().includes('ADMIN')) || 
                otherUser.role === 'organiser';

              return (
                <div 
                  key={f.id}
                  onClick={() => isMe && handleProfileClick(otherUser)}
                  className="w-full px-4 py-3 flex items-center gap-3.5 hover:bg-white/[0.04] active:bg-white/[0.08] transition-colors cursor-pointer select-none group"
                >
                  {/* Left: Avatar - Ultra Clean Telegram/Chat style with vibrant fallbacks and ring-cutout dot */}
                  <div 
                    className="relative shrink-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isMe) handleProfileClick(otherUser);
                    }}
                  >
                    <Avatar className="w-12 h-12 rounded-full border-0 ring-0 shadow-none overflow-hidden">
                      <AvatarImage src={otherUser.avatar_url} className="object-cover w-full h-full" />
                      <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-lg border-0 select-none`}>
                        {displayName?.[0]?.toUpperCase() || 'U'}
                      </AvatarFallback>
                    </Avatar>
                    {/* Live Activity Status Dot (Ring cutout into flat black canvas) */}
                    {isMe && (
                      <div 
                        className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-black ${getStatusColor(f.richStatus)}`} 
                        title={getStatusText(f.richStatus)}
                      />
                    )}
                  </div>

                  {/* Middle: Details (Matching Chat typography) */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-1">
                      <p className={`font-bold truncate text-[14.5px] leading-tight transition-colors ${
                        isUserBlocked ? 'text-zinc-500 line-through' : 'text-white group-hover:text-[#F35F03]'
                      }`}>
                        {displayName}
                      </p>
                      {isVerified && (
                        <VerifiedBadge className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {isUserBlocked && (
                        <span className="text-[9px] text-red-400 font-bold uppercase tracking-wider bg-red-500/10 px-1.5 py-0.2 rounded border border-red-500/20 shrink-0">
                          Blocked
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[12px] text-zinc-400 font-mono truncate">
                        UID: {uid}
                      </span>
                      {isMe && (
                        <>
                          <span className="text-zinc-600 text-[10px]">•</span>
                          <span className={`text-[11.5px] font-medium ${
                            f.richStatus === 'ONLINE' ? 'text-[#F35F03]' : 
                            f.richStatus === 'IN_MATCH' ? 'text-[#0ea5e9]' : 'text-zinc-500'
                          }`}>
                            {getStatusText(f.richStatus)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: 3-dots More Actions Menu */}
                  {isMe && (
                    <div className="shrink-0" onClick={e => e.stopPropagation()}>
                      {/* 3-dots More Actions Menu */}
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <button 
                            type="button"
                            className="w-8 h-8 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition-all cursor-pointer outline-none active:scale-90"
                            title="More options"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-[#121216] border-white/10 text-white min-w-[140px] p-1.5 rounded-xl shadow-2xl z-[700]">
                          <DropdownMenuItem 
                            onSelect={(e) => {
                              e.preventDefault();
                              handleOpenFriendInfo(otherUser);
                            }}
                            onClick={() => handleOpenFriendInfo(otherUser)}
                            className="text-zinc-200 focus:bg-white/10 focus:text-white cursor-pointer py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors"
                          >
                            Info
                          </DropdownMenuItem>
                          <DropdownMenuItem 
                            onSelect={(e) => {
                              handleStartChat(e, otherUser);
                            }}
                            onClick={(e) => handleStartChat(e, otherUser)}
                            className="text-zinc-200 focus:bg-white/10 focus:text-white cursor-pointer py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors"
                          >
                            Message
                          </DropdownMenuItem>
                          <DropdownMenuItem 
                            onSelect={(e) => {
                              handleRemoveFriend(e, f.id, otherUser.id);
                            }}
                            onClick={(e) => handleRemoveFriend(e, f.id, otherUser.id)}
                            className="text-red-400 focus:bg-red-500/10 focus:text-red-300 cursor-pointer py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors"
                          >
                            Remove Friend
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Friend Quick Info Bottom Sheet (Exact 1:1 Match with Group Info Member Drawer) */}
        {typeof document !== 'undefined' && createPortal(
          <div
            className={`fixed inset-0 z-[9000] flex flex-col justify-end transition-visibility ${
              infoFriend ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
            style={{ visibility: infoFriend ? 'visible' : 'hidden' }}
          >
            {/* Backdrop with Fade */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                handleCloseFriendSheet();
              }}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[9001] transition-opacity duration-260 ease-out will-change-[opacity]"
              style={{
                opacity: isInfoSheetOpen ? 1 : 0,
                pointerEvents: isInfoSheetOpen ? 'auto' : 'none',
              }}
            />

            {/* Drawer Card with Pure GPU Hardware-Accelerated Transform */}
            <div
              className="relative z-[9002] w-full sm:max-w-md mx-auto bg-zinc-950 border-t border-white/10 rounded-t-3xl shadow-2xl overflow-hidden focus:outline-none"
              style={{
                transform: isInfoSheetOpen ? 'translate3d(0, 0, 0)' : 'translate3d(0, 100%, 0)',
                transition: 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
                willChange: 'transform',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {infoFriend && (() => {
                const displayName = getUserDisplayName(infoFriend);
              const avatar = getUserAvatarUrl(infoFriend);
                const infoBhId = infoFriend.unique_id || infoFriend.id?.substring(0, 8) || '-';
                const infoIgUid = infoFriend.game_uid || infoFriend.ff_uid || '-';
                const isInfoVerified = infoFriend.role === 'admin' || 
                  (infoFriend.ign && infoFriend.ign.toUpperCase().includes('ADMIN')) || 
                  infoFriend.role === 'organiser';

                return (
                  <div className="flex flex-col text-left">
                    {/* Top Pull Indicator Handle */}
                    <div 
                      className="py-2.5 flex justify-center cursor-pointer"
                      onClick={handleCloseFriendSheet}
                    >
                      <div className="w-10 h-1 bg-zinc-600/80 rounded-full" />
                    </div>

                    {/* Line 1: Profile Line with Avatar, Name, Status & Both IDs (No Bulky Box Cards) */}
                    <div className="flex items-center gap-3.5 px-5 pt-1 pb-3.5 border-b border-white/[0.08]">
                      {/* Avatar with Status Dot */}
                      <div className="relative shrink-0">
                        <Avatar className="w-14 h-14 border-0 ring-2 ring-white/10 shadow-lg overflow-hidden">
                          <AvatarImage src={infoFriend.avatar_url} className="object-cover w-full h-full" />
                          <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-black text-lg border-0 select-none`}>
                            {displayName.substring(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        {infoFriend.richStatus === 'ONLINE' && (
                          <div className="absolute top-0 right-0 w-3 h-3 bg-[#00e676] ring-2 ring-black rounded-full" />
                        )}
                      </div>

                      {/* Info Block (Name, Status, and Inline IDs) */}
                      <div className="flex flex-col min-w-0 flex-1 gap-1">
                        {/* Name + Verified Badge + Online Status */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h3 className="text-base font-black text-white truncate">{displayName}</h3>
                            {isInfoVerified && (
                              <VerifiedBadge className="w-3.5 h-3.5 shrink-0" />
                            )}
                          </div>
                          <span className={`text-[11px] font-bold shrink-0 ${
                            infoFriend.richStatus === 'ONLINE' ? 'text-[#F35F03]' : 
                            infoFriend.richStatus === 'IN_MATCH' ? 'text-[#0ea5e9]' : 'text-zinc-500'
                          }`}>
                            {getStatusText(infoFriend.richStatus)}
                          </span>
                        </div>

                        {/* Inline IDs in the same profile line (No Box Cards) */}
                        <div className="flex items-center flex-wrap gap-1.5 text-xs font-mono">
                          {/* BH ID Pill with Copy */}
                          <div className="inline-flex items-center gap-1 bg-white/[0.05] hover:bg-white/[0.08] border border-white/10 rounded-md px-1.5 py-0.5 transition-colors">
                            <span className="text-[10px] font-sans font-bold text-zinc-400">BH:</span>
                            <span className="font-bold text-white text-[11px]">{infoBhId}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(infoBhId, 'bh')}
                              className="text-zinc-400 hover:text-[#F35F03] ml-0.5 p-0.5 transition-colors cursor-pointer"
                              title="Copy BH ID"
                            >
                              {copiedKey === 'bh' ? <Check className="w-3 h-3 text-[#00e676]" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>

                          {/* IG UID Pill with Copy */}
                          <div className="inline-flex items-center gap-1 bg-white/[0.05] hover:bg-white/[0.08] border border-white/10 rounded-md px-1.5 py-0.5 transition-colors">
                            <span className="text-[10px] font-sans font-bold text-zinc-400">IG:</span>
                            <span className={`font-bold text-[11px] ${infoIgUid !== '-' ? 'text-white' : 'text-zinc-500'}`}>
                              {infoIgUid !== '-' ? infoIgUid : 'Not Set'}
                            </span>
                            {infoIgUid !== '-' && (
                              <button
                                type="button"
                                onClick={() => handleCopy(infoIgUid, 'ig')}
                                className="text-zinc-400 hover:text-[#F35F03] ml-0.5 p-0.5 transition-colors cursor-pointer"
                                title="Copy IG UID"
                              >
                                {copiedKey === 'ig' ? <Check className="w-3 h-3 text-[#00e676]" /> : <Copy className="w-3 h-3" />}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Line 2: Tournaments Stats Line (Clickable & Linked to Detailed Performance/Tournaments) */}
                    <div className="grid grid-cols-3 divide-x divide-white/[0.08] border-b border-white/[0.08] py-2.5 px-3">
                      {/* Tournaments Played -> Links to Player Performance Report */}
                      <button
                        type="button"
                        onClick={() => {
                          const target = infoFriend;
                          handleCloseFriendSheet();
                          handleProfileClick(target, 'your_performance');
                        }}
                        className="flex flex-col items-center justify-center py-1.5 px-2 hover:bg-white/[0.04] active:bg-white/[0.08] rounded-xl transition-colors cursor-pointer group"
                        title="View Detailed Tournament History"
                      >
                        <div className="flex items-center gap-1.5">
                          <Swords className="w-3.5 h-3.5 text-[#F35F03] group-hover:scale-110 transition-transform" />
                          <span className="text-sm font-black text-white group-hover:text-[#F35F03] transition-colors leading-none">
                            {friendStats.loading ? (
                              <span className="inline-block w-3 h-3 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin my-0.5" />
                            ) : (
                              friendStats.tournamentsPlayed
                            )}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-zinc-400 group-hover:text-zinc-300 transition-colors uppercase tracking-tight mt-1">
                          Tournaments
                        </span>
                      </button>

                      {/* Wins -> Links to Player Performance Report (Victory Records) */}
                      <button
                        type="button"
                        onClick={() => {
                          const target = infoFriend;
                          handleCloseFriendSheet();
                          handleProfileClick(target, 'your_performance');
                        }}
                        className="flex flex-col items-center justify-center py-1.5 px-2 hover:bg-white/[0.04] active:bg-white/[0.08] rounded-xl transition-colors cursor-pointer group"
                        title="View Detailed Wins & Stats"
                      >
                        <div className="flex items-center gap-1.5">
                          <Trophy className="w-3.5 h-3.5 text-amber-400 group-hover:scale-110 transition-transform" />
                          <span className="text-sm font-black text-white group-hover:text-amber-400 transition-colors leading-none">
                            {friendStats.loading ? (
                              <span className="inline-block w-3 h-3 border-2 border-amber-400 border-t-transparent rounded-full animate-spin my-0.5" />
                            ) : (
                              friendStats.wins
                            )}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-zinc-400 group-hover:text-zinc-300 transition-colors uppercase tracking-tight mt-1">
                          Wins
                        </span>
                      </button>

                      {/* Registered -> Links to Registered Tournaments */}
                      <button
                        type="button"
                        onClick={() => {
                          handleCloseFriendSheet();
                          navigate('/Tournaments?tab=registered');
                        }}
                        className="flex flex-col items-center justify-center py-1.5 px-2 hover:bg-white/[0.04] active:bg-white/[0.08] rounded-xl transition-colors cursor-pointer group"
                        title="View Registered Tournaments"
                      >
                        <div className="flex items-center gap-1.5">
                          <Gamepad2 className="w-3.5 h-3.5 text-emerald-400 group-hover:scale-110 transition-transform" />
                          <span className="text-sm font-black text-white group-hover:text-emerald-400 transition-colors leading-none">
                            {friendStats.loading ? (
                              <span className="inline-block w-3 h-3 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin my-0.5" />
                            ) : (
                              friendStats.currentlyRegistered
                            )}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-zinc-400 group-hover:text-zinc-300 transition-colors uppercase tracking-tight mt-1">
                          Registered
                        </span>
                      </button>
                    </div>

                    {/* Line 3: Last Line - Action Buttons (Message & Full Profile) */}
                    <div className="flex items-center gap-2.5 px-5 py-3.5 pb-6">
                      {/* Message */}
                      <button
                        type="button"
                        onClick={(e) => {
                          const target = infoFriend;
                          handleCloseFriendSheet();
                          handleStartChat(e, target);
                        }}
                        className="flex-1 py-2.5 bg-[#F35F03] hover:bg-[#d95302] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all shadow-[0_0_15px_rgba(243,95,3,0.3)] cursor-pointer"
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span>Message</span>
                      </button>

                      {/* Full Profile */}
                      <button
                        type="button"
                        onClick={() => {
                          const target = infoFriend;
                          handleCloseFriendSheet();
                          handleProfileClick(target);
                        }}
                        className="flex-1 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 rounded-xl text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                      >
                        <UserIcon className="w-4 h-4" />
                        <span>Full Profile</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>,
          document.body
        )}

        {/* Full Profile Slider */}
        <Sheet open={!!selectedProfile} onOpenChange={(val) => !val && setSelectedProfile(null)}>
          <SheetContent 
            side="right"
            overlayClassName="z-[750]"
            className="bg-black border-l border-white/10 p-0 flex flex-col w-full max-w-full sm:max-w-full md:max-w-full overflow-hidden z-[800]"
            onInteractOutside={(e) => e.preventDefault()}
          >
            {selectedProfile && (
              <PlayerProfile 
                inlineUid={selectedProfile?.id || selectedProfile} 
                isDrawer={true} 
                initialPanel={profileInitialPanel}
                onClose={() => {
                  setSelectedProfile(null);
                  setProfileInitialPanel(null);
                }} 
              />
            )}
          </SheetContent>
        </Sheet>

        {/* Direct Chat Slider (Immediate transition, zero intermediate drawer flash) */}
        <Sheet open={!!activeChatFriend} onOpenChange={(val) => !val && setActiveChatFriend(null)}>
          <SheetContent 
            side="right"
            overlayClassName="z-[750]"
            className="fixed inset-y-0 right-0 z-[800] pointer-events-auto bg-black border-l border-white/10 p-0 gap-0 flex flex-col w-full sm:max-w-none sm:w-[500px] md:w-[600px] overflow-hidden [&>button]:hidden shadow-2xl"
            onInteractOutside={(e) => e.preventDefault()}
          >
            {activeChatFriend && (
              <DirectChatWrapper 
                user={user} 
                recipient={activeChatFriend} 
                onClose={() => setActiveChatFriend(null)} 
                friendsList={friends}
              />
            )}
          </SheetContent>
        </Sheet>
      </SheetContent>
    </Sheet>
  );
}


export const getCachedFriendsList = () => null;
export const setCachedFriendsList = () => {};
export const prewarmFriends = () => {};
