import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { 
  Users, Target, Clock, MessageSquare, Plus, Zap, Shield, X, RefreshCw, 
  ChevronLeft, UserPlus, Eye, Trash2, Crosshair, Gamepad2, 
  Send, Loader2, CheckCircle2, Edit2, UserCheck, Flame, Search, Mic, Check,
  Sparkles, ExternalLink, MessageCircle
} from 'lucide-react';
import RecruitIcon from '@/components/ui/RecruitIcon';
import SquadIcon from '@/components/ui/SquadIcon';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { db, auth } from '@/api/firebaseClient';
import { supabase } from '@/lib/supabaseClient';
import { 
  collection, onSnapshot, setDoc, doc, 
  serverTimestamp, deleteDoc, updateDoc, arrayUnion, increment 
} from 'firebase/firestore';
import { toast } from 'sonner';
import { Friendship, Notification, Squad, calculateLevelFromXP } from '@/api/entities';
import PlayerProfile from '@/pages/PlayerProfile';

// Online games tailored specifically for LFG (Looking For Group)
const ONLINE_GAMES = [
  { id: 'BGMI', name: 'BGMI', icon: Shield, tag: 'Battle Royale' },
  { id: 'Free Fire', name: 'Free Fire', icon: Target, tag: 'Battle Royale' },
  { id: 'COD Mobile', name: 'COD Mobile', icon: Crosshair, tag: 'FPS Shooter' },
  { id: 'Valorant', name: 'Valorant', icon: Zap, tag: 'Tactical' },
  { id: 'Other Online Game', name: 'Other Game', icon: Gamepad2, tag: 'Online' },
];

const QUICK_TAGS = [
  "🎯 Need a Sniper",
  "⚡ Need a Rusher",
  "👑 Need an IGL",
  "🛡️ Need Support",
  "🏆 Tournament Squad",
  "🎙️ Mic On Required"
];

const QUICK_APPLICANT_REPLIES = [
  "⚡ Rusher ready, invite me!",
  "🎯 Sniper ready for match!",
  "👑 Experienced IGL available!",
  "🎙️ Mic is ON, ready to play!",
  "🏆 Available for tournament squad!"
];

const ROLES_LIST = ["Rusher", "Sniper", "IGL", "Support", "Flex"];

const SEED_LFG_REQUESTS = [
  {
    id: 'seed_recruit_1',
    creator_id: 'seed_recruit_1',
    creator_ign: 'ThunderGod',
    creator_level: 18,
    creator_avatar: 'https://images.unsplash.com/photo-1566492031773-4f4e44671857?w=150',
    mode: 'BGMI',
    description: '⚡ Need aggressive Rusher for evening tournament scrims [Rusher] (🎙️ Mic On)',
    created_at: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
    views: 42,
    replies: []
  },
  {
    id: 'seed_recruit_2',
    creator_id: 'seed_recruit_2',
    creator_ign: 'PhoenixSniper',
    creator_level: 24,
    creator_avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
    mode: 'Free Fire',
    description: '🎯 Need a long-range Sniper for Championship Qualifiers [Sniper] (🎙️ Mic On)',
    created_at: new Date(Date.now() - 48 * 60 * 1000).toISOString(),
    views: 89,
    replies: []
  },
  {
    id: 'seed_recruit_3',
    creator_id: 'seed_recruit_3',
    creator_ign: 'VortexIGL',
    creator_level: 31,
    creator_avatar: 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=150',
    mode: 'BGMI',
    description: '👑 Looking for calm & mature Support + Flex players [Support, Flex] (🎙️ Mic On)',
    created_at: new Date(Date.now() - 95 * 60 * 1000).toISOString(),
    views: 114,
    replies: []
  }
];

const CACHE_KEY = 'battlehub_cached_lfg_feed';

export default function FindTeammatesDrawer({ user, children, isOpen: externalIsOpen, onOpenChange: externalOnOpenChange }) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen;
  const setIsOpen = (val) => {
    setInternalIsOpen(val);
    if (externalOnOpenChange) externalOnOpenChange(val);
  };

  // Safe resolver for current user ID
  const currentUserId = useMemo(() => {
    return user?.id || user?.uid || auth?.currentUser?.uid || null;
  }, [user]);

  // 0ms Cache First Load
  const [requests, setRequests] = useState(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      return cached ? JSON.parse(cached) : [];
    } catch (e) {
      return [];
    }
  });

  const [loading, setLoading] = useState(() => requests.length === 0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('explore'); // 'explore' | 'my_request'
  const [searchQuery, setSearchQuery] = useState('');

  // Profile modal state
  const [viewProfileId, setViewProfileId] = useState(null);

  // User's own squad state (for inviting directly from replies)
  const [mySquad, setMySquad] = useState(null);
  
  // Create / Edit Request Form State
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedMode, setSelectedMode] = useState('BGMI');
  const [customGameName, setCustomGameName] = useState('');
  const [selectedRoles, setSelectedRoles] = useState([]);
  const [micRequired, setMicRequired] = useState(true);
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reply State
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  // Track which repliers have already been invited to squad
  const [invitedMembers, setInvitedMembers] = useState(new Set());

  // Global drawer open listener
  useEffect(() => {
    const handleGlobalOpen = () => setIsOpen(true);
    window.addEventListener('openRecruitDrawer', handleGlobalOpen);
    window.addEventListener('openLfgDrawer', handleGlobalOpen);
    return () => {
      window.removeEventListener('openRecruitDrawer', handleGlobalOpen);
      window.removeEventListener('openLfgDrawer', handleGlobalOpen);
    };
  }, []);

  // Load user's squad if any
  useEffect(() => {
    if (!user?.squad_id) {
      setMySquad(null);
      return;
    }
    Squad.get(user.squad_id)
      .then(sq => setMySquad(sq))
      .catch(() => setMySquad(null));
  }, [user?.squad_id]);

  // Primary Data Fetch from Supabase
  const fetchFromSupabase = async () => {
    try {
      const { data, error } = await supabase
        .from('lfg_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60);

      if (!error && data && data.length > 0) {
        setRequests(data);
        setLoading(false);
        setIsRefreshing(false);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(data));
        } catch (e) {}
      } else if (!error && data && data.length === 0) {
        // If Supabase has 0 rows, use seed requests so feed is never an empty ghost town
        setRequests(prev => prev.length > 0 ? prev : SEED_LFG_REQUESTS);
        setLoading(false);
        setIsRefreshing(false);
      }
    } catch (err) {
      console.warn("Supabase fetch warning:", err);
      setRequests(prev => prev.length > 0 ? prev : SEED_LFG_REQUESTS);
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  // Background Dual Realtime Sync (Supabase + Firestore Fallback)
  useEffect(() => {
    fetchFromSupabase();

    // Supabase Realtime channel
    let supaChannel = null;
    try {
      supaChannel = supabase
        .channel('public:lfg_requests')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'lfg_requests' }, () => {
          fetchFromSupabase();
        })
        .subscribe();
    } catch (e) {
      console.warn("Realtime channel warning:", e);
    }

    // Firestore fallback listener (if available)
    let unsubFs = () => {};
    try {
      unsubFs = onSnapshot(collection(db, 'lfg_requests'), (snapshot) => {
        if (!snapshot.empty) {
          const fsData = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
          setRequests(prev => {
            const map = new Map();
            prev.forEach(r => map.set(r.id, r));
            fsData.forEach(r => map.set(r.id, { ...map.get(r.id), ...r }));
            const merged = Array.from(map.values());
            merged.sort((a, b) => {
              const tA = a.created_at?.toMillis ? a.created_at.toMillis() : new Date(a.created_at || 0).getTime();
              const tB = b.created_at?.toMillis ? b.created_at.toMillis() : new Date(b.created_at || 0).getTime();
              return tB - tA;
            });
            return merged;
          });
          setLoading(false);
        }
      }, (err) => {
        // Silently skip firestore permissions warning if Supabase handles it
      });
    } catch (e) {}

    return () => {
      if (supaChannel) supabase.removeChannel(supaChannel);
      unsubFs();
    };
  }, []);

  // Compute user's own request
  const myRequest = useMemo(() => {
    if (!currentUserId) return null;
    return requests.find(r => r.creator_id === currentUserId || r.id === currentUserId) || null;
  }, [requests, currentUserId]);

  // View count tracker (runs silently in background)
  const viewedIdsRef = useRef(new Set());
  useEffect(() => {
    if (!isOpen || !requests.length || !currentUserId) return;
    requests.forEach(req => {
      if (req.creator_id !== currentUserId && !viewedIdsRef.current.has(req.id)) {
        viewedIdsRef.current.add(req.id);
        const viewedKey = `viewed_lfg_${req.id}`;
        if (!localStorage.getItem(viewedKey)) {
          localStorage.setItem(viewedKey, 'true');
          const nextViews = (Number(req.views) || 0) + 1;
          supabase
            .from('lfg_requests')
            .update({ views: nextViews })
            .eq('id', req.id)
            .then(() => {})
            .catch(() => {});
        }
      }
    });
  }, [isOpen, requests, currentUserId]);

  // Manual fast refresh
  const handleManualRefresh = () => {
    setIsRefreshing(true);
    fetchFromSupabase();
    setTimeout(() => {
      setIsRefreshing(false);
      toast.success("Recruit feed refreshed!");
    }, 400);
  };

  // Toggle role in form
  const toggleRole = (role) => {
    setSelectedRoles(prev => {
      const updated = prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role];
      return updated;
    });
  };

  const handleCreateRequest = async () => {
    if (!currentUserId) {
      toast.error("Please login to post recruitment!");
      return;
    }
    if (!description.trim()) {
      toast.error("Please add a short requirement message!");
      return;
    }

    const finalGame = selectedMode === 'Other Online Game' && customGameName.trim()
      ? customGameName.trim()
      : selectedMode;

    let finalDesc = description.trim();
    if (selectedRoles.length > 0 && !finalDesc.includes(selectedRoles[0])) {
      finalDesc = `${finalDesc} [${selectedRoles.join(', ')}]`;
    }
    if (micRequired && !finalDesc.toLowerCase().includes('mic')) {
      finalDesc = `${finalDesc} (🎙️ Mic On)`;
    }
    
    setIsSubmitting(true);
    let writeSuccess = false;
    let lastErrorMsg = '';

    try {
      const payload = {
        id: currentUserId,
        creator_id: currentUserId,
        creator_ign: user?.ign || user?.username || user?.name || 'Player',
        creator_level: Number(calculateLevelFromXP(user?.xp || 0)) || 1,
        creator_avatar: user?.avatar_url || null,
        mode: finalGame,
        description: finalDesc,
        created_at: new Date().toISOString(),
        views: myRequest?.views || 0,
        replies: Array.isArray(myRequest?.replies) ? myRequest.replies : []
      };

      // 1. Optimistic immediate state update
      setRequests(prev => {
        const withoutMine = prev.filter(r => r.id !== currentUserId && r.creator_id !== currentUserId);
        const updated = [payload, ...withoutMine];
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      // 2. Primary write to Supabase
      try {
        const { error: supaErr } = await supabase
          .from('lfg_requests')
          .upsert(payload, { onConflict: 'id' });

        if (!supaErr) {
          writeSuccess = true;
        } else {
          console.warn("Supabase upsert warning:", supaErr);
          lastErrorMsg = supaErr.message || '';
        }
      } catch (sErr) {
        console.warn("Supabase upsert exception:", sErr);
        lastErrorMsg = sErr?.message || '';
      }

      // 3. Secondary sync to Firestore
      try {
        const requestRef = doc(db, 'lfg_requests', currentUserId);
        await setDoc(requestRef, {
          ...payload,
          created_at: serverTimestamp()
        }, { merge: true });
        writeSuccess = true;
      } catch (fsErr) {
        console.warn("Firestore sync skipped:", fsErr);
      }

      // If either database succeeded or local state was updated
      if (writeSuccess || !lastErrorMsg) {
        toast.success(isEditing ? "Recruitment post updated!" : "Recruitment post published!");
        setShowCreateForm(false);
        setIsEditing(false);
        setDescription('');
        setSelectedRoles([]);
        setCustomGameName('');
        setActiveTab('my_request');
      } else {
        toast.error(lastErrorMsg || "Failed to post request.");
      }
    } catch (error) {
      console.error("Error creating request:", error);
      toast.error(error?.message || "Failed to post request.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenEdit = () => {
    if (!myRequest) return;
    setSelectedMode(myRequest.mode || 'BGMI');
    setDescription(myRequest.description || '');
    setIsEditing(true);
    setShowCreateForm(true);
  };

  const handleDeleteRequest = async () => {
    if (!currentUserId) return;
    if (confirm("Are you sure you want to delete this recruitment post?")) {
      try {
        // Optimistic delete
        setRequests(prev => prev.filter(r => r.id !== currentUserId && r.creator_id !== currentUserId));
        
        // Supabase delete
        await supabase.from('lfg_requests').delete().eq('id', currentUserId);
        
        // Firestore delete
        try {
          await deleteDoc(doc(db, 'lfg_requests', currentUserId));
        } catch (e) {}

        toast.success("Post removed.");
        setActiveTab('explore');
      } catch (e) {
        toast.error("Failed to remove post.");
      }
    }
  };

  const getTimeAgo = (timestamp) => {
    if (!timestamp) return 'Just now';
    try {
      const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      const diffMs = new Date() - date;
      const diffSecs = Math.max(0, Math.floor(diffMs / 1000));
      const diffMins = Math.floor(diffSecs / 60);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      if (diffDays < 30) return `${diffDays}d ago`;
      return `${Math.floor(diffDays / 30)}mo ago`;
    } catch (e) {
      return 'Just now';
    }
  };

  const handleSendReply = async (req, customMsg = null) => {
    const textToSend = (customMsg || replyText).trim();
    if (!currentUserId || !textToSend) return;
    
    setSendingReply(true);
    try {
      const replyData = {
        sender_id: currentUserId,
        sender_ign: user?.ign || user?.username || user?.name || 'Player',
        sender_avatar: user?.avatar_url || null,
        message: textToSend,
        created_at: new Date().toISOString()
      };

      const existingReplies = Array.isArray(req.replies) ? req.replies : [];
      const updatedReplies = [...existingReplies, replyData];

      // Optimistic update
      setRequests(prev => prev.map(r => {
        if (r.id === req.id) {
          return { ...r, replies: updatedReplies };
        }
        return r;
      }));

      // Update Supabase
      const { error: supaErr } = await supabase
        .from('lfg_requests')
        .update({ replies: updatedReplies })
        .eq('id', req.id);

      if (supaErr) console.warn("Supabase reply update warning:", supaErr);

      // Also try Firestore
      try {
        const requestRef = doc(db, 'lfg_requests', req.id);
        await updateDoc(requestRef, {
          replies: arrayUnion(replyData)
        });
      } catch (fsErr) {}

      // Send real-time notification to the recruiter
      if (req.creator_id && req.creator_id !== currentUserId) {
        Notification.create({
          recipient_id: req.creator_id,
          sender_id: currentUserId,
          type: "lfg_reply",
          title: "💬 New Teammate Reply",
          message: `${user?.ign || 'A player'} replied to your ${req.mode} recruitment: "${textToSend}"`,
          action_url: "/profile?drawer=recruit"
        }).catch(err => console.error("Notification error:", err));
      }

      toast.success("Message sent to recruiter!");
      setReplyingTo(null);
      setReplyText("");
    } catch (error) {
      console.error("Error sending reply:", error);
      toast.error("Failed to send message.");
    } finally {
      setSendingReply(false);
    }
  };

  const handleAddFriend = async (friendId) => {
    if (!currentUserId || !friendId) return;
    
    if (user?.friends && user.friends.includes(friendId)) {
      toast.info("You are already friends with this player!");
      return;
    }
    
    try {
      const existing = await Friendship.filter({ user_id: currentUserId, friend_id: friendId });
      const existingReverse = await Friendship.filter({ user_id: friendId, friend_id: currentUserId });
      
      const isAlreadyFriendOrPending = [...(existing || []), ...(existingReverse || [])].some(
        f => f.status === 'accepted' || f.status === 'pending'
      );
      
      if (isAlreadyFriendOrPending) {
         toast.info("Request already pending or you're already friends!");
         return;
      }
      
      await Friendship.create({
        user_id: currentUserId,
        friend_id: friendId,
        status: 'pending'
      });
      
      await Notification.create({
        recipient_id: friendId,
        type: "Friend Request",
        title: "👋 New Friend Request",
        message: `${user?.ign || user?.username || 'Someone'} sent you a friend request!`,
        action_url: `/profile?drawer=friends`,
        priority: "High",
        dismissable: true,
        created_at: new Date().toISOString()
      }).catch(err => console.error("Notification error:", err));

      toast.success("Friend request sent!");
    } catch (error) {
      console.error("Error sending friend request:", error);
      toast.error("Failed to send friend request.");
    }
  };

  // Invite an applicant directly to the user's team
  const handleInviteToTeam = async (targetUserId, targetIgn) => {
    if (!mySquad) {
      toast.error("You need to create or be in a team first.");
      return;
    }

    try {
      const inviteDocId = `${mySquad.id}_${targetUserId}`;
      await setDoc(doc(db, "squad_invites", inviteDocId), {
        squad_id: mySquad.id,
        squad_name: mySquad.name,
        squad_logo: mySquad.logo_url || "",
        inviter_id: currentUserId,
        inviter_ign: user?.ign || user?.displayName || 'Leader',
        invitee_id: targetUserId,
        invitee_ign: targetIgn || 'Player',
        status: 'pending',
        created_at: new Date().toISOString()
      });

      await Notification.create({
        recipient_id: targetUserId,
        sender_id: currentUserId,
        title: "Team Invitation",
        message: `${user?.ign || 'A team leader'} invited you to join team: ${mySquad.name}!`,
        type: "squad_invite",
        related_id: mySquad.id,
        action_url: "/profile?drawer=squads"
      });

      setInvitedMembers(prev => new Set([...prev, targetUserId]));
      toast.success(`Team invitation sent to ${targetIgn || 'player'}!`);
    } catch (e) {
      console.error(e);
      toast.error("Failed to send team invitation.");
    }
  };

  const getGameIcon = (gameId) => {
    const found = ONLINE_GAMES.find(g => g.id === gameId);
    if (found) {
      const Icon = found.icon;
      return <Icon className="w-3.5 h-3.5 text-[#F35F03]" />;
    }
    return <Gamepad2 className="w-3.5 h-3.5 text-[#F35F03]" />;
  };

  // Filter requests based on search query
  const filteredRequests = useMemo(() => {
    return requests.filter(req => {
      // Search query filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const ignMatch = req.creator_ign?.toLowerCase().includes(query);
        const descMatch = req.description?.toLowerCase().includes(query);
        const gameMatch = req.mode?.toLowerCase().includes(query);
        if (!ignMatch && !descMatch && !gameMatch) return false;
      }

      return true;
    });
  }, [requests, searchQuery]);

  const renderRequestCard = (req) => {
    const isOwner = req.creator_id === currentUserId || req.id === currentUserId;
    const hasAlreadyReplied = req.replies?.some(r => r.sender_id === currentUserId);

    return (
      <div 
        key={req.id} 
        className="p-4 border-b border-white/[0.08] hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-start gap-3">
          {/* Avatar (Clickable to inspect profile) */}
          <div 
            onClick={() => setViewProfileId(req.creator_id)}
            className="relative w-11 h-11 rounded-full overflow-hidden bg-zinc-900 border border-white/10 shrink-0 cursor-pointer hover:border-[#F35F03] transition-colors shadow-sm"
            title="View Player Profile"
          >
            <img 
              src={req.creator_avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${req.creator_id || 'player'}`} 
              alt={req.creator_ign}
              className="w-full h-full object-cover rounded-full" 
            />
          </div>

          {/* Content Column */}
          <div className="flex-1 min-w-0">
            {/* Author row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span 
                  onClick={() => setViewProfileId(req.creator_id)}
                  className="font-bold text-white text-sm truncate cursor-pointer hover:text-[#F35F03] transition-colors flex items-center gap-1"
                >
                  <span>{req.creator_ign || 'Player'}</span>
                  {req.creator_verified && (
                    <VerifiedBadge className="w-3.5 h-3.5" />
                  )}
                </span>
                {isOwner && (
                  <span className="text-[9px] bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30 px-1.5 py-0.5 rounded font-black uppercase tracking-wider shrink-0">
                    You
                  </span>
                )}
                {req.creator_level > 0 && (
                  <span className="text-[10px] text-zinc-500 font-bold shrink-0">
                    Lv.{req.creator_level}
                  </span>
                )}
                <span className="text-zinc-600 text-xs">•</span>
                <span className="text-[11px] text-zinc-500 shrink-0 font-medium">
                  {getTimeAgo(req.created_at)}
                </span>
              </div>

              {/* Game Badge & Actions */}
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/10 text-zinc-300 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                  {getGameIcon(req.mode)}
                  <span>{req.mode}</span>
                </div>

                {isOwner && (
                  <div className="flex items-center gap-1">
                    <button 
                      type="button"
                      onClick={handleOpenEdit}
                      className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                      title="Edit Post"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button 
                      type="button"
                      onClick={handleDeleteRequest}
                      className="p-1.5 rounded-lg hover:bg-red-500/20 text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                      title="Delete Post"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Requirement text */}
            <p className="text-zinc-100 text-sm font-medium leading-relaxed mt-2 break-words">
              {req.description}
            </p>

            {/* Footer Row: Views, Reply Count & Apply Action */}
            <div className="flex items-center justify-between mt-3.5 pt-1 border-t border-white/5">
              <div className="flex items-center gap-3 text-[11px] text-zinc-500 font-medium">
                <span className="flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5 text-[#F35F03]" />
                  <span>{req.views || 0} views</span>
                </span>
                <span className="flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5 text-zinc-400" />
                  <span>{req.replies?.length || 0} replies</span>
                </span>
              </div>

              {!isOwner && (
                <div className="flex items-center gap-1.5">
                  <button 
                    type="button"
                    onClick={() => handleAddFriend(req.creator_id)}
                    className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 transition-colors cursor-pointer"
                    title="Send Friend Request"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                  </button>

                  <button 
                    type="button"
                    onClick={() => setReplyingTo(replyingTo === req.id ? null : req.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-sm ${
                      replyingTo === req.id
                        ? 'bg-zinc-900 hover:bg-zinc-850 text-zinc-300 hover:text-white border border-white/10'
                        : hasAlreadyReplied
                        ? 'bg-zinc-900 border border-emerald-500/40 text-emerald-400'
                        : 'bg-[#F35F03] hover:bg-[#ff6e1a] text-white shadow-[0_0_12px_rgba(243,95,3,0.35)]'
                    }`}
                  >
                    {replyingTo === req.id ? (
                      <>
                        <X className="w-3.5 h-3.5" />
                        <span>Close</span>
                      </>
                    ) : hasAlreadyReplied ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Replied</span>
                      </>
                    ) : (
                      <>
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Apply / Chat</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Inline Reply Input if active */}
            {!isOwner && replyingTo === req.id && (
              <div className="mt-3 p-2.5 bg-zinc-900/90 border border-[#F35F03]/40 rounded-xl space-y-2 animate-in fade-in duration-150 shadow-lg">
                <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">
                  Quick Reply
                </span>

                {/* 1-Tap Quick Responses */}
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_APPLICANT_REPLIES.map((quickMsg) => (
                    <button
                      key={quickMsg}
                      type="button"
                      onClick={() => handleSendReply(req, quickMsg)}
                      disabled={sendingReply}
                      className="px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-[#F35F03] border border-white/10 hover:border-[#F35F03] text-zinc-300 hover:text-white text-[10px] font-bold transition-all active:scale-95 cursor-pointer truncate max-w-full"
                    >
                      {quickMsg}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input 
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendReply(req)}
                    placeholder="Type custom message, role, or ID..." 
                    className="flex-1 bg-black/60 border border-white/10 text-xs text-white focus:border-[#F35F03] rounded-lg px-3 py-2 font-medium placeholder:text-zinc-600 outline-none"
                    autoFocus
                    maxLength={120}
                  />
                  <button 
                    type="button"
                    onClick={() => handleSendReply(req)}
                    disabled={sendingReply || !replyText.trim()}
                    className="px-3 py-2 rounded-lg bg-[#F35F03] hover:bg-[#ff6e1a] disabled:opacity-40 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1 transition-all active:scale-95 cursor-pointer shrink-0"
                  >
                    {sendingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span>Send</span>
                  </button>
                </div>
              </div>
            )}

            {/* Received messages if owner */}
            {isOwner && (
              <div className="mt-3.5 pt-3 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-[#F35F03]" />
                    <span>Applicants & Replies ({req.replies?.length || 0})</span>
                  </span>
                </div>

                {(!req.replies || req.replies.length === 0) ? (
                  <p className="text-xs text-zinc-600 font-medium italic py-1">
                    No applicants yet. When players reply, their messages and quick invite buttons will appear here.
                  </p>
                ) : (
                  <div className="space-y-2 pt-1">
                    {req.replies.map((reply, i) => {
                      const alreadyInvited = invitedMembers.has(reply.sender_id);
                      return (
                        <div key={i} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-zinc-900/80 border border-white/10 shadow-sm">
                          <div 
                            onClick={() => setViewProfileId(reply.sender_id)}
                            className="flex items-center gap-2.5 min-w-0 cursor-pointer group/user flex-1"
                          >
                            <img 
                              src={reply.sender_avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${reply.sender_id || 'player'}`} 
                              alt={reply.sender_ign}
                              className="w-9 h-9 rounded-full bg-zinc-950 object-cover shrink-0 border border-white/10 group-hover/user:border-[#F35F03] transition-colors"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-xs font-bold text-[#F35F03] truncate block leading-tight group-hover/user:underline">
                                {reply.sender_ign}
                              </span>
                              <span className="text-xs text-zinc-200 leading-tight block break-words mt-0.5 font-medium">
                                {reply.message}
                              </span>
                            </div>
                          </div>
                          
                          <div className="flex items-center gap-1.5 shrink-0">
                            {/* Invite to Team Button (if current user has a squad) */}
                            {mySquad && (
                              <button 
                                type="button"
                                disabled={alreadyInvited}
                                onClick={() => handleInviteToTeam(reply.sender_id, reply.sender_ign)}
                                className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all active:scale-95 cursor-pointer shadow-sm ${
                                  alreadyInvited
                                    ? 'bg-zinc-800 text-zinc-500 border border-white/5 cursor-not-allowed'
                                    : 'bg-zinc-900 hover:bg-[#F35F03] border border-white/10 hover:border-[#F35F03] text-zinc-200 hover:text-white'
                                }`}
                                title="Invite player to your squad"
                              >
                                <SquadIcon className="w-3 h-3 text-[#F35F03]" />
                                <span>{alreadyInvited ? 'Invited' : 'Team'}</span>
                              </button>
                            )}

                            {/* Add Friend Button */}
                            <button 
                              type="button"
                              onClick={() => handleAddFriend(reply.sender_id)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#F35F03]/15 hover:bg-[#F35F03] border border-[#F35F03]/30 text-[#F35F03] hover:text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                              title="Send Friend Request"
                            >
                              <UserPlus className="w-3 h-3" />
                              <span>Add</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      {children && (
        <SheetTrigger asChild>
          {children}
        </SheetTrigger>
      )}
      
      <SheetContent 
        side="right" 
        hideClose={true} 
        className="w-full sm:w-[480px] sm:max-w-md h-full bg-black border-l border-white/10 p-0 flex flex-col overflow-hidden [&>button]:hidden gap-0"
      >
        {/* Modern BattleHub Header */}
        <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 border-b border-white/[0.08] z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button 
              type="button"
              onClick={() => {
                if (showCreateForm) {
                  setShowCreateForm(false);
                  setIsEditing(false);
                } else {
                  setIsOpen(false);
                }
              }}
              className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 select-none">
              <RecruitIcon className="w-5 h-5 text-[#F35F03] shrink-0" />
              <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight truncate">
                {showCreateForm ? (isEditing ? 'EDIT RECRUITMENT' : 'POST RECRUITMENT') : 'RECRUIT'}
              </h2>
            </div>
          </div>

          {/* Right Header Action */}
          <div className="flex items-center gap-2">
            {!showCreateForm && (
              <button
                type="button"
                onClick={handleManualRefresh}
                className={`w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0 ${isRefreshing ? 'animate-spin text-[#F35F03]' : ''}`}
                title="Refresh Feed"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}

            {!showCreateForm && (
              <div>
                {!myRequest ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(false);
                      setDescription('');
                      setSelectedRoles([]);
                      setShowCreateForm(true);
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#F35F03] hover:bg-[#ff6e1a] text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-[0_0_12px_rgba(243,95,3,0.35)]"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Post</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleOpenEdit}
                    className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                    title="Click to Edit Post"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>Posted</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Dual-Tabs (Flush directly under header) */}
        {!showCreateForm && (
          <div className="grid grid-cols-2 bg-black shrink-0 relative border-b border-white/[0.08]">
            <button
              type="button"
              onClick={() => setActiveTab('explore')}
              className={`py-3 text-center text-xs sm:text-sm tracking-wide transition-colors relative cursor-pointer ${
                activeTab === 'explore'
                  ? 'text-white font-black'
                  : 'text-zinc-500 hover:text-zinc-300 font-bold'
              }`}
            >
              Explore Feed
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('my_request')}
              className={`py-3 text-center text-xs sm:text-sm tracking-wide transition-colors relative cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'my_request'
                  ? 'text-white font-black'
                  : 'text-zinc-500 hover:text-zinc-300 font-bold'
              }`}
            >
              <span>My Post</span>
              {myRequest?.replies?.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#F35F03] text-white text-[9px] font-black leading-none">
                  {myRequest.replies.length}
                </span>
              )}
            </button>

            {/* Orange Indicator Line */}
            <div 
              className="absolute -bottom-[1px] left-0 w-1/2 h-0.5 bg-[#F35F03] transition-transform duration-200 ease-out will-change-transform pointer-events-none"
              style={{
                transform: activeTab === 'explore' ? 'translateX(0%)' : 'translateX(100%)'
              }}
            />
          </div>
        )}

        {/* Search Bar in Explore Feed */}
        {!showCreateForm && activeTab === 'explore' && (
          <div className="bg-zinc-950/80 border-b border-white/5 p-3 shrink-0">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by player, requirement, or role..."
                className="w-full bg-zinc-900 border border-white/10 text-white pl-9 pr-8 py-2 rounded-xl text-xs font-medium placeholder:text-zinc-600 focus:border-[#F35F03] outline-none transition-colors"
              />
              {searchQuery && (
                <button 
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar bg-black flex flex-col">
          {showCreateForm ? (
            /* CREATE / EDIT LFG REQUEST VIEW */
            <div className="p-4 sm:p-5 space-y-5 animate-in slide-in-from-right-4 duration-300 py-1">
              {/* Game Selection */}
              <div className="space-y-2">
                <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest pl-1 block">
                  Select Game
                </label>
                <div className="flex flex-wrap gap-2">
                  {ONLINE_GAMES.map((mode) => {
                    const isSelected = selectedMode === mode.id;
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setSelectedMode(mode.id)}
                        className={`px-3.5 py-2.5 rounded-xl border text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer active:scale-95 ${
                          isSelected
                            ? 'bg-[#F35F03] border-[#F35F03] text-white shadow-[0_0_15px_rgba(243,95,3,0.4)]'
                            : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-white hover:border-white/20 hover:bg-zinc-850'
                        }`}
                      >
                        <Icon className={`w-4 h-4 ${isSelected ? 'text-white' : 'text-[#F35F03]'}`} />
                        <span>{mode.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom game input if 'Other' selected */}
              {selectedMode === 'Other Online Game' && (
                <div className="space-y-1.5 animate-in fade-in duration-200">
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider pl-1">
                    Game Title
                  </label>
                  <input
                    type="text"
                    placeholder="Enter online game name..."
                    value={customGameName}
                    onChange={(e) => setCustomGameName(e.target.value)}
                    className="w-full bg-zinc-900 border border-white/10 text-white px-3.5 py-2.5 rounded-xl focus:border-[#F35F03] outline-none font-bold text-xs"
                    maxLength={30}
                  />
                </div>
              )}

              {/* Roles Needed */}
              <div className="space-y-2">
                <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest pl-1 block">
                  Roles Needed (Optional)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ROLES_LIST.map(role => {
                    const isSelected = selectedRoles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleRole(role)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#F35F03]/20 border-[#F35F03] text-[#F35F03]'
                            : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mic Requirement Switch */}
              <div className="flex items-center justify-between p-3.5 bg-zinc-900/60 rounded-xl border border-white/10">
                <div className="flex items-center gap-2.5">
                  <Mic className="w-4 h-4 text-[#F35F03]" />
                  <div>
                    <h4 className="text-xs font-bold text-white">Mic Mandatory</h4>
                    <p className="text-[10px] text-zinc-500">Require teammates to voice chat</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMicRequired(!micRequired)}
                  className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${micRequired ? 'bg-[#F35F03]' : 'bg-zinc-800'}`}
                >
                  <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${micRequired ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {/* Requirement Description */}
              <div className="space-y-2">
                <div className="flex items-center justify-between pl-1">
                  <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest">
                    Your Requirement / Message
                  </label>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {description.length}/100
                  </span>
                </div>
                <input
                  type="text"
                  placeholder="e.g. Need 1 Rusher for tournament squad, mic on!"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={100}
                  className="w-full bg-zinc-900 border border-white/10 text-white px-4 py-3.5 rounded-xl focus:border-[#F35F03] outline-none font-bold text-sm transition-colors placeholder:text-zinc-600"
                />

                {/* Quick Suggestion Chips */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        if (!description) setDescription(tag);
                        else if (!description.includes(tag)) setDescription(`${description} | ${tag}`);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 hover:border-white/20 text-zinc-300 hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Button */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleCreateRequest}
                  disabled={isSubmitting || !description.trim()}
                  className="w-full py-4 bg-[#F35F03] hover:bg-[#ff6e1a] disabled:opacity-40 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-[0_0_20px_rgba(243,95,3,0.35)] transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                  <span>{isSubmitting ? 'Saving...' : (isEditing ? 'Save Changes' : 'Post Request')}</span>
                </button>
              </div>
            </div>
          ) : (
            /* STREAM FEED */
            <div className="flex flex-col flex-1 h-full">
              {loading ? (
                <div className="flex flex-col items-center justify-center flex-1 py-16 text-center select-none">
                  <div className="w-10 h-10 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin mb-4" />
                  <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest animate-pulse">Loading Players...</p>
                </div>
              ) : activeTab === 'explore' ? (
                /* Explore Feed */
                <div className="flex-1 divide-y divide-white/[0.08] pb-10">
                  {filteredRequests.filter(req => req.creator_id !== currentUserId && req.id !== currentUserId).length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 px-4 text-center select-none space-y-4">
                      <div className="w-16 h-16 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center shadow-[0_0_20px_rgba(243,95,3,0.15)]">
                        <Users className="w-8 h-8 text-[#F35F03]" />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-white font-black text-sm uppercase tracking-wider">No Active Requests</h4>
                        <p className="text-xs text-zinc-500 max-w-xs">
                          {searchQuery
                            ? `No players matching "${searchQuery}".`
                            : 'No players are currently recruiting. Be the first to post a request!'}
                        </p>
                      </div>
                      {!myRequest && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditing(false);
                            setDescription('');
                            setSelectedRoles([]);
                            setShowCreateForm(true);
                          }}
                          className="px-4 py-2.5 rounded-xl bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider transition-all active:scale-95 cursor-pointer shadow-md"
                        >
                          Post Request
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredRequests
                      .filter(req => req.creator_id !== currentUserId && req.id !== currentUserId)
                      .map(req => renderRequestCard(req))
                  )}
                </div>
              ) : (
                /* My Post Tab */
                <div className="flex-1 pb-10">
                  {!myRequest ? (
                    <div className="flex flex-col items-center justify-center py-20 px-4 text-center select-none space-y-4">
                      <div className="w-16 h-16 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center">
                        <RecruitIcon className="w-8 h-8 text-zinc-600" />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-white font-black text-sm uppercase tracking-wider">You Haven't Posted Yet</h4>
                        <p className="text-xs text-zinc-500 max-w-xs">
                          Create a recruitment request to find tournament teammates and receive player messages.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditing(false);
                          setDescription('');
                          setSelectedRoles([]);
                          setShowCreateForm(true);
                        }}
                        className="px-4 py-2.5 rounded-xl bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider transition-all active:scale-95 cursor-pointer shadow-md"
                      >
                        Create Post
                      </button>
                    </div>
                  ) : (
                    renderRequestCard(myRequest)
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Player Profile Overlay Modal */}
        {viewProfileId && (
          <div className="absolute inset-0 z-[1200] bg-black overflow-y-auto animate-in slide-in-from-right-full duration-200">
            <PlayerProfile 
              inlineUid={viewProfileId} 
              isDrawer={true} 
              onClose={() => setViewProfileId(null)} 
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
