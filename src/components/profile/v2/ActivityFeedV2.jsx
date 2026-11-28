import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPageUrl } from '@/utils';
import { Play, MoreVertical, Ban, Image as ImageIcon, MessageSquare, UserMinus, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { User, Follower } from '@/api/entities';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabaseClient';
import { formatDistanceToNow } from 'date-fns';

const CACHE_KEY = 'bh_activity_feed_cache_v4';

// Module-level persistent cache for 0ms instantaneous render (WhatsApp / Chat-level speed)
let _activityFeedMemoryCache = null;
try {
  const saved = localStorage.getItem(CACHE_KEY);
  if (saved) _activityFeedMemoryCache = JSON.parse(saved);
} catch (e) {}

export default function ActivityFeedV2({ player, limit: maxItems, onViewAll, hideHeader, className = "" }) {
  // ⚡ 0ms Instant Cache-First State: If cached data exists in memory or localStorage, render immediately with loading = false
  const [feedItems, setFeedItems] = useState(() => {
    if (Array.isArray(_activityFeedMemoryCache) && _activityFeedMemoryCache.length > 0) {
      return _activityFeedMemoryCache;
    }
    try {
      const localSaved = localStorage.getItem(CACHE_KEY);
      if (localSaved) {
        const parsed = JSON.parse(localSaved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          _activityFeedMemoryCache = parsed;
          return parsed;
        }
      }
    } catch (e) {}
    return [];
  });

  const [loading, setLoading] = useState(() => {
    return !_activityFeedMemoryCache || _activityFeedMemoryCache.length === 0;
  });

  // Local state to track blocks, unfollows, and dismissals without requiring full page reload
  const [localBlocked, setLocalBlocked] = useState([]);
  const [localUnfollowed, setLocalUnfollowed] = useState([]);
  const [localCleared, setLocalCleared] = useState([]);
  const [clearedAll, setClearedAll] = useState(false);

  const isMountedRef = useRef(true);

  // High-performance Stale-While-Revalidate Engine
  const fetchFeed = useCallback(async () => {
    if (!player?.id) return;

    try {
      const myId = player.id;
      const myAuthId = player.auth_id || (myId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : myId);

      // 1. Fetch followed user IDs directly from Supabase with zero latency
      const { data: followRows, error: followError } = await supabase
        .from('followers')
        .select('following_id')
        .or(`follower_id.eq.${myId},follower_id.eq.${myAuthId}`);

      if (followError) {
        console.error("Error fetching followers for feed:", followError);
      }

      const dbFollowingIds = (followRows || []).map(r => r.following_id).filter(Boolean);
      const friendsList = Array.isArray(player.friends) ? player.friends : [];
      const manualFollowing = Array.isArray(player.following) ? player.following : [];
      
      const followedIdsSet = new Set([...friendsList, ...manualFollowing, ...dbFollowingIds]);
      followedIdsSet.delete(myId);
      followedIdsSet.delete(myAuthId);

      const followedIds = Array.from(followedIdsSet);

      // If user follows no one, cleanly reset and finish immediately
      if (followedIds.length === 0) {
        if (isMountedRef.current) {
          setFeedItems([]);
          setLoading(false);
          _activityFeedMemoryCache = [];
          try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
        }
        return;
      }

      // 2. Parallel Supabase fetch for media posts and community posts
      const [mediaRes, commRes] = await Promise.all([
        supabase
          .from('media_posts')
          .select('id, user_id, title, type, video_url, thumbnail_url, media_urls, created_date, is_pinned')
          .in('user_id', followedIds.slice(0, 50))
          .order('created_date', { ascending: false })
          .limit(20),
        supabase
          .from('community_posts')
          .select('id, author_id, content, image_url, created_date')
          .in('author_id', followedIds.slice(0, 50))
          .order('created_date', { ascending: false })
          .limit(20)
      ]);

      const mediaItems = (mediaRes.data || []).map(p => ({ ...p, feedType: 'media' }));
      const commItems = (commRes.data || []).map(p => ({ ...p, feedType: 'community' }));

      const allPosts = [...mediaItems, ...commItems].sort((a, b) => {
        const timeB = new Date(b.created_date || b.created_at || 0).getTime();
        const timeA = new Date(a.created_date || a.created_at || 0).getTime();
        return timeB - timeA;
      });

      if (allPosts.length === 0) {
        if (isMountedRef.current) {
          setFeedItems([]);
          setLoading(false);
          _activityFeedMemoryCache = [];
          try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
        }
        return;
      }

      // 3. Single Batch Supabase query for authors (Zero waterfall, no for...await loop)
      const authorIds = Array.from(new Set(allPosts.map(p => p.user_id || p.author_id).filter(Boolean)));
      const userCache = {};

      if (authorIds.length > 0) {
        const cleanChunk = authorIds.slice(0, 30).map(id => String(id).replace(/[(),]/g, ''));
        const { data: users } = await supabase
          .from('users')
          .select('id, auth_id, ign, full_name, avatar_url, role')
          .or(`id.in.(${cleanChunk.join(',')}),auth_id.in.(${cleanChunk.join(',')})`);

        (users || []).forEach(u => {
          if (u.id) userCache[u.id] = u;
          if (u.auth_id) userCache[u.auth_id] = u;
        });
      }

      // 4. Format Posts for 120 FPS Native Render
      const formatted = allPosts.map(post => {
        const uid = post.user_id || post.author_id;
        const author = userCache[uid] || { 
          ign: post.author_name || 'Player', 
          avatar_url: post.author_avatar || '' 
        };
        const authorDisplayName = author.ign || author.full_name || 'Player';

        let actionText = '';
        let contextText = '';
        let icon = author.avatar_url || 'https://cdn-icons-png.flaticon.com/512/8254/8254413.png';
        let thumb = '';
        let avatarStyle = 'p-0.5';

        if (post.feedType === 'media') {
          if (post.type === 'video' || post.type === 'short' || post.type === 'reel') {
            actionText = 'added a new reel';
            contextText = post.title || 'Watch now';
            thumb = post.thumbnail_url || post.video_url || 'https://images.unsplash.com/photo-1614027164847-1b28cfe1df60?q=80&w=1986&auto=format&fit=crop';
            avatarStyle = 'ring-2 ring-[#F35F03] ring-offset-2 ring-offset-black';
          } else {
            actionText = 'uploaded a photo';
            contextText = post.title || 'View photo';
            thumb = post.media_urls?.[0] || 'https://images.unsplash.com/photo-1511512578047-dfb367046420?q=80&w=2071&auto=format&fit=crop';
            avatarStyle = 'ring-2 ring-white/20 ring-offset-2 ring-offset-black';
          }
        } else {
          actionText = 'posted an update';
          contextText = post.content || post.text || '';
          thumb = post.image_url || null;
          avatarStyle = 'ring-2 ring-[#F35F03]/60 ring-offset-2 ring-offset-black';
        }

        let timeStr = 'Just now';
        try {
          timeStr = formatDistanceToNow(new Date(post.created_date || post.created_at || Date.now()), { addSuffix: true });
        } catch (e) {}

        return {
          ...post,
          _feedItem: {
            id: post.id,
            type: post.feedType === 'media' && (post.type === 'video' || post.type === 'short' || post.type === 'reel') ? 'reel' : post.feedType,
            user: authorDisplayName,
            action: actionText,
            context: contextText,
            time: timeStr,
            avatar: icon,
            avatarStyle: avatarStyle,
            thumbnail: thumb,
            rawPost: post
          }
        };
      });

      if (isMountedRef.current) {
        setFeedItems(formatted);
        setLoading(false);
        _activityFeedMemoryCache = formatted;
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(formatted.slice(0, 15)));
        } catch (e) {}
      }
    } catch (err) {
      console.error("Error updating activity feed:", err);
      if (isMountedRef.current) setLoading(false);
    }
  }, [player?.id, player?.auth_id]);

  useEffect(() => {
    isMountedRef.current = true;
    fetchFeed();

    // ⚡ Realtime Supabase Channel for 0ms Live Updates (Chat-grade live sync)
    const channel = supabase
      .channel('activity-feed-live-sync')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'media_posts' }, () => {
        fetchFeed();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'community_posts' }, () => {
        fetchFeed();
      })
      .subscribe();

    return () => {
      isMountedRef.current = false;
      supabase.removeChannel(channel);
    };
  }, [fetchFeed]);

  // Combine player's actual blocked list with locally blocked during this session
  const blockedUsers = [...(player?.blocked_users || []), ...localBlocked];
  const unfollowedUsers = [...localUnfollowed];

  // Filter out activities from blocked users, unfollowed users, and dismissed items
  const safeActivities = clearedAll ? [] : feedItems.filter(post => {
    const uid = post.user_id || post.author_id;
    const authorName = post._feedItem?.user;
    return !blockedUsers.includes(uid) && 
           !blockedUsers.includes(authorName) &&
           !unfollowedUsers.includes(uid) &&
           !localCleared.includes(post.id || post._feedItem?.id);
  });

  const displayActivities = maxItems ? safeActivities.slice(0, maxItems) : safeActivities;

  const handleClearAll = () => {
    setClearedAll(true);
    toast.success("All updates cleared from your view.");
  };

  useEffect(() => {
    const handleEvent = () => handleClearAll();
    window.addEventListener('clearActivityFeed', handleEvent);
    return () => window.removeEventListener('clearActivityFeed', handleEvent);
  }, []);

  const handleClearItem = (e, id) => {
    e.stopPropagation();
    setLocalCleared(prev => [...prev, id]);
  };

  const handleBlock = async (e, targetUserId, targetUserName) => {
    e.stopPropagation();
    if (window.confirm(`Are you sure you want to block ${targetUserName} and hide their updates?`)) {
      if (player?.id && targetUserId) {
        const currentList = player.blocked_users || [];
        await User.update(player.id, { blocked_users: [...currentList, targetUserId] });
        if (player) player.blocked_users = [...currentList, targetUserId];
      }
      setLocalBlocked(prev => [...prev, targetUserId, targetUserName]);
      toast.success(`${targetUserName} blocked. Their updates are hidden.`);
    }
  };

  const handleUnfollow = async (e, targetUserId, targetUserName) => {
    e.stopPropagation();
    if (window.confirm(`Are you sure you want to unfollow ${targetUserName}?`)) {
      if (player?.id && targetUserId) {
        try {
          await supabase
            .from('followers')
            .delete()
            .match({ follower_id: player.id, following_id: targetUserId });
        } catch(err) {
          console.error(err);
        }

        const currentFriends = player.friends || [];
        const currentFollowing = player.following || [];
        const newFriends = currentFriends.filter(id => id !== targetUserId);
        const newFollowing = currentFollowing.filter(id => id !== targetUserId);
        
        await User.update(player.id, { friends: newFriends, following: newFollowing });
        if (player) {
          player.friends = newFriends;
          player.following = newFollowing;
        }
      }
      setLocalUnfollowed(prev => [...prev, targetUserId]);
      toast.success(`You unfollowed ${targetUserName}.`);
    }
  };

  const handleFeedItemClick = (e, post) => {
    e.stopPropagation();
    const raw = post._feedItem?.rawPost || post;
    const postId = raw?.id || raw?.post_id;
    if (!postId) {
      toast.error("Could not find post ID");
      return;
    }

    if (post._feedItem?.type === 'reel' || post._feedItem?.type === 'media') {
      window.location.href = createPageUrl("MediaFeed") + `?postId=${postId}`;
    } else if (post._feedItem?.type === 'community') {
      window.location.href = createPageUrl("Community") + `?postId=${postId}`;
    }
  };

  // Only show skeletons on genuine cold first load (never on cache hit or re-render)
  if (loading) {
    return (
      <div className={`w-full ${className || 'mt-4 mb-6'} flex flex-col`}>
        {!hideHeader && (
          <div className="flex justify-between items-center px-1 sm:px-2 pt-2 pb-3 border-b border-white/10">
            <div className="h-4 w-32 rounded-md bh-shimmer"></div>
            <div className="h-3 w-16 rounded-md bh-shimmer"></div>
          </div>
        )}
        <div className="flex flex-col">
          {[1, 2, 3].map((_, index) => (
            <div 
              key={index}
              className="py-3.5 sm:py-4 px-1 sm:px-2 flex items-center justify-between gap-4 border-b border-white/[0.06]"
            >
              <div className="flex items-center gap-4 flex-1">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bh-shimmer shrink-0"></div>
                <div className="flex flex-col gap-2 w-full">
                  <div className="h-3 sm:h-4 w-3/4 rounded-md bh-shimmer"></div>
                  <div className="h-2.5 sm:h-3 w-1/2 rounded-md bh-shimmer"></div>
                </div>
              </div>
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bh-shimmer shrink-0"></div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (displayActivities.length === 0) {
    return (
      <div className={`w-full ${className || 'mt-4 mb-6'} flex flex-col`}>
        {!hideHeader && (
          <div className="flex justify-between items-center px-1 sm:px-2 pt-2 pb-3 border-b border-white/10 mb-4">
            <h3 className="font-bold text-white text-[13px] sm:text-sm uppercase tracking-widest">Following Updates</h3>
          </div>
        )}
        <div className="flex flex-col items-center justify-center py-8 text-center bg-zinc-950/40 rounded-2xl border border-white/5 my-2">
          <p className="text-zinc-500 text-xs sm:text-sm">No new updates right now.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`w-full ${className || 'mt-4 mb-8'} flex flex-col`}>
      {/* Header */}
      {!hideHeader && (
        <div className="flex justify-between items-center px-1 sm:px-2 pt-2 pb-3 border-b border-white/10">
          <h3 className="font-bold text-white text-[13px] sm:text-sm uppercase tracking-widest">Following Updates</h3>
          {safeActivities.length > 0 && (
            <button 
              type="button"
              onClick={handleClearAll}
              className="text-zinc-400 hover:text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer active:scale-95"
            >
              Clear All
            </button>
          )}
        </div>
      )}

      {/* Feed Container */}
      <div className="flex flex-col">
        {displayActivities.map((post) => {
          const activity = post._feedItem;
          if (!activity) return null;
          const uid = post.user_id || post.author_id;

          return (
            <div 
              key={activity.id}
              onClick={(e) => handleFeedItemClick(e, post)}
              className="py-3.5 sm:py-4 px-1 sm:px-2 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors cursor-pointer border-b border-white/[0.06]"
            >
              {/* Left side: Avatar and Text */}
              <div className="flex items-center gap-4 flex-1 min-w-0">
                <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden shrink-0 bg-zinc-800 flex items-center justify-center ${activity.avatarStyle}`}>
                  <img 
                    src={activity.avatar} 
                    alt="avatar" 
                    className={activity.avatar.includes('flaticon.com') ? "w-6 h-6 sm:w-8 sm:h-8 object-contain drop-shadow-md" : "w-full h-full object-cover"}
                  />
                </div>
                
                <div className="flex flex-col flex-1 min-w-0">
                  <p className="text-[13px] sm:text-[15px] text-zinc-300 leading-tight truncate">
                    <span className="font-bold text-white mr-1">{activity.user}</span> 
                    {activity.action}
                  </p>
                  {activity.type === 'reel' || activity.type === 'community' ? (
                    <p className="text-[12px] sm:text-[13px] text-[#F35F03] font-medium mt-1 truncate">
                      {activity.context}
                    </p>
                  ) : (
                    <p className="text-[12px] sm:text-[13px] text-zinc-400 mt-1 truncate">
                      {activity.context}
                    </p>
                  )}
                  <p className="text-[10px] sm:text-[11px] text-zinc-500 font-medium mt-1">
                    {activity.time}
                  </p>
                </div>
              </div>

              {/* Right side: Thumbnail and Action */}
              <div className="flex items-center gap-3">
                {activity.thumbnail && (
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-zinc-900 flex items-center justify-center relative">
                    <img 
                      src={activity.thumbnail} 
                      alt="" 
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = 'https://images.unsplash.com/photo-1614027164847-1b28cfe1df60?q=80&w=300&auto=format&fit=crop';
                      }}
                      className="w-full h-full object-cover hover:scale-110 transition-transform duration-300"
                    />
                    {activity.type === 'reel' && (
                      <div className="absolute inset-0 bg-black/35 flex items-center justify-center pointer-events-none">
                        <Play className="w-4 h-4 text-white fill-white/80" />
                      </div>
                    )}
                  </div>
                )}

                <div onClick={e => e.stopPropagation()}>
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <button 
                        type="button" 
                        aria-label="More options"
                        className="p-2 bg-transparent text-zinc-500 hover:text-white hover:bg-white/[0.08] rounded-full transition-all outline-none cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="bg-[#121216] border-white/10 text-white min-w-[150px] p-2 space-y-1 z-[1000]">
                      <DropdownMenuItem 
                        className="text-zinc-300 focus:bg-white/[0.08] focus:text-white cursor-pointer py-2.5 rounded-lg"
                        onClick={(e) => handleClearItem(e, post.id || activity.id)}
                      >
                        <X className="w-4 h-4 mr-2 opacity-50" />
                        Clear Update
                      </DropdownMenuItem>
                      <DropdownMenuItem 
                        className="text-gray-300 focus:bg-gray-900 focus:text-white cursor-pointer py-2.5 rounded-lg"
                        onClick={(e) => handleUnfollow(e, uid, activity.user)}
                      >
                        <UserMinus className="w-4 h-4 mr-2" />
                        Unfollow
                      </DropdownMenuItem>
                      <DropdownMenuItem 
                        className="text-orange-400 focus:bg-orange-500/10 focus:text-orange-400 cursor-pointer py-2.5 rounded-lg"
                        onClick={(e) => handleBlock(e, uid, activity.user)}
                      >
                        <Ban className="w-4 h-4 mr-2" />
                        Block User
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
