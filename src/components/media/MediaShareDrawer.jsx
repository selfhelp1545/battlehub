import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { X, Send, CheckCircle2, Share2, Link as LinkIcon, Loader2 } from "lucide-react";
import { Friendship, User, GroupChatMessage } from "@/api/entities";
import { doc, setDoc, increment, collection, query, where, getDocs } from '@/lib/supabaseAdapter';
import { db } from '@/lib/supabaseAdapter';
import { Button } from "@/components/ui/button";
import { useRegisterBackHandler } from "@/lib/backNavigation";
import { nativeShare, nativeCopy } from "@/lib/nativeBridge";
import { toast } from "sonner";

let cachedFriends = null;
let cachedGroups = null;
let lastCacheTime = 0;
let _sharePrefetchPromise = null;
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

export async function prefetchShareTargets(user) {
  if (!user?.id) return { friends: [], groups: [] };
  if (cachedFriends && cachedGroups && (Date.now() - lastCacheTime < CACHE_DURATION)) {
    return { friends: cachedFriends, groups: cachedGroups };
  }
  if (_sharePrefetchPromise) return _sharePrefetchPromise;

  _sharePrefetchPromise = (async () => {
    try {
      const [sent, received, docs] = await Promise.all([
        Friendship.filter({ user_id: user.id }),
        Friendship.filter({ friend_id: user.id }),
        getDocs(query(collection(db, "user_groups"), where("members", "array-contains", user.id)))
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

      const convos = await Promise.all(
        uniqueConvos.map(async (otherId) => await User.get(otherId).catch(() => null))
      );

      const gList = docs.docs.map(d => ({ id: d.id, ...d.data() }));
      const allowedGroups = gList.filter(g => {
        if (g.settings_send_messages === 'admins') {
          return g.admins && g.admins.includes(user.id);
        }
        return true;
      });

      cachedFriends = convos.filter(Boolean);
      cachedGroups = allowedGroups;
      lastCacheTime = Date.now();
      return { friends: cachedFriends, groups: cachedGroups };
    } catch (e) {
      console.error("Failed to load friends and groups", e);
      return { friends: cachedFriends || [], groups: cachedGroups || [] };
    } finally {
      _sharePrefetchPromise = null;
    }
  })();

  return _sharePrefetchPromise;
}

export default function MediaShareDrawer({
  post,
  user,
  onClose,
  shareUrl,
  shareTitle,
  shareText,
  shareTypeLabel,
}) {
  const hasWarmCache = Boolean(cachedFriends && cachedGroups && (Date.now() - lastCacheTime < CACHE_DURATION));
  const [friends, setFriends] = useState(hasWarmCache ? cachedFriends : []);
  const [userGroups, setUserGroups] = useState(hasWarmCache ? cachedGroups : []);
  const [loading, setLoading] = useState(!hasWarmCache && Boolean(user));
  const [sentList, setSentList] = useState(new Set());
  const [sendingTo, setSendingTo] = useState(null);

  useRegisterBackHandler(true, onClose);

  // Fallback copy link if URL is not defined
  const postUrl =
    shareUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/MediaFeed?postId=${post.id}` : '');

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const loadFriendsAndGroups = async () => {
      if (cachedFriends && cachedGroups && (Date.now() - lastCacheTime < CACHE_DURATION)) {
        setFriends(cachedFriends);
        setUserGroups(cachedGroups);
        setLoading(false);
        return;
      }

      setLoading(true);
      const { friends: fList, groups: gList } = await prefetchShareTargets(user);
      if (!cancelled) {
        setFriends(fList);
        setUserGroups(gList);
        setLoading(false);
      }
    };

    loadFriendsAndGroups();
    return () => { cancelled = true; };
  }, [user]);

  const handleSend = async (targetId, isGroup = false) => {
    if (!user) return;
    // Optimistic instant Sent indicator for zero-lag tap feedback
    setSentList(prev => {
      const next = new Set(prev);
      next.add(targetId);
      return next;
    });
    setSendingTo(null);

    try {
      const mediaType = shareTypeLabel || (post.type === 'video' ? 'video' : (post.type === 'reel' ? 'reel' : 'post'));
      const filteredMessage = `Check out this ${mediaType}! ${postUrl}`;
      const groupId = isGroup ? targetId : `direct_${[user.id, targetId].sort().join('_')}`;

      // Create message in GroupChatMessage (which is what SharedChatInterface uses)
      const msgPromise = GroupChatMessage.create({
        user_id: user.id,
        username: user.full_name || user.ign || 'User',
        user_ign: user.ign || user.full_name || 'User',
        avatar_url: user.avatar_url || '',
        sender_email: user.email || '',
        sender_role: user.role || 'user',
        message: filteredMessage,
        message_type: 'text',
        reply_to_id: null,
        reply_to_text: null,
        reply_to_user: null,
        reply_to_type: 'text',
        is_deleted: false,
        is_pinned: false,
        is_read: false,
        reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
        created_at: new Date().toISOString(),
        group_id: groupId
      });

      if (!isGroup) {
        const chatRef = doc(db, "direct_chats", groupId);
        await Promise.all([
          msgPromise,
          setDoc(chatRef, {
            participants: [user.id, targetId],
            [`unread_count_${targetId}`]: increment(1),
            last_message: shareTypeLabel ? `Shared a ${shareTypeLabel}` : 'Sent a reel',
            last_message_timestamp: new Date().toISOString(),
            last_sender_name: user.ign || user.full_name || 'User'
          }, { merge: true })
        ]);
      } else {
        await msgPromise;
      }
    } catch (err) {
      setSentList(prev => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
      toast.error("Failed to send");
      console.error("Failed to send message", err);
    }
  };

  const handleSystemShare = async () => {
    const title = shareTitle || post.title || 'Check out this Reel!';
    const text = shareText || post.description || 'Awesome video on BATTLEHUB';

    if (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) {
      const ok = await nativeShare({ title, text, url: postUrl });
      if (ok) return;
    } else if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title,
          text,
          url: postUrl,
        });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }

    handleCopyLink();
  };

  const handleCopyLink = () => {
    const ok = nativeCopy(postUrl);
    if (ok) {
      toast.success('Link copied to clipboard!');
    } else {
      toast.error("Couldn't copy link");
    }
  };

  return typeof document !== 'undefined' ? createPortal(
    <div className="fixed inset-0 z-[1050] flex flex-col pointer-events-auto" onClick={(e) => e.stopPropagation()}>
      <div 
        className="absolute inset-0 bg-black/70 backdrop-blur-sm transition-opacity touch-none" 
        onClick={(e) => { e.stopPropagation(); onClose(); }}
      />
      <div className="absolute bottom-0 left-0 right-0 h-[65dvh] bg-zinc-950 rounded-t-[2rem] flex flex-col animate-in slide-in-from-bottom-full duration-300 shadow-[0_-10px_50px_rgba(0,0,0,0.85)] border-t border-white/10 overflow-hidden pb-safe">
        
        {/* Header */}
        <div className="flex flex-col items-center pt-4 pb-3 border-b border-white/[0.08] bg-zinc-950/90 backdrop-blur-md touch-none">
          <div className="w-12 h-1.5 bg-zinc-700 rounded-full mb-4" />
          <div className="w-full px-5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Share2 className="w-5 h-5 text-[#F35F03]" />
              <h3 className="text-lg font-bold text-white">Send to</h3>
            </div>
            <Button type="button" aria-label="Close share" variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); onClose(); }} className="rounded-full text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800">
              <X className="w-5 h-5" />
            </Button>
          </div>
        </div>

        {/* Friends List */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-2 no-scrollbar">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-orange-600" />
            </div>
          ) : !user ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-400">
              <p>Login to send to friends</p>
            </div>
          ) : friends.length === 0 && userGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-400">
              <p>No friends or groups found to share with</p>
            </div>
          ) : (
            <div className="flex flex-col gap-6 py-4">
              
              {friends.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 px-2">Friends</h4>
                  <div className="grid grid-cols-4 gap-y-4 gap-x-2">
                    {friends.map(friend => {
                      const isSent = sentList.has(friend.id);
                      const isSending = sendingTo === friend.id;
                      
                      return (
                        <div key={friend.id} className="flex flex-col items-center justify-start gap-2">
                          <button 
                            disabled={isSent || isSending}
                            onClick={() => handleSend(friend.id, false)}
                            className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-transparent hover:border-orange-600 transition-colors bg-gray-800 group"
                          >
                            <img 
                              src={friend.avatar_url || `https://api.dicebear.com/6.x/bottts/svg?seed=${friend.email}`}
                              alt={friend.ign || friend.full_name || 'Friend'}
                              className={`w-full h-full object-cover transition-opacity ${isSent ? 'opacity-50' : ''}`}
                            />
                            {!isSent && !isSending && (
                              <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <Send className="w-5 h-5 text-white" />
                              </div>
                            )}
                            {isSending && (
                              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                <Loader2 className="w-5 h-5 text-orange-600 animate-spin" />
                              </div>
                            )}
                            {isSent && (
                              <div className="absolute inset-0 bg-orange-600/80 flex items-center justify-center">
                                <CheckCircle2 className="w-6 h-6 text-white" />
                              </div>
                            )}
                          </button>
                          <span className="text-white text-[10px] font-medium text-center line-clamp-1 w-full px-1">
                            {friend.ign || friend.full_name?.split(' ')[0] || "User"}
                          </span>
                          {isSent && <span className="text-[9px] text-orange-500 font-bold">Sent</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              
              {userGroups.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 px-2">Groups</h4>
                  <div className="grid grid-cols-4 gap-y-4 gap-x-2">
                    {userGroups.map(group => {
                      const isSent = sentList.has(group.id);
                      const isSending = sendingTo === group.id;
                      
                      return (
                        <div key={group.id} className="flex flex-col items-center justify-start gap-2">
                          <button 
                            disabled={isSent || isSending}
                            onClick={() => handleSend(group.id, true)}
                            className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-transparent hover:border-orange-600 transition-colors bg-gray-800 group"
                          >
                            <img 
                              src={group.dp || `https://api.dicebear.com/7.x/shapes/svg?seed=${group.name}`}
                              alt={group.name}
                              className={`w-full h-full object-cover transition-opacity ${isSent ? 'opacity-50' : ''}`}
                            />
                            {!isSent && !isSending && (
                              <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <Send className="w-5 h-5 text-white" />
                              </div>
                            )}
                            {isSending && (
                              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                <Loader2 className="w-5 h-5 text-orange-600 animate-spin" />
                              </div>
                            )}
                            {isSent && (
                              <div className="absolute inset-0 bg-orange-600/80 flex items-center justify-center">
                                <CheckCircle2 className="w-6 h-6 text-white" />
                              </div>
                            )}
                          </button>
                          <span className="text-white text-[10px] font-medium text-center line-clamp-1 w-full px-1">
                            {group.name}
                          </span>
                          {isSent && <span className="text-[9px] text-orange-500 font-bold">Sent</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              
            </div>
          )}
        </div>

        {/* Fallback Actions at Bottom */}
        <div className="border-t border-white/[0.08] bg-black p-4 pb-6 flex items-center justify-center gap-6 shadow-[0_-10px_20px_rgba(0,0,0,0.4)] relative z-10 touch-none">
          <button 
            onClick={handleCopyLink}
            className="flex flex-col items-center gap-1.5 group"
          >
            <div className="w-12 h-12 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center group-hover:bg-zinc-800 transition-colors">
              <LinkIcon className="w-5 h-5 text-zinc-400 group-hover:text-white" />
            </div>
            <span className="text-[10px] text-zinc-400 group-hover:text-white font-medium">Copy Link</span>
          </button>
          
          <button 
            onClick={handleSystemShare}
            className="flex flex-col items-center gap-1.5 group"
          >
            <div className="w-12 h-12 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center group-hover:bg-zinc-800 transition-colors">
              <Share2 className="w-5 h-5 text-zinc-400 group-hover:text-white" />
            </div>
            <span className="text-[10px] text-zinc-400 group-hover:text-white font-medium">More Options</span>
          </button>
        </div>

      </div>
    </div>,
    document.body
  ) : null;
}
