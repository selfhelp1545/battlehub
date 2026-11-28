import React, { useState, useEffect } from 'react';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Copy, UserPlus, UserMinus, MessageSquare, Users, ChevronDown, CheckCircle2, Star, Edit, Heart, Settings, Download, Bookmark, Lock, Search, Instagram, Youtube, Facebook, Twitter, Twitch, Link as LinkIcon, ShieldAlert, MoreVertical, ThumbsUp, Share2, Pencil } from 'lucide-react';
import PlayerCardExport from '../PlayerCardExport';
import ProfileSettingsDrawer from './ProfileSettingsDrawer';
import AddFriendDrawer from './AddFriendDrawer';
import FollowersDrawer from './FollowersDrawer';
import { formatCount } from '@/utils/formatters';
import FriendsDrawer from './FriendsDrawer';
import MessagesDrawer from './MessagesDrawer';
import ReputationDrawer from './ReputationDrawer';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Friendship, Follower, ReputationLog, ProfileLike, calculateLevelFromXP, getXPForLevel, Notification } from '@/api/entities';
import { Report } from '@/entities/Report';
import { User } from '@/entities/User';
import { auth } from '@/api/firebaseClient';
import { useAuth } from '@/lib/AuthContext';
import { formatUserUid } from '@/lib/utils';
import { supabase } from '@/lib/supabaseClient';
import { db } from '@/lib/supabaseAdapter';;
import { collection, query, where, onSnapshot, getDocs, documentId, doc, deleteDoc } from '@/lib/supabaseAdapter';
import { toast } from 'sonner';

const copyText = (text) => {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text);
  } else {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.left = "-999999px";
    textArea.style.top = "-999999px";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand('copy');
    } catch (error) {
      console.error('Fallback copy failed', error);
    }
    textArea.remove();
  }
};

const getSocialIcon = (url) => {
  if (!url) return null;
  const lurl = url.toLowerCase();
  if (lurl.includes('instagram.com')) return <Instagram className="w-4 h-4" />;
  if (lurl.includes('youtube.com') || lurl.includes('youtu.be')) return <Youtube className="w-4 h-4" />;
  if (lurl.includes('facebook.com') || lurl.includes('fb.com')) return <Facebook className="w-4 h-4" />;
  if (lurl.includes('twitter.com') || lurl.includes('x.com')) return <Twitter className="w-4 h-4" />;
  if (lurl.includes('discord.gg') || lurl.includes('discord.com')) return <MessageSquare className="w-4 h-4" />;
  if (lurl.includes('twitch.tv')) return <Twitch className="w-4 h-4" />;
  return <LinkIcon className="w-4 h-4" />;
};

const formatUrl = (url) => {
  if (!url) return '#';
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return 'https://' + url;
  }
  return url;
};

export default function ProfileHeaderV2({ player, isMe = false, unreadMessages = 0, requestsUnread = 0, groupUnread = 0, isFriend = false, activeDrawer, setActiveDrawer, onMessageClick }) {
  const { user: authUser } = useAuth();
  const currentUserId = authUser?.id || auth?.currentUser?.uid;
  const [realFriendsCount, setRealFriendsCount] = useState(() => {
    try {
      const c = localStorage.getItem(`bh_hdr_friends_${player?.id || 'me'}`);
      return c !== null ? Number(c) : null;
    } catch { return null; }
  });
  const [realFollowersCount, setRealFollowersCount] = useState(() => {
    try {
      const c = localStorage.getItem(`bh_hdr_followers_${player?.id || 'me'}`);
      return c !== null ? Number(c) : null;
    } catch { return null; }
  });
  const [realFollowingCount, setRealFollowingCount] = useState(() => {
    try {
      const c = localStorage.getItem(`bh_hdr_following_${player?.id || 'me'}`);
      return c !== null ? Number(c) : null;
    } catch { return null; }
  });
  const [directRequestStatus, setDirectRequestStatus] = useState(null);
  const [isSendingRequest, setIsSendingRequest] = useState(false);
  
  // Report Modal State
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReasonCategory, setReportReasonCategory] = useState(null);
  const [reportSeverity, setReportSeverity] = useState(0);
  const [reportDescription, setReportDescription] = useState("");
  const [isReporting, setIsReporting] = useState(false);

  // Like System State
  const [likesCount, setLikesCount] = useState(() => {
    try {
      const c = localStorage.getItem('bh_hdr_likes_' + (player?.id || 'me'));
      if (c !== null) return Number(c);
    } catch {}
    return Number(player?.likes_count || 0);
  });
  const [hasLiked, setHasLiked] = useState(() => {
    try {
      const c = localStorage.getItem('bh_hdr_has_liked_' + (player?.id || 'me'));
      if (c !== null) return c === 'true';
    } catch {}
    return false;
  });
  const [isLiking, setIsLiking] = useState(false);

  // ⚡ Load real social stats (friends, followers, following, likes) directly from Supabase
  const loadSocialStats = async () => {
    const targetPlayer = player || authUser;
    if (!targetPlayer?.id) return;
    const pId = targetPlayer.id;
    const pAuthId = targetPlayer.auth_id || (pId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : pId);

    try {
      // 1. Fetch real friends count from Supabase friendships
      const { data: friendships } = await supabase
        .from('friendships')
        .select('*')
        .or(`user_id.eq.${pId},friend_id.eq.${pId},user_id.eq.${pAuthId},friend_id.eq.${pAuthId}`)
        .eq('status', 'accepted');

      if (friendships) {
        const uniqueFriends = new Set(
          friendships.map(f => (f.user_id === pId || f.user_id === pAuthId) ? f.friend_id : f.user_id)
        );
        // Exclude self if present
        uniqueFriends.delete(pId);
        uniqueFriends.delete(pAuthId);
        setRealFriendsCount(uniqueFriends.size);
        try { localStorage.setItem(`bh_hdr_friends_${pId}`, String(uniqueFriends.size)); } catch(e) {}
      }

      // 2. Fetch real followers count from Supabase followers
      const { data: followers } = await supabase
        .from('followers')
        .select('*')
        .or(`following_id.eq.${pId},following_id.eq.${pAuthId}`);

      if (followers) {
        const uniqueFollowers = new Set(followers.map(f => f.follower_id));
        uniqueFollowers.delete(pId);
        uniqueFollowers.delete(pAuthId);
        setRealFollowersCount(uniqueFollowers.size);
        try { localStorage.setItem(`bh_hdr_followers_${pId}`, String(uniqueFollowers.size)); } catch(e) {}
      }

      // 3. Fetch real following count from Supabase followers
      const { data: following } = await supabase
        .from('followers')
        .select('*')
        .or(`follower_id.eq.${pId},follower_id.eq.${pAuthId}`);

      if (following) {
        const uniqueFollowing = new Set(following.map(f => f.following_id));
        uniqueFollowing.delete(pId);
        uniqueFollowing.delete(pAuthId);
        setRealFollowingCount(uniqueFollowing.size);
        try { localStorage.setItem(`bh_hdr_following_${pId}`, String(uniqueFollowing.size)); } catch(e) {}
      }

      // 4. Fetch real likes count from Supabase profile_likes
      const { data: likesList } = await supabase
        .from('profile_likes')
        .select('sender_id')
        .or('target_id.eq.' + pId + ',target_id.eq.' + pAuthId);

      if (likesList) {
        setLikesCount(likesList.length);
        try { localStorage.setItem('bh_hdr_likes_' + pId, String(likesList.length)); } catch(e) {}
      }

      if (currentUserId) {
        const userLiked = Boolean(likesList?.some(l => l.sender_id === currentUserId || (authUser?.auth_id && l.sender_id === authUser.auth_id)));
        setHasLiked(userLiked);
        try { localStorage.setItem('bh_hdr_has_liked_' + pId, String(userLiked)); } catch(e) {}
      }

      // 6. Check friendship request status between current user and player
      if (currentUserId && currentUserId !== pId) {
        const { data: reqs } = await supabase
          .from('friendships')
          .select('*')
          .or(`and(user_id.eq.${currentUserId},friend_id.eq.${pId}),and(user_id.eq.${pId},friend_id.eq.${currentUserId})`);

        if (reqs && reqs.length > 0) {
          if (reqs.some(r => r.status === 'accepted')) {
            setDirectRequestStatus('accepted');
          } else if (reqs.some(r => r.status === 'pending')) {
            setDirectRequestStatus('pending');
          }
        } else {
          setDirectRequestStatus(null);
        }
      }
    } catch (err) {
      console.warn('[ProfileHeaderV2] Social stats fetch error:', err);
    }
  };

  useEffect(() => {
    loadSocialStats();
  }, [player?.id, player?.auth_id, currentUserId]);

  const handleToggleLike = async (e) => {
    e?.stopPropagation();
    if (!currentUserId) {
      toast.error("Please login to like profile");
      return;
    }
    const targetPlayer = player || authUser;
    if (!targetPlayer?.id) return;

    const pId = targetPlayer.id;
    const pAuthId = targetPlayer.auth_id || (pId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : pId);
    const myId = currentUserId;
    const myAuthId = authUser?.auth_id || myId;

    const prevLiked = hasLiked;
    const nextLiked = !prevLiked;

    // ⚡ 0ms Instant Optimistic UI Update (WhatsApp / Instagram grade speed)
    setHasLiked(nextLiked);
    setLikesCount(prev => nextLiked ? prev + 1 : Math.max(0, prev - 1));
    try {
      localStorage.setItem('bh_hdr_has_liked_' + pId, String(nextLiked));
      localStorage.setItem('bh_hdr_likes_' + pId, String(nextLiked ? (prevLiked ? likesCount : likesCount + 1) : Math.max(0, likesCount - 1)));
    } catch (e) {}

    try {
      const targetIds = [pId, pAuthId].filter(Boolean);
      const senderIds = [myId, myAuthId].filter(Boolean);

      if (prevLiked) {
        // Unlike: Cleanly delete from Supabase
        const { error } = await supabase
          .from('profile_likes')
          .delete()
          .in('target_id', targetIds)
          .in('sender_id', senderIds);

        if (error) throw error;
      } else {
        // Like: Insert new like row
        const newLikeId = 'like_' + Date.now() + Math.random().toString(36).substring(2, 7);
        const { error } = await supabase
          .from('profile_likes')
          .insert([{
            id: newLikeId,
            target_id: pId,
            sender_id: myId,
            timestamp: new Date().toISOString()
          }]);

        if (error) throw error;
      }
    } catch (err) {
      console.error("Like toggle error:", err);
      // Revert optimistic update on failure
      setHasLiked(prevLiked);
      setLikesCount(prev => prevLiked ? prev + 1 : Math.max(0, prev - 1));
      try {
        localStorage.setItem('bh_hdr_has_liked_' + pId, String(prevLiked));
      } catch (e) {}
      toast.error("Could not update like");
    }
  };

  const handleAddFriendDirectly = async () => {
    const senderId = currentUserId;
    if (!senderId || !player?.id) return;
    if (directRequestStatus === 'pending') {
      toast.error("Request already pending!");
      return;
    }
    if (directRequestStatus === 'accepted') {
      toast.error("Already friends!");
      return;
    }
    try {
      setIsSendingRequest(true);
      await supabase.from('friendships').insert([{
        id: 'fr_' + Date.now() + Math.random().toString(36).substring(2, 7),
        user_id: senderId,
        friend_id: player.id,
        status: 'pending',
        created_date: new Date().toISOString()
      }]);
      
      setDirectRequestStatus('pending');

      await Notification.create({
        recipient_id: player.id,
        type: "Friend Request",
        title: "🤝 New Friend Request",
        message: `${authUser?.ign || authUser?.full_name || 'Someone'} sent you a friend request!`,
        link: `/profile?uid=${senderId}`,
        priority: "High",
        dismissable: true,
        created_at: new Date().toISOString()
      }).catch(err => console.error("Notification error:", err));

      toast.success("Friend request sent!");
    } catch (e) {
      console.error(e);
      toast.error("Error sending friend request");
    } finally {
      setIsSendingRequest(false);
    }
  };

  const handleRemoveFriend = async () => {
    const uId = currentUserId;
    if (!uId || !player?.id) return;
    try {
      await supabase
        .from('friendships')
        .delete()
        .or(`and(user_id.eq.${uId},friend_id.eq.${player.id}),and(user_id.eq.${player.id},friend_id.eq.${uId})`);

      setDirectRequestStatus(null);
      loadSocialStats();
      toast.success("Friend removed");
    } catch (e) {
      console.error(e);
      toast.error("Error removing friend");
    }
  };

  const handleReport = (reason, severity) => {
    if (!currentUserId || !player?.id) return;
    setReportReasonCategory(reason);
    setReportSeverity(severity);
    setReportDescription("");
    setReportModalOpen(true);
  };

  const submitReport = async () => {
    if (!currentUserId || !player?.id) return;
    if (!reportDescription.trim()) {
      toast.error("Please provide a reason for reporting");
      return;
    }
    setIsReporting(true);
    try {
      await Report.create({
        type: 'reputation',
        reported_user_id: player.id,
        reported_ign: player.ign || 'Unknown',
        reporter_id: currentUserId,
        reporter_ign: authUser?.ign || authUser?.full_name || 'Unknown',
        reason: reportReasonCategory,
        description: reportDescription,
        severity: reportSeverity,
        status: 'Pending',
        created_date: new Date().toISOString()
      });
      toast.success("Report submitted for admin review!");
      setReportModalOpen(false);
    } catch (e) {
      console.error(e);
      toast.error("Failed to submit report");
    } finally {
      setIsReporting(false);
    }
  };

  // Safe fallbacks: Always prioritize entered full_name or username if IGN is unset or generic
  const rawIgn = (player?.ign || '').trim();
  const ign = (rawIgn && rawIgn !== 'Player' && rawIgn !== 'Unknown Player')
    ? rawIgn
    : ((player?.full_name || player?.username || 'Player').trim());
  const uid = formatUserUid(player);
  const game = player?.game || 'FF';
  const gameId = player?.game_id || '';
  const defaultShopecdivAvatar = 'https://ldyipboiekatotlhmyxh.supabase.co/storage/v1/object/public/media/uploads/1793495720445_up5qtl_54437.png';
  const resolveAvatar = () => {
    if (!isMe && !isFriend && player?.is_private) return "";
    let url = player?.avatar_url;
    if (!url || url.includes('disnbfcxycwanprgcjer')) {
      if (isMe) {
        url = authUser?.avatar_url;
      }
      // ONLY shopecdiv admin receives defaultShopecdivAvatar if they don't have an avatar set
      if (!url && (player?.email === 'shopecdiv@gmail.com' || player?.id === '68ee96b7cabd2c2d7af587d1' || (isMe && authUser?.email === 'shopecdiv@gmail.com'))) {
        url = defaultShopecdivAvatar;
      }
    }
    if (!url && typeof localStorage !== 'undefined') {
      const pId = player?.id || authUser?.id;
      if (pId) {
        url = localStorage.getItem(`bh_avatar_${pId}`);
      }
    }
    if (url && typeof localStorage !== 'undefined') {
      try {
        const pId = player?.id || authUser?.id;
        if (pId) localStorage.setItem(`bh_avatar_${pId}`, url);
        if (isMe && authUser?.email === 'shopecdiv@gmail.com') localStorage.setItem('bh_avatar_me', url);
      } catch (e) {}
    }
    return url || '';
  };
  const avatarUrl = resolveAvatar();
  const resolveBannerUrl = () => {
    // 1. Direct banner_url on player
    if (player?.banner_url && typeof player.banner_url === 'string' && player.banner_url.trim().length > 5) {
      return player.banner_url.trim();
    }
    // 2. Banner in player user_metadata
    if (player?.user_metadata?.banner_url && typeof player.user_metadata.banner_url === 'string' && player.user_metadata.banner_url.trim().length > 5) {
      return player.user_metadata.banner_url.trim();
    }
    // 3. If viewing own profile or authUser match
    if (isMe || player?.id === authUser?.id || player?.email === authUser?.email) {
      const authBanner = authUser?.banner_url || authUser?.user_metadata?.banner_url;
      if (authBanner && typeof authBanner === 'string' && authBanner.trim().length > 5) {
        return authBanner.trim();
      }
    }
    // 4. Check localStorage caches
    if (typeof localStorage !== "undefined") {
      const pId = player?.id || authUser?.id;
      const cachedBanner = (pId ? localStorage.getItem(`bh_banner_${pId}`) : null) || 
                           localStorage.getItem('bh_banner_me') || 
                           localStorage.getItem('bh_banner_current');
      if (cachedBanner && typeof cachedBanner === 'string' && cachedBanner.trim().length > 5) {
        return cachedBanner.trim();
      }
    }
    // 5. Account banner for Shivam (shopecdiv@gmail.com)
    if (player?.email === 'shopecdiv@gmail.com' || (isMe && authUser?.email === 'shopecdiv@gmail.com') || player?.id === '68ee96b7cabd2c2d7af587d1' || authUser?.id === '68ee96b7cabd2c2d7af587d1') {
      return 'https://d3chx8gzg76fvd.cloudfront.net/uploads/1793896802419_1in83n_download.webp';
    }
    // 6. Generic fallback
    return "https://images.unsplash.com/photo-1511512578047-dfb367046420?q=80&w=2070&auto=format&fit=crop";
  };
  const bannerUrl = resolveBannerUrl();

// ⚡ Instant In-Memory Image Pre-warm (GPU cache decoders for 0ms render)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (bannerUrl) {
        const bImg = new Image();
        bImg.decoding = 'async';
        bImg.src = bannerUrl;
      }
      if (avatarUrl) {
        const aImg = new Image();
        aImg.decoding = 'async';
        aImg.src = avatarUrl;
      }
    }
  }, [bannerUrl, avatarUrl]);

  const joinDateStr = player?.created_date || player?.created_at;
  const joinDate = joinDateStr ? new Date(joinDateStr).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : "May 2023";
  const getStatus = () => {
    if (!player) return { text: 'Offline', color: 'bg-gray-500', textColor: 'text-gray-500 font-medium' };
    
    const status = player.activity_status || 'Offline';
    
    if (status === 'In Match') {
      return { text: 'In Match', color: 'bg-[#0ea5e9]', textColor: 'text-[#0ea5e9] font-medium' };
    }
    
    if (status === 'Online') {
      const diff = new Date() - new Date(player.last_active || 0);
      if (isMe || diff < 15 * 60 * 1000) {
        return { text: 'Online', color: 'bg-[#00e676]', textColor: 'text-gray-300 font-medium' };
      }
    }
    
    return { text: 'Offline', color: 'bg-gray-500', textColor: 'text-gray-500 tracking-wide' };
  };

  const currentStatus = getStatus();
  const points = player?.season_points || 6234;

  return (
    <div className="w-full bg-black text-white relative border-b border-white/10">
      {/* 1. Full-Width Banner Image (Top cropped to line, bottom blend untouched) */}
      <div 
        className="w-full bg-cover bg-center relative h-28 sm:h-36 bg-zinc-900 overflow-hidden"
        style={{ backgroundImage: `url(${bannerUrl})` }}
      >
        {/* ⚡ High-Priority Hardware Accelerated Banner Image (0ms paint) */}
        {bannerUrl && (
          <img 
            src={bannerUrl}
            alt="Profile Banner"
            loading="eager"
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
          />
        )}

        {/* Top subtle overlay */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-transparent pointer-events-none" />
        
        {/* Bottom smooth blend to pitch-black canvas - begins around avatar center */}
        <div className="absolute inset-x-0 bottom-0 h-10 sm:h-12 bg-gradient-to-t from-black via-black/40 to-transparent pointer-events-none" />

        {/* Top-Right Social Icons inside banner (clean minimal pills) */}
        <div className="absolute top-2.5 right-3 sm:top-3 sm:right-4 z-20 flex items-center gap-1.5">
          {(player?.social_link_1 || player?.instagram_url) && (
            <a 
              href={formatUrl(player?.social_link_1 || player?.instagram_url)} 
              target="_blank" 
              rel="noopener noreferrer" 
              className="w-8 h-8 rounded-full bg-black/60 hover:bg-[#F35F03] border border-white/20 text-white flex items-center justify-center backdrop-blur-md transition-all shadow-md cursor-pointer"
              title="Social Link"
            >
              {getSocialIcon(player?.social_link_1 || player?.instagram_url)}
            </a>
          )}
          {(player?.social_link_2 || player?.youtube_url) && (
            <a 
              href={formatUrl(player?.social_link_2 || player?.youtube_url)} 
              target="_blank" 
              rel="noopener noreferrer" 
              className="w-8 h-8 rounded-full bg-black/60 hover:bg-[#F35F03] border border-white/20 text-white flex items-center justify-center backdrop-blur-md transition-all shadow-md cursor-pointer"
              title="Social Link"
            >
              {getSocialIcon(player?.social_link_2 || player?.youtube_url)}
            </a>
          )}
          {!isMe && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="w-8 h-8 rounded-full bg-black/60 hover:bg-white/20 border border-white/20 text-white flex items-center justify-center backdrop-blur-md transition-all shadow-md outline-none cursor-pointer">
                  <MoreVertical className="w-4 h-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 bg-[#121215] border-white/10 z-[1000] text-white">
                {directRequestStatus === 'accepted' && (
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleRemoveFriend(); }} className="text-gray-300 focus:text-white focus:bg-white/10 cursor-pointer">
                    <UserMinus className="mr-2 w-4 h-4" /> Remove Friend
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleReport('Fraud', 0.5); }} className="text-red-400 focus:text-red-300 focus:bg-white/10 cursor-pointer">
                  <ShieldAlert className="mr-2 w-4 h-4" /> Report Fraud (-0.5)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleReport('Toxic Behavior', 0.2); }} className="text-orange-400 focus:text-orange-300 focus:bg-white/10 cursor-pointer">
                  <ShieldAlert className="mr-2 w-4 h-4" /> Report Toxicity (-0.2)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleReport('Cheating', 0.5); }} className="text-red-400 focus:text-red-300 focus:bg-white/10 cursor-pointer">
                  <ShieldAlert className="mr-2 w-4 h-4" /> Report Cheater (-0.5)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* 2. Avatar Overlap Row + Action Buttons (Avatar center aligns with banner blend) */}
      <div className="px-4 sm:px-6 relative flex items-end justify-between -mt-16 sm:-mt-20 mb-3">
        {/* Avatar */}
        <div className="relative shrink-0">
          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-black ring-2 ring-[#F35F03]/60 shadow-2xl bg-zinc-900 overflow-hidden relative">
            {avatarUrl ? (
              <img 
                src={avatarUrl} 
                alt={ign}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="w-full h-full object-cover select-none"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  const fb = e.currentTarget.parentElement?.querySelector('.avatar-instant-fallback');
                  if (fb) fb.style.display = 'flex';
                }}
              />
            ) : null}
            <div 
              className="avatar-instant-fallback absolute inset-0 w-full h-full bg-zinc-900 text-white font-black text-2xl uppercase flex items-center justify-center select-none"
              style={{ display: avatarUrl ? 'none' : 'flex' }}
            >
              {(ign[0] || player?.full_name?.[0] || 'P').toUpperCase()}
            </div>
          </div>
          {/* Online status indicator (Only visible on other players' profiles) */}
          {!isMe && (
            <div className="absolute bottom-1 right-1">
              <span className={`w-4 h-4 rounded-full ${currentStatus.color} border-2 border-black block shadow-md`} title={currentStatus.text} />
            </div>
          )}
        </div>

        {/* Action Buttons directly on the right (like Twitter/X, shifted slightly up onto banner) */}
        <div className="flex items-center gap-2 -translate-y-2.5 pb-1">
          {isMe ? (
            <>
              {/* Edit Profile Circular Icon Button */}
              <ProfileSettingsDrawer 
                user={player}
                open={activeDrawer === 'edit_profile'}
                onOpenChange={(val) => setActiveDrawer?.(val ? 'edit_profile' : null)}
              >
                <button 
                  type="button" 
                  onClick={() => setActiveDrawer?.('edit_profile')}
                  className="w-8 h-8 rounded-full border border-zinc-500/80 hover:border-zinc-300 bg-black/60 hover:bg-white/10 text-white flex items-center justify-center backdrop-blur-md transition-all active:scale-95 shadow-md cursor-pointer select-none"
                  title="Edit Profile"
                >
                  <Pencil className="w-3.5 h-3.5 text-white" />
                </button>
              </ProfileSettingsDrawer>

              {/* Share Card Pill (Styled like Edit Profile button) */}
              <PlayerCardExport player={player} isMe={true} inline={false}>
                <button 
                  type="button" 
                  className="flex items-center justify-center h-8 px-3.5 rounded-full border border-zinc-500/80 hover:border-zinc-300 bg-black/60 hover:bg-white/10 text-white font-bold text-xs sm:text-sm gap-1.5 backdrop-blur-md transition-all active:scale-95 shadow-md cursor-pointer select-none text-center"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#F35F03]" />
                  <span className="leading-normal">Card</span>
                </button>
              </PlayerCardExport>
            </>
          ) : (
            <>
              {/* Message Button */}
              {onMessageClick ? (
                <button
                  type="button"
                  onClick={onMessageClick}
                  className="w-8 h-8 rounded-full border border-white/25 hover:border-white/60 bg-black/60 hover:bg-white/15 text-white flex items-center justify-center backdrop-blur-md transition-all active:scale-95 shadow-md cursor-pointer"
                  title="Message"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                </button>
              ) : (
                <MessagesDrawer user={player}>
                  <button className="w-8 h-8 rounded-full border border-white/25 hover:border-white/60 bg-black/60 hover:bg-white/15 text-white flex items-center justify-center backdrop-blur-md transition-all active:scale-95 shadow-md cursor-pointer">
                    <MessageSquare className="w-3.5 h-3.5" />
                  </button>
                </MessagesDrawer>
              )}

              {/* Follow / Friend Button */}
              {directRequestStatus === 'accepted' ? (
                <FriendsDrawer user={player} isMe={false}>
                  <button className="h-8 px-3.5 rounded-full border border-white/25 bg-black/60 hover:bg-white/10 text-zinc-200 hover:text-white font-bold text-xs sm:text-sm backdrop-blur-md transition-all active:scale-95 shadow-md cursor-pointer">
                    Friends
                  </button>
                </FriendsDrawer>
              ) : (
                <button 
                  disabled={isSendingRequest || directRequestStatus === 'pending'}
                  onClick={handleAddFriendDirectly}
                  className={`h-8 px-3.5 rounded-full font-bold text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-75 cursor-pointer shadow-md ${
                    directRequestStatus === 'pending'
                      ? 'bg-[#F35F03]/15 border border-[#F35F03]/45 text-[#F35F03]'
                      : 'bg-[#F35F03] hover:bg-[#d95302] border border-[#F35F03] text-white'
                  }`}
                >
                  {directRequestStatus === 'pending' ? 'Requested' : 'Add Friend'}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* 3. User Identity (Names, Handle, UID) */}
      <div className="px-2 sm:px-6">
        {/* Name + Verified (Orange Tick) */}
        <div className="flex items-center gap-1.5">
          <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight leading-tight">{ign}</h1>
          <VerifiedBadge className="w-5 h-5 shrink-0" />
        </div>

        {/* Handle / Full Name + Role */}
        <p className="text-xs sm:text-[13px] text-zinc-400 font-normal mt-0.5">
          {player?.full_name && player.full_name.trim().toLowerCase() !== ign.trim().toLowerCase() ? player.full_name : `@${ign.toLowerCase().replace(/\s+/g, '_')}`}
          {player?.role && player.role !== 'user' && (
            <span className="ml-1.5 text-[#F35F03] font-bold text-[11px] uppercase tracking-wider">
              • {player.role}
            </span>
          )}
        </p>

        {/* Bio (Natural Twitter Style) */}
        {player?.bio ? (
          <p className="text-xs sm:text-sm text-zinc-200 mt-2.5 leading-relaxed break-words whitespace-pre-wrap">
            {player.bio}
          </p>
        ) : (
          <p className="text-xs sm:text-sm text-zinc-400 italic mt-2">
            Gaming enthusiast & creator. Always ready for custom rooms 🎯
          </p>
        )}

        {/* Meta Row: BattleHub ID (UID) & Joined Date */}
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap text-xs text-zinc-400 mt-2.5 font-medium">
          {/* UID Pill with Copy */}
          <div 
            onClick={() => {
              copyText(uid || '');
              toast.success("BATTLEHUB ID copied!");
            }}
            className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
            title="Click to copy BATTLEHUB ID"
          >
            <span className="text-zinc-500 font-bold uppercase text-[10px]">ID:</span>
            <span className="font-mono text-zinc-300 hover:text-white font-semibold">{uid}</span>
            <Copy className="w-3 h-3 text-zinc-500" />
          </div>

          {gameId && (
            <div 
              onClick={() => {
                copyText(gameId || '');
                toast.success(`${game} ID copied!`);
              }}
              className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
              title={`Click to copy ${game} ID`}
            >
              <span className="text-[#F35F03] font-bold uppercase text-[10px]">{game}:</span>
              <span className="font-mono text-zinc-300 hover:text-white font-semibold">{gameId}</span>
              <Copy className="w-3 h-3 text-zinc-500" />
            </div>
          )}

          {/* Joined Date */}
          <div className="inline-flex items-center gap-1 text-zinc-400">
            <span>Joined {joinDate}</span>
          </div>
        </div>

        {/* 4. Social Metrics Strip (Evenly Spaced 4 Columns, Clean & Prominent, Vertically Centered) */}
        <div className="grid grid-cols-4 w-full text-center py-2 sm:py-2.5 mt-2.5 border-t border-white/10">
          {/* Followers (Left) */}
          <FollowersDrawer 
            user={player} 
            type="followers" 
            isMe={isMe}
            open={activeDrawer === 'followers'}
            onOpenChange={(val) => setActiveDrawer?.(val ? 'followers' : null)}
          >
            <button 
              onClick={() => setActiveDrawer?.('followers')}
              className="flex flex-col items-center justify-center w-full group cursor-pointer hover:opacity-80 transition-opacity"
            >
              <span className="text-base sm:text-lg font-black text-white group-hover:text-[#F35F03] transition-colors leading-none mb-1">
                {formatCount(realFollowersCount !== null ? realFollowersCount : (player?.followers_count || 0))}
              </span>
              <span className="text-[11px] sm:text-xs text-zinc-400 font-medium leading-tight">Followers</span>
            </button>
          </FollowersDrawer>

          {/* Following (Right) */}
          <FollowersDrawer 
            user={player} 
            type="following" 
            isMe={isMe}
            open={activeDrawer === 'following'}
            onOpenChange={(val) => setActiveDrawer?.(val ? 'following' : null)}
          >
            <button 
              onClick={() => setActiveDrawer?.('following')}
              className="flex flex-col items-center justify-center w-full group cursor-pointer hover:opacity-80 transition-opacity"
            >
              <span className="text-base sm:text-lg font-black text-white group-hover:text-[#F35F03] transition-colors leading-none mb-1">
                {formatCount(realFollowingCount !== null ? realFollowingCount : (player?.following_count || 0))}
              </span>
              <span className="text-[11px] sm:text-xs text-zinc-400 font-medium leading-tight">Following</span>
            </button>
          </FollowersDrawer>

          {/* Reputation */}
          <ReputationDrawer 
            user={player} 
            isMe={isMe}
            open={activeDrawer === 'reputation'}
            onOpenChange={(val) => setActiveDrawer?.(val ? 'reputation' : null)}
          >
            <button 
              onClick={() => setActiveDrawer?.('reputation')}
              className="flex flex-col items-center justify-center w-full group cursor-pointer hover:opacity-80 transition-opacity"
            >
              <div className="flex items-center gap-1 leading-none mb-1">
                <span className="text-base sm:text-lg font-black text-white">
                  {player?.reputation_score !== undefined ? Number(player.reputation_score).toFixed(1) : "5.0"}
                </span>
                <Star className="w-3.5 h-3.5 fill-yellow-500 text-yellow-500 shrink-0" />
              </div>
              <span className="text-[11px] sm:text-xs text-zinc-400 font-medium leading-tight">Reputation</span>
            </button>
          </ReputationDrawer>

          {/* Likes */}
          <button 
            type="button"
            onClick={handleToggleLike}
            className="flex flex-col items-center justify-center w-full group cursor-pointer hover:opacity-80 active:scale-90 transition-all outline-none"
          >
            <div className="flex items-center gap-1 leading-none mb-1">
              <span className={`text-base sm:text-lg font-black transition-colors ${hasLiked ? 'text-[#F35F03]' : 'text-white'}`}>
                {formatCount(likesCount)}
              </span>
              <ThumbsUp className={`w-3.5 h-3.5 ${hasLiked ? 'text-[#F35F03] fill-[#F35F03] scale-110' : 'text-zinc-400 group-hover:text-white'} transition-all shrink-0`} />
            </div>
            <span className="text-[11px] sm:text-xs text-zinc-400 font-medium leading-tight">Likes</span>
          </button>
        </div>
      </div>

      {/* Report Modal */}
      <Dialog open={reportModalOpen} onOpenChange={setReportModalOpen}>
        <DialogContent className="sm:max-w-[425px] bg-[#121215] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>Report {player?.ign}</DialogTitle>
            <DialogDescription className="text-gray-400">
              Please explain why you are reporting this player for <strong>{reportReasonCategory}</strong>. This will be reviewed by an admin.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="reason" className="text-gray-300">Detailed Reason</Label>
              <Textarea
                id="reason"
                value={reportDescription}
                onChange={(e) => setReportDescription(e.target.value)}
                placeholder="What exactly happened?"
                className="col-span-3 bg-black/60 border-white/10 min-h-[100px] text-gray-200"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReportModalOpen(false)} disabled={isReporting} className="bg-white/5 border-white/10 text-gray-300 hover:bg-white/10">
              Cancel
            </Button>
            <Button onClick={submitReport} disabled={isReporting} className="bg-red-500 hover:bg-red-600 text-white">
              {isReporting ? 'Submitting...' : 'Submit Report'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
