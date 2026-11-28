import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { User } from "@/entities/User";
import { Notification } from "@/entities/Notification";
import { PaymentRequest } from "@/entities/PaymentRequest";
import { RedeemRequest } from "@/entities/RedeemRequest";
import { Registration } from "@/entities/Registration";
import { Diamond } from "@/entities/Diamond";
import { GlobalChat } from "@/entities/GlobalChat";
import { ActiveUser } from "@/entities/ActiveUser";
import { TaskSubmission } from "@/entities/TaskSubmission";
import { TournamentLeaderboard } from "@/entities/TournamentLeaderboard";
import { UploadFile } from "@/integrations/Core";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Trophy, Shield, Copy, Link2, X, Plus, Trash2, Users, Save, Download, BarChart2, Bookmark, MessageSquare, Gamepad2, Headset, Swords, Activity, ArrowLeft, ChevronLeft, UserPlus, UserCog, ChevronRight, Ban, ShoppingCart, Star, Search, MoreVertical, Video, Globe, Ticket, Crown, BadgeCheck, IdCard, KeyRound } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/AuthContext";
import UserGroupsPanel from "../components/profile/UserGroupsPanel";
import StoreDrawer from "../components/profile/StoreDrawer";
import CreatorStudioPanel from "@/components/profile/v2/CreatorStudioPanel";
import CreatorOnboardingSheet from "@/components/profile/v2/CreatorOnboardingSheet";
import MediaUploadModal from "@/components/profile/v2/MediaUploadModal";
import { db, collection, query, where, getDocs } from "@/lib/supabaseAdapter";
import { Channel } from "@/api/entities";
import AccountSettingsDrawer from "@/components/profile/v2/AccountSettingsDrawer";
import ProfileSettingsDrawer from "@/components/profile/v2/ProfileSettingsDrawer";
import BlockedUsersDrawer from "@/components/profile/v2/BlockedUsersDrawer";
import FriendList from "@/components/social/FriendList";
import DirectMessageList from "@/components/social/DirectMessageList";
import PartySystem from "@/components/social/PartySystem";

import ProfileHeaderV2 from "@/components/profile/v2/ProfileHeaderV2";
import SquadsDrawer from '@/components/profile/v2/SquadsDrawer';
import FindTeammatesDrawer from '@/components/profile/v2/FindTeammatesDrawer';
import PartyInviteDrawer from '@/components/profile/v2/PartyInviteDrawer';
import TeamPerformanceReport from '@/components/profile/v2/TeamPerformanceReport';
import PerformanceReport from "@/components/profile/v2/PerformanceReport";
import ActivityFeedV2 from "@/components/profile/v2/ActivityFeedV2";
import PlayerCardExport from "@/components/profile/PlayerCardExport";
import AddFriendDrawer from "@/components/profile/v2/AddFriendDrawer";
import MessagesDrawer from "@/components/profile/v2/MessagesDrawer";
import FriendsDrawer from "@/components/profile/v2/FriendsDrawer";
import ChatsIcon from "@/components/ui/ChatsIcon";
import SquadIcon from "@/components/ui/SquadIcon";
import RecruitIcon from "@/components/ui/RecruitIcon";
import PartyIcon from "@/components/ui/PartyIcon";
import OrganiserSubscriptionModal from "@/components/organiser/OrganiserSubscriptionModal";
import OrganiserDashboard from "@/pages/OrganiserDashboard";
import { createPageUrl } from "@/utils";

const LOGO_BASE64 = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgZmlsbD0iI2Y5NzMxNiIvPjx0ZXh0IHg9IjUwIiB5PSI1NSIgZm9udC1mYW1pbHk9IkFyaWFsIiBmb250LXNpemU9IjQwIiBmb250LXdlaWdodD0iYm9sZCIgZmlsbD0id2hpdGUiIHRleHQtYW5jaG9yPSJtaWRkbGUiPkJIPC90ZXh0Pjwvc3ZnPg==";

import { format } from "date-fns";
import { ProfileSkeleton } from "@/components/SkeletonLoader";
import { supabase } from "@/lib/supabaseClient";
import { useHideBottomNav } from "@/utils/bottomNavManager";

const pushTransition = {
  duration: 0.28,
  ease: [0.32, 0.72, 0, 1]
};

export default function Profile() {
  const { user: authUser, reloadUser } = useAuth();
  const navigate = useNavigate();
  const [user, setUser] = useState(() => {
    try {
      const cached = localStorage.getItem('bh_cached_profile_v2');
      if (cached && cached !== 'null' && cached !== 'undefined') {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.id) {
          if (authUser?.id && parsed.id !== authUser.id && parsed.auth_id !== authUser.id && parsed.email !== authUser.email) {
            return authUser;
          }
          if (!parsed.banner_url) {
            parsed.banner_url = localStorage.getItem(`bh_banner_${parsed.id}`) || 
                               localStorage.getItem('bh_banner_me') || 
                               (parsed.email === 'shopecdiv@gmail.com' ? 'https://d3chx8gzg76fvd.cloudfront.net/uploads/1793896802419_1in83n_download.webp' : '');
          }
          if (!parsed.avatar_url || parsed.avatar_url.includes('disnbfcxycwanprgcjer')) {
            parsed.avatar_url = localStorage.getItem(`bh_avatar_${parsed.id}`) || 
                              (parsed.email === 'shopecdiv@gmail.com' ? 'https://ldyipboiekatotlhmyxh.supabase.co/storage/v1/object/public/media/uploads/1793495720445_up5qtl_54437.png' : '');
          }
          return parsed;
        }
      }
    } catch { }
    return authUser || null;
  });
  const [loading, setLoading] = useState(() => {
    try {
      const cached = localStorage.getItem('bh_cached_profile_v2');
      if (cached && cached !== 'null' && cached !== 'undefined') {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.id) return false;
      }
    } catch { }
    return !authUser;
  });
  const [backgroundSyncing, setBackgroundSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formData, setFormData] = useState({});
  const [profileUnread, setProfileUnread] = useState(0);
  const [partyUnread, setPartyUnread] = useState(0);
  const [groupUnread, setGroupUnread] = useState(0);
  const [requestsUnread, setRequestsUnread] = useState(0);
  const [friends, setFriends] = useState([]);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [showAvatarInput, setShowAvatarInput] = useState(false);
  const [showFollowersModal, setShowFollowersModal] = useState(false);
  const [userRegistrations, setUserRegistrations] = useState(() => {
    try {
      const cached = localStorage.getItem('bh_cached_regs_v2');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [userDiamond, setUserDiamond] = useState(() => {
    try {
      const cached = localStorage.getItem('bh_cached_diamond_v2');
      return cached ? JSON.parse(cached) : null;
    } catch { return null; }
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const [isOrganiserModalOpen, setIsOrganiserModalOpen] = useState(false);
  const activePanel = searchParams.get('panel');
  const [performanceTab, setPerformanceTab] = useState(searchParams.get('panel') === 'team_performance' ? 'team' : 'solo');
  const location = useLocation();

  useEffect(() => {
    if (activePanel === 'team_performance') {
      setPerformanceTab('team');
    } else if (activePanel === 'your_performance' || activePanel === 'performance') {
      setPerformanceTab('solo');
    }
  }, [activePanel]);

  // Creator state with published media requirement (hydrates fast from cache, verifies against Supabase)
  const [creatorChannel, setCreatorChannel] = useState(() => {
    try {
      const uid = authUser?.id || user?.id;
      if (!uid) return null;
      return JSON.parse(localStorage.getItem(`bh_creator_channel_${uid}`) || 'null');
    } catch {
      return null;
    }
  });
  const [hasPublishedMedia, setHasPublishedMedia] = useState(() => {
    try {
      const uid = authUser?.id || user?.id;
      if (!uid) return false;
      return localStorage.getItem(`bh_creator_has_media_${uid}`) === 'true';
    } catch {
      return false;
    }
  });
  const [showCreatorSheet, setShowCreatorSheet] = useState(false);
  const [initialUploadFile, setInitialUploadFile] = useState(null);
  const [isInitialUploadOpen, setIsInitialUploadOpen] = useState(false);

  const syncCreatorCache = (uid, channelObj, hasMedia) => {
    if (!uid) return;
    try {
      if (channelObj) {
        localStorage.setItem(`bh_creator_channel_${uid}`, JSON.stringify(channelObj));
      } else {
        localStorage.removeItem(`bh_creator_channel_${uid}`);
      }
      if (hasMedia) {
        localStorage.setItem(`bh_creator_has_media_${uid}`, 'true');
      } else {
        localStorage.removeItem(`bh_creator_has_media_${uid}`);
      }
      localStorage.removeItem('bh_creator_channel_me');
    } catch {}
  };

  useEffect(() => {
    if (!user?.id) return;
    const verifyCreatorStatus = async () => {
      try {
        const userIds = Array.from(new Set([user.id, user.auth_id].filter(Boolean).map(String)));
        const channelOr = userIds.flatMap(id => [`owner_id.eq.${id}`, `user_id.eq.${id}`]).join(',');
        const postOr = userIds.flatMap(id => [`user_id.eq.${id}`, `author_id.eq.${id}`]).join(',');

        const [{ data: channels }, { data: posts }] = await Promise.all([
          supabase.from('channels').select('*').or(channelOr).limit(1),
          supabase.from('media_posts').select('id, status').or(postOr).limit(20),
        ]);

        let activeChannel = Array.isArray(channels) && channels.length > 0 ? channels[0] : null;
        const hasMedia = Array.isArray(posts) && posts.some(p => p?.status !== 'deleted');

        // If user already has published media from legacy account without a channel row, auto-create channel cleanly
        if (!activeChannel && hasMedia) {
          const displayName = user.ign || user.full_name || user.name || 'Creator';
          const rawHandle = displayName.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'creator';
          const newCh = {
            id: 'ch_' + Date.now() + Math.random().toString(36).slice(2, 6),
            owner_id: user.id,
            user_id: user.id,
            name: displayName,
            handle: `@${rawHandle}_${String(user.id).slice(-4).replace(/[^a-z0-9]/gi, '')}`,
            description: '',
            logo_url: user.avatar_url || '',
            banner_url: 'https://images.unsplash.com/photo-1614680376593-902f74cf0d41?q=80&w=1000',
            is_verified: false,
            subscribers_count: 0,
            created_date: new Date().toISOString(),
          };
          const { data: createdCh } = await supabase.from('channels').insert([newCh]).select().maybeSingle();
          activeChannel = createdCh || newCh;
        }

        setCreatorChannel(activeChannel);
        setHasPublishedMedia(hasMedia);
        syncCreatorCache(user.id, activeChannel, hasMedia);
      } catch (err) {
        console.warn("Error verifying creator status:", err);
      }
    };
    verifyCreatorStatus();
  }, [user?.id, user?.auth_id]);

  const handleCreateClick = () => {
    if (hasPublishedMedia) {
      setActivePanel('creator_studio');
    } else {
      setShowCreatorSheet(true);
    }
  };

  // Keep user in sync with authUser from AuthContext
  useEffect(() => {
    if (authUser && authUser.id) {
      setUser(prev => {
        const isSameAccount = prev && (prev.id === authUser.id || prev.auth_id === authUser.id || prev.email === authUser.email);
        const merged = isSameAccount ? { ...prev, ...authUser } : { ...authUser };
        if (!merged.avatar_url || merged.avatar_url.includes('disnbfcxycwanprgcjer')) {
          if (merged.email === 'shopecdiv@gmail.com') {
            merged.avatar_url = 'https://ldyipboiekatotlhmyxh.supabase.co/storage/v1/object/public/media/avatars/shopecdiv.png';
          } else {
            merged.avatar_url = '';
          }
        }
        return merged;
      });
      loadUser(authUser);
    }
  }, [authUser]);

  const setActivePanel = (panelName) => {
    if (!panelName && location.state?.returnTo) {
      navigate(location.state.returnTo);
      return;
    }
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (panelName) {
        next.set('panel', panelName);
      } else {
        next.delete('panel');
        next.delete('chatId');
        next.delete('drawer');
        next.delete('from');
        next.delete('action');
        next.delete('settings');
      }
      return next;
    }, { replace: false });
  };

  const [activeDrawer, setActiveDrawer] = useState(null);
  const [activeSheetsCount, setActiveSheetsCount] = useState(0);

  useEffect(() => {
    const handleSheetToggle = (e) => {
      if (e.detail?.side === 'right') {
        setActiveSheetsCount((prev) => (e.detail.open ? prev + 1 : Math.max(0, prev - 1)));
      }
    };
    window.addEventListener('bh-sheet-toggle', handleSheetToggle);
    return () => window.removeEventListener('bh-sheet-toggle', handleSheetToggle);
  }, []);

  // Listen for Party drawer status events
  useEffect(() => {
    const handlePartyStatus = (e) => {
      if (e.detail?.open) {
        setActiveDrawer('party');
      } else {
        setActiveDrawer((prev) => (prev === 'party' ? null : prev));
      }
    };
    window.addEventListener('party-drawer-status', handlePartyStatus);
    return () => window.removeEventListener('party-drawer-status', handlePartyStatus);
  }, []);

  // Listen for direct chat / messages drawer open events
  useEffect(() => {
    const handleOpenDirectChat = () => {
      setActiveDrawer('messages');
    };
    window.addEventListener('bh-open-direct-chat', handleOpenDirectChat);
    return () => window.removeEventListener('bh-open-direct-chat', handleOpenDirectChat);
  }, []);

  // Sync activeDrawer with URL query params if drawer=messages or drawer=friends
  useEffect(() => {
    const drawerParam = searchParams.get('drawer') || searchParams.get('openDrawer');
    if (drawerParam === 'messages' || drawerParam === 'message') {
      setActiveDrawer('messages');
    } else if (drawerParam === 'friends' || drawerParam === 'friend') {
      setActiveDrawer('friends');
    }
  }, [searchParams]);

  // When activePanel opens, clear activeDrawer so they don't collide
  useEffect(() => {
    if (activePanel) {
      setActiveDrawer(null);
    }
  }, [activePanel]);

  // Safety cleanup for desynced portals
  useEffect(() => {
    if (!activePanel && !activeDrawer) {
      const timer = setTimeout(() => {
        const hasOpenRadix = Boolean(document.querySelector('[data-radix-portal] [data-state="open"]'));
        if (!hasOpenRadix && activeSheetsCount > 0) {
          setActiveSheetsCount(0);
        }
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [activePanel, activeDrawer, activeSheetsCount]);

  const isPagePushed = Boolean(activePanel || activeDrawer || activeSheetsCount > 0);
  useHideBottomNav(isPagePushed, 'profile-hub-pushed');

  const [groupSearchQuery, setGroupSearchQuery] = useState("");
  const [isGroupSearchVisible, setIsGroupSearchVisible] = useState(false);
  const [activeParty, setActiveParty] = useState(null);
  const [hasGroups, setHasGroups] = useState(false);

  useEffect(() => {
    if (!authUser?.id) return;
    const uId = authUser.id;
    const uAuthId = authUser.auth_id || (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : uId);

    const fetchGroups = async () => {
      try {
        const { data: allGroups } = await supabase.from('user_groups').select('*');
        const myGroups = (allGroups || []).filter(g => 
          g.admin_id === uId || g.admin_id === uAuthId || 
          (Array.isArray(g.members) && (g.members.includes(uId) || g.members.includes(uAuthId)))
        );
        setHasGroups(myGroups.length > 0);
      } catch (err) {
        console.warn('fetchGroups warning:', err);
      }
    };
    fetchGroups();
  }, [authUser?.id, authUser?.auth_id]);

  useEffect(() => {
    if (!authUser?.id) return;
    const uId = authUser.id;
    const uAuthId = authUser.auth_id || (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : uId);

    const fetchParties = async () => {
      try {
        const { data: allParties } = await supabase.from('parties').select('*');
        const myParty = (allParties || []).find(p => 
          p.leader_id === uId || p.leader_id === uAuthId || 
          (Array.isArray(p.members) && (p.members.includes(uId) || p.members.includes(uAuthId)))
        );
        setActiveParty(myParty || null);
      } catch (err) {
        console.warn('fetchParties warning:', err);
      }
    };
    fetchParties();
  }, [authUser?.id, authUser?.auth_id]);

  useEffect(() => {
    const handleProfileUnread = (e) => {
      if (e && e.detail) {
        setProfileUnread(e.detail.direct !== undefined ? e.detail.direct : e.detail.total);
        setPartyUnread(e.detail.party || 0);
        setGroupUnread(e.detail.group || 0);
        setRequestsUnread(e.detail.requests || 0);
      } else {
        setProfileUnread(parseInt(localStorage.getItem('directProfileUnread') || localStorage.getItem('totalProfileUnread') || '0'));
        setPartyUnread(parseInt(localStorage.getItem('partyProfileUnread') || '0'));
        setGroupUnread(parseInt(localStorage.getItem('groupProfileUnread') || '0'));
        setRequestsUnread(parseInt(localStorage.getItem('requestsProfileUnread') || '0'));
      }
    };
    handleProfileUnread();
    window.addEventListener('profileUnreadUpdated', handleProfileUnread);
    return () => window.removeEventListener('profileUnreadUpdated', handleProfileUnread);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const handleOpenGroups = () => {
      setActivePanel('groups');
    };
    window.addEventListener('open-groups-panel', handleOpenGroups);
    return () => window.removeEventListener('open-groups-panel', handleOpenGroups);
  }, []);

  // Prevent background scrolling when a full-screen panel is open
  useEffect(() => {
    if (activePanel) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [activePanel]);

  useEffect(() => {
    loadUser();
  }, []);

  const loadUser = async (fallbackUser = null) => {
    const currentValid = user || fallbackUser || authUser;
    if (currentValid && currentValid.id) {
      setLoading(false);
      setBackgroundSyncing(true);
    }

    try {
      let currentUser = await User.me().catch(() => null);
      if (!currentUser || !currentUser.id) {
        currentUser = fallbackUser || authUser;
      }
      if (!currentUser && authUser) {
        currentUser = await User.get(authUser.id).catch(() => null);
      }
      if (!currentUser || !currentUser.id) {
        return;
      }

      if (!currentUser.banner_url) {
        if (currentUser.email === 'shopecdiv@gmail.com' || currentUser.id === '68ee96b7cabd2c2d7af587d1') {
          currentUser.banner_url = 'https://d3chx8gzg76fvd.cloudfront.net/uploads/1793896802419_1in83n_download.webp';
        } else if (authUser?.banner_url || authUser?.user_metadata?.banner_url) {
          currentUser.banner_url = authUser.banner_url || authUser.user_metadata.banner_url;
        }
      }

      // Cache it for instant next load
      try {
        localStorage.setItem('bh_cached_profile_v2', JSON.stringify(currentUser));
        if (currentUser.banner_url) {
          localStorage.setItem('bh_banner_' + currentUser.id, currentUser.banner_url);
          localStorage.setItem('bh_banner_me', currentUser.banner_url);
          localStorage.setItem('bh_banner_current', currentUser.banner_url);
        }
      } catch (e) {}
      
      setUser(currentUser);
      setFormData({
        full_name: currentUser.full_name || "",
        game_uid: currentUser.game_uid || "",
        phone: currentUser.phone || "",
        bio: currentUser.bio || ""
      });
      setAvatarUrl(currentUser.avatar_url || "");
      
      // Load performance data in background
      Registration.filter({ team_leader_id: currentUser.id }).then(regs => {
        const r = regs || [];
        setUserRegistrations(r);
        setUser(prev => prev ? { ...prev, total_tournaments: r.length } : prev);
      }).catch(() => {});
      
      Diamond.filter({ user_id: currentUser.id }).then(d => setUserDiamond(d?.[0] || null)).catch(() => {});

      TournamentLeaderboard.filter({ user_id: currentUser.id }).then(leaderboards => {
        if (!leaderboards) return;
        let total_kills = 0;
        let total_wins = 0;
        leaderboards.forEach(lb => {
          total_kills += (lb.kills || 0);
          if (lb.wins > 0) total_wins += 1;
        });
        setUser(prev => prev ? { ...prev, total_kills, total_wins } : prev);
      }).catch(() => {});
    } catch (e) {
      console.error("[Profile.loadUser] Error:", e);
    } finally {
      setLoading(false);
      setBackgroundSyncing(false);
    }
  };


  const handleSave = async () => {
    if (formData.ign && formData.ign !== user.ign) {
      const existingUsers = await User.filter({ ign: formData.ign });
      const ignExists = existingUsers.some(u => u.id !== user.id);
      if (ignExists) {
        const suggestions = [
          formData.ign + Math.floor(Math.random() * 100),
          formData.ign + "FF",
          formData.ign + "YT",
          "Pro" + formData.ign
        ];
        alert(`⚠️ IGN "${formData.ign}" already taken!\n\nSuggestions:\n${suggestions.join('\n')}`);
        return;
      }
    }
    
    setSaving(true);
    try {
      await User.updateMyUserData(formData);
      await loadUser();
      alert("✅ Profile updated!");
    } catch (error) {
      console.error("Error:", error);
      alert("Failed to save");
    }
    setSaving(false);
  };

  const stats = {
    matches: user?.matches_played || 0,
    wins: user?.wins || 0,
    kills: user?.kills || 0,
    kd: user?.kd_ratio || 0,
    winRate: user?.matches_played ? ((user?.wins || 0) / user?.matches_played * 100).toFixed(1) : 0,
    mvp: user?.mvp_count || 0,
    tournaments: userRegistrations.length || 0
  };

  const renderPerformancePanel = () => {
    const isTeam = performanceTab === 'team';
    return (
      <div className="min-h-full bg-black text-white flex flex-col">
        {/* Sticky Header + Unified Dual-Tabs */}
        <div className="sticky top-0 z-[10000] bg-black/95 backdrop-blur-xl shrink-0 shadow-2xl">
          <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (searchParams.get('from') === 'leaderboard') {
                  setActivePanel(null);
                  navigate('/Leaderboard', { replace: true });
                } else {
                  setActivePanel(null);
                }
              }}
              className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-black uppercase text-white tracking-wider truncate">
              Stats
            </h1>
          </div>

          {/* Unified Dual-Tabs (Flush directly under header at all times) */}
          <div className="grid grid-cols-2 bg-black shrink-0 relative border-b border-white/[0.08] select-none">
            <button
              type="button"
              onClick={() => {
                setPerformanceTab('solo');
                if (activePanel === 'team_performance') setActivePanel('your_performance');
              }}
              className={`py-2.5 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                !isTeam
                  ? 'text-white'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Solo Stats
            </button>

            <button
              type="button"
              onClick={() => {
                setPerformanceTab('team');
                if (activePanel === 'your_performance') setActivePanel('team_performance');
              }}
              className={`py-2.5 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                isTeam
                  ? 'text-white'
                  : 'text-zinc-500 hover:text-zinc-300'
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

        <div className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6 space-y-4 pb-24">
          {loading ? (
            <div className="space-y-4">
              {/* Header Card Skeleton */}
              <div className="bg-zinc-900 border border-white/10 rounded-2xl p-4 sm:p-6 flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl bh-shimmer shrink-0" />
                <div className="space-y-2 flex-1">
                  <div className="h-5 bh-shimmer rounded w-1/3" />
                  <div className="h-4 bh-shimmer rounded w-1/2" />
                </div>
              </div>

              {/* Performance Stats Skeleton */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="bg-zinc-900 border border-white/10 rounded-xl p-4 space-y-2">
                    <div className="h-3 w-16 bh-shimmer rounded" />
                    <div className="h-7 w-20 bh-shimmer rounded-lg" />
                  </div>
                ))}
              </div>

              {/* Team Members / Match History Skeleton */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="bg-zinc-900 border border-white/10 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-full bh-shimmer shrink-0" />
                      <div className="space-y-1.5 flex-1">
                        <div className="h-4 w-28 bh-shimmer rounded" />
                        <div className="h-3 w-20 bh-shimmer rounded" />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="h-10 bh-shimmer rounded-lg" />
                      <div className="h-10 bh-shimmer rounded-lg" />
                      <div className="h-10 bh-shimmer rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : !isTeam ? (
            <PerformanceReport player={user} stats={stats} userRegistrations={userRegistrations} />
          ) : (
            <TeamPerformanceReport player={user} />
          )}
        </div>
      </div>
    );
  };

  if (loading) {
    return <ProfileSkeleton />;
  }

  return (
    <div className="w-full min-h-screen bg-black overflow-hidden relative">
      <motion.div
        animate={{
          x: isPagePushed ? '-12%' : '0%',
        }}
        transition={pushTransition}
        style={{
          willChange: 'transform',
          pointerEvents: isPagePushed ? 'none' : 'auto',
        }}
        className="min-h-screen-safe bg-black text-white pb-32 pb-safe overflow-x-hidden w-full relative transform-gpu"
      >
      <div className="max-w-7xl mx-auto">
        {/* Header & Main Actions */}
        <ProfileHeaderV2 
          player={user} 
          isMe={true} 
          unreadMessages={profileUnread} 
          requestsUnread={requestsUnread} 
          groupUnread={groupUnread}
          activeDrawer={activeDrawer}
          setActiveDrawer={setActiveDrawer}
        />

        <div className="px-1.5 sm:px-4 max-w-lg sm:max-w-xl mx-auto w-full">
          {/* Quick Connect Bar: Pure Circular Action Buttons (5-item row, balanced & compact) */}
          <div className="grid grid-cols-5 gap-2 sm:gap-4 my-4 py-1 w-full">
            {/* 1. Messages */}
            <MessagesDrawer 
              user={user}
              open={activeDrawer === 'messages'}
              onOpenChange={(val) => setActiveDrawer(val ? 'messages' : null)}
            >
              <button 
                type="button"
                className="flex flex-col items-center justify-center gap-1.5 group cursor-pointer w-full transition-all active:scale-95 bg-transparent border-none p-0 outline-none"
              >
                <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/20 group-hover:border-[#F35F03] flex items-center justify-center transition-all shadow-md group-hover:shadow-[0_0_16px_rgba(243,95,3,0.3)]">
                  <ChatsIcon className="w-6 h-6 sm:w-7 sm:h-7 text-white group-hover:text-[#F35F03] transition-colors" />
                  {(profileUnread + groupUnread) > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-red-500 rounded-full flex items-center justify-center text-[10px] font-black text-white px-1 shadow-[0_0_8px_rgba(239,68,68,0.7)] z-10 border-2 border-black">
                      {(profileUnread + groupUnread) > 99 ? '99+' : (profileUnread + groupUnread)}
                    </span>
                  )}
                </div>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-300 group-hover:text-white transition-colors text-center truncate max-w-full leading-tight">
                  Chats
                </span>
              </button>
            </MessagesDrawer>

            {/* 2. Friends */}
            <FriendsDrawer 
              user={user} 
              isMe={true}
              open={activeDrawer === 'friends'}
              onOpenChange={(val) => setActiveDrawer(val ? 'friends' : null)}
            >
              <button 
                type="button"
                className="flex flex-col items-center justify-center gap-1.5 group cursor-pointer w-full transition-all active:scale-95 bg-transparent border-none p-0 outline-none"
              >
                <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/20 group-hover:border-[#F35F03] flex items-center justify-center transition-all shadow-md group-hover:shadow-[0_0_16px_rgba(243,95,3,0.3)]">
                  <Users className="w-6 h-6 sm:w-7 sm:h-7 text-white group-hover:text-[#F35F03] transition-colors" />
                  {requestsUnread > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-red-500 rounded-full flex items-center justify-center text-[10px] font-black text-white px-1 shadow-[0_0_8px_rgba(239,68,68,0.7)] z-10 border-2 border-black">
                      {requestsUnread > 99 ? '99+' : requestsUnread}
                    </span>
                  )}
                </div>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-300 group-hover:text-white transition-colors text-center truncate max-w-full leading-tight">
                  Friends
                </span>
              </button>
            </FriendsDrawer>

            {/* 3. Party */}
            <div 
              onClick={() => {
                setActiveDrawer('party');
                window.dispatchEvent(new CustomEvent('open-party-drawer'));
              }}
              className="w-full cursor-pointer flex justify-center"
            >
              <button 
                type="button"
                className="flex flex-col items-center justify-center gap-1.5 group cursor-pointer w-full transition-all active:scale-95 bg-transparent border-none p-0 outline-none"
              >
                <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/20 group-hover:border-[#F35F03] flex items-center justify-center transition-all shadow-md group-hover:shadow-[0_0_16px_rgba(243,95,3,0.3)]">
                  <PartyIcon className="w-6 h-6 sm:w-7 sm:h-7 text-white group-hover:text-[#F35F03] transition-colors" />
                  {partyUnread > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-red-500 rounded-full flex items-center justify-center text-[10px] font-black text-white px-1 shadow-[0_0_8px_rgba(239,68,68,0.7)] z-10 border-2 border-black">
                      {partyUnread > 99 ? '99+' : partyUnread}
                    </span>
                  )}
                </div>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-300 group-hover:text-white transition-colors text-center truncate max-w-full leading-tight">
                  Party
                </span>
              </button>
            </div>

            {/* 4. Your Team */}
            <SquadsDrawer 
              user={user}
              isOpen={activeDrawer === 'squads'}
              onOpenChange={(val) => setActiveDrawer(val ? 'squads' : null)}
            >
              <button 
                type="button"
                onClick={() => setActiveDrawer('squads')}
                className="flex flex-col items-center justify-center gap-1.5 group cursor-pointer w-full transition-all active:scale-95 bg-transparent border-none p-0 outline-none"
              >
                <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/20 group-hover:border-[#F35F03] flex items-center justify-center transition-all shadow-md group-hover:shadow-[0_0_16px_rgba(243,95,3,0.3)]">
                  <SquadIcon className="w-6 h-6 sm:w-7 sm:h-7 text-white group-hover:text-[#F35F03] transition-colors" />
                </div>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-300 group-hover:text-white transition-colors text-center truncate max-w-full leading-tight">
                  Your Team
                </span>
              </button>
            </SquadsDrawer>

            {/* 5. Find Players */}
            <FindTeammatesDrawer 
              user={user}
              isOpen={activeDrawer === 'recruit'}
              onOpenChange={(val) => setActiveDrawer(val ? 'recruit' : null)}
            >
              <button 
                type="button"
                onClick={() => setActiveDrawer('recruit')}
                className="flex flex-col items-center justify-center gap-1.5 group cursor-pointer w-full transition-all active:scale-95 bg-transparent border-none p-0 outline-none"
              >
                <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/20 group-hover:border-[#F35F03] flex items-center justify-center transition-all shadow-md group-hover:shadow-[0_0_16px_rgba(243,95,3,0.3)]">
                  <RecruitIcon className="w-6 h-6 sm:w-7 sm:h-7 text-white group-hover:text-[#F35F03] transition-colors" />
                </div>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-300 group-hover:text-white transition-colors text-center truncate max-w-full leading-tight">
                  Recruit
                </span>
              </button>
            </FindTeammatesDrawer>
          </div>

        {/* Hub Action Cards: Post, Store, Performance, Organiser's Pass (Unified 2x2 Grid) */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3 my-3 w-full">
          {/* 1. Create / Creator Studio */}
          <button 
            onClick={handleCreateClick}
            data-testid="hub-creator-btn"
            className="w-full bg-[#0c0c0e] hover:bg-white/[0.06] border border-white/10 hover:border-[#F35F03]/50 rounded-2xl py-3.5 px-4 flex items-center justify-center gap-2.5 transition-all active:scale-[0.98] group shadow-sm cursor-pointer"
          >
            <Video className={`w-5 h-5 transition-colors ${hasPublishedMedia ? 'text-[#F35F03]' : 'text-white group-hover:text-[#F35F03]'}`} />
            <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#F35F03] transition-colors">
              {hasPublishedMedia ? 'Creator Studio' : 'Create'}
            </span>
          </button>

          {/* 2. Shop */}
          <button 
            onClick={() => setActivePanel('store')}
            className="w-full bg-[#0c0c0e] hover:bg-white/[0.06] border border-white/10 hover:border-[#F35F03]/50 rounded-2xl py-3.5 px-4 flex items-center justify-center gap-2.5 transition-all active:scale-[0.98] group shadow-sm cursor-pointer"
          >
            <ShoppingCart className="w-5 h-5 text-white group-hover:text-[#F35F03] transition-colors" />
            <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#F35F03] transition-colors">Shop</span>
          </button>

          {/* 3. Stats (Combined Solo + Team) */}
          <button 
            onClick={() => setActivePanel('performance')}
            className="w-full bg-[#0c0c0e] hover:bg-white/[0.06] border border-white/10 hover:border-[#F35F03]/50 rounded-2xl py-3.5 px-4 flex items-center justify-center gap-2.5 transition-all active:scale-[0.98] group shadow-sm cursor-pointer"
          >
            <BarChart2 className="w-5 h-5 text-white group-hover:text-[#F35F03] transition-colors" />
            <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#F35F03] transition-colors">Stats</span>
          </button>

          {/* 4. Organiser's Pass */}
          <button 
            onClick={() => setActivePanel('organiser_pass')}
            className="w-full bg-[#0c0c0e] hover:bg-white/[0.06] border border-white/10 hover:border-[#F35F03]/50 rounded-2xl py-3.5 px-4 flex items-center justify-center gap-2.5 transition-all active:scale-[0.98] group shadow-sm cursor-pointer"
          >
            <IdCard className="w-5 h-5 text-white group-hover:text-[#F35F03] transition-colors" />
            <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#F35F03] transition-colors">Organiser's Pass</span>
          </button>
        </div>

        {/* Activity Feed / Following Updates (Borderless & Full Feed) */}
        <div className="w-full mt-4 pb-16">
          <ActivityFeedV2 
            player={user} 
          />
        </div>
        </div>

      </div>
      </motion.div>

      {/* Sliding Panel Overlay */}
      {createPortal(
        <AnimatePresence>
          {activePanel && activePanel !== 'store' && (
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={pushTransition}
              style={{ willChange: 'transform' }}
              className={`fixed inset-0 z-[1200] h-[100dvh] top-0 bg-black border-l border-white/10 shadow-[-16px_0_40px_rgba(0,0,0,0.9)] transform-gpu ${activePanel === 'organiser_pass' ? 'overflow-hidden' : 'overflow-y-auto pb-safe'}`}
            >
              {activePanel === 'creator_studio' ? (
                <CreatorStudioPanel 
                  user={user} 
                  channel={creatorChannel}
                  onClose={() => {
                    setActivePanel(null);
                    setInitialUploadFile(null);
                  }}
                  initialFile={initialUploadFile}
                  autoOpenUpload={Boolean(initialUploadFile)}
                  onEditProfile={() => setActiveDrawer('edit_profile')}
                  onChannelUpdated={(updatedCh) => {
                    if (updatedCh) {
                      setCreatorChannel(updatedCh);
                      syncCreatorCache(user?.id, updatedCh, hasPublishedMedia);
                    }
                  }}
                  onMediaCountChange={(count) => {
                    const hasAny = Number(count) > 0;
                    setHasPublishedMedia(hasAny);
                    syncCreatorCache(user?.id, creatorChannel, hasAny);
                  }}
                />
              ) : activePanel === 'organiser_pass' ? (
                <OrganiserDashboard onClose={() => setActivePanel(null)} />
              ) : (activePanel === 'performance' || activePanel === 'your_performance' || activePanel === 'team_performance') ? (
                renderPerformancePanel()
              ) : (
                <>
                  {/* Panel Header */}
                  <div className="flex items-center justify-between sticky top-0 bg-black/90 backdrop-blur-md z-10 px-4 py-3 border-b border-white/10">
                {activePanel === 'groups' && isGroupSearchVisible ? (
                  <div className="flex items-center w-full gap-2 animate-in fade-in slide-in-from-right-4 duration-300">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                      <Input 
                        autoFocus
                        value={groupSearchQuery}
                        onChange={(e) => setGroupSearchQuery(e.target.value)}
                        placeholder="Search groups..."
                        className="w-full bg-gray-800 border-gray-700 pl-9 pr-8 h-10 rounded-full text-sm text-white focus:border-[#00FFFF]/50"
                      />
                      {groupSearchQuery && (
                        <button onClick={() => setGroupSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white">
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <Button variant="ghost" onClick={() => { setIsGroupSearchVisible(false); setGroupSearchQuery(""); }} className="text-gray-400 hover:text-white px-2">Cancel</Button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3">
                      <button 
                        onClick={() => {
                          if (searchParams.get('from') === 'leaderboard') {
                            navigate('/Leaderboard');
                          } else {
                            setActivePanel(null);
                          }
                        }}
                        className="p-2 bg-gray-900 rounded-full text-white hover:bg-gray-800 transition-colors"
                      >
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                      <h2 className="text-lg font-black uppercase tracking-wider text-white">
                        {activePanel === 'store' && 'Store'}
                        {activePanel === 'groups' && 'My Groups'}
                        {activePanel === 'social' && 'Social'}
                        {activePanel === 'activity_feed' && 'Following Updates'}
                      </h2>
                    </div>
                    
                    {activePanel === 'activity_feed' && (
                      <Button 
                        variant="ghost" 
                        size="sm"
                        className="text-gray-400 hover:text-white uppercase text-xs tracking-wider"
                        onClick={() => window.dispatchEvent(new CustomEvent('clearActivityFeed'))}
                      >
                        Clear All
                      </Button>
                    )}

                    {activePanel === 'groups' && (
                      <div className="flex items-center gap-1">
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          className="h-9 w-9 rounded-full text-gray-300 hover:text-white hover:bg-gray-800 transition-colors relative z-[300]" 
                          onClick={(e) => { e.stopPropagation(); setIsGroupSearchVisible(true); }}
                        >
                          <Search className="w-5 h-5" />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full text-gray-300 hover:text-white hover:bg-gray-800 transition-colors relative z-[300]" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                              <MoreVertical className="w-5 h-5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="z-[500] w-56 bg-gray-900 border-gray-800 rounded-xl p-2 shadow-2xl">
                            <DropdownMenuItem 
                              onClick={() => window.dispatchEvent(new CustomEvent('openJoinGroup'))}
                              className="flex items-center gap-3 cursor-pointer rounded-lg text-gray-200 hover:text-white hover:bg-gray-800 py-2.5 px-3 mb-1 transition-colors"
                            >
                              <div className="w-8 h-8 rounded-full bg-gray-800 flex items-center justify-center group-hover:bg-gray-700">
                                <UserPlus className="w-4 h-4 text-[#00FFFF]" /> 
                              </div>
                              <span className="font-medium">Join Group</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              onClick={() => window.dispatchEvent(new CustomEvent('openCreateGroup'))}
                              className="flex items-center gap-3 cursor-pointer rounded-lg text-gray-900 bg-white hover:bg-gray-200 py-2.5 px-3 transition-colors shadow-sm"
                            >
                              <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center">
                                <Plus className="w-4 h-4 text-gray-900" />
                              </div>
                              <span className="font-bold">Create Group</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Panel Content */}
              <div className="p-4 max-w-7xl mx-auto pb-20">
                {activePanel === 'groups' && (
                  <UserGroupsPanel searchQuery={groupSearchQuery} />
                )}
                {activePanel === 'social' && (
                  <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 md:p-6 mt-4 animate-in fade-in duration-500">
                    <Tabs defaultValue="friends" className="w-full">
                      <TabsList className="bg-gray-900 border border-gray-800">
                        <TabsTrigger value="friends" className="flex items-center gap-2"><Users className="w-4 h-4" /> Friends</TabsTrigger>
                        <TabsTrigger value="messages" className="flex items-center gap-2"><MessageSquare className="w-4 h-4" /> Messages</TabsTrigger>
                        <TabsTrigger value="party" className="flex items-center gap-2"><PartyIcon className="w-4 h-4" /> Party</TabsTrigger>
                      </TabsList>
                      <TabsContent value="friends" className="mt-6"><FriendList user={user} /></TabsContent>
                      <TabsContent value="messages" className="mt-6"><DirectMessageList user={user} /></TabsContent>
                      <TabsContent value="party" className="mt-6"><PartySystem user={user} /></TabsContent>
                    </Tabs>
                  </div>
                )}
                    {activePanel === 'activity_feed' && (
                      <div className="animate-in fade-in duration-500">
                        <ActivityFeedV2 player={user} hideHeader={true} />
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
      {/* Store Drawer (Overlays Everything) */}
      <StoreDrawer isOpen={activePanel === 'store'} onClose={() => setActivePanel(null)} />

      {/* Organiser Subscription Modal */}
      <OrganiserSubscriptionModal 
        isOpen={isOrganiserModalOpen}
        onClose={() => setIsOrganiserModalOpen(false)}
        user={user}
        currentUser={user}
        onSuccess={() => {
          setIsOrganiserModalOpen(false);
          reloadUser?.();
          navigate(createPageUrl("OrganiserDashboard"));
        }}
      />

      {/* Creator Onboarding Bottom Sheet */}
      <CreatorOnboardingSheet 
        isOpen={showCreatorSheet}
        onClose={() => setShowCreatorSheet(false)}
        user={user}
        onEditProfile={() => setActiveDrawer('edit_profile')}
        onFileSelected={(file) => {
          setShowCreatorSheet(false);
          setInitialUploadFile(file);
          setIsInitialUploadOpen(true);
        }}
      />

      {/* Standalone Video Upload Modal from Onboarding */}
      {isInitialUploadOpen && (
        <MediaUploadModal 
          isOpen={isInitialUploadOpen}
          initialFile={initialUploadFile}
          user={user}
          onClose={() => {
            setIsInitialUploadOpen(false);
            setInitialUploadFile(null);
          }}
          onUploadComplete={(newChannel) => {
            setIsInitialUploadOpen(false);
            setInitialUploadFile(null);
            const activeCh = newChannel || creatorChannel;
            if (activeCh) {
              setCreatorChannel(activeCh);
            }
            setHasPublishedMedia(true);
            syncCreatorCache(user?.id, activeCh, true);
            setActivePanel('creator_studio');
          }}
        />
      )}

    </div>
  );
}