import { supabase } from "@/lib/supabaseClient";
import { getAllUserIds } from "@/lib/utils";
import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useSearchParams, useNavigate } from "react-router-dom";
import { User, TournamentLeaderboard, Friendship, Follower, Registration, Notification } from "@/api/entities";
import { useAuth } from "@/lib/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarChart, Trophy, Swords, Settings, Activity, ArrowLeft, ChevronLeft, UserPlus, MessageSquare, Gamepad2, Users, ShoppingCart, Star, MoreVertical, Plus, Video } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from 'sonner';
import { doc, onSnapshot } from '@/lib/supabaseAdapter';
import { db } from '@/lib/supabaseAdapter';
import { useRegisterBackHandler } from "@/lib/backNavigation";

// V2 Components
import ProfileHeaderV2 from "@/components/profile/v2/ProfileHeaderV2";
import PerformanceReport from "@/components/profile/v2/PerformanceReport";
import OverviewTabV2 from "@/components/profile/v2/OverviewTabV2";
import TeamPerformanceReport from "@/components/profile/v2/TeamPerformanceReport";
import RecentMatchesV2 from "@/components/profile/v2/RecentMatchesV2";
import ActivityFeedV2 from "@/components/profile/v2/ActivityFeedV2";
import MessagesDrawer, { DirectChatWrapper } from "@/components/profile/v2/MessagesDrawer";
import PartyInviteDrawer from "@/components/profile/v2/PartyInviteDrawer";
import PlayerCardExport from "@/components/profile/PlayerCardExport";
import UserGroupsPanel from "@/components/profile/UserGroupsPanel";
import StoreDrawer from "@/components/profile/StoreDrawer";
import CreatorStudioPanel from "@/components/profile/v2/CreatorStudioPanel";

const pushTransition = {
  type: "spring",
  damping: 26,
  stiffness: 220,
  mass: 0.8
};

const ramPlayerCache = new Map(); // playerUID => { player, stats }

export default function PlayerProfile({ inlineUid, isDrawer, onClose, initialPanel }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();
  const scrollContainerRef = useRef(null);

  const playerUID = inlineUid || searchParams.get("uid") || searchParams.get("ign") || currentUser?.id || "player";
  const urlIgn = searchParams.get("ign") || (currentUser?.id === playerUID ? (currentUser?.ign || currentUser?.full_name) : "") || "Player";
  const isMe = currentUser && (currentUser.id === playerUID || currentUser.ff_uid === playerUID);
  const ramEntry = ramPlayerCache.get(playerUID);

  const [player, setPlayer] = useState(() => ramEntry?.player || ({
    id: playerUID,
    ign: urlIgn,
    full_name: isMe ? (currentUser?.full_name || currentUser?.ign || urlIgn) : urlIgn,
    avatar_url: currentUser?.id === playerUID ? (currentUser?.avatar_url || "") : ""
  }));
  const [stats, setStats] = useState(() => ramEntry?.stats || { matches: 0, wins: 0, kills: 0, kd: 0, winRate: 0, mvp: 0 });
  const [loading, setLoading] = useState(false);
  const [activePanel, setActivePanelState] = useState(() => initialPanel || searchParams.get("panel") || null);
  const [friendshipStatus, setFriendshipStatus] = useState('none');
  const [receivedRelId, setReceivedRelId] = useState(null);
  // Realtime & initial friendship status resolver
  useEffect(() => {
    if (!currentUser || !playerUID || isMe) return;
    let isMounted = true;

    const checkFriendship = async () => {
      try {
        const myIds = getAllUserIds(currentUser);
        const targetIds = getAllUserIds(playerUID, player);
        
        const orConditions = [];
        myIds.forEach(m => {
          targetIds.forEach(t => {
            orConditions.push('and(user_id.eq.' + m + ',friend_id.eq.' + t + ')');
            orConditions.push('and(user_id.eq.' + t + ',friend_id.eq.' + m + ')');
          });
        });

        if (orConditions.length === 0) return;

        const { data, error } = await supabase
          .from('friendships')
          .select('*')
          .or(orConditions.join(','));

        if (!isMounted || error || !data || data.length === 0) {
          if (isMounted) setFriendshipStatus('none');
          return;
        }

        const accepted = data.find(r => r.status && r.status.toLowerCase() === 'accepted');
        if (accepted) {
          if (isMounted) setFriendshipStatus('friends');
          return;
        }

        const pending = data.find(r => r.status && r.status.toLowerCase() === 'pending');
        if (pending) {
          if (myIds.includes(pending.friend_id)) {
            if (isMounted) {
              setFriendshipStatus('received');
              setReceivedRelId(pending.id);
            }
          } else {
            if (isMounted) setFriendshipStatus('pending');
          }
          return;
        }

        if (isMounted) setFriendshipStatus('none');
      } catch (e) {
        console.warn('Error checking friendship in PlayerProfile:', e);
      }
    };

    checkFriendship();
    return () => { isMounted = false; };
  }, [currentUser, playerUID, player, isMe]);

  const [showChat, setShowChat] = useState(false);

  useRegisterBackHandler(
    Boolean(activePanel && !searchParams.get("panel") && !initialPanel),
    () => setActivePanelState(null)
  );
  useRegisterBackHandler(Boolean(showChat && !isMe && player), () => setShowChat(false));

  useEffect(() => {
    const p = searchParams.get("panel");
    if (p) setActivePanelState(p);
    else if (initialPanel) setActivePanelState(initialPanel);
  }, [searchParams, initialPanel]);

  const setActivePanel = (panelName) => {
    if (!panelName) {
      if (searchParams.get('from') === 'leaderboard') {
        navigate('/Leaderboard');
        return;
      }
    }
    setActivePanelState(panelName);
  };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const [isDataLoading, setIsDataLoading] = useState(() => !ramEntry?.stats);

  useEffect(() => {
    let isMounted = true;
    const cached = ramPlayerCache.get(playerUID);
    if (cached?.player) setPlayer(cached.player);
    if (cached?.stats) {
      setStats(cached.stats);
      setIsDataLoading(false);
    }

    const loadProfile = async () => {
      if (!cached?.stats) setIsDataLoading(true);
      try {
        let initialPlayer = await User.get(playerUID).catch(() => null);
        if (!initialPlayer && typeof playerUID === 'string') {
          try {
            const byUid = await User.filter({ game_uid: playerUID }).catch(() => []);
            if (byUid && byUid.length > 0) {
              initialPlayer = byUid[0];
            } else {
              const byIgn = await User.filter({ ign: playerUID }).catch(() => []);
              if (byIgn && byIgn.length > 0) initialPlayer = byIgn[0];
            }
          } catch (e) {}
        }
        let activeUserObj = initialPlayer || {
          id: playerUID,
          ign: urlIgn || "Player",
          full_name: urlIgn || "Player",
          avatar_url: ""
        };
        if (activeUserObj.full_name && (!activeUserObj.ign || activeUserObj.ign === 'Player' || activeUserObj.ign === 'Unknown Player')) {
          activeUserObj.ign = activeUserObj.full_name;
        }
        if (activeUserObj.ign && !activeUserObj.full_name) {
          activeUserObj.full_name = activeUserObj.ign;
        }

        if (isMounted) setPlayer(activeUserObj);

        const targetUserId = initialPlayer?.id || playerUID;
        let allLB = [];
        try {
          allLB = await TournamentLeaderboard.filter({ user_id: targetUserId }).catch(() => []);
        } catch (e) {
          allLB = [];
        }

        let totalWins = 0;
        let totalKills = 0;
        let totalMatches = 0;
        let totalMvp = 0;

        (allLB || []).forEach(entry => {
          totalWins += (entry.wins || 0);
          totalKills += (entry.kills || 0);
          totalMatches += (entry.matches_played || 1);
          totalMvp += (entry.mvp_count || 0);
        });

        const calcKd = totalMatches > 0 ? (totalKills / totalMatches).toFixed(2) : (totalKills || 0);
        const calcWinRate = totalMatches > 0 ? ((totalWins / totalMatches) * 100).toFixed(1) : 0;

        const nextStats = {
          matches: totalMatches,
          wins: totalWins,
          kills: totalKills,
          kd: parseFloat(calcKd),
          winRate: parseFloat(calcWinRate),
          mvp: totalMvp
        };
        ramPlayerCache.set(playerUID, { player: activeUserObj, stats: nextStats });
        if (isMounted) {
          setStats(nextStats);
        }
      } catch (err) {
        console.error("Error loading profile:", err);
      } finally {
        if (isMounted) setIsDataLoading(false);
      }
    };

    loadProfile();
    return () => { isMounted = false; };
  }, [playerUID, urlIgn]);

  if (activePanel === 'your_performance' || activePanel === 'team_performance') {
    const isTeam = activePanel === 'team_performance';
    return createPortal(
      <AnimatePresence>
        <motion.div 
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ type: "spring", damping: 25, stiffness: 220 }}
          className="fixed inset-0 z-[9999] bg-black text-white overflow-y-auto pb-32 flex flex-col"
        >
          {/* Sticky Header with Back Button and Dual-Tabs */}
          <div className="sticky top-0 z-[10000] bg-black/95 backdrop-blur-xl shrink-0 shadow-2xl">
            <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setActivePanelState(null);
                  if (searchParams.get('from') === 'leaderboard') navigate('/Leaderboard', { replace: true });
                }}
                className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
                title="Back to Leaderboard"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h1 className="text-sm sm:text-base font-black uppercase text-white tracking-wider truncate">
                {isMe ? 'Stats' : `${player?.ign || urlIgn || 'Player'} Stats`}
              </h1>
            </div>

            {/* Unified Dual-Tabs */}
            <div className="grid grid-cols-2 bg-black shrink-0 relative border-b border-white/[0.08] select-none">
              <button
                type="button"
                onClick={() => setActivePanelState('your_performance')}
                className={`py-2.5 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                  !isTeam ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Solo Stats
              </button>

              <button
                type="button"
                onClick={() => setActivePanelState('team_performance')}
                className={`py-2.5 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                  isTeam ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Team Stats
              </button>

              {/* Pure GPU-accelerated active tab indicator bar */}
              <div 
                className="absolute -bottom-[1px] left-0 w-1/2 h-0.5 bg-[#F35F03] transition-transform duration-200 ease-out will-change-transform pointer-events-none"
                style={{
                  transform: !isTeam ? 'translateX(0%)' : 'translateX(100%)'
                }}
              />
            </div>
          </div>

          <div className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6 space-y-4">
            {isDataLoading ? (
              <div className="space-y-4">
                {/* Header Card Skeleton */}
                <div className="bg-[#121218] border border-white/[0.06] rounded-2xl p-4 sm:p-6 flex items-center gap-4">
                  <div className="w-16 h-16 rounded-xl bh-shimmer shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-5 w-40 rounded-lg bh-shimmer" />
                    <div className="h-3 w-24 rounded-md bh-shimmer" />
                    <div className="flex gap-2 pt-1">
                      <div className="h-6 w-16 rounded-full bh-shimmer" />
                      <div className="h-6 w-16 rounded-full bh-shimmer" />
                    </div>
                  </div>
                </div>

                {/* Grid Stats Skeleton */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="bg-[#121218] border border-white/[0.06] rounded-xl p-4 space-y-2">
                      <div className="h-3 w-16 rounded bh-shimmer" />
                      <div className="h-7 w-20 rounded-lg bh-shimmer" />
                    </div>
                  ))}
                </div>

                {/* Team Members / Match History Skeleton */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="bg-[#121218] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bh-shimmer shrink-0" />
                        <div className="space-y-1.5 flex-1">
                          <div className="h-4 w-28 rounded bh-shimmer" />
                          <div className="h-3 w-20 rounded bh-shimmer" />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <div className="h-10 rounded-lg bh-shimmer" />
                        <div className="h-10 rounded-lg bh-shimmer" />
                        <div className="h-10 rounded-lg bh-shimmer" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : activePanel === 'your_performance' ? (
              <PerformanceReport player={player} stats={stats} />
            ) : (
              <TeamPerformanceReport player={player} />
            )}
          </div>
        </motion.div>
      </AnimatePresence>,
      document.body
    );
  }

  if (loading) {
    return (
      <div className={`${isDrawer ? 'h-full overflow-y-auto pb-10' : 'min-h-screen pb-20'} bg-black text-white p-2 sm:p-4 md:p-8 relative`}>
        <div className="max-w-7xl mx-auto space-y-4">
          <div className="h-8 w-20 rounded-xl bh-shimmer mb-4" />
          <div className="h-[200px] w-full rounded-2xl bh-shimmer" />
          <div className="flex gap-2">
            {[1, 2, 3].map(i => <div key={i} className="h-[80px] flex-1 rounded-xl bh-shimmer" />)}
          </div>
          <div className="flex gap-2 mt-2">
            {[1, 2].map(i => <div key={i} className="h-[80px] flex-1 rounded-xl bh-shimmer" />)}
          </div>
          <div className="h-[400px] w-full rounded-2xl bh-shimmer mt-4" />
        </div>
      </div>
    );
  }
  if (!player) return <div className="min-h-screen bg-black text-white p-20 text-center">Player not found</div>;

  const handleAddFriend = async () => {
    if (!currentUser || isMe) return;
    // If we received a request from this player, accept it
    if (friendshipStatus === 'received' && receivedRelId) {
      try {
        await Friendship.update(receivedRelId, { status: 'accepted' });
        toast.success("Friend request accepted!");
        setFriendshipStatus('friends');
      } catch (e) {
        toast.error("Error accepting request");
      }
      return;
    }
    if (friendshipStatus !== 'none') return;
    try {
      await Friendship.create({
        user_id: currentUser.id,
        friend_id: playerUID,
        status: 'pending'
      });
      
      await Notification.create({
        recipient_id: playerUID,
        type: "Friend Request",
        title: "🤝 New Friend Request",
        message: `${currentUser.ign || currentUser.username || 'Someone'} sent you a friend request!`,
        link: `/profile?uid=${currentUser.id}`,
        priority: "High",
        dismissable: true,
        created_at: new Date().toISOString()
      }).catch(err => console.error("Notification error:", err));

      toast.success("Friend request sent!");
      setFriendshipStatus('pending');
    } catch (e) {
      toast.error("Error sending request");
    }
  };

  return (
    <div 
      ref={scrollContainerRef}
      id="profile-page-container" 
      className={`${isDrawer ? 'h-full overflow-y-auto pb-10' : 'min-h-screen pb-24'} bg-black text-white relative overflow-x-hidden`}
    >
      <div className="max-w-7xl mx-auto relative">

        {/* Floating Back Button inside Banner Top-Left (Matches ProfileHeaderV2 Top-Right Controls) */}
        <div className="absolute top-2.5 left-3 sm:top-3 sm:left-4 z-30 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (searchParams.get('from') === 'leaderboard') {
                if (window.history.length > 1) {
                  navigate(-1);
                } else {
                  navigate('/Leaderboard');
                }
              } else if (isDrawer) {
                onClose();
              } else {
                if (window.history.length > 1) {
                  navigate(-1);
                } else {
                  navigate('/Leaderboard');
                }
              }
            }}
            className="flex items-center gap-1 h-8 px-3 bg-black/60 hover:bg-white/15 border border-white/20 text-white rounded-full backdrop-blur-md transition-all active:scale-95 text-xs font-bold shadow-md cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 -ml-0.5" />
            <span>Back</span>
          </button>
          
          {isMe && (
             <div className="h-8 px-3 rounded-full bg-black/60 border border-[#F35F03]/45 backdrop-blur-md flex items-center">
                <span className="text-[11px] font-bold text-[#F35F03] tracking-wider uppercase">Your Channel</span>
             </div>
          )}
        </div>
        
        {/* Profile Info Header (Edge-to-Edge OLED matching Hub/Profile.jsx) */}
        <ProfileHeaderV2 
          player={player} 
          isMe={isMe} 
          isFriend={friendshipStatus === 'friends'} 
          onMessageClick={!isMe && currentUser ? () => setShowChat(true) : undefined}
        />

        <div className="px-2 sm:px-4 max-w-lg sm:max-w-xl mx-auto w-full mt-3 space-y-3">
          {/* Action Buttons for own channel */}
          {isMe && (
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'groups', icon: Users, label: 'Groups' },
                { id: 'creator_studio', icon: Video, label: 'Create' },
                { id: 'store', icon: ShoppingCart, label: 'Shop' },
              ].map(btn => (
                <button 
                  key={btn.id}
                  onClick={() => setActivePanel(btn.id)}
                  className="w-full bg-[#0c0c0e] hover:bg-white/[0.06] border border-white/10 hover:border-[#F35F03]/50 rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-[0.98] group shadow-sm cursor-pointer"
                >
                  <btn.icon className="w-5 h-5 text-white group-hover:text-[#F35F03] transition-colors" />
                  <span className="text-[11px] font-bold text-zinc-300 group-hover:text-[#F35F03] text-center leading-tight transition-colors">{btn.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Performance & Team Cards (Matches Profile.jsx #0c0c0e OLED style) */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 w-full">
            {[
              { id: 'your_performance', icon: BarChart, label: isMe ? 'Your Stats' : `${player?.ign?.split(' ')[0] || 'Player'} Stats` },
              { id: 'team_performance', icon: Users, label: isMe ? 'Team Stats' : `${player?.ign?.split(' ')[0] || 'Player'} Team` },
            ].map(btn => (
              <button 
                key={btn.id}
                onClick={() => setActivePanel(btn.id)}
                className="w-full bg-[#0c0c0e] hover:bg-white/[0.06] border border-white/10 hover:border-[#F35F03]/50 rounded-2xl py-3.5 px-3 flex items-center justify-center gap-2 transition-all active:scale-[0.98] group shadow-sm cursor-pointer"
              >
                <btn.icon className="w-4 h-4 sm:w-5 sm:h-5 text-white group-hover:text-[#F35F03] transition-colors shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#F35F03] truncate transition-colors">{btn.label}</span>
              </button>
            ))}
          </div>

          {/* Activity Feed */}
          {isMe && (
            <ActivityFeedV2 player={player} />
          )}
          
          {/* Export Card at Bottom */}
          <div className="pt-2 flex justify-center w-full pb-16">
            <PlayerCardExport 
              player={player} 
              stats={stats} 
              inline={true} 
              isMe={isMe}
              isFriend={friendshipStatus === 'friends'}
              scrollContainerRef={isDrawer ? scrollContainerRef : undefined} 
            />
          </div>
        </div>

      </div>

        {/* Sliding Panel Overlay */}
        {createPortal(
          <AnimatePresence>
            {/* Overlays */}
            <StoreDrawer isOpen={activePanel === 'store'} onClose={() => setActivePanel(null)} />
      
            {activePanel && activePanel !== 'store' && (
              <motion.div 
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: "spring", damping: 25, stiffness: 200 }}
                className="fixed inset-0 z-[200] bg-black overflow-y-auto"
              >
              
              {activePanel === 'creator_studio' ? (
                <CreatorStudioPanel user={currentUser} onClose={() => setActivePanel(null)} />
              ) : (
                <>
                  {/* Panel Header */}
                  <div className="sticky top-0 z-10 bg-black/95 backdrop-blur-md border-b border-white/10 px-4 py-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <button 
                        onClick={() => setActivePanel(null)}
                        className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <h2 className="text-base sm:text-lg font-black uppercase tracking-wider text-white">
                        {activePanel === 'your_performance' && 'Your Performance'}
                        {activePanel === 'team_performance' && 'Team Performance'}
                        {activePanel === 'store' && 'Store'}
                        {activePanel === 'groups' && 'My Groups'}
                        {activePanel === 'social' && 'Social'}
                        {activePanel === 'activity_feed' && 'Following Updates'}
                      </h2>
                    </div>
                      
                      {activePanel === 'groups' && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors">
                              <MoreVertical className="w-5 h-5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="z-[250] w-56 bg-zinc-950 border-white/15 rounded-xl p-2 shadow-2xl">
                            <DropdownMenuItem 
                              onClick={() => window.dispatchEvent(new CustomEvent('openJoinGroup'))}
                              className="flex items-center gap-3 cursor-pointer rounded-lg text-zinc-200 hover:text-white hover:bg-zinc-900 py-2.5 px-3 mb-1 transition-colors"
                            >
                              <div className="w-8 h-8 rounded-full bg-zinc-900 flex items-center justify-center">
                                <UserPlus className="w-4 h-4 text-[#F35F03]" /> 
                              </div>
                              <span className="font-medium">Join Group</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              onClick={() => window.dispatchEvent(new CustomEvent('openCreateGroup'))}
                              className="flex items-center gap-3 cursor-pointer rounded-lg text-black bg-white hover:bg-zinc-200 py-2.5 px-3 transition-colors shadow-sm"
                            >
                              <div className="w-8 h-8 rounded-full bg-zinc-200 flex items-center justify-center">
                                <Plus className="w-4 h-4 text-black" />
                              </div>
                              <span className="font-bold">Create Group</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
      
                  {/* Panel Content */}
                  <div className="p-4 max-w-7xl mx-auto pb-20">
                    {activePanel === 'your_performance' && (
                      <div className="animate-in fade-in duration-500">
                        <PerformanceReport player={player} stats={stats} />
                      </div>
                    )}
                    {activePanel === 'team_performance' && (
                      <div className="animate-in fade-in duration-500">
                        <TeamPerformanceReport player={player} />
                      </div>
                    )}
      
                    {activePanel === 'groups' && (
                      <UserGroupsPanel />
                    )}
                    {activePanel === 'activity_feed' && (
                      <div className="animate-in fade-in duration-500">
                        <ActivityFeedV2 player={player} hideHeader={true} className="mt-0" />
                      </div>
                    )}
                    {activePanel === 'social' && (
                      <div className="animate-in fade-in duration-500">
                        <ActivityFeedV2 player={player} hideHeader={true} className="mt-0" />
                      </div>
                    )}
                  </div>
                </>
              )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
        {showChat && !isMe && player && createPortal(
          <div className="fixed inset-0 z-[9999] bg-black">
            <DirectChatWrapper 
              user={currentUser} 
              recipient={player} 
              onClose={() => setShowChat(false)} 
            />
          </div>,
          document.body
        )}
    </div>
  );
}