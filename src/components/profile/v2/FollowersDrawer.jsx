import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Sheet, 
  SheetContent, 
  SheetTrigger, 
  SheetClose 
} from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ChevronLeft, Search, X, UserPlus, UserCheck, ShieldAlert } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import PlayerProfile from "@/pages/PlayerProfile";
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { toast } from 'sonner';
import { formatUserUid, getUserDisplayName, getUserAvatarUrl } from '@/lib/utils';

export default function FollowersDrawer({ children, user, type = 'followers', isMe, open: controlledOpen, onOpenChange }) {
  const { user: authUser } = useAuth();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (val) => {
    if (controlledOpen === undefined) setInternalOpen(val);
    onOpenChange?.(val);
  };
  const [activeTab, setActiveTab] = useState(type || 'followers');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  
  // Lists & State
  const activeUserObj = user || authUser;
  const activeUserId = activeUserObj?.id || 'me';
  const CACHE_VER = 'v5';

  const [followingList, setFollowingList] = useState(() => {
    try {
      const ver = localStorage.getItem(`bh_following_cache_${activeUserId}_ver`);
      if (ver !== CACHE_VER) {
        localStorage.removeItem(`bh_following_cache_${activeUserId}`);
        return [];
      }
      const c = localStorage.getItem(`bh_following_cache_${activeUserId}`);
      if (!c) return [];
      const parsed = JSON.parse(c);
      if (Array.isArray(parsed) && parsed.some(u => u.ign === 'BattleHub Player')) {
        localStorage.removeItem(`bh_following_cache_${activeUserId}`);
        return [];
      }
      return parsed || [];
    } catch { return []; }
  });
  const [followersList, setFollowersList] = useState(() => {
    try {
      const ver = localStorage.getItem(`bh_followers_cache_${activeUserId}_ver`);
      if (ver !== CACHE_VER) {
        localStorage.removeItem(`bh_followers_cache_${activeUserId}`);
        return [];
      }
      const c = localStorage.getItem(`bh_followers_cache_${activeUserId}`);
      if (!c) return [];
      const parsed = JSON.parse(c);
      if (Array.isArray(parsed) && parsed.some(u => u.ign === 'BattleHub Player')) {
        localStorage.removeItem(`bh_followers_cache_${activeUserId}`);
        return [];
      }
      return parsed || [];
    } catch { return []; }
  });
  const [loadingFollowing, setLoadingFollowing] = useState(() => {
    try {
      const ver = localStorage.getItem(`bh_following_cache_${activeUserId}_ver`);
      const c = localStorage.getItem(`bh_following_cache_${activeUserId}`);
      if (ver === CACHE_VER && c && JSON.parse(c).length > 0) return false;
    } catch {}
    return true;
  });
  const [loadingFollowers, setLoadingFollowers] = useState(() => {
    try {
      const ver = localStorage.getItem(`bh_followers_cache_${activeUserId}_ver`);
      const c = localStorage.getItem(`bh_followers_cache_${activeUserId}`);
      if (ver === CACHE_VER && c && JSON.parse(c).length > 0) return false;
    } catch {}
    return true;
  });
  
  // My active followings (set of target user IDs that authUser follows)
  const [myFollowingIds, setMyFollowingIds] = useState(new Set());
  const [actionLoadingIds, setActionLoadingIds] = useState(new Set());

  // Profile Preview Drawer
  const [selectedProfile, setSelectedProfile] = useState(null);

  // Sync activeTab with incoming type prop whenever drawer opens
  useEffect(() => {
    if (open) {
      setActiveTab(type || 'followers');
      setSearchQuery('');
      setIsSearchOpen(false);
    }
  }, [open, type]);

  const focusTimeoutRef = useRef(null);

  // Search Open/Close Handlers for Top-Tier 120 FPS Fluidity
  const handleCloseSearch = () => {
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    searchInputRef.current?.blur();
    setIsSearchOpen(false);
    // Defer query reset until collapse finishes so React doesn't re-render list items mid-animation
    setTimeout(() => {
      setSearchQuery('');
    }, 280);
  };

  const handleOpenSearch = () => {
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    setIsSearchOpen(true);
    // Wait until the 280ms slide animation fully completes BEFORE focusing,
    // with preventScroll: true so the browser layout engine never stutters or forces reflow mid-animation.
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

  // Load authUser's following set (to know if authUser is following any person in the list)
  const loadMyFollowings = async () => {
    if (!authUser?.id) return;
    try {
      const myId = authUser.id;
      const myAuthId = authUser.auth_id || myId;
      const { data } = await supabase
        .from('followers')
        .select('following_id')
        .or(`follower_id.eq.${myId},follower_id.eq.${myAuthId}`);
      
      const ids = new Set((data || []).map(r => r.following_id));
      setMyFollowingIds(ids);
    } catch (e) {
      console.error("Error loading my followings:", e);
    }
  };

  // Helper to batch-populate user details from Supabase
  const populateUserDetails = async (targetIds) => {
    if (!targetIds.length) return {};
    const usersMap = {};
    const chunks = [];
    for (let i = 0; i < targetIds.length; i += 20) {
      chunks.push(targetIds.slice(i, i + 20));
    }
    await Promise.all(chunks.map(async (chunk) => {
      try {
        const cleanChunk = chunk.map(id => String(id).replace(/[(),]/g, ''));
        const { data } = await supabase
          .from('users')
          .select('id, auth_id, ign, full_name, avatar_url, unique_id, role, activity_status, last_active')
          .or(`id.in.(${cleanChunk.join(',')}),auth_id.in.(${cleanChunk.join(',')})`);
        (data || []).forEach(u => {
          if (u.id) usersMap[u.id] = u;
          if (u.auth_id) usersMap[u.auth_id] = u;
        });
      } catch (err) {
        console.error("Error fetching user chunk:", err);
      }
    }));
    return usersMap;
  };

  // 1. Fetch Following List (People this user follows)
  const loadFollowing = async () => {
    const targetUser = user || authUser;
    if (!targetUser?.id) return;
    try {
      const uId = targetUser.id;
      const uAuthId = targetUser.auth_id || (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : uId);

      const { data, error } = await supabase
        .from('followers')
        .select('*')
        .or(`follower_id.eq.${uId},follower_id.eq.${uAuthId}`)
        .order('created_date', { ascending: false });

      if (error) throw error;

      const seen = new Set();
      const validTargetIds = [];
      for (const rel of (data || [])) {
        const tid = rel.following_id;
        if (tid && !seen.has(tid) && tid !== uId && tid !== uAuthId) {
          seen.add(tid);
          validTargetIds.push(tid);
        }
      }

      const usersMap = await populateUserDetails(validTargetIds);
      const seenResolved = new Set();
      const list = [];
      validTargetIds.forEach(tid => {
        const u = usersMap[tid] || {
          id: tid,
          ign: '',
          full_name: '',
          unique_id: String(tid).slice(0, 8).toUpperCase(),
          avatar_url: ''
        };
        const canonicalKey = u.id || tid;
        if (!seenResolved.has(canonicalKey)) {
          seenResolved.add(canonicalKey);
          list.push(u);
        }
      });

      setFollowingList(list);
      try { 
        localStorage.setItem(`bh_following_cache_${uId}`, JSON.stringify(list));
        localStorage.setItem(`bh_following_cache_${uId}_ver`, CACHE_VER);
        localStorage.setItem(`bh_following_cache_me`, JSON.stringify(list));
        localStorage.setItem(`bh_following_cache_me_ver`, CACHE_VER);
      } catch(e) {}
    } catch (err) {
      console.error("Error loading following:", err);
    } finally {
      setLoadingFollowing(false);
    }
  };

  // 2. Fetch Followers List (People following this user)
  const loadFollowers = async () => {
    const targetUser = user || authUser;
    if (!targetUser?.id) return;
    try {
      const uId = targetUser.id;
      const uAuthId = targetUser.auth_id || (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : uId);

      const { data, error } = await supabase
        .from('followers')
        .select('*')
        .or(`following_id.eq.${uId},following_id.eq.${uAuthId}`)
        .order('created_date', { ascending: false });

      if (error) throw error;

      const seen = new Set();
      const validTargetIds = [];
      for (const rel of (data || [])) {
        const tid = rel.follower_id;
        if (tid && !seen.has(tid) && tid !== uId && tid !== uAuthId) {
          seen.add(tid);
          validTargetIds.push(tid);
        }
      }

      const usersMap = await populateUserDetails(validTargetIds);
      const seenResolved = new Set();
      const list = [];
      validTargetIds.forEach(tid => {
        const u = usersMap[tid] || {
          id: tid,
          ign: '',
          full_name: '',
          unique_id: String(tid).slice(0, 8).toUpperCase(),
          avatar_url: ''
        };
        const canonicalKey = u.id || tid;
        if (!seenResolved.has(canonicalKey)) {
          seenResolved.add(canonicalKey);
          list.push(u);
        }
      });

      setFollowersList(list);
      try { 
        localStorage.setItem(`bh_followers_cache_${uId}`, JSON.stringify(list));
        localStorage.setItem(`bh_followers_cache_${uId}_ver`, CACHE_VER);
        localStorage.setItem(`bh_followers_cache_me`, JSON.stringify(list));
        localStorage.setItem(`bh_followers_cache_me_ver`, CACHE_VER);
      } catch(e) {}
    } catch (err) {
      console.error("Error loading followers:", err);
    } finally {
      setLoadingFollowers(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadFollowing();
      loadFollowers();
      loadMyFollowings();
    }
  }, [open, user?.id, authUser?.id]);

  // Set of followers' IDs for checking mutual ("Follows you") status
  const followersIdsSet = useMemo(() => {
    return new Set(followersList.map(u => u.id));
  }, [followersList]);

  // Handle Follow / Unfollow Toggle
  const handleToggleFollow = async (targetUser, e) => {
    e.stopPropagation();
    if (!authUser?.id) {
      toast.error("Please login to follow players");
      return;
    }
    const targetId = targetUser.id;
    if (!targetId || targetId === authUser.id) return;

    const myId = authUser.id;
    const isCurrentlyFollowing = myFollowingIds.has(targetId);

    // Optimistic UI update
    setActionLoadingIds(prev => new Set(prev).add(targetId));
    setMyFollowingIds(prev => {
      const next = new Set(prev);
      if (isCurrentlyFollowing) {
        next.delete(targetId);
      } else {
        next.add(targetId);
      }
      return next;
    });

    // If viewing my own Following tab, also update followingList optimistically
    if (isMe && activeTab === 'following' && isCurrentlyFollowing) {
      setFollowingList(prev => prev.filter(p => p.id !== targetId));
    }

    try {
      if (isCurrentlyFollowing) {
        // Unfollow
        const { error } = await supabase
          .from('followers')
          .delete()
          .match({ follower_id: myId, following_id: targetId });
        if (error) throw error;
        toast.success(`Unfollowed ${targetUser.ign || 'player'}`);
      } else {
        // Follow / Follow Back
        const folId = 'fol_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
        const { error } = await supabase
          .from('followers')
          .insert({
            id: folId,
            follower_id: myId,
            following_id: targetId,
            created_date: new Date().toISOString()
          });
        if (error) throw error;
        toast.success(`Following ${targetUser.ign || 'player'}`);
      }
    } catch (err) {
      console.error("Error toggling follow:", err);
      toast.error("Action failed. Reverting...");
      // Revert optimistic update
      setMyFollowingIds(prev => {
        const next = new Set(prev);
        if (isCurrentlyFollowing) next.add(targetId);
        else next.delete(targetId);
        return next;
      });
      loadFollowing();
    } finally {
      setActionLoadingIds(prev => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
    }
  };

  // Filter current list by search query
  const currentRawList = activeTab === 'following' ? followingList : followersList;
  const currentLoading = activeTab === 'following' ? loadingFollowing : loadingFollowers;

  const filteredList = useMemo(() => {
    if (!searchQuery.trim()) return currentRawList;
    const q = searchQuery.toLowerCase().trim();
    return currentRawList.filter(u => {
      const ign = (u.ign || '').toLowerCase();
      const name = (u.full_name || '').toLowerCase();
      const uid = (u.unique_id || u.id || '').toLowerCase();
      return ign.includes(q) || name.includes(q) || uid.includes(q);
    });
  }, [currentRawList, searchQuery]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {children}
      </SheetTrigger>
      
      <SheetContent 
        side="right" 
        className="w-full sm:w-[460px] sm:max-w-md h-full bg-black border-l border-white/10 p-0 flex flex-col gap-0 overflow-hidden [&>button]:hidden shadow-2xl z-[600] pointer-events-auto"
      >
        {/* 1. Header Bar: h-14, Pure Black, with Horizontal Sliding Search Bar */}
        <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 relative overflow-hidden">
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

          {/* Middle: Title & Sliding Search Bar expanding from Search Button towards the Left */}
          <div className="flex-1 relative flex items-center h-full mx-2 overflow-hidden">
            {/* Base Player Title: Swept over & erased as search bar slides from right to left */}
            <div 
              className="flex items-center gap-2 select-none"
              style={{
                opacity: isSearchOpen ? 0 : 1,
                transform: isSearchOpen ? 'translateX(-8px)' : 'translateX(0px)',
                transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
                pointerEvents: isSearchOpen ? 'none' : 'auto'
              }}
            >
              <h2 className="text-base font-black text-white tracking-tight leading-tight truncate max-w-[150px] sm:max-w-xs">
                {user?.ign || user?.full_name || 'Player'}
              </h2>
            </div>

            {/* Sliding Search Bar: Expands from Search Button (Right) to the Left, sweeping over and erasing Player Title */}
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
                placeholder={activeTab === 'followers' ? "Search followers..." : "Search following..."}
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

          {/* Right: Search / Cut Button & Count (Fixed Position) */}
          <div className="flex items-center gap-2.5 shrink-0 z-10">
            {/* Morphing Search/Cut Button: Stays in place, expands bar from its position to left */}
            <button
              type="button"
              onClick={toggleSearch}
              className={`w-8 h-8 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 ${
                isSearchOpen
                  ? 'text-white border-white/20 bg-zinc-800'
                  : 'text-zinc-400 hover:text-white border-white/10 bg-zinc-900/90 hover:bg-zinc-800'
              }`}
              title={isSearchOpen ? "Close search (Cut)" : "Search"}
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

            <div className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider select-none">
              {activeTab === 'followers' ? `${followersList.length} Followers` : `${followingList.length} Following`}
            </div>
          </div>
        </div>

        {/* 2. Unified Dual-Tabs (Flush directly under header at all times) */}
        <div className="grid grid-cols-2 bg-black shrink-0 relative border-b border-white/[0.08]">
          <button
            type="button"
            onClick={() => setActiveTab('followers')}
            className={`py-2 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
              activeTab === 'followers'
                ? 'text-white'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Followers
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('following')}
            className={`py-2 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
              activeTab === 'following'
                ? 'text-white'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Following
          </button>

          {/* Pure GPU-accelerated active tab indicator bar */}
          <div 
            className="absolute -bottom-[1px] left-0 w-1/2 h-0.5 bg-[#F35F03] transition-transform duration-200 ease-out will-change-transform pointer-events-none"
            style={{
              transform: activeTab === 'followers' ? 'translateX(0%)' : 'translateX(100%)'
            }}
          />
        </div>

        {/* 4. Player List */}
        <div className="flex-1 overflow-y-auto p-3 scrollbar-none bg-black">
          {currentLoading ? (
            /* Loading Skeletons */
            <div className="space-y-3 p-1">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="flex items-center justify-between p-2.5 rounded-2xl bg-zinc-950/60 border border-white/5 animate-pulse">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-zinc-800 shrink-0" />
                    <div className="space-y-1.5">
                      <div className="h-3.5 bg-zinc-800 rounded w-28" />
                      <div className="h-2.5 bg-zinc-800/70 rounded w-20" />
                    </div>
                  </div>
                  <div className="w-20 h-7 rounded-full bg-zinc-800" />
                </div>
              ))}
            </div>
          ) : filteredList.length === 0 ? (
            /* Empty State */
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
              <div className="w-14 h-14 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-3">
                {searchQuery ? (
                  <Search className="w-6 h-6 text-zinc-500" />
                ) : activeTab === 'following' ? (
                  <UserCheck className="w-6 h-6 text-zinc-500" />
                ) : (
                  <UserPlus className="w-6 h-6 text-zinc-500" />
                )}
              </div>
              <p className="font-bold text-white text-sm mb-1">
                {searchQuery 
                  ? `No players match "${searchQuery}"` 
                  : activeTab === 'following' 
                    ? 'Not following anyone yet' 
                    : 'No followers yet'}
              </p>
              <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                {searchQuery 
                  ? 'Try searching with another IGN or UID.' 
                  : activeTab === 'following'
                    ? 'Follow top tournament players, creators, and organisers to see their updates here.'
                    : 'Compete in tournaments and share your profile to gain followers!'}
              </p>
            </div>
          ) : (
            /* Player Rows */
            <div className="space-y-1.5">
              {filteredList.map((targetUser) => {
                const displayName = getUserDisplayName(targetUser);
                const avatar = getUserAvatarUrl(targetUser);
                const uid = formatUserUid(targetUser);
                const isTargetSelf = authUser?.id === targetUser.id;
                const isFollowing = myFollowingIds.has(targetUser.id);
                const isFollowerOfMe = followersIdsSet.has(targetUser.id);
                const isActionBusy = actionLoadingIds.has(targetUser.id);
                const isVerified = targetUser.role === 'admin' || 
                  (targetUser.ign && targetUser.ign.toUpperCase().includes('ADMIN')) || 
                  targetUser.role === 'organiser';

                return (
                  <div 
                    key={targetUser.id}
                    onClick={() => setSelectedProfile(targetUser)}
                    className="flex items-center justify-between p-2.5 rounded-2xl hover:bg-zinc-900/60 active:bg-zinc-900 border border-transparent hover:border-white/10 transition-all cursor-pointer group"
                  >
                    {/* Left: Avatar + Identity */}
                    <div className="flex items-center gap-3 min-w-0 pr-2">
                      <div className="relative shrink-0">
                        <Avatar className="w-11 h-11 border border-white/10 group-hover:border-[#F35F03]/50 transition-colors">
                          <AvatarImage src={avatar || targetUser.avatar_url} className="object-cover" />
                          <AvatarFallback className="bg-zinc-800 text-white font-bold text-sm">
                            {displayName.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-white text-xs sm:text-sm truncate group-hover:text-[#F35F03] transition-colors leading-tight">
                            {displayName}
                          </span>
                          {isVerified && (
                            <VerifiedBadge className="w-3.5 h-3.5 shrink-0" />
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[11px] text-zinc-400 font-mono truncate">
                            UID: {uid}
                          </span>
                          {/* "Follows you" mutual badge (if targetUser follows authUser) */}
                          {isFollowerOfMe && !isTargetSelf && (
                            <span className="bg-zinc-800 text-zinc-400 text-[9px] font-semibold px-1.5 py-0.5 rounded-md leading-none shrink-0 border border-white/5">
                              Follows you
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Instant Follow / Unfollow / Follow Back Action Button */}
                    {!isTargetSelf && authUser && (
                      <div className="shrink-0 pl-2">
                        {isFollowing ? (
                          <button
                            disabled={isActionBusy}
                            onClick={(e) => handleToggleFollow(targetUser, e)}
                            className="px-3 py-1.5 rounded-full border border-white/20 bg-zinc-900 hover:bg-red-500/10 hover:border-red-500/40 text-zinc-300 hover:text-red-400 text-xs font-bold transition-all active:scale-95 disabled:opacity-50 cursor-pointer min-w-[82px] text-center"
                          >
                            Following
                          </button>
                        ) : (
                          <button
                            disabled={isActionBusy}
                            onClick={(e) => handleToggleFollow(targetUser, e)}
                            className="px-3.5 py-1.5 rounded-full bg-[#F35F03] hover:bg-[#ff6f1a] text-black text-xs font-black transition-all active:scale-95 shadow-[0_0_12px_rgba(243,95,3,0.3)] disabled:opacity-50 cursor-pointer flex items-center gap-1 min-w-[82px] justify-center"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>{isFollowerOfMe ? 'Follow Back' : 'Follow'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 5. Full Profile Preview Slider */}
        <Sheet open={!!selectedProfile} onOpenChange={(val) => !val && setSelectedProfile(null)}>
          <SheetContent 
            className="bg-black border-white/10 p-0 flex flex-col w-full max-w-full sm:max-w-full md:max-w-full overflow-hidden [&>button]:hidden z-[300]"
            onInteractOutside={(e) => e.preventDefault()}
          >
            {selectedProfile && (
              <PlayerProfile 
                inlineUid={selectedProfile.id} 
                isDrawer={true} 
                onClose={() => setSelectedProfile(null)} 
              />
            )}
          </SheetContent>
        </Sheet>
      </SheetContent>
    </Sheet>
  );
}
