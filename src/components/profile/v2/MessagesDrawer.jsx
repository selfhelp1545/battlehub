import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetClose, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { User, Friendship, DirectMessage, UserGroup, Notification } from '@/api/entities';
import { Flashlight, FlashlightOff, RefreshCw, MessageSquare, ChevronLeft, Search, Send, X, Phone, Video, MoreVertical, Globe, Users, Plus, ArrowRight, Hash, Camera as CameraIcon, QrCode, Loader2, Image as ImageIcon, Upload, Shield, Settings, SlidersHorizontal, Info, VolumeX, Volume2, BellOff, Trash2, Eraser, Ban } from 'lucide-react';
import ChatsIcon from '@/components/ui/ChatsIcon';
import { motion, AnimatePresence } from 'framer-motion';
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { format } from 'date-fns';
import { toast } from 'sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { collection, query, where, getDocs, getDoc, onSnapshot, doc, updateDoc, arrayUnion, arrayRemove } from '@/lib/supabaseAdapter';
import { db } from '@/lib/supabaseAdapter';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { useCall } from '@/lib/CallContext';
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import CustomScanner from "@/components/CustomScanner";
import { Camera } from '@capacitor/camera';
import { UploadFile } from "@/integrations/Core";
import GroupSettingsDrawer from "@/components/profile/GroupSettingsDrawer";

import SharedChatInterface from "@/components/chat/SharedChatInterface";
import ChatSkeletonLoader from "@/components/chat/ChatSkeletonLoader";
import { prefetchChatMessages } from "@/lib/prefetchEngine";
import { GroupChatMessage } from "@/api/entities";
import { useHideBottomNav } from "@/utils/bottomNavManager";
import { isUserOnline, getUserAvatarUrl, getCanonicalUserId, getCanonicalDirectChatKey } from "@/lib/utils";
import { usePresence } from "@/lib/PresenceContext";
import { Check, CheckCheck, RotateCw, PhoneOff, MessageSquarePlus } from 'lucide-react';
import { localChatDB } from '@/lib/localChatDB';

const AnimatedScanIcon = ({ className }) => (
  <svg 
    xmlns="http://www.w3.org/2000/svg" 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="currentColor" 
    strokeWidth="2" 
    strokeLinecap="round" 
    strokeLinejoin="round" 
    className={className}
  >
    <path d="M3 7V5a2 2 0 0 1 2-2h2" />
    <path d="M17 3h2a2 2 0 0 1 2 2v2" />
    <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
    <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
    <line x1="7" x2="17" y1="12" y2="12">
      <animate attributeName="y1" values="7;17;7" dur="2s" repeatCount="indefinite" />
      <animate attributeName="y2" values="7;17;7" dur="2s" repeatCount="indefinite" />
    </line>
  </svg>
);

// Premium flat palette inspired by Telegram & standard dark chat UIs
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

export function DirectChatWrapper({ user: propUser, recipient, onClose, friendsList = [], friends: propFriends = [], groups = [], mutedChatsMap, onOpenMute, onUnmute, onDeleteChat }) {
  const friends = (friendsList && friendsList.length > 0) ? friendsList : (propFriends || []);
  const { user: authUser } = useAuth();
  const user = propUser?.id ? propUser : authUser;
  const { initiateCall } = useCall() || {};
  const { isOnline: isPresenceOnline, getLastSeen: getPresenceLastSeen } = usePresence();

  const [blockedUsers, setBlockedUsers] = useState(user?.blocked_users || []);
  const [realtimeRecipient, setRealtimeRecipient] = useState(recipient);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [isChatSearchOpen, setIsChatSearchOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);

  const chatSearchInputRef = useRef(null);
  const chatFocusTimeoutRef = useRef(null);
  const swipeStartRef = useRef({ x: 0, y: 0 });
  const typingTimerRef = useRef(null);

  const handleCloseChatSearch = () => {
    if (chatFocusTimeoutRef.current) clearTimeout(chatFocusTimeoutRef.current);
    chatSearchInputRef.current?.blur();
    setIsChatSearchOpen(false);
    setTimeout(() => {
      setChatSearchQuery('');
    }, 280);
  };

  const handleOpenChatSearch = () => {
    if (chatFocusTimeoutRef.current) clearTimeout(chatFocusTimeoutRef.current);
    setIsChatSearchOpen(true);
    chatFocusTimeoutRef.current = setTimeout(() => {
      chatSearchInputRef.current?.focus({ preventScroll: true });
    }, 285);
  };

  const toggleChatSearch = () => {
    if (isChatSearchOpen) handleCloseChatSearch();
    else handleOpenChatSearch();
  };

  // Sync recipient in realtime for online status, avatar, and IGN
  useEffect(() => {
    if (!recipient?.id) return;
    setRealtimeRecipient(recipient);
    let isMounted = true;

    // Check Supabase for latest user profile data
    const fetchLatestSupabase = async () => {
      try {
        const { data } = await supabase
          .from('users')
          .select('id, auth_id, ign, full_name, avatar_url, activity_status, last_active')
          .or(`id.eq.${recipient.id},auth_id.eq.${recipient.id}`)
          .maybeSingle();
        if (isMounted && data) {
          setRealtimeRecipient(prev => ({
            ...(prev || {}),
            ...Object.fromEntries(Object.entries(data).filter(([_, v]) => v != null && v !== ''))
          }));
        }
      } catch (err) {
        // silent fail
      }
    };
    fetchLatestSupabase();

    // Also listen to Firestore user doc if present, but safely merge non-null fields
    const unsub = onSnapshot(doc(db, 'users', recipient.id), (snap) => {
      if (snap.exists() && isMounted) {
        const data = snap.data();
        setRealtimeRecipient(prev => ({
          ...(prev || {}),
          ...Object.fromEntries(Object.entries(data).filter(([_, v]) => v != null && v !== ''))
        }));
      }
    });
    return () => {
      isMounted = false;
      unsub();
    };
  }, [recipient?.id]);

  useEffect(() => {
    if (!user?.id) return;
    const unsub = onSnapshot(doc(db, 'users', user.id), (snap) => {
      if (snap.exists()) {
        setBlockedUsers(snap.data()?.blocked_users || []);
      }
    });
    return () => unsub();
  }, [user?.id]);

  const activeRecipient = { ...(recipient || {}), ...(realtimeRecipient || {}) };

  useEffect(() => {
    const handleTypingEvent = (e) => {
      const { userId, isTyping: typingState } = e.detail || {};
      if (!userId || !activeRecipient) return;
      const targetIds = [activeRecipient.id, activeRecipient.auth_id, activeRecipient.unique_id, activeRecipient.user_id].filter(Boolean).map(String);
      if (targetIds.includes(String(userId))) {
        if (typingState) {
          setIsTyping(true);
          if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
          typingTimerRef.current = setTimeout(() => setIsTyping(false), 3500);
        } else {
          setIsTyping(false);
          if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        }
      }
    };

    window.addEventListener('bh_user_typing', handleTypingEvent);
    return () => {
      window.removeEventListener('bh_user_typing', handleTypingEvent);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, [activeRecipient?.id, activeRecipient?.auth_id, activeRecipient?.user_id]);

  const formatLastSeen = (lastActive) => {
    if (!lastActive) return 'offline';
    try {
      const date = new Date(lastActive);
      if (isNaN(date.getTime())) return 'offline';
      const diffMs = Date.now() - date.getTime();
      if (diffMs < 60 * 1000) return 'last seen just now';

      const hours = date.getHours();
      const minutes = date.getMinutes();
      const ampm = hours >= 12 ? 'pm' : 'am';
      const formattedHours = hours % 12 || 12;
      const formattedMinutes = minutes < 10 ? `0${minutes}` : minutes;
      const timeStr = `${formattedHours}:${formattedMinutes} ${ampm}`;

      const now = new Date();
      const isToday = date.toDateString() === now.toDateString();
      if (isToday) return `last seen today at ${timeStr}`;

      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const isYesterday = date.toDateString() === yesterday.toDateString();
      if (isYesterday) return `last seen yesterday at ${timeStr}`;

      const day = date.getDate();
      const month = date.toLocaleString('en-US', { month: 'short' });
      return `last seen ${day} ${month} at ${timeStr}`;
    } catch (_) {
      return 'offline';
    }
  };
  const myIds = [user?.id, user?.auth_id, authUser?.id, authUser?.auth_id].filter(Boolean);
  const isSelf = Boolean(recipient?.isSelf || (recipient?.id && myIds.includes(recipient.id)));
  const isOnline = isPresenceOnline(activeRecipient) || isUserOnline(activeRecipient);
  const displayName = isSelf ? 'You' : (activeRecipient?.ign || activeRecipient?.full_name || 'Player');
  const chatId = recipient?.chatId || recipient?.roomId || (user?.id && recipient?.id ? `direct_${[user.id, recipient.id].sort().join('_')}` : '');

  const handleClearChat = async () => {
    if (!window.confirm("Are you sure you want to clear this chat? This will only clear it for you.")) return;
    try {
      const q = query(collection(db, 'group_chat_messages'), where("group_id", "==", chatId));
      const snap = await getDocs(q);
      const msgs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      await Promise.all(msgs.map(msg => {
        const clearedBy = msg.cleared_by || [];
        if (!clearedBy.includes(user.id)) {
          const newClearedBy = [...clearedBy, user.id];
          if (newClearedBy.length >= 2) {
            return GroupChatMessage.delete(msg.id);
          }
          return GroupChatMessage.update(msg.id, { cleared_by: newClearedBy });
        }
        return Promise.resolve();
      }));
      toast.success("Chat cleared successfully!");
    } catch(e) {
      console.error(e);
      toast.error("Failed to clear chat");
    }
  };

  const getInitialMute = () => {
    try {
      if (mutedChatsMap?.[chatId] && mutedChatsMap[chatId] > Date.now()) return true;
      if (mutedChatsMap?.[recipient?.id] && mutedChatsMap[recipient.id] > Date.now()) return true;
      if (user?.muted_chats?.[chatId] && user.muted_chats[chatId] > Date.now()) return true;
      if (user?.muted_chats?.[recipient?.id] && user.muted_chats[recipient.id] > Date.now()) return true;
      const local = JSON.parse(localStorage.getItem('bh_muted_chats') || '{}');
      if (local[chatId] && local[chatId] > Date.now()) return true;
      if (local[recipient?.id] && local[recipient.id] > Date.now()) return true;
    } catch(e) {}
    return false;
  };

  const [localMuteState, setLocalMuteState] = useState(getInitialMute);
  const [internalMuteOpen, setInternalMuteOpen] = useState(false);
  const [internalMuteDuration, setInternalMuteDuration] = useState('8h');

  useEffect(() => {
    setLocalMuteState(getInitialMute());
  }, [chatId, recipient?.id, mutedChatsMap, user?.muted_chats]);

  const isChatMuted = localMuteState;
  const isBlocked = Boolean(recipient?.id && blockedUsers.includes(recipient.id));

  const handleInternalMuteConfirm = async (durationId) => {
    let durationMs = 8 * 60 * 60 * 1000;
    if (durationId === '1w') durationMs = 7 * 24 * 60 * 60 * 1000;
    else if (durationId === 'always') durationMs = 100 * 365 * 24 * 60 * 60 * 1000;

    const untilTimestamp = Date.now() + durationMs;
    try {
      const local = JSON.parse(localStorage.getItem('bh_muted_chats') || '{}');
      local[chatId] = untilTimestamp;
      if (recipient?.id) local[recipient.id] = untilTimestamp;
      localStorage.setItem('bh_muted_chats', JSON.stringify(local));
    } catch(e) {}

    setLocalMuteState(true);
    toast.success("Notifications muted");

    if (user?.id) {
      try {
        const userRef = doc(db, 'users', user.id);
        const updatePayload = { [`muted_chats.${chatId}`]: untilTimestamp };
        if (recipient?.id) updatePayload[`muted_chats.${recipient.id}`] = untilTimestamp;
        await updateDoc(userRef, updatePayload);
      } catch(e) {}
    }
  };

  const handleInternalUnmute = async () => {
    try {
      const local = JSON.parse(localStorage.getItem('bh_muted_chats') || '{}');
      local[chatId] = 0;
      if (recipient?.id) local[recipient.id] = 0;
      localStorage.setItem('bh_muted_chats', JSON.stringify(local));
    } catch(e) {}

    setLocalMuteState(false);
    toast.success("Notifications unmuted");

    if (user?.id) {
      try {
        const userRef = doc(db, 'users', user.id);
        const updatePayload = { [`muted_chats.${chatId}`]: 0 };
        if (recipient?.id) updatePayload[`muted_chats.${recipient.id}`] = 0;
        await updateDoc(userRef, updatePayload);
      } catch(e) {}
    }
  };

  const handleInternalDeleteChat = async () => {
    if (!window.confirm(`Delete chat with "${displayName}"? All messages will be cleared and this chat will be removed.`)) {
      return;
    }
    const currentUserId = user?.id || propUser?.id;
    if (onDeleteChat) {
      onDeleteChat({ chatId, friendId: recipient.id, otherUser: recipient });
      onClose?.();
      return;
    }
    try {
      const q = query(collection(db, 'group_chat_messages'), where("group_id", "==", chatId));
      const snap = await getDocs(q);
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

      await Promise.all(msgs.map(msg => {
        const clearedBy = Array.isArray(msg.cleared_by) ? msg.cleared_by : [];
        if (!clearedBy.includes(currentUserId)) {
          const newCleared = [...clearedBy, currentUserId];
          if (newCleared.length >= 2) {
            return supabase.from('group_chat_messages').delete().eq('id', msg.id);
          }
          return supabase.from('group_chat_messages').update({ cleared_by: newCleared }).eq('id', msg.id);
        }
        return Promise.resolve();
      }));

      const stored = JSON.parse(localStorage.getItem(`bh_deleted_chats_${currentUserId}`) || '[]');
      const toAdd = [chatId, recipient.id].filter(Boolean);
      const updatedDeleted = Array.from(new Set([...stored, ...toAdd]));
      localStorage.setItem(`bh_deleted_chats_${currentUserId}`, JSON.stringify(updatedDeleted));

      if (user?.id) {
        const userRef = doc(db, 'users', user.id);
        await updateDoc(userRef, {
          deleted_direct_chats: arrayUnion(...toAdd)
        }).catch(() => {});
      }
      toast.success("Chat deleted");
      onClose?.();
    } catch(err) {
      console.error(err);
      toast.error("Failed to delete chat");
    }
  };

  const handleBlockUser = async () => {
    try {
      const userRef = doc(db, 'users', user.id);
      await updateDoc(userRef, {
        blocked_users: arrayUnion(recipient.id)
      });
      setBlockedUsers(prev => [...prev, recipient.id]);
      toast.success(`You have blocked ${displayName}`);
    } catch(e) {
      toast.error("Failed to block user");
    }
  };

  const handleUnblockUser = async () => {
    try {
      const userRef = doc(db, 'users', user.id);
      await updateDoc(userRef, {
        blocked_users: arrayRemove(recipient.id)
      });
      setBlockedUsers(prev => prev.filter(id => id !== recipient.id));
      toast.success(`You have unblocked ${displayName}`);
    } catch(e) {
      toast.error("Failed to unblock user");
    }
  };

  if (!user?.id || !recipient?.id) {
    return (
      <div 
        className="flex flex-col h-full bg-black"
        onTouchStart={(e) => {
          const t = e.touches ? e.touches[0] : null;
          if (t) swipeStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const t = e.changedTouches ? e.changedTouches[0] : null;
          if (!t || !swipeStartRef.current) return;
          const dx = t.clientX - swipeStartRef.current.x;
          const dy = Math.abs(t.clientY - swipeStartRef.current.y);
          if (swipeStartRef.current.x < 45 && dx > 70 && dy < 60) {
            onClose();
          }
        }}
      >
        <ChatSkeletonLoader recipient={recipient} onClose={onClose} />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-black">
      {/* 1. Header Bar: Identical ultra-clean modern header matching Community Group Chat */}
      <div className="h-14 px-4 bg-black border-b border-white/10 flex items-center justify-between shrink-0 relative overflow-hidden">
        {/* Left: Back Button */}
        <div className="flex items-center shrink-0 z-10">
          <button 
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
            title="Back to chats"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        </div>

        {/* Middle: Profile Info OR Sliding Search Bar */}
        <div className="flex-1 relative flex items-center h-full mx-2.5 overflow-hidden min-w-0">
          {/* Base Profile info: Avatar + Name + Status */}
          <div 
            className="flex items-center gap-3 min-w-0"
            style={{
              opacity: isChatSearchOpen ? 0 : 1,
              transform: isChatSearchOpen ? 'translateX(-12px)' : 'translateX(0px)',
              transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
              pointerEvents: isChatSearchOpen ? 'none' : 'auto'
            }}
          >
            <div className="relative shrink-0">
              <Avatar className="w-9 h-9 rounded-full border-0 ring-0 shadow-none overflow-hidden shrink-0">
                <AvatarImage src={activeRecipient?.avatar_url} className="object-cover w-full h-full" />
                <AvatarFallback className={`${isSelf ? 'bg-[#e65100]' : getAvatarBg(displayName)} text-white font-bold ${isSelf ? 'text-xs font-black' : 'text-xs'} border-0 select-none`}>
                  {isSelf ? 'BH' : (displayName?.[0]?.toUpperCase() || 'U')}
                </AvatarFallback>
              </Avatar>
              {isOnline && !isSelf && (
                <div className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-black bg-[#00e676]" />
              )}
            </div>

            <div className="min-w-0">
              {isSelf ? (
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <h3 className="font-bold text-white text-sm leading-tight truncate">You</h3>
                  <span className="text-[11px] text-zinc-400 font-normal shrink-0">(Message yourself)</span>
                </div>
              ) : (
                <>
                  <h3 className="font-bold text-white text-sm leading-tight truncate max-w-[140px] sm:max-w-xs">
                    {displayName}
                  </h3>
                  <p className="text-[11px] leading-tight">
                    {isTyping ? (
                      <span className="text-[#25d366] font-medium flex items-center gap-1">
                        typing
                        <span className="inline-flex items-center gap-[2.5px] ml-0.5">
                          <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce [animation-delay:-0.3s]" />
                          <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce [animation-delay:-0.15s]" />
                          <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce" />
                        </span>
                      </span>
                    ) : isOnline ? (
                      <span className="text-[#00a884] font-medium flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#00a884] shrink-0 shadow-[0_0_6px_rgba(0,168,132,0.6)]" />
                        online
                      </span>
                    ) : (
                      <span className="text-zinc-400 truncate">
                        {formatLastSeen(getPresenceLastSeen(activeRecipient) || activeRecipient?.last_active)}
                      </span>
                    )}
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Sliding Search Bar: Expands from Search Button (Right) to the Left, sweeping over and erasing Profile Info */}
          <div 
            className="absolute inset-y-2.5 left-0 right-0 flex items-center bg-[#0e0e11] hover:bg-[#141418] focus-within:bg-[#141418] border border-white/15 focus-within:border-[#F35F03] rounded-full overflow-hidden shadow-lg z-20"
            style={{
              clipPath: isChatSearchOpen ? 'inset(0 0 0 0% round 9999px)' : 'inset(0 0 0 100% round 9999px)',
              opacity: isChatSearchOpen ? 1 : 0,
              pointerEvents: isChatSearchOpen ? 'auto' : 'none',
              transition: 'clip-path 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out',
              willChange: 'clip-path, opacity'
            }}
          >
            <Search className="w-3.5 h-3.5 text-[#F35F03] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
            <input
              ref={chatSearchInputRef}
              type="text"
              value={chatSearchQuery}
              onChange={(e) => setChatSearchQuery(e.target.value)}
              placeholder="Search messages..."
              className="w-full h-full bg-transparent pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 outline-none"
            />
            {chatSearchQuery && (
              <button 
                type="button"
                onClick={() => {
                  setChatSearchQuery('');
                  chatSearchInputRef.current?.focus({ preventScroll: true });
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Clear text"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right Header Actions: Search/Cut Button + (Voice, Video, 3-dots) */}
        <div className="flex items-center gap-1.5 shrink-0 z-10">
          {/* Morphing Search/Cut Button: Stays in place, expands bar from its position to left */}
          <button
            type="button"
            onClick={toggleChatSearch}
            className={`w-8 h-8 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 ${
              isChatSearchOpen
                ? 'text-white border-white/20 bg-zinc-800'
                : 'text-zinc-400 hover:text-white border-white/10 bg-zinc-900/90 hover:bg-zinc-800'
            }`}
            title={isChatSearchOpen ? "Close search (Cut)" : "Search in chat"}
          >
            <Search 
              className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                isChatSearchOpen 
                  ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                  : 'opacity-100 rotate-0 scale-100'
              }`} 
            />
            <X 
              className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                isChatSearchOpen 
                  ? 'opacity-100 rotate-0 scale-100 text-white' 
                  : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
              }`} 
            />
          </button>

          {/* Voice & Video Call + Dropdown (Hidden smoothly when search is open) */}
          <div 
            className="flex items-center gap-1.5 transition-all duration-200 overflow-hidden"
            style={{
              opacity: isChatSearchOpen ? 0 : 1,
              maxWidth: isChatSearchOpen ? 0 : '180px',
              pointerEvents: isChatSearchOpen ? 'none' : 'auto'
            }}
          >
            {initiateCall && !isSelf && (
              <>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      const rawAvatar = (typeof getUserAvatarUrl === 'function' ? (getUserAvatarUrl(activeRecipient) || getUserAvatarUrl(recipient)) : null) || activeRecipient?.avatar_url || recipient?.avatar_url || null;
                      const resolvedAvatar = rawAvatar || null;
                      const targetId = activeRecipient?.id || recipient?.id || recipient?.friendId || recipient?.otherUser?.id;
                      const recipientWithAvatar = {
                        ...activeRecipient,
                        id: targetId,
                        ign: activeRecipient?.ign || recipient?.ign || displayName,
                        full_name: activeRecipient?.full_name || recipient?.full_name || '',
                        avatar_url: resolvedAvatar,
                        recipientAvatar: resolvedAvatar,
                        isGroup: false
                      };
                      console.log('[VoiceCall] Starting voice call to:', recipientWithAvatar);
                      if (initiateCall) {
                        await initiateCall(recipientWithAvatar, 'webrtc', false, { groupId: chatId });
                      } else {
                        console.warn('[VoiceCall] initiateCall function is not available in context');
                      }
                    } catch (err) {
                      console.error('[VoiceCall] Error starting voice call:', err);
                    }
                  }}
                  className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95"
                  title="Voice Call"
                >
                  <Phone className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      const rawAvatar = (typeof getUserAvatarUrl === 'function' ? (getUserAvatarUrl(activeRecipient) || getUserAvatarUrl(recipient)) : null) || activeRecipient?.avatar_url || recipient?.avatar_url || null;
                      const resolvedAvatar = rawAvatar || null;
                      const targetId = activeRecipient?.id || recipient?.id || recipient?.friendId || recipient?.otherUser?.id;
                      const recipientWithAvatar = {
                        ...activeRecipient,
                        id: targetId,
                        ign: activeRecipient?.ign || recipient?.ign || displayName,
                        full_name: activeRecipient?.full_name || recipient?.full_name || '',
                        avatar_url: resolvedAvatar,
                        recipientAvatar: resolvedAvatar,
                        isGroup: false
                      };
                      console.log('[VideoCall] Starting video call to:', recipientWithAvatar);
                      if (initiateCall) {
                        await initiateCall(recipientWithAvatar, 'webrtc', true, { groupId: chatId });
                      } else {
                        console.warn('[VideoCall] initiateCall function is not available in context');
                      }
                    } catch (err) {
                      console.error('[VideoCall] Error starting video call:', err);
                    }
                  }}
                  className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95"
                  title="Video Call"
                >
                  <Video className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all cursor-pointer shrink-0"
                  title="Chat Options"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 bg-zinc-900 border border-zinc-800 text-white shadow-2xl z-[9999]">
                <DropdownMenuItem 
                  onClick={() => {
                    if (isChatMuted) {
                      if (onUnmute) onUnmute(chatId, recipient.id);
                      else handleInternalUnmute();
                    } else {
                      if (onOpenMute) onOpenMute(chatId, displayName, recipient.id);
                      else setInternalMuteOpen(true);
                    }
                  }} 
                  className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium"
                >
                  {isChatMuted ? (
                    <>
                      <Volume2 className="w-4 h-4 text-[#00e676]" />
                      <span>Unmute Notifications</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="w-4 h-4 text-zinc-400" />
                      <span>Mute Notifications</span>
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleClearChat} className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium">
                  <Eraser className="w-4 h-4 text-zinc-400" />
                  <span>Clear Chat</span>
                </DropdownMenuItem>
                <DropdownMenuItem 
                  onClick={handleInternalDeleteChat} 
                  className="flex items-center gap-2.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 cursor-pointer py-2.5 text-xs font-medium"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Chat</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-white/10" />
                {isBlocked ? (
                  <DropdownMenuItem onClick={handleUnblockUser} className="flex items-center gap-2.5 text-[#00e676] hover:text-[#00c853] hover:bg-[#00e676]/10 cursor-pointer py-2.5 text-xs font-medium">
                    <Check className="w-4 h-4" />
                    <span>Unblock User</span>
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={handleBlockUser} className="flex items-center gap-2.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 cursor-pointer py-2.5 text-xs font-medium">
                    <Ban className="w-4 h-4" />
                    <span>Block User</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* 2. Main Chat Area: hideHeader=true ensures clean seamless modern UI matching Group Chat */}
      <div className="flex-1 relative min-h-0 bg-black">
        <SharedChatInterface
          key={chatId}
          roomType="group"
          groupId={chatId}
          roomTitle={displayName}
          roomAvatar={activeRecipient?.avatar_url || recipient?.avatar_url || ""}
          user={user}
          recipient={activeRecipient}
          onShrink={onClose}
          availableChats={friends}
          groups={groups}
          hideHeader={true}
          allowImageUpload={true}
          searchQuery={chatSearchQuery}
        />
      </div>

      {/* Internal Mute Dialog for DirectChatWrapper */}
      <Dialog open={internalMuteOpen} onOpenChange={setInternalMuteOpen}>
        <DialogContent className="bg-zinc-950 border border-white/10 text-white max-w-xs p-5 rounded-2xl shadow-2xl z-[99999]">
          <div className="flex items-center gap-2.5 mb-2">
            <div className="w-8 h-8 rounded-full bg-[#F35F03]/20 flex items-center justify-center text-[#F35F03]">
              <VolumeX className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Mute notifications</h3>
              <p className="text-[11px] text-zinc-400">Other participants won't see that you muted this chat.</p>
            </div>
          </div>
          
          <div className="space-y-1.5 my-4">
            {[
              { id: '8h', label: '8 hours' },
              { id: '1w', label: '1 week' },
              { id: 'always', label: 'Always' }
            ].map(opt => (
              <label 
                key={opt.id} 
                onClick={() => setInternalMuteDuration(opt.id)}
                className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors ${
                  internalMuteDuration === opt.id ? 'bg-[#F35F03]/10 border border-[#F35F03]/30 text-white' : 'hover:bg-white/5 text-zinc-300'
                }`}
              >
                <span className="text-xs font-semibold">{opt.label}</span>
                <input
                  type="radio"
                  name="mute_duration_chats_internal"
                  checked={internalMuteDuration === opt.id}
                  onChange={() => setInternalMuteDuration(opt.id)}
                  className="accent-[#F35F03] w-4 h-4 cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button 
              type="button"
              variant="ghost" 
              size="sm" 
              className="text-zinc-400 hover:text-white text-xs h-8" 
              onClick={() => setInternalMuteOpen(false)}
            >
              Cancel
            </Button>
            <Button 
              type="button"
              size="sm" 
              className="bg-[#F35F03] hover:bg-[#d95302] text-white font-bold text-xs h-8 px-4" 
              onClick={() => {
                handleInternalMuteConfirm(internalMuteDuration);
                setInternalMuteOpen(false);
              }}
            >
              OK
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function MessagesDrawer({ children, user: propUser, open: controlledOpen, onOpenChange }) {
  const { user: authUser } = useAuth();
  const user = propUser?.id ? propUser : authUser;
  const currentUserId = user?.id || authUser?.id;
  const myIds = React.useMemo(() => Array.from(new Set([
    currentUserId,
    user?.id,
    user?.auth_id,
    authUser?.id,
    authUser?.auth_id,
    user?.unique_id,
    authUser?.unique_id,
    (currentUserId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : null),
    (currentUserId === 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' ? '68ee96b7cabd2c2d7af587d1' : null)
  ].filter(Boolean))), [currentUserId, user?.id, user?.auth_id, authUser?.id, authUser?.auth_id, user?.unique_id, authUser?.unique_id]);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (val) => {
    if (controlledOpen === undefined) setInternalOpen(val);
    onOpenChange?.(val);
  };
  const [friends, setFriends] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        // Purge legacy caches containing dummy admin broadcast rows
        localStorage.removeItem("bh_messages_drawer_chats_cache_v2");
        localStorage.removeItem("bh_messages_drawer_chats_cache");
        const cached = localStorage.getItem("bh_messages_drawer_chats_cache_v4");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            // Discard any phantom / dummy admin broadcast rows
            return parsed.filter(item => {
              const ign = (item.otherUser?.ign || '').toUpperCase();
              return !(ign === 'ADMIN' && !item.isSelf);
            });
          }
        }
      } catch (e) {}
    }
    return [];
  });
  const [loading, setLoading] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem("bh_messages_drawer_chats_cache_v4");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return false;
        }
      } catch (e) {}
    }
    return true;
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const friendsList = friends;
  const [activeTab, setActiveTab] = useState('direct'); // 'direct' | 'groups'
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef(null);

  const focusTimeoutRef = useRef(null);
  const fetchAllChatsAndFriendsRef = useRef(null);

    const handleManualRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      localStorage.removeItem("bh_messages_drawer_chats_cache_v4");
      localStorage.removeItem("bh_messages_drawer_chats_cache_v3");
      localStorage.removeItem("bh_messages_drawer_chats_cache_v2");
      localStorage.removeItem("bh_messages_drawer_chats_cache");
      if (typeof window !== "undefined") {
        delete window.__MESSAGES_DRAWER_CHATS__;
      }
      if (fetchAllChatsAndFriendsRef.current) {
        await fetchAllChatsAndFriendsRef.current();
      }
      toast.success("Chats refreshed", { duration: 1200 });
    } catch (e) {
      console.error("Manual refresh error:", e);
      toast.error("Failed to refresh chats");
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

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
  const [groups, setGroups] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem("bh_groups_drawer_cache_v1");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (e) {}
    }
    return [];
  });
  const [groupsLoading, setGroupsLoading] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem("bh_groups_drawer_cache_v1");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return false;
        }
      } catch (e) {}
    }
    return true;
  });
  const [activeChat, setActiveChat] = useState(null);
  const [activeGroupChat, setActiveGroupChat] = useState(null);
  const groupSwipeStartRef = useRef({ x: 0, y: 0 });
  const [isGroupSettingsOpen, setIsGroupSettingsOpen] = useState(false);
  const [isChatReady, setIsChatReady] = useState(false);
  const [pendingChatId, setPendingChatId] = useState(null);
  const { isOnline: isPresenceOnline } = usePresence();
  const [typingMap, setTypingMap] = useState(new Map());

  const [mutedChatsMap, setMutedChatsMap] = useState(() => {
    try {
      const local = JSON.parse(localStorage.getItem('bh_muted_chats') || '{}');
      return { ...(user?.muted_chats || {}), ...local };
    } catch (e) {
      return user?.muted_chats || {};
    }
  });

  useEffect(() => {
    if (user?.muted_chats) {
      setMutedChatsMap(prev => {
        const next = { ...prev, ...user.muted_chats };
        try { localStorage.setItem('bh_muted_chats', JSON.stringify(next)); } catch(e) {}
        return next;
      });
    }
  }, [user?.muted_chats]);

  const [muteTarget, setMuteTarget] = useState(null); // { id, secondaryId, name, isMulti, ids }
  const [muteDuration, setMuteDuration] = useState('8h');

  // WhatsApp-Style Multi-Selection Mode
  const [selectedChatIds, setSelectedChatIds] = useState(new Set());
  const isSelectionMode = selectedChatIds.size > 0;

  useEffect(() => {
    setSelectedChatIds(new Set());
  }, [activeTab, open]);

  const toggleSelectChat = (id) => {
    setSelectedChatIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedChatIds(new Set());
  };

  const handleSelectAll = () => {
    if (activeTab === 'direct') {
      setSelectedChatIds(new Set(filteredFriends.map(f => f.chatId)));
    } else {
      setSelectedChatIds(new Set(filteredGroups.map(g => g.id)));
    }
  };

  const areAllSelectedMuted = React.useMemo(() => {
    if (selectedChatIds.size === 0) return false;
    for (const id of selectedChatIds) {
      const isMuted = (mutedChatsMap[id] && mutedChatsMap[id] > Date.now());
      if (!isMuted) return false;
    }
    return true;
  }, [selectedChatIds, mutedChatsMap]);

  // Long press detector for touch & mouse
  const longPressTimerRef = useRef(null);
  const isLongPressTriggered = useRef(false);
  const lastLongPressTimeRef = useRef(0);
  const justLongPressedIdRef = useRef(null);
  const touchStartPos = useRef({ x: 0, y: 0 });

  const handleTouchStart = (chatId, e) => {
    if (isSelectionMode) return;
    const touch = e.touches ? e.touches[0] : e;
    touchStartPos.current = { x: touch.clientX, y: touch.clientY };
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      isLongPressTriggered.current = true;
      lastLongPressTimeRef.current = Date.now();
      justLongPressedIdRef.current = chatId;
      try {
        if (window.navigator?.vibrate) window.navigator.vibrate(50);
      } catch(e) {}
      setSelectedChatIds(prev => new Set([...prev, chatId]));
    }, 400);
  };

  const handleTouchMove = (e) => {
    if (!longPressTimerRef.current) return;
    const touch = e.touches ? e.touches[0] : e;
    const deltaX = Math.abs(touch.clientX - touchStartPos.current.x);
    const deltaY = Math.abs(touch.clientY - touchStartPos.current.y);
    // If finger moves more than 15px (scrolling), cancel long press immediately
    if (deltaX > 15 || deltaY > 15) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    // Swallow any synthetic clicks occurring right after the user lifts their finger
    setTimeout(() => {
      isLongPressTriggered.current = false;
      justLongPressedIdRef.current = null;
    }, 800);
  };

  const handleMuteSelected = () => {
    if (selectedChatIds.size === 0) return;
    if (areAllSelectedMuted) {
      selectedChatIds.forEach(id => handleUnmuteChat(id));
      clearSelection();
    } else {
      setMuteTarget({
        isMulti: true,
        ids: Array.from(selectedChatIds),
        name: `${selectedChatIds.size} chats`
      });
    }
  };

  const handleExitGroup = async (group, skipConfirm = false) => {
    if (!group?.id) return;
    const displayName = group.name || 'Group';
    if (!skipConfirm && !window.confirm(`Exit "${displayName}" group?`)) return;

    const uId = user?.id || authUser?.id;
    const uAuthId = user?.auth_id || authUser?.auth_id;
    const myIdsList = [uId, uAuthId, user?.id, user?.auth_id].filter(Boolean);

    try {
      const { data: freshGroup } = await supabase.from('user_groups').select('*').eq('id', group.id).maybeSingle();
      const currentGrp = freshGroup || group;
      
      const newMembers = (currentGrp.members || []).filter(m => !myIdsList.includes(m));
      const newAdmins = (currentGrp.admins || []).filter(m => !myIdsList.includes(m));
      
      let newAdminId = currentGrp.admin_id;
      if (myIdsList.includes(currentGrp.admin_id)) {
        newAdminId = newMembers.length > 0 ? newMembers[0] : null;
      }

      await supabase.from('user_groups').update({
        members: newMembers,
        admins: newAdmins,
        admin_id: newAdminId
      }).eq('id', group.id);

      const currentUserId = uId || 'anonymous';
      const exitedStorageKey = `bh_exited_groups_${currentUserId}`;
      const existingExited = JSON.parse(localStorage.getItem(exitedStorageKey) || '[]');
      if (!existingExited.includes(group.id)) {
        localStorage.setItem(exitedStorageKey, JSON.stringify([...existingExited, group.id]));
      }

      setGroups(prev => prev.map(g => g.id === group.id ? {
        ...g,
        members: newMembers,
        admins: newAdmins,
        admin_id: newAdminId,
        isMember: false,
        isExited: true,
        last_message: 'You left this group'
      } : g));

      if (activeGroupChat?.id === group.id) {
        setActiveGroupChat(prev => prev ? {
          ...prev,
          members: newMembers,
          admins: newAdmins,
          admin_id: newAdminId,
          isMember: false,
          isExited: true
        } : null);
      }

      toast.success(`Left "${displayName}"`);
    } catch (err) {
      console.error("Exit group error:", err);
      toast.error("Failed to exit group");
    }
  };

  const handleDeleteGroup = async (group, skipConfirm = false) => {
    if (!group?.id) return;
    const displayName = group.name || 'Group';
    if (!skipConfirm && !window.confirm(`Delete "${displayName}" group? All messages and media will be permanently removed.`)) return;

    const uId = user?.id || authUser?.id;
    const currentUserId = uId || 'anonymous';
    const myIdsList = [uId, user?.auth_id, authUser?.id, authUser?.auth_id].filter(Boolean);

    try {
      const { data: freshGroup } = await supabase.from('user_groups').select('members').eq('id', group.id).maybeSingle();
      const otherMembers = ((freshGroup?.members) || group.members || []).filter(m => !myIdsList.includes(m));

      if (otherMembers.length === 0) {
        await supabase.from('user_groups').delete().eq('id', group.id);
        await supabase.from('group_chat_messages').delete().eq('group_id', group.id);
      } else {
        const deletedStorageKey = `bh_deleted_groups_${currentUserId}`;
        const existingDeleted = JSON.parse(localStorage.getItem(deletedStorageKey) || '[]');
        if (!existingDeleted.includes(group.id)) {
          localStorage.setItem(deletedStorageKey, JSON.stringify([...existingDeleted, group.id]));
        }
      }

      const exitedStorageKey = `bh_exited_groups_${currentUserId}`;
      const existingExited = JSON.parse(localStorage.getItem(exitedStorageKey) || '[]');
      localStorage.setItem(exitedStorageKey, JSON.stringify(existingExited.filter(id => id !== group.id)));

      setGroups(prev => prev.filter(g => g.id !== group.id));
      if (activeGroupChat?.id === group.id) {
        setActiveGroupChat(null);
        setIsGroupSettingsOpen(false);
      }

      toast.success(`Group "${displayName}" deleted`);
    } catch (err) {
      console.error("Delete group error:", err);
      toast.error("Failed to delete group");
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedChatIds.size === 0) return;
    const count = selectedChatIds.size;
    const currentUserId = user?.id || authUser?.id;

    if (activeTab === 'direct') {
      if (!window.confirm(`Delete ${count} selected chat${count > 1 ? 's' : ''}? All messages will be cleared.`)) {
        return;
      }
      const idsToDelete = Array.from(selectedChatIds);
      setFriends(prev => prev.filter(f => !idsToDelete.includes(f.chatId) && !idsToDelete.includes(f.friendId)));
      clearSelection();
      toast.success(`${count} chat${count > 1 ? 's' : ''} deleted`);

      for (const targetChatId of idsToDelete) {
        try {
          const q = query(collection(db, 'group_chat_messages'), where("group_id", "==", targetChatId));
          const snap = await getDocs(q);
          const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          await Promise.all(msgs.map(msg => {
            const clearedBy = Array.isArray(msg.cleared_by) ? msg.cleared_by : [];
            if (!clearedBy.includes(currentUserId)) {
              const newCleared = [...clearedBy, currentUserId];
              if (newCleared.length >= 2) return supabase.from('group_chat_messages').delete().eq('id', msg.id);
              return supabase.from('group_chat_messages').update({ cleared_by: newCleared }).eq('id', msg.id);
            }
            return Promise.resolve();
          }));
        } catch(err) {
          console.error("Delete selected error:", err);
        }
      }
      const stored = JSON.parse(localStorage.getItem(`bh_deleted_chats_${currentUserId}`) || '[]');
      const updated = Array.from(new Set([...stored, ...idsToDelete]));
      localStorage.setItem(`bh_deleted_chats_${currentUserId}`, JSON.stringify(updated));
      if (user?.id) {
        const userRef = doc(db, 'users', user.id);
        await updateDoc(userRef, { deleted_direct_chats: arrayUnion(...idsToDelete) }).catch(() => {});
      }
    } else {
      const uId = user?.id || authUser?.id;
      const idsSelected = Array.from(selectedChatIds);
      const selectedGroups = groups.filter(g => idsSelected.includes(g.id));
      
      const hasActiveMembers = selectedGroups.some(g => g.isMember && !g.isExited);

      if (hasActiveMembers) {
        if (!window.confirm(`Exit ${count} selected group${count > 1 ? 's' : ''}?`)) return;
        clearSelection();
        for (const grp of selectedGroups) {
          if (grp.isMember && !grp.isExited) {
            await handleExitGroup(grp, true);
          }
        }
        toast.success(`Left ${count} group${count > 1 ? 's' : ''}`);
      } else {
        if (!window.confirm(`Delete ${count} selected group${count > 1 ? 's' : ''}? All messages will be permanently removed.`)) return;
        clearSelection();
        for (const grp of selectedGroups) {
          await handleDeleteGroup(grp, true);
        }
        toast.success(`${count} group${count > 1 ? 's' : ''} deleted`);
      }
    }
  };

  const handleClearMessagesSelected = async () => {
    if (selectedChatIds.size === 0 || activeTab !== 'direct') return;
    const count = selectedChatIds.size;
    const currentUserId = user?.id || authUser?.id;
    if (!window.confirm(`Clear messages for ${count} selected chat${count > 1 ? 's' : ''}?`)) return;

    const idsToClear = Array.from(selectedChatIds);
    setFriends(prev => prev.map(f => idsToClear.includes(f.chatId) ? { ...f, lastMessage: '', unreadCount: 0 } : f));
    clearSelection();
    toast.success("Messages cleared");

    for (const targetChatId of idsToClear) {
      try {
        const q = query(collection(db, 'group_chat_messages'), where("group_id", "==", targetChatId));
        const snap = await getDocs(q);
        const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        await Promise.all(msgs.map(msg => {
          const clearedBy = Array.isArray(msg.cleared_by) ? msg.cleared_by : [];
          if (!clearedBy.includes(currentUserId)) {
            const newCleared = [...clearedBy, currentUserId];
            if (newCleared.length >= 2) return supabase.from('group_chat_messages').delete().eq('id', msg.id);
            return supabase.from('group_chat_messages').update({ cleared_by: newCleared }).eq('id', msg.id);
          }
          return Promise.resolve();
        }));
      } catch(err) {
        console.error("Clear selected error:", err);
      }
    }
  };

  const handleConfirmMute = async (targetId, secId, durationId, multiIds = null) => {
    const idsToMute = multiIds || [targetId, secId].filter(Boolean);
    if (idsToMute.length === 0 || !user?.id) return;

    let durationMs = 8 * 60 * 60 * 1000;
    if (durationId === '1w') durationMs = 7 * 24 * 60 * 60 * 1000;
    else if (durationId === 'always') durationMs = 100 * 365 * 24 * 60 * 60 * 1000;
    const untilTimestamp = Date.now() + durationMs;

    setMutedChatsMap(prev => {
      const next = { ...prev };
      idsToMute.forEach(id => { next[id] = untilTimestamp; });
      try { localStorage.setItem('bh_muted_chats', JSON.stringify(next)); } catch(e) {}
      return next;
    });

    if (!user.muted_chats) user.muted_chats = {};
    idsToMute.forEach(id => { user.muted_chats[id] = untilTimestamp; });

    toast.success("Notifications muted");

    try {
      const userRef = doc(db, 'users', user.id);
      const updatePayload = {};
      idsToMute.forEach(id => { updatePayload[`muted_chats.${id}`] = untilTimestamp; });
      await updateDoc(userRef, updatePayload);
    } catch (err) {
      console.error("Mute error:", err);
    }
  };

  const handleUnmuteChat = async (targetId, secId = null) => {
    if (!targetId || !user?.id) return;
    
    setMutedChatsMap(prev => {
      const next = { ...prev, [targetId]: 0 };
      if (secId) next[secId] = 0;
      try { localStorage.setItem('bh_muted_chats', JSON.stringify(next)); } catch(e) {}
      return next;
    });

    if (user.muted_chats) {
      user.muted_chats[targetId] = 0;
      if (secId) user.muted_chats[secId] = 0;
    }

    toast.success("Notifications unmuted");

    try {
      const userRef = doc(db, 'users', user.id);
      const updatePayload = { [`muted_chats.${targetId}`]: 0 };
      if (secId) updatePayload[`muted_chats.${secId}`] = 0;
      await updateDoc(userRef, updatePayload);
    } catch (err) {
      console.error("Unmute error:", err);
    }
  };

  const handleDeleteDirectChat = async (chatItemOrId, friendIdArg = null) => {
    const isObj = typeof chatItemOrId === 'object' && chatItemOrId !== null;
    const chatId = isObj ? chatItemOrId.chatId : chatItemOrId;
    const friendId = isObj ? chatItemOrId.friendId : friendIdArg;
    const targetName = isObj 
      ? (chatItemOrId.otherUser?.ign || chatItemOrId.otherUser?.username || chatItemOrId.otherUser?.full_name || 'this chat') 
      : 'this chat';

    if (isObj && !window.confirm(`Delete chat with "${targetName}"? All messages will be cleared and this chat will be removed.`)) {
      return;
    }

    const currentUserId = user?.id || authUser?.id;

    setFriends(prev => prev.filter(f => f.chatId !== chatId && f.friendId !== friendId));
    if (activeChat?.chatId === chatId || activeChat?.id === friendId) {
      setActiveChat(null);
    }

    toast.success("Chat deleted");

    try {
      const q = query(collection(db, 'group_chat_messages'), where("group_id", "==", chatId));
      const snap = await getDocs(q);
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

      await Promise.all(msgs.map(msg => {
        const clearedBy = Array.isArray(msg.cleared_by) ? msg.cleared_by : [];
        if (!clearedBy.includes(currentUserId)) {
          const newCleared = [...clearedBy, currentUserId];
          if (newCleared.length >= 2) {
            return supabase.from('group_chat_messages').delete().eq('id', msg.id);
          }
          return supabase.from('group_chat_messages').update({ cleared_by: newCleared }).eq('id', msg.id);
        }
        return Promise.resolve();
      }));

      const stored = JSON.parse(localStorage.getItem(`bh_deleted_chats_${currentUserId}`) || '[]');
      const toAdd = [chatId, friendId].filter(Boolean);
      const updatedDeleted = Array.from(new Set([...stored, ...toAdd]));
      localStorage.setItem(`bh_deleted_chats_${currentUserId}`, JSON.stringify(updatedDeleted));

      if (user?.id) {
        const userRef = doc(db, 'users', user.id);
        await updateDoc(userRef, {
          deleted_direct_chats: arrayUnion(...toAdd)
        }).catch(() => {});
        if (!user.deleted_direct_chats) user.deleted_direct_chats = [];
        user.deleted_direct_chats.push(...toAdd);
      }
    } catch (err) {
      console.error("Delete chat error:", err);
    }
  };

  const handleClearDirectMessages = async (chatItem) => {
    const targetName = chatItem.otherUser?.ign || chatItem.otherUser?.username || 'this chat';
    if (!window.confirm(`Clear all messages with "${targetName}"? This will only clear messages for you.`)) {
      return;
    }
    const currentUserId = user?.id || authUser?.id;
    const chatId = chatItem.chatId;

    try {
      const q = query(collection(db, 'group_chat_messages'), where("group_id", "==", chatId));
      const snap = await getDocs(q);
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

      await Promise.all(msgs.map(msg => {
        const clearedBy = Array.isArray(msg.cleared_by) ? msg.cleared_by : [];
        if (!clearedBy.includes(currentUserId)) {
          const newCleared = [...clearedBy, currentUserId];
          if (newCleared.length >= 2) {
            return supabase.from('group_chat_messages').delete().eq('id', msg.id);
          }
          return supabase.from('group_chat_messages').update({ cleared_by: newCleared }).eq('id', msg.id);
        }
        return Promise.resolve();
      }));

      setFriends(prev => prev.map(f => f.chatId === chatId ? { ...f, lastMessage: '', unreadCount: 0 } : f));
      toast.success("Messages cleared");
    } catch (err) {
      console.error("Clear messages error:", err);
      toast.error("Failed to clear messages");
    }
  };

  useEffect(() => {
    const handleUserTyping = (e) => {
      const { userId, isTyping } = e.detail || {};
      if (!userId) return;
      const sId = String(userId);
      setTypingMap(prev => {
        const next = new Map(prev);
        if (isTyping) {
          next.set(sId, Date.now());
        } else {
          next.delete(sId);
        }
        return next;
      });
    };

    window.addEventListener('bh_user_typing', handleUserTyping);
    const interval = setInterval(() => {
      setTypingMap(prev => {
        const now = Date.now();
        let changed = false;
        const next = new Map();
        prev.forEach((time, id) => {
          if (now - time < 4000) {
            next.set(id, time);
          } else {
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }, 2000);

    return () => {
      window.removeEventListener('bh_user_typing', handleUserTyping);
      clearInterval(interval);
    };
  }, []);


  // Community Group Chat Header Search State
  const [groupChatSearchQuery, setGroupChatSearchQuery] = useState('');
  const [isGroupChatSearchOpen, setIsGroupChatSearchOpen] = useState(false);
  const groupChatSearchInputRef = useRef(null);
  const groupChatFocusTimeoutRef = useRef(null);

  const handleCloseGroupChatSearch = () => {
    if (groupChatFocusTimeoutRef.current) clearTimeout(groupChatFocusTimeoutRef.current);
    groupChatSearchInputRef.current?.blur();
    setIsGroupChatSearchOpen(false);
    setTimeout(() => {
      setGroupChatSearchQuery('');
    }, 280);
  };

  const handleOpenGroupChatSearch = () => {
    if (groupChatFocusTimeoutRef.current) clearTimeout(groupChatFocusTimeoutRef.current);
    setIsGroupChatSearchOpen(true);
    groupChatFocusTimeoutRef.current = setTimeout(() => {
      groupChatSearchInputRef.current?.focus({ preventScroll: true });
    }, 285);
  };

  const toggleGroupChatSearch = () => {
    if (isGroupChatSearchOpen) handleCloseGroupChatSearch();
    else handleOpenGroupChatSearch();
  };

  // In-drawer Create / Join Group States
  const [isCreateJoinOpen, setIsCreateJoinOpen] = useState(false);
  const [isNewChatOpen, setIsNewChatOpen] = useState(false);
  const [newChatSearch, setNewChatSearch] = useState('');
  const [createJoinTab, setCreateJoinTab] = useState('create'); // 'create' | 'join'
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupTag, setNewGroupTag] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupDp, setNewGroupDp] = useState('');
  const [newGroupBanner, setNewGroupBanner] = useState('');
  const [newGroupPrivacy, setNewGroupPrivacy] = useState('public');
  const [newGroupSettingsEditInfo, setNewGroupSettingsEditInfo] = useState('admins');
  const [newGroupSettingsSendMessages, setNewGroupSettingsSendMessages] = useState('all');
  const [newGroupSettingsApproveNew, setNewGroupSettingsApproveNew] = useState(false);
  const [newGroupSettingsAddMembers, setNewGroupSettingsAddMembers] = useState('all');
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);

  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [isSubmittingGroup, setIsSubmittingGroup] = useState(false);
  const [uploadingDp, setUploadingDp] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const scannerRef = useRef(null);
  const [scannerTorchOn, setScannerTorchOn] = useState(false);
  const [scannerCamerasCount, setScannerCamerasCount] = useState(0);
  const dpInputRef = useRef(null);

  const handleDpUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDp(true);
    try {
      const { file_url } = await UploadFile({ file });
      if (file_url) {
        setNewGroupDp(file_url);
        toast.success("Group icon uploaded successfully!");
      }
    } catch (err) {
      console.error("DP upload error:", err);
      toast.error("Failed to upload group icon. Please try again.");
    } finally {
      setUploadingDp(false);
    }
  };

  const handleScanClick = async () => {
    try {
      if (Camera && typeof Camera.checkPermissions === 'function') {
        const status = await Camera.checkPermissions();
        if (status.camera !== 'granted') {
          const reqStatus = await Camera.requestPermissions({ permissions: ['camera'] });
          if (reqStatus.camera !== 'granted') {
            toast.error('Camera permission is required to scan QR codes.');
            return;
          }
        }
      }
    } catch (e) {
      console.log('Permission check skipped or browser environment:', e);
    }
    setIsScannerOpen(true);
  };

  const handleScan = (decodedText) => {
    if (decodedText && decodedText.length > 0) {
      const raw = (decodedText[0].rawValue || '').trim();
      let code = raw;

      // 1. Parse JSON payloads if QR contains JSON
      if (code.startsWith('{') && code.endsWith('}')) {
        try {
          const parsed = JSON.parse(code);
          code = parsed.invite_code || parsed.code || parsed.id || parsed.groupId || code;
        } catch (_) {}
      }

      // 2. Strip standard BattleHub prefixes and URL formats
      if (code.startsWith("BATTLEHUB_GROUP:")) {
        code = code.replace("BATTLEHUB_GROUP:", "").trim();
      } else if (code.includes("/group/join/")) {
        code = code.split("/group/join/")[1]?.split(/[?#&]/)[0]?.trim() || code;
      } else if (code.includes("/group/")) {
        code = code.split("/group/")[1]?.split(/[?#&]/)[0]?.trim() || code;
      } else if (code.includes("invite=")) {
        code = code.split("invite=")[1]?.split(/[?#&]/)[0]?.trim() || code;
      } else if (code.includes("code=")) {
        code = code.split("code=")[1]?.split(/[?#&]/)[0]?.trim() || code;
      }

      code = code.replace(/['"\x60;]/g, '').trim();

      if (code) {
        setIsScannerOpen(false);
        handleJoinGroupInternal(code);
      } else {
        toast.error("Invalid BattleHub Group QR Code");
        setIsScannerOpen(false);
      }
    }
  };

  const handleCreateGroupInternal = async () => {
    if (!newGroupName.trim() || !user?.id) return;
    setIsSubmittingGroup(true);
    try {
      const generatedCode = Math.floor(100000000 + Math.random() * 900000000).toString();
      const uId = user?.id || authUser?.id;
      const uAuthId = user?.auth_id || authUser?.auth_id || (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : uId);
      const allUserIds = Array.from(new Set([
        uId,
        uAuthId,
        user?.id,
        user?.auth_id,
        authUser?.id,
        authUser?.auth_id,
        (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : null),
        (uId === 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' ? '68ee96b7cabd2c2d7af587d1' : null)
      ].filter(Boolean)));

      const finalName = newGroupTag.trim()
        ? `[${newGroupTag.trim()}] ${newGroupName.trim()}`
        : newGroupName.trim();

      const newGroupId = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : ('grp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10));

      const canonicalUserId = user?.id || authUser?.id || uId;

      const newGroupData = {
        id: newGroupId,
        name: finalName,
        description: newGroupDesc.trim() || '',
        privacy: newGroupPrivacy,
        banner: newGroupBanner || '',
        dp: newGroupDp || ("https://api.dicebear.com/7.x/shapes/svg?seed=" + encodeURIComponent(newGroupName.trim())),
        invite_code: generatedCode,
        admin_id: canonicalUserId,
        admins: [canonicalUserId],
        members: [canonicalUserId],
        pending_members: [],
        settings_edit_info: newGroupSettingsEditInfo,
        settings_send_messages: newGroupSettingsSendMessages,
        settings_approve_new: newGroupPrivacy === 'private' || newGroupSettingsApproveNew,
        settings_add_members: newGroupSettingsAddMembers,
        created_at: new Date().toISOString(),
        created_date: new Date().toISOString()
      };

      // 1. Direct insert to Supabase to guarantee 100% persistence in user_groups table
      const { data: createdGroup, error: insertErr } = await supabase
        .from('user_groups')
        .insert([newGroupData])
        .select()
        .single();

      if (insertErr) {
        console.error("Supabase insert error:", insertErr);
        throw insertErr;
      }

      const finalGroup = createdGroup || newGroupData;

      setGroups(prev => [finalGroup, ...prev.filter(g => g.id !== finalGroup.id)]);
      setNewGroupName('');
      setNewGroupTag('');
      setNewGroupDesc('');
      setNewGroupDp('');
      setNewGroupBanner('');
      setIsCreateJoinOpen(false);
      toast.success(`Group "${finalGroup.name}" created successfully!`);
      setActiveGroupChat(finalGroup);
    } catch (err) {
      console.error("Error creating group:", err);
      toast.error(err?.message || "Failed to create group");
    } finally {
      setIsSubmittingGroup(false);
    }
  };

  const handleJoinGroupInternal = async (codeToJoin = null) => {
    const rawInput = (codeToJoin || joinCodeInput || '').trim();
    if (!rawInput) {
      toast.error("Please enter a valid group invite code.");
      return;
    }
    const finalCode = rawInput.toUpperCase();
    const exactCode = rawInput;
    setIsSubmittingGroup(true);
    try {
      const uId = user?.id || authUser?.id;
      const uAuthId = user?.auth_id || authUser?.auth_id || (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : uId);
      const allUserIds = Array.from(new Set([
        uId,
        uAuthId,
        user?.id,
        user?.auth_id,
        authUser?.id,
        authUser?.auth_id,
        (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : null),
        (uId === 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' ? '68ee96b7cabd2c2d7af587d1' : null)
      ].filter(Boolean)));

      // Search by invite_code (upper & lower) or by group ID (exact & upper & lower)
      let list = null;
      const { data: foundByCode } = await supabase
        .from('user_groups')
        .select('*')
        .or(`invite_code.eq.${finalCode},invite_code.eq.${finalCode.toLowerCase()},id.eq.${exactCode},id.eq.${finalCode}`);

      list = foundByCode;
      if (!list || list.length === 0) {
        const { data: allG } = await supabase.from('user_groups').select('*').limit(200);
        list = (allG || []).filter(g => 
          (g.invite_code && g.invite_code.toUpperCase() === finalCode) || 
          g.id === exactCode || 
          g.id === finalCode || 
          (g.name && g.name.toUpperCase() === finalCode)
        );
      }

      if (!list || list.length === 0) {
        toast.error("Invalid invite code. Group not found.");
        return;
      }

      const groupToJoin = list[0];
      const existingMembers = Array.isArray(groupToJoin.members) ? groupToJoin.members : [];
      const isAlreadyMember = allUserIds.some(id => existingMembers.includes(id)) ||
        (typeof groupToJoin.members === 'string' && allUserIds.some(id => groupToJoin.members.includes(id)));

      if (isAlreadyMember) {
        toast.info("You are already a member of this group!");
        setIsCreateJoinOpen(false);
        setActiveGroupChat(groupToJoin);
        return;
      }

      const pendingList = Array.isArray(groupToJoin.pending_members) ? groupToJoin.pending_members : [];
      const isAlreadyPending = allUserIds.some(id => pendingList.includes(id));
      if (isAlreadyPending) {
        toast.info("Your request to join this group is pending admin approval.");
        setIsCreateJoinOpen(false);
        return;
      }

      if (groupToJoin.settings_approve_new || groupToJoin.privacy === 'private') {
        const canonicalId = user?.id || uId;
        const updatedPending = Array.from(new Set([...pendingList, canonicalId]));
        await supabase
          .from('user_groups')
          .update({ pending_members: updatedPending })
          .eq('id', groupToJoin.id);

        // Notify group admins only
        const adminIds = Array.from(new Set([
          ...(Array.isArray(groupToJoin.admins) ? groupToJoin.admins : []),
          groupToJoin.admin_id
        ])).filter(Boolean);

        for (const adminId of adminIds) {
          try {
            const requesterName = user?.ign || user?.full_name || user?.username || "A player";
            await Notification.create({
              recipient_id: adminId,
              type: "group_join_request",
              title: "Group Join Request",
              message: `${requesterName} requested to join "${groupToJoin.name}"`,
              action_url: `/chat?group=${groupToJoin.id}`,
              group_id: groupToJoin.id,
              group_name: groupToJoin.name,
              sender_id: user?.id,
              sender_name: requesterName,
              read: false,
              status: "pending"
            });
          } catch (notifErr) {
            console.error("Failed to notify admin of join request:", notifErr);
          }
        }

        toast.success("Request to join sent! Waiting for group admin approval.");
        setIsCreateJoinOpen(false);
        setJoinCodeInput('');
      } else {
        const canonicalUserId = user?.id || authUser?.id || uId;
        const updatedMembers = Array.from(new Set([...existingMembers, canonicalUserId]));
        await supabase
          .from('user_groups')
          .update({ 
            members: updatedMembers,
            pending_members: pendingList.filter(id => id !== canonicalUserId && !allUserIds.includes(id))
          })
          .eq('id', groupToJoin.id);

        const updatedGroup = { ...groupToJoin, members: updatedMembers };
        setGroups(prev => [updatedGroup, ...prev.filter(g => g.id !== groupToJoin.id)]);
        toast.success(`Joined "${groupToJoin.name}" successfully!`);
        setIsCreateJoinOpen(false);
        setJoinCodeInput('');
        setActiveGroupChat(updatedGroup);
      }
    } catch (err) {
      console.error("Error joining group:", err);
      toast.error(err?.message || "Failed to join group");
    } finally {
      setIsSubmittingGroup(false);
    }
  };

  useEffect(() => {
    if (!open && !user?.id) return;
    let isMounted = true;
    const uId = user?.id || authUser?.id;
    const uAuthId = user?.auth_id || authUser?.auth_id || (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : uId);

    const myIdsList = Array.from(new Set([
      uId,
      uAuthId,
      user?.id,
      user?.auth_id,
      authUser?.id,
      authUser?.auth_id,
      user?.unique_id,
      authUser?.unique_id,
      (uId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : null),
      (uId === 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' ? '68ee96b7cabd2c2d7af587d1' : null)
    ].filter(Boolean)));
    const myIds = new Set(myIdsList);

    const fetchSupabaseGroups = async () => {
      try {
        const deletedStorageKey = `bh_deleted_groups_${uId}`;
        const exitedStorageKey = `bh_exited_groups_${uId}`;
        const deletedGroupIds = new Set(JSON.parse(localStorage.getItem(deletedStorageKey) || '[]'));
        const exitedGroupIds = new Set(JSON.parse(localStorage.getItem(exitedStorageKey) || '[]'));

        const { data: allGroups, error } = await supabase
          .from('user_groups')
          .select('*')
          .order('created_at', { ascending: false });
          
        if (error) throw error;

        const myGroups = (allGroups || []).filter(g => {
          if (!g || !g.id) return false;
          if (deletedGroupIds.has(g.id)) return false;

          const isMember = (Array.isArray(g.members) && g.members.some(m => myIds.has(m))) ||
                           (Array.isArray(g.admins) && g.admins.some(a => myIds.has(a)));

          if (!isMember) {
            if (!g.members || g.members.length === 0) {
              return false;
            }
            if (!exitedGroupIds.has(g.id)) return false;
          }

          return true;
        }).map(g => {
          const isMember = (Array.isArray(g.members) && g.members.some(m => myIds.has(m))) ||
                           (Array.isArray(g.admins) && g.admins.some(a => myIds.has(a)));
          const isExited = !isMember || exitedGroupIds.has(g.id);
          return {
            ...g,
            isMember,
            isExited
          };
        });

        // Batch-fetch latest message and calculate unread count for each group from group_chat_messages
        const myGroupIds = myGroups.map(g => g.id).filter(Boolean);
        const groupLastMsgMap = new Map();

        if (myGroupIds.length > 0) {
          try {
            const { data: latestMsgs } = await supabase
              .from('group_chat_messages')
              .select('id, group_id, user_id, user_ign, username, message, message_type, created_at, read_by, is_deleted, cleared_by')
              .in('group_id', myGroupIds)
              .order('created_at', { ascending: false })
              .limit(Math.max(160, myGroupIds.length * 20));

            (latestMsgs || []).forEach(msg => {
              if (!msg.group_id) return;
              if (msg.cleared_by && Array.isArray(msg.cleared_by) && myIdsList.some(uid => msg.cleared_by.includes(uid))) return;
              if (msg.is_deleted === true) return;

              const gId = msg.group_id;
              const isMe = myIds.has(msg.user_id);
              const lastRead = Number(localStorage.getItem(`chat_read_${gId}`) || 0);
              const msgTime = new Date(msg.created_at).getTime();
              const isReadByMe = Array.isArray(msg.read_by) && myIdsList.some(uid => msg.read_by.includes(uid));

              if (!groupLastMsgMap.has(gId)) {
                let msgSnippet = (msg.message || '').trim();
                if (msg.message_type === 'image') msgSnippet = '📷 Photo';
                else if (msg.message_type === 'video') msgSnippet = '🎥 Video';
                else if (msg.message_type === 'audio') msgSnippet = '🎤 Voice message';
                else if (msg.message_type === 'file') msgSnippet = '📎 File';

                const rawSender = isMe ? 'You' : (msg.user_ign || msg.username || 'Member');
                const senderName = typeof rawSender === 'string' ? rawSender.trim() : rawSender;

                const isUnread = (!isMe && !isReadByMe && msgTime > lastRead);

                groupLastMsgMap.set(gId, {
                  last_message: msgSnippet,
                  last_message_sender: senderName,
                  last_message_time: msg.created_at,
                  unread_count: isUnread ? 1 : 0
                });
              } else {
                // Increment unread count for older unread messages
                const isUnread = (!isMe && !isReadByMe && msgTime > lastRead);
                if (isUnread) {
                  const entry = groupLastMsgMap.get(gId);
                  entry.unread_count = (entry.unread_count || 0) + 1;
                }
              }
            });
          } catch (mErr) {
            console.warn("Error fetching latest group messages:", mErr);
          }
        }

        // Attach last message info & sort groups by activity
        const enrichedGroups = myGroups.map(g => {
          const lastInfo = groupLastMsgMap.get(g.id);
          return {
            ...g,
            last_message: g.isExited ? 'You left this group' : (lastInfo ? lastInfo.last_message : null),
            last_message_sender: g.isExited ? null : (lastInfo ? lastInfo.last_message_sender : null),
            last_message_time: lastInfo ? lastInfo.last_message_time : null,
            unread_count: g.isExited ? 0 : (lastInfo ? lastInfo.unread_count : 0)
          };
        });

        // Sort by latest message time descending (most recently active group on top)
        enrichedGroups.sort((a, b) => {
          const timeA = a.last_message_time ? new Date(a.last_message_time).getTime() : 0;
          const timeB = b.last_message_time ? new Date(b.last_message_time).getTime() : 0;
          if (timeA !== timeB) return timeB - timeA;
          const createdA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const createdB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return createdB - createdA;
        });

        // Deduplicate groups by id to avoid duplicate rows
        const uniqueGroupsMap = new Map();
        enrichedGroups.forEach(g => {
          if (g && g.id && !uniqueGroupsMap.has(g.id)) {
            uniqueGroupsMap.set(g.id, g);
          }
        });
        const deduplicatedGroups = Array.from(uniqueGroupsMap.values());

        if (isMounted) {
          setGroups(deduplicatedGroups);
          setGroupsLoading(false);
          try {
            localStorage.setItem("bh_groups_drawer_cache_v1", JSON.stringify(deduplicatedGroups));
          } catch (e) {}
        }
      } catch (err) {
        console.error("Failed to fetch groups in MessagesDrawer:", err);
        if (isMounted) setGroupsLoading(false);
      }
    };

    fetchSupabaseGroups();
    const interval = setInterval(fetchSupabaseGroups, 20000);

    let groupDebounceTimer = null;
    const debouncedFetchGroups = (delay = 400) => {
      if (groupDebounceTimer) clearTimeout(groupDebounceTimer);
      groupDebounceTimer = setTimeout(() => {
        if (isMounted) fetchSupabaseGroups();
      }, delay);
    };

    // Realtime subscription on user_groups AND group_chat_messages so changes reflect instantly
    const channel = supabase.channel(`user-groups-realtime-${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_groups' }, () => {
        debouncedFetchGroups(300);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_chat_messages' }, (payload) => {
        // Only trigger if this is an actual group message, not direct chat!
        if (payload?.new?.group_id && !payload.new.group_id.startsWith('direct_')) {
          debouncedFetchGroups(400);
        }
      })
      .subscribe();

    return () => {
      isMounted = false;
      if (groupDebounceTimer) clearTimeout(groupDebounceTimer);
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [open, user?.id, user?.auth_id, authUser?.id, authUser?.auth_id]);

  useEffect(() => {
    if (activeChat) {
      const t = setTimeout(() => setIsChatReady(true), 350);
      return () => clearTimeout(t);
    } else {
      setIsChatReady(false);
    }
  }, [activeChat]);
  const location = useLocation();
  const navigate = useNavigate();

  useHideBottomNav(open, "messages-drawer");
  useEffect(() => {
    window.IS_MESSAGES_DRAWER_OPEN = open;
    if (!open) {
      setIsSearchOpen(false);
      setSearchQuery('');
    }
    return () => { 
      window.IS_MESSAGES_DRAWER_OPEN = false; 
    };
  }, [open]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('openDrawer') === 'message' || params.get('drawer') === 'messages') {
      setOpen(true);
      setActiveTab('direct');
      const cId = params.get('chatId');
      if (cId) setPendingChatId(cId);
      
      // Clear URL params
      navigate(location.pathname, { replace: true });
    }
  }, [location.search, navigate]);

  // Listen for direct chat trigger from FriendsDrawer 3-dot menu or profile
  useEffect(() => {
    const handleOpenDirectChat = (e) => {
      const { recipient, chatId } = e.detail || {};
      if (recipient) {
        setOpen(true);
        setActiveTab('direct');
        const currentUserId = user?.id || authUser?.id;
        const cId = chatId || recipient.chatId || `direct_${[currentUserId, recipient.id].sort().join('_')}`;
        prefetchChatMessages(cId);
        setActiveChat({
          ...recipient,
          chatId: cId
        });
      }
    };
    window.addEventListener('bh-open-direct-chat', handleOpenDirectChat);
    return () => window.removeEventListener('bh-open-direct-chat', handleOpenDirectChat);
  }, [user?.id, authUser?.id]);

  useEffect(() => {
    if (pendingChatId) {
      const currentUserId = user?.id || authUser?.id;
      // Robust parsing: chatId format is "direct_{uid1}_{uid2}"
      const withoutPrefix = pendingChatId.replace(/^direct_/, '');
      const friendId = withoutPrefix.startsWith(currentUserId + '_') 
        ? withoutPrefix.slice(currentUserId.length + 1)
        : withoutPrefix.endsWith('_' + currentUserId)
          ? withoutPrefix.slice(0, withoutPrefix.length - currentUserId.length - 1)
          : pendingChatId.split('_').find(p => p !== 'direct' && p !== currentUserId) || null;
      if (friendId) {
        prefetchChatMessages(pendingChatId);
        const friendObj = friends.find(f => f.friendId === friendId);
        const isSelf = friendId === currentUserId;
        if (friendObj && friendObj.otherUser) {
          setActiveChat({ ...friendObj.otherUser, isSelf, chatId: friendObj.chatId || pendingChatId });
          setPendingChatId(null);
        } else {
          supabase.from('users').select('id, auth_id, ign, full_name, avatar_url, activity_status').or(`id.eq.${friendId},auth_id.eq.${friendId}`).maybeSingle().then(({ data }) => {
            if (data) {
              setActiveChat({ ...data, isSelf, chatId: pendingChatId });
            } else {
              getDoc(doc(db, "users", friendId)).then(snap => {
                if (snap.exists()) {
                  setActiveChat({ id: snap.id, ...snap.data(), isSelf, chatId: pendingChatId });
                } else {
                  setActiveChat({ id: friendId, ign: isSelf ? 'You' : 'User', isSelf, chatId: pendingChatId });
                }
              }).catch(() => {
                setActiveChat({ id: friendId, ign: isSelf ? 'You' : 'User', isSelf, chatId: pendingChatId });
              });
            }
          }).catch(() => {
            setActiveChat({ id: friendId, ign: isSelf ? 'You' : 'User', isSelf, chatId: pendingChatId });
          }).finally(() => {
            setPendingChatId(null);
          });
        }
      } else {
        setPendingChatId(null);
      }
    }
  }, [pendingChatId, friends, user?.id, authUser?.id]);

  useEffect(() => {
    let isMounted = true;
    let channel = null;
    let fetchIdCounter = 0;
    let debounceTimer = null;

    const currentUserId = user?.id || authUser?.id;
    if (!currentUserId) {
      setLoading(false);
      return;
    }

    const baseMyIds = [
      currentUserId,
      user?.id,
      user?.auth_id,
      authUser?.id,
      authUser?.auth_id,
      user?.unique_id,
      authUser?.unique_id,
      (currentUserId === '68ee96b7cabd2c2d7af587d1' ? 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' : null),
      (currentUserId === 'UU2CSKxa59ScOl9A2aSm5GsDMEX2' ? '68ee96b7cabd2c2d7af587d1' : null)
    ].filter(Boolean);
    let myIds = Array.from(new Set(baseMyIds));
    let siblingAliasesResolved = false;

    let cachedFriendships = [];

    const fetchAllChatsAndFriends = async (friendshipRels = cachedFriendships) => {
      if (!isMounted) return;
      const fetchId = ++fetchIdCounter;
      try {
        // Dynamically include sibling user rows sharing the same auth_id / email (e.g. legacy + migrated rows)
        if (!siblingAliasesResolved) {
          siblingAliasesResolved = true;
          try {
            const authAlias = user?.auth_id || authUser?.id;
            const emailAlias = (user?.email || authUser?.email || '').trim().toLowerCase();
            if (authAlias || emailAlias) {
              let siblingQuery = supabase.from('users').select('id, auth_id, unique_id');
              if (authAlias && emailAlias) {
                siblingQuery = siblingQuery.or(`auth_id.eq.${authAlias},email.ilike.${emailAlias}`);
              } else if (authAlias) {
                siblingQuery = siblingQuery.eq('auth_id', authAlias);
              } else {
                siblingQuery = siblingQuery.ilike('email', emailAlias);
              }
              const { data: siblingRows } = await siblingQuery.limit(10);
              if (Array.isArray(siblingRows)) {
                const expanded = new Set(myIds);
                siblingRows.forEach((row) => {
                  if (row?.id) expanded.add(row.id);
                  if (row?.auth_id) expanded.add(row.auth_id);
                  if (row?.unique_id) expanded.add(row.unique_id);
                });
                myIds = Array.from(expanded);
              }
            }
          } catch (_) {}
        }
        // 1. Fetch direct_chats directly from Supabase for all participant IDs
        const orConditions = myIds.flatMap(uid => [
          `id.ilike.%${uid}%`,
          `participants.cs.["${uid}"]`
        ]).join(',');

        const { data: directChatsData, error: chatsErr } = await supabase
          .from('direct_chats')
          .select('*')
          .or(orConditions)
          .order('last_message_timestamp', { ascending: false });

        if (!isMounted) return;

        const chatsList = directChatsData || [];

        // 2. Extract friend IDs from friendships (Realtime + Direct Supabase)
        const friendIdMap = new Map();
        (friendshipRels || []).forEach(rel => {
          const fid = myIds.includes(rel.user_id) ? rel.friend_id : rel.user_id;
          if (fid && !friendIdMap.has(fid)) {
            friendIdMap.set(fid, rel);
          }
        });

        try {
          const { data: supaFriends } = await supabase
            .from('friendships')
            .select('*')
            .or(myIds.map(uid => `user_id.eq.${uid},friend_id.eq.${uid}`).join(','))
            .eq('status', 'accepted');
          (supaFriends || []).forEach(rel => {
            const fid = myIds.includes(rel.user_id) ? rel.friend_id : rel.user_id;
            if (fid && !friendIdMap.has(fid)) {
              friendIdMap.set(fid, rel);
            }
          });
        } catch (fErr) {}

        // 3. Extract participant IDs from direct_chats and index by BOTH raw ID and canonical user ID
        const chatOtherUserMap = new Map();
        chatsList.forEach(chat => {
          let otherUserId = (chat.participants || []).find(pid => !myIds.includes(pid));
          if (!otherUserId) {
            const parts = (chat.id || '').replace(/^direct_/, '').split('_');
            if (parts.length === 2 && (parts[0] === parts[1] || (myIds.includes(parts[0]) && myIds.includes(parts[1])))) {
              otherUserId = currentUserId || parts[0]; // Self-chat
            } else {
              otherUserId = parts.find(pid => !myIds.includes(pid)) || parts[0];
            }
          }
          if (otherUserId) {
            const canonicalOther = getCanonicalUserId(otherUserId) || otherUserId;
            const existing = chatOtherUserMap.get(canonicalOther);
            const chatTime = chat.last_message_timestamp ? new Date(chat.last_message_timestamp).getTime() : 0;
            const existingTime = existing?.last_message_timestamp ? new Date(existing.last_message_timestamp).getTime() : 0;

            if (!existing || chatTime >= existingTime) {
              chatOtherUserMap.set(canonicalOther, chat);
              chatOtherUserMap.set(otherUserId, chat);
            } else {
              if (!chatOtherUserMap.has(otherUserId)) {
                chatOtherUserMap.set(otherUserId, existing);
              }
            }
          }
        });

        // Combined set of all target users to display
        const allTargetUserIds = Array.from(new Set([
          ...chatOtherUserMap.keys(),
          ...friendIdMap.keys()
        ])).filter(Boolean);

        if (allTargetUserIds.length === 0) {
          if (isMounted) {
            setFriends([]);
            setLoading(false);
          }
          return;
        }

        // 4. Batch-fetch user profiles from Supabase in chunks of 20
        const usersMap = new Map();
        let usersFetchOk = true;
        const chunks = [];
        for (let i = 0; i < allTargetUserIds.length; i += 20) {
          chunks.push(allTargetUserIds.slice(i, i + 20));
        }

        await Promise.all(chunks.map(async (chunk) => {
          try {
            const cleanChunk = chunk.map(id => id.replace(/[(),]/g, ''));
            const { data: uData, error: uErr } = await supabase
              .from('users')
              .select('id, auth_id, ign, full_name, avatar_url, activity_status, last_active, unique_id, game_uid')
              .or(`id.in.(${cleanChunk.join(',')}),auth_id.in.(${cleanChunk.join(',')}),unique_id.in.(${cleanChunk.join(',')})`);
            if (uErr) usersFetchOk = false;
            
            (uData || []).forEach(u => {
              if (u.id) usersMap.set(u.id, u);
            });
            (uData || []).forEach(u => {
              if (u.auth_id && !usersMap.has(u.auth_id)) usersMap.set(u.auth_id, u);
              if (u.unique_id && !usersMap.has(u.unique_id)) usersMap.set(u.unique_id, u);
              if (u.game_uid && !usersMap.has(u.game_uid)) usersMap.set(u.game_uid, u);
            });
          } catch (e) {
            usersFetchOk = false;
            console.error("Error fetching user chunk:", e);
          }
        }));

        if (!isMounted) return;

        // 4b. Batch-fetch latest outgoing message delivery/read status from group_chat_messages
        const allPossibleDirectChatIds = [];
        allTargetUserIds.forEach(targetId => {
          const chatDoc = chatOtherUserMap.get(targetId);
          if (chatDoc?.id) allPossibleDirectChatIds.push(chatDoc.id);
          const targetUser = usersMap.get(targetId);
          const targetAliases = Array.from(new Set([
            targetId,
            targetUser?.id,
            targetUser?.auth_id
          ].filter(Boolean)));

          myIds.forEach(myId => {
            targetAliases.forEach(tId => {
              allPossibleDirectChatIds.push(`direct_${[myId, tId].sort().join('_')}`);
              allPossibleDirectChatIds.push(`direct_${myId}_${tId}`);
              allPossibleDirectChatIds.push(`direct_${tId}_${myId}`);
            });
          });
        });
        const uniqueOutgoingChatIds = Array.from(new Set(allPossibleDirectChatIds.filter(Boolean)));

        const latestMsgStatusMap = new Map();
        if (uniqueOutgoingChatIds.length > 0) {
          try {
            const { data: latestMsgs } = await supabase
              .from('group_chat_messages')
              .select('id, group_id, user_id, is_read, delivery_status, is_delivered, created_at')
              .in('group_id', uniqueOutgoingChatIds)
              .order('created_at', { ascending: false })
              .limit(300);

            (latestMsgs || []).forEach(m => {
              if (m.group_id) {
                const isSentByMe = myIds.includes(m.user_id);
                if (isSentByMe && !latestMsgStatusMap.has(m.group_id)) {
                  const isDelivered = Boolean(m.is_delivered === true || m.delivery_status === 'delivered' || m.delivery_status === 'read' || m.is_read === true);
                  const isRead = Boolean(m.is_read === true || m.delivery_status === 'read');
                  latestMsgStatusMap.set(m.group_id, {
                    is_read: isRead,
                    delivery_status: m.delivery_status || (isRead ? 'read' : (isDelivered ? 'delivered' : 'sent')),
                    is_delivered: isDelivered,
                    created_at: m.created_at,
                    message: m.message
                  });
                }
              }
            });
          } catch (e) {
            console.warn("Error fetching latest message status:", e);
          }
        }

        // 5. Compile unified friends & chats list (Deduplicated and strictly real users only)
        const seenCanonicalUsers = new Set();
        const compiled = [];

        allTargetUserIds.forEach(targetId => {
          const canonicalTarget = getCanonicalUserId(targetId) || targetId;
          const chatDoc = chatOtherUserMap.get(targetId) || chatOtherUserMap.get(canonicalTarget);
          const rel = friendIdMap.get(targetId) || friendIdMap.get(canonicalTarget);
          const otherUser = usersMap.get(targetId) || usersMap.get(canonicalTarget);

          // Skip phantom / deleted users with no record in public.users
          if (!otherUser && !rel) return;
          if (!otherUser && usersFetchOk) return;
          if (!otherUser && /^\d+$/.test(targetId)) return;

          const resolvedUser = otherUser || {
            id: targetId,
            ign: rel?.friend_ign || rel?.friend_name || (targetId.startsWith('BH') ? targetId : 'Player'),
            full_name: rel?.friend_name || rel?.friend_ign || 'Player',
            avatar_url: rel?.friend_avatar || '',
            activity_status: 'Offline'
          };

          const isSelf = Boolean(
            myIds.includes(targetId) ||
            (resolvedUser?.id && myIds.includes(resolvedUser.id)) ||
            (resolvedUser?.auth_id && myIds.includes(resolvedUser.auth_id)) ||
            (currentUserId && (targetId === currentUserId || resolvedUser?.id === currentUserId))
          );
          // Canonical key deduplication (prevents self-chat or same friend having 2 rows)
          const canonicalKey = isSelf ? '__BH_SELF_CHAT__' : (resolvedUser.id || targetId);
          if (seenCanonicalUsers.has(canonicalKey)) return;
          seenCanonicalUsers.add(canonicalKey);

          // Skip if dummy admin broadcast to non-friend
          const ignUpper = String(resolvedUser.ign || '').toUpperCase();
          if (ignUpper === 'ADMIN' && !isSelf && !rel) return;

          const chatId = chatDoc?.id || `direct_${[currentUserId, targetId].sort().join('_')}`;

          const deletedSet = new Set([
            ...(JSON.parse(localStorage.getItem(`bh_deleted_chats_${currentUserId}`) || '[]')),
            ...(user?.deleted_direct_chats || [])
          ]);
          if (deletedSet.has(chatId) || deletedSet.has(targetId)) return;

          const unreadCount = chatDoc ? (
            chatDoc[`unread_count_${currentUserId}`] !== undefined && chatDoc[`unread_count_${currentUserId}`] !== null
              ? Number(chatDoc[`unread_count_${currentUserId}`])
              : (!myIds.includes(chatDoc.last_message_sender_id) ? Number(chatDoc.unread_count || 0) : 0)
          ) : 0;

          const targetAliases = Array.from(new Set([
            targetId,
            canonicalTarget,
            resolvedUser?.id,
            resolvedUser?.auth_id,
            chatDoc?.participants?.find(p => !myIds.includes(p))
          ].filter(Boolean)));

          const candidateIds = new Set([chatId, chatDoc?.id].filter(Boolean));
          myIds.forEach(myId => {
            targetAliases.forEach(tId => {
              candidateIds.add(`direct_${[myId, tId].sort().join('_')}`);
              candidateIds.add(`direct_${myId}_${tId}`);
              candidateIds.add(`direct_${tId}_${myId}`);
              candidateIds.add(getCanonicalDirectChatKey(myId, tId));
            });
          });
          const candidateIdsArr = Array.from(candidateIds).filter(Boolean);

          let lastMessage = chatDoc?.last_message || null;
          let lastMessageTime = chatDoc?.last_message_timestamp || null;
          let lastMessageSenderId = chatDoc?.last_message_sender_id || null;

          // Check localChatDB synchronous memory & disk store for any newer message
          const localMsgs = typeof localChatDB !== 'undefined' && typeof localChatDB.getSynchronousMessages === 'function'
            ? localChatDB.getSynchronousMessages(candidateIdsArr, 5, myIds)
            : [];
          const latestLocal = localMsgs.length > 0 ? localMsgs[localMsgs.length - 1] : null;

          if (latestLocal) {
            const localTime = new Date(latestLocal.created_at || latestLocal.created_date || 0).getTime();
            const docTime = lastMessageTime ? new Date(lastMessageTime).getTime() : 0;
            if (localTime > docTime) {
              lastMessage = latestLocal.message || lastMessage;
              lastMessageTime = latestLocal.created_at || latestLocal.created_date || lastMessageTime;
              lastMessageSenderId = latestLocal.user_id || latestLocal.sender_id || lastMessageSenderId;
            }
          }

          const isMe = Boolean(lastMessageSenderId && (myIds.includes(lastMessageSenderId) || lastMessageSenderId === currentUserId));
          let lastMessageIsRead = false;
          let lastMessageIsDelivered = false;

          if (isSelf) {
            lastMessageIsRead = true;
            lastMessageIsDelivered = true;
          } else if (isMe) {
            let serverStatus = null;
            for (const cid of candidateIdsArr) {
              if (latestMsgStatusMap.has(cid)) {
                const st = latestMsgStatusMap.get(cid);
                const stTime = new Date(st.created_at || 0).getTime();
                const curTime = serverStatus?.created_at ? new Date(serverStatus.created_at).getTime() : 0;
                if (!serverStatus || stTime > curTime) {
                  serverStatus = st;
                }
              }
            }

            let activeStatus = serverStatus;
            if (latestLocal && (myIds.includes(latestLocal.user_id) || myIds.includes(latestLocal.sender_id))) {
              const localTime = new Date(latestLocal.created_at || latestLocal.created_date || 0).getTime();
              const serverTime = serverStatus?.created_at ? new Date(serverStatus.created_at).getTime() : 0;
              if (localTime >= serverTime) {
                activeStatus = {
                  is_read: Boolean(latestLocal.is_read === true || latestLocal.delivery_status === 'read'),
                  is_delivered: Boolean(latestLocal.is_delivered === true || latestLocal.delivery_status === 'delivered' || latestLocal.delivery_status === 'read'),
                  delivery_status: latestLocal.delivery_status || (latestLocal.is_read ? 'read' : 'sent'),
                  created_at: latestLocal.created_at || latestLocal.created_date
                };
              }
            }

            const isRecipientOnline = Boolean((isPresenceOnline && isPresenceOnline(resolvedUser)) || isUserOnline(resolvedUser));

            // READ: Only true if delivery_status === 'read' or is_read === true on the active message
            lastMessageIsRead = Boolean(
              activeStatus && (activeStatus.is_read === true || activeStatus.delivery_status === 'read')
            );

            // DELIVERED: Read implies delivered; otherwise delivered if delivered flag or status is delivered
            if (lastMessageIsRead) {
              lastMessageIsDelivered = true;
            } else if (activeStatus) {
              lastMessageIsDelivered = Boolean(
                activeStatus.is_delivered === true ||
                activeStatus.delivery_status === 'delivered'
              );
            } else {
              lastMessageIsDelivered = false;
            }
          }

          compiled.push({
            canonicalKey,
            rel,
            friendId: targetId,
            chatId,
            isSelf,
            otherUser: resolvedUser,
            unreadCount,
            lastMessage,
            lastMessageTime,
            lastMessageSenderId,
            lastMessageIsRead,
            lastMessageIsDelivered
          });
        });

        // 6. Sort strictly by latest message time descending. For ties, use stable alphabetical ordering by display name, then unique ID (never presence!).
        compiled.sort((a, b) => {
          const timeA = a.lastMessageTime ? new Date(a.lastMessageTime).getTime() : 0;
          const timeB = b.lastMessageTime ? new Date(b.lastMessageTime).getTime() : 0;
          if (timeA !== timeB) return timeB - timeA;

          // Stable deterministic tie-breaker: display name
          const nameA = String(a.isSelf ? 'You' : (a.otherUser?.ign || a.otherUser?.full_name || a.friendId || '')).toLowerCase();
          const nameB = String(b.isSelf ? 'You' : (b.otherUser?.ign || b.otherUser?.full_name || b.friendId || '')).toLowerCase();
          const cmp = nameA.localeCompare(nameB);
          if (cmp !== 0) return cmp;

          return String(a.friendId || '').localeCompare(String(b.friendId || ''));
        });

        if (isMounted && fetchId === fetchIdCounter) {
          setFriends(prev => {
            if (!prev || prev.length === 0) return compiled;
            const isIdentical = prev.length === compiled.length && prev.every((item, idx) => {
              const c = compiled[idx];
              return item.chatId === c.chatId &&
                     item.lastMessage === c.lastMessage &&
                     item.lastMessageTime === c.lastMessageTime &&
                     item.unreadCount === c.unreadCount &&
                     item.lastMessageIsRead === c.lastMessageIsRead;
            });
            return isIdentical ? prev : compiled;
          });
          setLoading(false);
          try {
            localStorage.setItem("bh_messages_drawer_chats_cache_v4", JSON.stringify(compiled));
          } catch (e) {}
          if (typeof window !== "undefined") window.__MESSAGES_DRAWER_CHATS__ = compiled;

          // Background pre-warm top 6 conversations so tapping opens instantly with zero loading screen
          compiled.slice(0, 6).forEach(f => {
            if (f.chatId) prefetchChatMessages(f.chatId);
          });
        }
      } catch (err) {
        console.error("Error loading chats in MessagesDrawer:", err);
        if (isMounted && fetchId === fetchIdCounter) setLoading(false);
      }
    };

    // Immediate initial fetch & expose ref for manual refresh button
    fetchAllChatsAndFriendsRef.current = fetchAllChatsAndFriends;
    fetchAllChatsAndFriends();

    const debouncedFetch = (delay = 400) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (isMounted) fetchAllChatsAndFriends();
      }, delay);
    };

    // Optimistic 0ms update when user sends a message in any chat
    const handleMessageSent = (e) => {
      if (!isMounted) return;
      const detail = e.detail;
      if (!detail) return;
      const targetGroupId = detail.group_id || detail.chatId || detail.groupId;
      const recipientId = detail.recipient_id;
      const newMsgText = detail.message || '';
      const newTime = detail.created_at || new Date().toISOString();
      const senderId = detail.user_id || currentUserId;

      if (targetGroupId && !targetGroupId.startsWith('direct_')) {
        setGroups(prev => {
          if (!prev || prev.length === 0) return prev;
          const gIdx = prev.findIndex(g => g.id === targetGroupId);
          if (gIdx === -1) return prev;
          const targetGrp = { ...prev[gIdx] };
          let msgSnippet = (newMsgText || '').trim();
          if (detail.message_type === 'image') msgSnippet = '📷 Photo';
          else if (detail.message_type === 'video') msgSnippet = '🎥 Video';
          else if (detail.message_type === 'audio') msgSnippet = '🎤 Voice message';
          else if (detail.message_type === 'file') msgSnippet = '📎 File';
          targetGrp.last_message = msgSnippet;
          targetGrp.last_message_sender = 'You';
          targetGrp.last_message_time = newTime;
          targetGrp.unread_count = 0;
          if (gIdx === 0) {
            const copy = [...prev];
            copy[0] = targetGrp;
            return copy;
          }
          return [targetGrp, ...prev.slice(0, gIdx), ...prev.slice(gIdx + 1)];
        });
      }

      setFriends(prev => {
        if (!prev || prev.length === 0) return prev;
        const idx = prev.findIndex(f => 
          (targetGroupId && f.chatId === targetGroupId) ||
          (recipientId && (f.friendId === recipientId || f.otherUser?.id === recipientId || f.otherUser?.auth_id === recipientId))
        );
        if (idx === -1) {
          debouncedFetch(100);
          return prev;
        }

        const target = { ...prev[idx] };
        target.lastMessage = newMsgText;
        target.lastMessageTime = newTime;
        target.lastMessageSenderId = senderId;
        target.lastMessageIsRead = target.isSelf;
        target.lastMessageIsDelivered = target.isSelf;

        if (idx === 0) {
          const copy = [...prev];
          copy[0] = target;
          return copy;
        }

        // Shift target to top smoothly; leave ALL other friends untouched in their exact order
        return [target, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
      });

      // Background debounced sync to reconcile with DB after Supabase upsert completes
      debouncedFetch(600);
    };

    // Optimistic update when direct_chats updates via WebSocket or custom event
    const handleDirectChatUpdate = (updatedChat) => {
      if (!isMounted || !updatedChat || !updatedChat.id) return;
      const isPart = (updatedChat.participants || []).some(p => myIds.includes(p)) || updatedChat.id.includes(currentUserId);
      if (!isPart) return;

      setFriends(prev => {
        if (!prev || prev.length === 0) return prev;
        const idx = prev.findIndex(f => f.chatId === updatedChat.id || (updatedChat.participants && updatedChat.participants.includes(f.friendId)));
        if (idx === -1) {
          debouncedFetch(200);
          return prev;
        }

        const existing = prev[idx];
        const newTimestamp = updatedChat.last_message_timestamp || existing.lastMessageTime;
        const unread = updatedChat[`unread_count_${currentUserId}`] !== undefined 
          ? Number(updatedChat[`unread_count_${currentUserId}`])
          : (!myIds.includes(updatedChat.last_message_sender_id) ? Number(updatedChat.unread_count || 0) : 0);

        const updatedItem = {
          ...existing,
          chatId: updatedChat.id,
          lastMessage: updatedChat.last_message !== undefined ? updatedChat.last_message : existing.lastMessage,
          lastMessageTime: newTimestamp,
          lastMessageSenderId: updatedChat.last_message_sender_id || existing.lastMessageSenderId,
          unreadCount: unread
        };

        if (idx === 0) {
          const copy = [...prev];
          copy[0] = updatedItem;
          return copy;
        }

        const topTime = prev[0]?.lastMessageTime ? new Date(prev[0].lastMessageTime).getTime() : 0;
        const itemTime = newTimestamp ? new Date(newTimestamp).getTime() : 0;

        if (itemTime >= topTime) {
          return [updatedItem, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
        } else {
          const copy = [...prev];
          copy[idx] = updatedItem;
          return copy;
        }
      });

      debouncedFetch(800);
    };

    // Optimistic update for incoming direct chat message
    const handleIncomingMessage = (e) => {
      if (!isMounted) return;
      const msg = e.detail;
      if (!msg) return;
      if (msg.group_id && msg.group_id.startsWith('direct_')) {
        const isMe = myIds.includes(msg.user_id);
        if (!isMe) {
          setFriends(prev => {
            if (!prev || prev.length === 0) return prev;
            const idx = prev.findIndex(f => f.chatId === msg.group_id || f.friendId === msg.user_id || f.otherUser?.id === msg.user_id);
            if (idx === -1) {
              debouncedFetch(150);
              return prev;
            }

            const target = { ...prev[idx] };
            target.lastMessage = msg.message || target.lastMessage;
            target.lastMessageTime = msg.created_at || new Date().toISOString();
            target.lastMessageSenderId = msg.user_id;
            target.unreadCount = (target.unreadCount || 0) + 1;

            if (idx === 0) {
              const copy = [...prev];
              copy[0] = target;
              return copy;
            }

            return [target, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
          });
        }
      }
      debouncedFetch(500);
    };

    // Optimistic unread clearance on chat read
    const handleChatRead = (e) => {
      if (!isMounted) return;
      const { chatId } = e.detail || {};
      if (!chatId) return;
      setFriends(prev => prev.map(f => (f.chatId === chatId ? { ...f, unreadCount: 0 } : f)));
      setGroups(prev => prev.map(g => (g.id === chatId ? { ...g, unread_count: 0 } : g)));
    };

    // Listen to friendships in Firestore
    let sentRels = [];
    let recvRels = [];

    const checkCombine = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        cachedFriendships = [...sentRels, ...recvRels];
        fetchAllChatsAndFriends(cachedFriendships);
      }, 250);
    };

    let unsubSent = () => {};
    let unsubRecv = () => {};

    try {
      const qSent = query(collection(db, 'friendships'), where('user_id', '==', currentUserId), where('status', '==', 'accepted'));
      unsubSent = onSnapshot(qSent, (snap) => {
        sentRels = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        checkCombine();
      }, (e) => console.warn("friendships qSent:", e));

      const qRecv = query(collection(db, 'friendships'), where('friend_id', '==', currentUserId), where('status', '==', 'accepted'));
      unsubRecv = onSnapshot(qRecv, (snap) => {
        recvRels = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        checkCombine();
      }, (e) => console.warn("friendships qRecv:", e));
    } catch (e) {
      console.warn("Friendships listener setup error:", e);
    }

    // Realtime subscription on Supabase direct_chats and group_chat_messages
    channel = supabase.channel(`messages-drawer-chats-${currentUserId}-${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_chats' }, (payload) => {
        if (payload?.new) {
          handleDirectChatUpdate(payload.new);
        } else {
          debouncedFetch(300);
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => {
        debouncedFetch(300);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_chat_messages' }, () => {
        debouncedFetch(500);
      })
      .subscribe();

    const handleDirectChatUpdatedEvent = (e) => {
      if (e.detail) handleDirectChatUpdate(e.detail);
    };

    const handleAppRefreshEvent = () => {
      debouncedFetch(100);
    };

    window.addEventListener('chatRead', handleChatRead);
    window.addEventListener('bh_message_sent', handleMessageSent);
    window.addEventListener('bh_direct_chat_updated', handleDirectChatUpdatedEvent);
    window.addEventListener('bh_incoming_message', handleIncomingMessage);
    window.addEventListener('bh_app_refresh', handleAppRefreshEvent);

    // Interval safety net every 20 seconds
    const interval = setInterval(() => {
      if (isMounted) fetchAllChatsAndFriends();
    }, 20000);

    return () => {
      isMounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(interval);
      unsubSent();
      unsubRecv();
      window.removeEventListener('chatRead', handleChatRead);
      window.removeEventListener('bh_message_sent', handleMessageSent);
      window.removeEventListener('bh_direct_chat_updated', handleDirectChatUpdatedEvent);
      window.removeEventListener('bh_incoming_message', handleIncomingMessage);
      window.removeEventListener('bh_app_refresh', handleAppRefreshEvent);
      if (channel) supabase.removeChannel(channel);
    };
  }, [open, user?.id, user?.auth_id, authUser?.id, authUser?.auth_id]);

  // Standard chat timestamp: Today -> "01:39 am", Yesterday -> "Yesterday", This week -> "Mon", Older -> "29/09/26"
  const formatChatTimestamp = (timestamp) => {
    if (!timestamp) return null;
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return null;

    const now = new Date();

    const toDateParts = (date) => {
      try {
        const formatter = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
          weekday: 'short'
        });
        const parts = formatter.formatToParts(date);
        const map = {};
        parts.forEach(p => { map[p.type] = p.value; });
        return map;
      } catch (e) {
        let h = date.getHours();
        const m = date.getMinutes().toString().padStart(2, '0');
        const ampm = h >= 12 ? 'pm' : 'am';
        h = h % 12 || 12;
        return {
          year: date.getFullYear().toString(),
          month: (date.getMonth() + 1).toString().padStart(2, '0'),
          day: date.getDate().toString().padStart(2, '0'),
          hour: h.toString().padStart(2, '0'),
          minute: m,
          dayPeriod: ampm,
          weekday: date.toLocaleDateString('en-US', { weekday: 'short' })
        };
      }
    };

    const dParts = toDateParts(d);
    const nowParts = toDateParts(now);

    const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const yParts = toDateParts(yesterdayDate);

    // 1. Same day -> "01:39 am" (12-hour with leading zero and lowercase am/pm)
    if (dParts.year === nowParts.year && dParts.month === nowParts.month && dParts.day === nowParts.day) {
      const period = (dParts.dayPeriod || 'am').toLowerCase();
      const hour = (dParts.hour || '12').padStart(2, '0');
      const minute = dParts.minute || '00';
      return `${hour}:${minute} ${period}`;
    }

    // 2. Yesterday -> "Yesterday"
    if (dParts.year === yParts.year && dParts.month === yParts.month && dParts.day === yParts.day) {
      return 'Yesterday';
    }

    // 3. Within last 6 days -> "Mon", "Tue", etc.
    const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays >= 1 && diffDays < 7) {
      return dParts.weekday || 'Mon';
    }

    // 4. Older -> "DD/MM/YY" (e.g. 29/09/26)
    const shortYear = dParts.year ? dParts.year.slice(-2) : '26';
    return `${dParts.day}/${dParts.month}/${shortYear}`;
  };

  const formatLastMessagePreview = (msg, isMe = false) => {
    if (!msg) return "Tap to start chatting...";
    let preview = msg;
    const lower = String(msg).toLowerCase();
    if (lower.includes('removed by admin') || lower.includes('this message was deleted') || lower.includes('you deleted this message') || lower.includes('message deleted') || String(msg).includes('🚫')) {
      return isMe ? '🚫 You deleted this message' : '🚫 This message was deleted';
    }
    if (msg.startsWith('https://res.cloudinary.com/')) {
       if (msg.includes('/image/')) preview = '🖼️ Photo';
       else if (msg.includes('/video/')) preview = '🎥 Video';
       else if (msg.includes('/raw/')) preview = '📄 Document';
       else preview = '📎 Media';
    } else if (msg.includes('::')) {
       preview = '📄 Document';
    } else if (msg.startsWith('http://') || msg.startsWith('https://')) {
       preview = '🔗 Link';
    }
    return isMe ? `You: ${preview}` : preview;
  };

  const filteredFriends = !searchQuery.trim() 
    ? friends.filter(f => f.lastMessage || f.isSelf) 
    : friends.filter(f => {
        const q = searchQuery.toLowerCase().trim();
        const name = (f.otherUser?.ign || f.otherUser?.full_name || f.rel?.friend_ign || f.rel?.friend_name || '').toLowerCase();
        const uid = (f.otherUser?.unique_id || f.otherUser?.game_uid || '').toLowerCase();
        return name.includes(q) || uid.includes(q);
      });

  const filteredGroups = !searchQuery.trim() ? groups : groups.filter(g => {
    const q = searchQuery.toLowerCase().trim();
    const name = (g.name || '').toLowerCase();
    const tag = (g.tag || '').toLowerCase();
    return name.includes(q) || tag.includes(q);
  });

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {children}
      </SheetTrigger>
      
      <SheetContent 
        side="right" 
        className="fixed inset-y-0 right-0 w-full sm:w-[460px] sm:max-w-md h-full bg-black border-l border-white/10 p-0 flex flex-col gap-0 overflow-hidden [&>button]:hidden shadow-2xl z-[600] pointer-events-auto"
      >
        {/* 1. Header Bar: WhatsApp-style Selection Action Bar or Standard Header */}
        {isSelectionMode ? (
          <motion.div 
            initial={{ opacity: 0, y: -6 }} 
            animate={{ opacity: 1, y: 0 }} 
            className="h-14 bg-zinc-900 border-b border-white/10 px-4 flex items-center justify-between shrink-0 relative z-30 select-none shadow-md"
          >
            {/* Left: Close Selection Button + Selected Count */}
            <div className="flex items-center gap-3.5">
              <button 
                type="button"
                onClick={clearSelection}
                className="w-9 h-9 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                title="Cancel selection"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="flex items-baseline gap-1.5">
                <span className="text-base font-bold text-white tracking-wide">
                  {selectedChatIds.size}
                </span>
                <span className="text-xs text-zinc-400 font-medium">selected</span>
              </div>
            </div>

            {/* Right: Selection Action Buttons (Mute, Delete, More) */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleMuteSelected}
                className="w-9 h-9 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                title={areAllSelectedMuted ? "Unmute notifications" : "Mute notifications"}
              >
                {areAllSelectedMuted ? (
                  <Volume2 className="w-4 h-4 text-[#00e676]" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={handleDeleteSelected}
                className="w-9 h-9 rounded-full bg-zinc-800 hover:bg-red-500/20 text-red-400 hover:text-red-300 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                title="Delete selected"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="w-9 h-9 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                    title="More options"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 bg-zinc-900 border border-zinc-800 text-white shadow-2xl z-[99999]">
                  <DropdownMenuItem onClick={handleSelectAll} className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium">
                    <Check className="w-4 h-4 text-[#00e676]" />
                    <span>Select all</span>
                  </DropdownMenuItem>
                  {activeTab === 'direct' && (
                    <DropdownMenuItem onClick={handleClearMessagesSelected} className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium">
                      <Eraser className="w-4 h-4 text-zinc-400" />
                      <span>Clear messages</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </motion.div>
        ) : (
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

          {/* Middle: Title ("CHATS") & Sliding Search Bar expanding from Search Button towards the Left */}
          <div className="flex-1 relative flex items-center h-full mx-2 overflow-hidden">
            {/* Base "CHATS" Title: Swept over & erased as search bar slides from right to left */}
            <div 
              className="flex items-center gap-2 select-none"
              style={{
                opacity: isSearchOpen ? 0 : 1,
                transform: isSearchOpen ? 'translateX(-8px)' : 'translateX(0px)',
                transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
                pointerEvents: isSearchOpen ? 'none' : 'auto'
              }}
            >
              <ChatsIcon className="w-5 h-5 text-[#F35F03] shrink-0" />
              <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight">
                CHATS
              </h2>
            </div>

            {/* Sliding Search Bar: Expands from Search Button (Right) to the Left, sweeping over and erasing "CHATS" */}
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
                placeholder={activeTab === 'direct' ? "Search chats..." : "Search groups..."}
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
              {activeTab === 'direct' ? `${filteredFriends.length} Chats` : `${filteredGroups.length} Groups`}
            </div>
          </div>
        </div>
        )}

        {/* 2. Unified Dual-Tabs (Flush directly under header at all times) */}
        <div className="flex items-center bg-black shrink-0 relative border-b border-white/[0.08] px-2">
          <div className="flex-1 grid grid-cols-2 relative">
            <button
              type="button"
              onClick={() => setActiveTab('direct')}
              className={`py-2 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                activeTab === 'direct'
                  ? 'text-white'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Chats
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('groups')}
              className={`py-2 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                activeTab === 'groups'
                  ? 'text-white'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Groups
            </button>

            {/* Pure GPU-accelerated active tab indicator bar */}
            <div 
              className="absolute -bottom-[1px] left-0 w-1/2 h-0.5 bg-[#F35F03] transition-transform duration-200 ease-out will-change-transform pointer-events-none"
              style={{
                transform: activeTab === 'direct' ? 'translateX(0%)' : 'translateX(100%)'
              }}
            />
          </div>

          {/* 3-Dot Options Button on the far right of the Groups line */}
          <div className="shrink-0 pl-1">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="w-8 h-8 rounded-full hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer active:scale-90"
                  title="Group options"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 bg-zinc-900 border border-zinc-800 text-white shadow-2xl z-[9999]">
                <DropdownMenuItem 
                  onClick={() => {
                    setCreateJoinTab('create');
                    setIsCreateJoinOpen(true);
                  }}
                  className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium"
                >
                  <Plus className="w-4 h-4 text-[#F35F03]" />
                  <span>Create New Group</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-white/10" />
                <DropdownMenuItem 
                  onClick={() => {
                    setCreateJoinTab('join');
                    setIsCreateJoinOpen(true);
                  }}
                  className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium"
                >
                  <Hash className="w-4 h-4 text-[#F35F03]" />
                  <span>Join with Code / QR</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* 4. Tab Content (Direct Chats List OR Groups List) - Option 2: Ultra-Clean Seamless (Telegram / iOS Style) */}
        {activeTab === 'direct' ? (
          pendingChatId ? (
            <div className="flex-1 flex flex-col h-full overflow-hidden bg-black">
              <ChatSkeletonLoader onClose={() => setPendingChatId(null)} />
            </div>
          ) : (
            /* Direct Friend List */
            <div className="flex-1 overflow-y-auto scrollbar-none bg-black relative">
              {loading ? (
                <>
                  {[1, 2, 3, 4, 5, 6].map(i => (
                    <div key={i} className="px-4 py-3 flex items-center gap-3.5 animate-pulse">
                      <div className="w-12 h-12 bg-zinc-900 rounded-full shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 bg-zinc-900 rounded w-1/3" />
                        <div className="h-3 bg-zinc-900/60 rounded w-1/2" />
                      </div>
                    </div>
                  ))}
                </>
              ) : filteredFriends.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                  <div className="w-14 h-14 rounded-full bg-zinc-900/90 border border-white/10 flex items-center justify-center mb-3">
                    <ChatsIcon className="w-6 h-6 text-zinc-500" />
                  </div>
                  <p className="font-bold text-white text-sm mb-1">
                    {searchQuery ? "No chats match your search" : "No chats yet"}
                  </p>
                  <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                    {searchQuery ? "Try searching with another IGN or UID." : "Start a conversation with tournament players or friends!"}
                  </p>
                </div>
              ) : (
                filteredFriends.map((f) => {
                  const currentUserId = user?.id || authUser?.id;
                  const isSelf = Boolean(
                    f.isSelf ||
                    (f.friendId && myIds.includes(f.friendId)) ||
                    (f.otherUser?.id && myIds.includes(f.otherUser.id)) ||
                    (f.otherUser?.auth_id && myIds.includes(f.otherUser.auth_id)) ||
                    (currentUserId && (f.friendId === currentUserId || f.otherUser?.id === currentUserId))
                  );
                  const isMe = !isSelf && (Number(f.unreadCount || 0) === 0) && Boolean(
                    f.lastMessageSenderId && (myIds.includes(f.lastMessageSenderId) || f.lastMessageSenderId === currentUserId)
                  );
                  const displayName = isSelf ? 'You' : (f.otherUser?.ign || f.otherUser?.full_name || 'User');
                  const formattedTime = formatChatTimestamp(f.lastMessageTime);
                  const messageSnippet = formatLastMessagePreview(f.lastMessage, isMe);
                  const isMuted = Boolean(
                    (mutedChatsMap[f.chatId] && mutedChatsMap[f.chatId] > Date.now()) ||
                    (mutedChatsMap[f.friendId] && mutedChatsMap[f.friendId] > Date.now()) ||
                    (f.otherUser?.id && mutedChatsMap[f.otherUser.id] && mutedChatsMap[f.otherUser.id] > Date.now())
                  );

                  const isSelected = selectedChatIds.has(f.chatId);

                  return (
                    <div 
                      key={f.canonicalKey || f.chatId || f.friendId} 
                      onClick={(e) => {
                        const timeSinceLP = Date.now() - (lastLongPressTimeRef.current || 0);
                        if (justLongPressedIdRef.current === f.chatId || timeSinceLP < 900 || isLongPressTriggered.current) {
                          e?.preventDefault?.();
                          e?.stopPropagation?.();
                          justLongPressedIdRef.current = null;
                          return;
                        }
                        if (isSelectionMode) {
                          toggleSelectChat(f.chatId);
                          return;
                        }
                        const targetFriend = {
                          ...(f.otherUser || {}),
                          id: f.friendId,
                          chatId: f.chatId,
                          ign: f.otherUser?.ign || f.rel?.friend_ign || f.rel?.friend_name || 'User',
                          full_name: f.otherUser?.full_name || f.rel?.friend_name || '',
                          avatar_url: f.otherUser?.avatar_url || f.rel?.friend_avatar || '',
                          activity_status: f.otherUser?.activity_status || 'Offline',
                          isSelf: isSelf
                        };
                        setActiveChat(targetFriend);
                      }}
                      onTouchStart={(e) => handleTouchStart(f.chatId, e)}
                      onTouchMove={handleTouchMove}
                      onTouchEnd={handleTouchEnd}
                      onMouseDown={(e) => { if (e.button === 0) handleTouchStart(f.chatId, e); }}
                      onMouseMove={handleTouchMove}
                      onMouseUp={handleTouchEnd}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const timeSinceLP = Date.now() - (lastLongPressTimeRef.current || 0);
                        if (justLongPressedIdRef.current === f.chatId || timeSinceLP < 900 || isLongPressTriggered.current) return;
                        toggleSelectChat(f.chatId);
                      }}
                      onPointerEnter={() => { if (f.chatId) prefetchChatMessages(f.chatId); }}
                      className={`w-full px-4 py-3 flex items-center gap-3.5 transition-colors cursor-pointer select-none group ${
                        isSelected 
                          ? 'bg-[#00e676]/15 border-l-2 border-[#00e676]' 
                          : 'hover:bg-white/[0.04] active:bg-white/[0.08]'
                      }`}
                    >
                      <div 
                        className="relative shrink-0 cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectChat(f.chatId);
                        }}
                        title="Select chat"
                      >
                        <Avatar className="w-12 h-12 rounded-full border-0 ring-0 shadow-none overflow-hidden">
                          <AvatarImage src={isSelf ? '' : f.otherUser?.avatar_url} className="object-cover w-full h-full" />
                          <AvatarFallback className={`${isSelf ? 'bg-[#e65100]' : getAvatarBg(displayName)} text-white font-bold ${isSelf ? 'text-sm font-black' : 'text-lg'} border-0 select-none`}>
                            {isSelf ? 'BH' : (displayName?.[0]?.toUpperCase() || 'U')}
                          </AvatarFallback>
                        </Avatar>
                        {isSelected ? (
                          <div className="absolute inset-0 bg-[#00e676] rounded-full flex items-center justify-center z-10 shadow-md animate-in zoom-in-75 duration-150">
                            <Check className="w-6 h-6 text-black stroke-[3]" />
                          </div>
                        ) : (
                          !isSelf && (isPresenceOnline(f.otherUser) || isUserOnline(f.otherUser)) && (
                            <div className="absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-black bg-[#00e676]" />
                          )
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        {/* Top Row: Name on Left, Timestamp pinned strictly at Top-Right */}
                        <div className="flex justify-between items-baseline mb-1">
                          {isSelf ? (
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="font-bold text-white truncate text-[14.5px] leading-tight">You</span>
                              <span className="text-[12px] text-zinc-400 font-normal shrink-0">(Message yourself)</span>
                            </div>
                          ) : (
                            <p className="font-bold text-white truncate text-[14.5px] leading-tight">
                              {displayName}
                            </p>
                          )}
                          <div className="flex items-center gap-1.5 shrink-0 ml-2">
                            {isMuted && (
                              <BellOff className="w-3.5 h-3.5 text-zinc-500 shrink-0" title="Notifications muted" />
                            )}
                            {formattedTime && (
                              <span className={`text-[11.5px] font-normal tracking-tight ${f.unreadCount > 0 ? 'text-[#00e676] font-medium' : 'text-zinc-500'}`}>
                                {formattedTime}
                              </span>
                            )}
                          </div>
                        </div>
                        {/* Bottom Row: Message snippet on Left, Unread badge on Right */}
                        <div className="flex justify-between items-center gap-2">
                          {Boolean((f.friendId && typingMap.has(String(f.friendId))) || (f.otherUser?.id && typingMap.has(String(f.otherUser.id))) || (f.otherUser?.auth_id && typingMap.has(String(f.otherUser.auth_id)))) ? (
                            <p className="text-[12.5px] truncate flex-1 leading-snug text-[#25d366] font-medium italic flex items-center gap-1">
                              <span>typing</span>
                              <span className="inline-flex items-center gap-[2px] ml-0.5">
                                <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce [animation-delay:-0.3s]" />
                                <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce [animation-delay:-0.15s]" />
                                <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce" />
                              </span>
                            </p>
                          ) : (
                            <div className={`text-[12.5px] truncate flex-1 leading-snug flex items-center gap-1.5 ${f.unreadCount > 0 ? 'text-zinc-200 font-medium' : 'text-zinc-400'}`}>
                              {Boolean(String(f.lastMessage || '').toLowerCase().includes('missed')) ? (
                                <PhoneOff className="w-3.5 h-3.5 text-red-500 shrink-0 inline-block" title="Missed call" />
                              ) : Boolean(String(f.lastMessage || '').toLowerCase().includes('video call')) ? (
                                <Video className="w-3.5 h-3.5 text-emerald-400 shrink-0 inline-block" title="Video call" />
                              ) : Boolean(String(f.lastMessage || '').toLowerCase().includes('audio call') || String(f.lastMessage || '').toLowerCase().includes('voice call')) ? (
                                <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0 inline-block" title="Audio call" />
                              ) : (Boolean(String(f.lastMessage || '').toLowerCase().includes('deleted')) || Boolean(String(f.lastMessage || '').includes('🚫')) || Boolean(messageSnippet.includes('deleted')) || Boolean(messageSnippet.includes('🚫'))) ? (
                                null
                              ) : (
                                isMe && (
                                  f.lastMessageIsRead ? (
                                    <CheckCheck className="w-4 h-4 text-[#53bdeb] shrink-0 inline-block stroke-[2.2]" title="Read" />
                                  ) : f.lastMessageIsDelivered ? (
                                    <CheckCheck className="w-4 h-4 text-zinc-400 shrink-0 inline-block stroke-[2.2]" title="Delivered" />
                                  ) : (
                                    <Check className="w-4 h-4 text-zinc-400 shrink-0 inline-block stroke-[2.2]" title="Sent" />
                                  )
                                )
                              )}
                              <span className="truncate">{messageSnippet.replace(/^You:\s*/, '')}</span>
                            </div>
                          )}
                          {f.unreadCount > 0 && (
                            <div className="min-w-[19px] h-[19px] px-1.5 rounded-full bg-[#00e676] flex items-center justify-center text-[10.5px] font-black text-black shrink-0 ml-2 shadow-sm">
                              {f.unreadCount}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 3-dots action menu for Direct Chat */}
                      <div className="shrink-0 ml-1" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-all opacity-70 hover:opacity-100 cursor-pointer active:scale-90"
                              title="Chat options"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52 bg-zinc-900 border border-zinc-800 text-white shadow-2xl z-[9999]">
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isMuted) {
                                  handleUnmuteChat(f.chatId, f.friendId);
                                } else {
                                  setMuteTarget({ id: f.chatId, secondaryId: f.friendId, name: displayName });
                                }
                              }}
                              className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium"
                            >
                              {isMuted ? (
                                <>
                                  <Volume2 className="w-4 h-4 text-[#00e676]" />
                                  <span>Unmute Notifications</span>
                                </>
                              ) : (
                                <>
                                  <VolumeX className="w-4 h-4 text-zinc-400" />
                                  <span>Mute Notifications</span>
                                </>
                              )}
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearDirectMessages(f);
                              }}
                              className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium"
                            >
                              <Eraser className="w-4 h-4 text-zinc-400" />
                              <span>Clear Messages</span>
                            </DropdownMenuItem>

                            <DropdownMenuSeparator className="bg-white/10" />

                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteDirectChat(f);
                              }}
                              className="flex items-center gap-2.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 cursor-pointer py-2.5 text-xs font-medium"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>Delete Chat</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  );
                })
              )}
              {/* WhatsApp-Style Floating New Chat Button */}
              <button
                type="button"
                onClick={() => setIsNewChatOpen(true)}
                className="fixed bottom-6 right-6 z-40 w-12 h-12 rounded-full bg-gradient-to-tr from-[#F35F03] to-[#ff7824] hover:from-[#e05602] hover:to-[#f35f03] text-white flex items-center justify-center shadow-2xl shadow-orange-500/40 border border-white/20 active:scale-90 transition-all cursor-pointer"
                title="Start New Chat"
              >
                <MessageSquarePlus className="w-5 h-5" />
              </button>
            </div>
          )
        ) : (
          /* Community Groups List - Option 2: Ultra-Clean Seamless (Telegram / iOS Style) */
          <div className="flex-1 overflow-y-auto scrollbar-none bg-black">
            {groupsLoading ? (
              <>
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className="px-4 py-3 flex items-center gap-3.5 animate-pulse">
                    <div className="w-12 h-12 bg-zinc-900 rounded-full shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-zinc-900 rounded w-1/3" />
                      <div className="h-3 bg-zinc-900/60 rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </>
            ) : filteredGroups.length === 0 ? (
              <div className="text-center py-16 px-4">
                <div className="w-14 h-14 rounded-full bg-zinc-900/90 border border-white/10 flex items-center justify-center mx-auto mb-3">
                  <Users className="w-6 h-6 text-zinc-500" />
                </div>
                <p className="text-white font-bold mb-1 text-sm">
                  {searchQuery ? "No groups match your search" : "No Groups Joined Yet"}
                </p>
                <p className="text-zinc-500 text-xs max-w-xs mx-auto mb-4 leading-relaxed">
                  {searchQuery ? "Try searching with a different group name." : "Create your private squad clan or join an existing community group."}
                </p>
                <button
                  type="button"
                  onClick={() => setIsCreateJoinOpen(true)}
                  className="px-4 py-2 bg-[#F35F03] hover:bg-[#d95302] text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-lg active:scale-95"
                >
                  Create or Join Group
                </button>
              </div>
            ) : (
              filteredGroups.map((group) => {
                const tagMatch = group.name?.match(/^\[(.*?)\]\s*(.*)$/);
                const displayTag = tagMatch ? tagMatch[1] : (group.tag || '');
                const displayName = tagMatch ? tagMatch[2] : group.name;
                const groupTime = group.last_message_time ? formatChatTimestamp(group.last_message_time) : null;
                const isGroupMuted = Boolean(
                  mutedChatsMap[group.id] && mutedChatsMap[group.id] > Date.now()
                );

                const isSelected = selectedChatIds.has(group.id);

                return (
                    <div 
                      key={group.id} 
                      onClick={(e) => {
                        const timeSinceLP = Date.now() - (lastLongPressTimeRef.current || 0);
                        if (justLongPressedIdRef.current === group.id || timeSinceLP < 900 || isLongPressTriggered.current) {
                          e?.preventDefault?.();
                          e?.stopPropagation?.();
                          justLongPressedIdRef.current = null;
                          return;
                        }
                        if (isSelectionMode) {
                          toggleSelectChat(group.id);
                          return;
                        }
                        try {
                          localStorage.setItem(`chat_read_${group.id}`, Date.now().toString());
                          window.dispatchEvent(new CustomEvent('chatRead', { detail: { chatId: group.id } }));
                        } catch (e) {}
                        setGroups(prev => prev.map(g => g.id === group.id ? { ...g, unread_count: 0 } : g));
                        setActiveGroupChat(group);
                      }}
                      onTouchStart={(e) => handleTouchStart(group.id, e)}
                      onTouchMove={handleTouchMove}
                      onTouchEnd={handleTouchEnd}
                      onMouseDown={(e) => { if (e.button === 0) handleTouchStart(group.id, e); }}
                      onMouseMove={handleTouchMove}
                      onMouseUp={handleTouchEnd}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const timeSinceLP = Date.now() - (lastLongPressTimeRef.current || 0);
                        if (justLongPressedIdRef.current === group.id || timeSinceLP < 900 || isLongPressTriggered.current) return;
                        toggleSelectChat(group.id);
                      }}
                      className={`w-full px-4 py-3 flex items-center gap-3.5 transition-colors cursor-pointer select-none group ${
                        isSelected 
                          ? 'bg-[#00e676]/15 border-l-2 border-[#00e676]' 
                          : 'hover:bg-white/[0.04] active:bg-white/[0.08]'
                      }`}
                    >
                      <div 
                        className="relative shrink-0 cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectChat(group.id);
                        }}
                        title="Select group"
                      >
                        <Avatar className="w-12 h-12 rounded-full border-0 ring-0 shadow-none overflow-hidden">
                          <AvatarImage src={group.dp} className="object-cover w-full h-full" />
                          <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-base border-0 select-none`}>
                            {displayName?.substring(0, 2).toUpperCase() || 'GP'}
                          </AvatarFallback>
                        </Avatar>
                        {isSelected && (
                          <div className="absolute inset-0 bg-[#00e676] rounded-full flex items-center justify-center z-10 shadow-md animate-in zoom-in-75 duration-150">
                            <Check className="w-6 h-6 text-black stroke-[3]" />
                          </div>
                        )}
                      </div>
                    <div className="flex-1 min-w-0">
                      {/* Top Row: Group Title on Left, Timestamp pinned strictly at Top-Right */}
                      <div className="flex justify-between items-baseline mb-1">
                        <div className="flex items-center gap-1.5 min-w-0 pr-2">
                          {displayTag && (
                            <span className="text-[10px] font-black text-[#F35F03] bg-[#F35F03]/10 border border-[#F35F03]/30 px-1.5 py-0.5 rounded shrink-0 leading-none">
                              {displayTag}
                            </span>
                          )}
                          <p className="font-bold text-white truncate text-[14.5px] leading-tight">
                            {displayName}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          {isGroupMuted && (
                            <BellOff className="w-3.5 h-3.5 text-zinc-500 shrink-0" title="Notifications muted" />
                          )}
                          {groupTime && (
                            <span className={`text-[11.5px] font-normal tracking-tight ${group.unread_count > 0 ? 'text-[#00e676] font-medium' : 'text-zinc-500'}`}>
                              {groupTime}
                            </span>
                          )}
                        </div>
                      </div>
                      {/* Bottom Row: Group snippet with latest message preview & unread badge */}
                      <div className="flex justify-between items-center gap-2">
                        {group.last_message ? (
                          <div className={`text-[12.5px] truncate flex-1 leading-snug flex items-center gap-1.5 ${group.unread_count > 0 ? 'text-zinc-200 font-medium' : 'text-zinc-400'}`}>
                            {group.last_message_sender === 'You' ? (
                              <CheckCheck className="w-4 h-4 text-zinc-400 shrink-0 inline-block stroke-[2.2]" title="Sent to group" />
                            ) : (
                              group.last_message_sender && (
                                <span className="font-semibold shrink-0 text-zinc-300">
                                  {group.last_message_sender.trim()}:
                                </span>
                              )
                            )}
                            <span className="truncate">{group.last_message}</span>
                          </div>
                        ) : (
                          <p className="text-[12px] truncate flex-1 leading-snug text-zinc-500 italic">
                            Tap to start chatting...
                          </p>
                        )}
                        {group.unread_count > 0 && (
                          <div className="min-w-[19px] h-[19px] px-1.5 rounded-full bg-[#00e676] flex items-center justify-center text-[10.5px] font-black text-black shrink-0 ml-2 shadow-sm">
                            {group.unread_count > 99 ? '99+' : group.unread_count}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 3-dots action menu for Group */}
                    <div className="shrink-0 ml-1" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-all opacity-70 hover:opacity-100 cursor-pointer active:scale-90"
                            title="Group options"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52 bg-zinc-900 border border-zinc-800 text-white shadow-2xl z-[9999]">
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isGroupMuted) {
                                handleUnmuteChat(group.id);
                              } else {
                                setMuteTarget({ id: group.id, name: displayName });
                              }
                            }}
                            className="flex items-center gap-2.5 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer py-2.5 text-xs font-medium"
                          >
                            {isGroupMuted ? (
                              <>
                                <Volume2 className="w-4 h-4 text-[#00e676]" />
                                <span>Unmute Notifications</span>
                              </>
                            ) : (
                              <>
                                <VolumeX className="w-4 h-4 text-zinc-400" />
                                <span>Mute Notifications</span>
                              </>
                            )}
                          </DropdownMenuItem>

                          <DropdownMenuSeparator className="bg-white/10" />

                          {Boolean(group.isExited || !group.isMember || !group.members || group.members.length <= 1) ? (
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteGroup(group);
                              }}
                              className="flex items-center gap-2.5 text-red-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer py-2.5 text-xs font-semibold"
                            >
                              <Trash2 className="w-4 h-4 text-red-500" />
                              <span>Delete Group</span>
                            </DropdownMenuItem>
                          ) : (
                            <>
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleExitGroup(group);
                                }}
                                className="flex items-center gap-2.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 cursor-pointer py-2.5 text-xs font-medium"
                              >
                                <X className="w-4 h-4" />
                                <span>Exit Group</span>
                              </DropdownMenuItem>
                              {Boolean(group.admin_id && myIds.includes(group.admin_id)) && (
                                <DropdownMenuItem
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteGroup(group);
                                  }}
                                  className="flex items-center gap-2.5 text-red-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer py-2.5 text-xs font-semibold"
                                >
                                  <Trash2 className="w-4 h-4 text-red-500" />
                                  <span>Delete Group</span>
                                </DropdownMenuItem>
                              )}
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Direct Chat Nested Window */}
        <Sheet open={!!activeChat} onOpenChange={(val) => {
          if (!val) {
             if (activeChat) {
                const currentUserId = user?.id || authUser?.id;
                if (currentUserId && activeChat?.id) {
                  const chatId = `direct_${[currentUserId, activeChat.id].sort().join('_')}`;
                  try {
                    localStorage.setItem(`chat_read_${chatId}`, Date.now().toString());
                    window.dispatchEvent(new CustomEvent('chatRead', { detail: { chatId } }));
                  } catch (e) {}
                }
             }
             setActiveChat(null);
          }
        }}>
          <SheetContent 
            side="right"
            onInteractOutside={(e) => e.preventDefault()}
            overlayClassName="z-[650] bg-black/60 backdrop-blur-xs"
            className="fixed inset-y-0 right-0 z-[700] pointer-events-auto bg-black border-l border-white/10 p-0 gap-0 flex flex-col w-full sm:max-w-none sm:w-[500px] md:w-[600px] overflow-hidden [&>button]:hidden shadow-2xl"
          >
            <SheetTitle className="sr-only">Direct Chat</SheetTitle>
            {activeChat ? (
              <DirectChatWrapper 
                user={user || authUser} 
                recipient={activeChat} 
                onClose={() => setActiveChat(null)} 
                friendsList={friends}
                groups={groups}
                mutedChatsMap={mutedChatsMap}
                onOpenMute={(id, name, secId) => setMuteTarget({ id, secondaryId: secId, name })}
                onUnmute={handleUnmuteChat}
                onDeleteChat={handleDeleteDirectChat}
              />
            ) : null}
          </SheetContent>
        </Sheet>

        {/* WhatsApp-Style Mute Dialog Modal */}
        <Dialog open={!!muteTarget} onOpenChange={(val) => !val && setMuteTarget(null)}>
          <DialogContent className="bg-zinc-950 border border-white/10 text-white max-w-xs p-5 rounded-2xl shadow-2xl z-[99999]">
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-8 h-8 rounded-full bg-[#F35F03]/20 flex items-center justify-center text-[#F35F03]">
                <VolumeX className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Mute notifications</h3>
                <p className="text-[11px] text-zinc-400">Other participants won't see that you muted this chat.</p>
              </div>
            </div>
            
            <div className="space-y-1.5 my-4">
              {[
                { id: '8h', label: '8 hours' },
                { id: '1w', label: '1 week' },
                { id: 'always', label: 'Always' }
              ].map(opt => (
                <label 
                  key={opt.id} 
                  onClick={() => setMuteDuration(opt.id)}
                  className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors ${
                    muteDuration === opt.id ? 'bg-[#F35F03]/10 border border-[#F35F03]/30 text-white' : 'hover:bg-white/5 text-zinc-300'
                  }`}
                >
                  <span className="text-xs font-semibold">{opt.label}</span>
                  <input
                    type="radio"
                    name="mute_duration_chats"
                    checked={muteDuration === opt.id}
                    onChange={() => setMuteDuration(opt.id)}
                    className="accent-[#F35F03] w-4 h-4 cursor-pointer"
                  />
                </label>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button 
                type="button"
                variant="ghost" 
                size="sm" 
                className="text-zinc-400 hover:text-white text-xs h-8" 
                onClick={() => setMuteTarget(null)}
              >
                Cancel
              </Button>
              <Button 
                type="button"
                size="sm" 
                className="bg-[#F35F03] hover:bg-[#d95302] text-white font-bold text-xs h-8 px-4" 
                onClick={() => {
                  if (muteTarget) {
                    if (muteTarget.isMulti) {
                      handleConfirmMute(null, null, muteDuration, muteTarget.ids);
                      clearSelection();
                    } else {
                      handleConfirmMute(muteTarget.id, muteTarget.secondaryId, muteDuration);
                    }
                    setMuteTarget(null);
                  }
                }}
              >
                OK
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Community Group Chat Nested Window */}
        <Sheet open={!!activeGroupChat} onOpenChange={(val) => {
          if (!val) {
            if (activeGroupChat?.id) {
              try {
                localStorage.setItem(`chat_read_${activeGroupChat.id}`, Date.now().toString());
                window.dispatchEvent(new CustomEvent('chatRead', { detail: { chatId: activeGroupChat.id } }));
              } catch (e) {}
              setGroups(prev => prev.map(g => g.id === activeGroupChat.id ? { ...g, unread_count: 0 } : g));
            }
            setActiveGroupChat(null);
            setIsGroupSettingsOpen(false);
            setIsGroupChatSearchOpen(false);
            setGroupChatSearchQuery('');
          }
        }}>
          <SheetContent 
            side="right"
            onInteractOutside={(e) => e.preventDefault()}
            className="fixed inset-y-0 right-0 z-[600] pointer-events-auto bg-black border-l border-white/10 p-0 gap-0 flex flex-col w-full sm:max-w-none sm:w-[500px] md:w-[600px] overflow-hidden [&>button]:hidden shadow-2xl"
          >
            <SheetTitle className="sr-only">{activeGroupChat?.name || "Group Chat"}</SheetTitle>
            {activeGroupChat && (
              <div 
                className="flex flex-col h-full bg-black"
                onTouchStart={(e) => {
                  const t = e.touches ? e.touches[0] : null;
                  if (t) groupSwipeStartRef.current = { x: t.clientX, y: t.clientY };
                }}
                onTouchEnd={(e) => {
                  const t = e.changedTouches ? e.changedTouches[0] : null;
                  if (!t || !groupSwipeStartRef.current) return;
                  const dx = t.clientX - groupSwipeStartRef.current.x;
                  const dy = Math.abs(t.clientY - groupSwipeStartRef.current.y);
                  if (groupSwipeStartRef.current.x < 45 && dx > 70 && dy < 60) {
                    setActiveGroupChat(null);
                  }
                }}
              >
                <div className="h-14 px-4 bg-black border-b border-white/10 flex items-center justify-between shrink-0 relative overflow-hidden">
                  {/* Left: Back Button */}
                  <div className="flex items-center shrink-0 z-10">
                    <button 
                      type="button"
                      onClick={() => setActiveGroupChat(null)}
                      className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Middle: Group Info OR Sliding Search Bar */}
                  <div className="flex-1 relative flex items-center h-full mx-2.5 overflow-hidden min-w-0">
                    <div 
                      onClick={() => setIsGroupSettingsOpen(true)}
                      className="flex items-center gap-3 min-w-0 cursor-pointer hover:opacity-90 transition-opacity"
                      title="View Group Info & Settings"
                      style={{
                        opacity: isGroupChatSearchOpen ? 0 : 1,
                        transform: isGroupChatSearchOpen ? 'translateX(-12px)' : 'translateX(0px)',
                        transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
                        pointerEvents: isGroupChatSearchOpen ? 'none' : 'auto'
                      }}
                    >
                      <Avatar className="w-9 h-9 rounded-full border-0 ring-0 shadow-none overflow-hidden shrink-0">
                        <AvatarImage src={activeGroupChat.dp} className="object-cover w-full h-full" />
                        <AvatarFallback className={`${getAvatarBg(activeGroupChat.name)} text-white font-bold text-xs border-0 select-none`}>
                          {activeGroupChat.name?.substring(0, 2).toUpperCase() || 'GP'}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <h3 className="font-bold text-white text-sm leading-tight truncate max-w-[160px] sm:max-w-xs">{activeGroupChat.name}</h3>
                        <p className="text-[11px] text-zinc-400 leading-tight">
                          {Array.isArray(activeGroupChat.members) ? `${activeGroupChat.members.length} members` : 'Community Group'}
                        </p>
                      </div>
                    </div>

                    {/* Sliding Search Bar: Expands from Search Button (Right) to the Left */}
                    <div 
                      className="absolute inset-y-2.5 left-0 right-0 flex items-center bg-[#0e0e11] hover:bg-[#141418] focus-within:bg-[#141418] border border-white/15 focus-within:border-[#F35F03] rounded-full overflow-hidden shadow-lg z-20"
                      style={{
                        clipPath: isGroupChatSearchOpen ? 'inset(0 0 0 0% round 9999px)' : 'inset(0 0 0 100% round 9999px)',
                        opacity: isGroupChatSearchOpen ? 1 : 0,
                        pointerEvents: isGroupChatSearchOpen ? 'auto' : 'none',
                        transition: 'clip-path 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out',
                        willChange: 'clip-path, opacity'
                      }}
                    >
                      <Search className="w-3.5 h-3.5 text-[#F35F03] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
                      <input
                        ref={groupChatSearchInputRef}
                        type="text"
                        value={groupChatSearchQuery}
                        onChange={(e) => setGroupChatSearchQuery(e.target.value)}
                        placeholder="Search group messages..."
                        className="w-full h-full bg-transparent pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 outline-none"
                      />
                      {groupChatSearchQuery && (
                        <button 
                          type="button"
                          onClick={() => {
                            setGroupChatSearchQuery('');
                            groupChatSearchInputRef.current?.focus({ preventScroll: true });
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          title="Clear text"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Header Actions for Group Chat */}
                  <div className="flex items-center gap-1.5 shrink-0 z-10">
                    <button
                      type="button"
                      onClick={toggleGroupChatSearch}
                      className={`w-8 h-8 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 ${
                        isGroupChatSearchOpen
                          ? 'text-white border-white/20 bg-zinc-800'
                          : 'text-zinc-400 hover:text-white border-white/10 bg-zinc-900/90 hover:bg-zinc-800'
                      }`}
                      title={isGroupChatSearchOpen ? "Close search (Cut)" : "Search in chat"}
                    >
                      <Search 
                        className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                          isGroupChatSearchOpen 
                            ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                            : 'opacity-100 rotate-0 scale-100'
                        }`} 
                      />
                      <X 
                        className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                          isGroupChatSearchOpen 
                            ? 'opacity-100 rotate-0 scale-100 text-white' 
                            : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                        }`} 
                      />
                    </button>
                    <div 
                      className="flex items-center transition-all duration-200 overflow-hidden"
                      style={{
                        opacity: isGroupChatSearchOpen ? 0 : 1,
                        maxWidth: isGroupChatSearchOpen ? 0 : '40px',
                        pointerEvents: isGroupChatSearchOpen ? 'none' : 'auto'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setIsGroupSettingsOpen(true)}
                        className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
                        title="Group Info"
                      >
                        <Info className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex-1 relative min-h-0 bg-black">
                  <SharedChatInterface
                    key={activeGroupChat.id}
                    roomType="group"
                    groupId={activeGroupChat.id}
                    roomTitle={activeGroupChat.name}
                    user={user}
                    onShrink={() => setActiveGroupChat(null)}
                    availableChats={friends}
                    groups={groups}
                    hideHeader={true}
                    allowImageUpload={true}
                    searchQuery={groupChatSearchQuery}
                  />
                </div>

                {/* Legacy-matching GroupSettingsDrawer */}
                <GroupSettingsDrawer
                  group={activeGroupChat}
                  isOpen={isGroupSettingsOpen}
                  onClose={() => setIsGroupSettingsOpen(false)}
                  onGroupUpdated={(updated) => {
                    setActiveGroupChat(updated);
                    setGroups(prev => prev.map(g => g.id === updated.id ? updated : g));
                  }}
                  onLeaveGroup={async () => {
                    await handleExitGroup(activeGroupChat, true);
                  }}
                  onDeleteGroup={async () => {
                    await handleDeleteGroup(activeGroupChat, true);
                  }}
                />
              </div>
            )}
          </SheetContent>
        </Sheet>

        {/* New Chat (Select Contact / Friend) Nested Sheet */}
        <Sheet open={isNewChatOpen} onOpenChange={setIsNewChatOpen}>
          <SheetContent 
            side="right"
            onInteractOutside={(e) => e.preventDefault()}
            className="fixed inset-y-0 right-0 z-[600] pointer-events-auto bg-black border-l border-white/10 p-0 gap-0 flex flex-col w-full sm:max-w-none sm:w-[480px] md:w-[500px] overflow-hidden [&>button]:hidden shadow-2xl"
          >
            <SheetTitle className="sr-only">Start New Chat</SheetTitle>
            
            {/* Header */}
            <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 border-b border-white/10">
              <div className="flex items-center gap-3">
                <button 
                  type="button"
                  onClick={() => {
                    setIsNewChatOpen(false);
                    setNewChatSearch('');
                  }}
                  className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div>
                  <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight">
                    New Chat
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    {friends.filter(f => !f.isSelf).length} Contacts
                  </p>
                </div>
              </div>
            </div>

            {/* Search contacts */}
            <div className="p-3 bg-zinc-950 border-b border-white/[0.08]">
              <div className="relative flex items-center bg-zinc-900 border border-white/10 rounded-full px-3 py-1.5 focus-within:border-[#F35F03]">
                <Search className="w-4 h-4 text-zinc-400 shrink-0 mr-2" />
                <input 
                  type="text"
                  value={newChatSearch}
                  onChange={(e) => setNewChatSearch(e.target.value)}
                  placeholder="Search name or UID..."
                  className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 outline-none"
                />
                {newChatSearch && (
                  <button type="button" onClick={() => setNewChatSearch('')} className="text-zinc-400 hover:text-white">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Contact / Friends List */}
            <div className="flex-1 overflow-y-auto scrollbar-none bg-black p-2 space-y-1">
              {friends.filter(f => {
                if (f.isSelf) return false;
                if (!newChatSearch.trim()) return true;
                const q = newChatSearch.toLowerCase().trim();
                const name = (f.otherUser?.ign || f.otherUser?.full_name || f.rel?.friend_ign || f.rel?.friend_name || '').toLowerCase();
                const uid = (f.otherUser?.unique_id || f.otherUser?.game_uid || '').toLowerCase();
                return name.includes(q) || uid.includes(q);
              }).length === 0 ? (
                <div className="p-12 text-center text-zinc-500">
                  <p className="text-sm font-medium">No friends found</p>
                  <p className="text-xs text-zinc-600 mt-1">Add friends from the Add Friend drawer to start chatting!</p>
                </div>
              ) : (
                friends.filter(f => {
                  if (f.isSelf) return false;
                  if (!newChatSearch.trim()) return true;
                  const q = newChatSearch.toLowerCase().trim();
                  const name = (f.otherUser?.ign || f.otherUser?.full_name || f.rel?.friend_ign || f.rel?.friend_name || '').toLowerCase();
                  const uid = (f.otherUser?.unique_id || f.otherUser?.game_uid || '').toLowerCase();
                  return name.includes(q) || uid.includes(q);
                }).map(f => {
                  const name = f.otherUser?.ign || f.otherUser?.full_name || f.rel?.friend_ign || f.rel?.friend_name || 'Player';
                  const uid = f.otherUser?.unique_id || f.otherUser?.game_uid || '';
                  const online = (isPresenceOnline && isPresenceOnline(f.otherUser)) || isUserOnline(f.otherUser);
                  return (
                    <div
                      key={f.canonicalKey || f.chatId || f.friendId}
                      onClick={() => {
                        const targetFriend = {
                          ...(f.otherUser || {}),
                          id: f.friendId,
                          chatId: f.chatId,
                          ign: name,
                          full_name: f.otherUser?.full_name || f.rel?.friend_name || '',
                          avatar_url: f.otherUser?.avatar_url || f.rel?.friend_avatar || '',
                          activity_status: f.otherUser?.activity_status || 'Offline',
                          isSelf: false
                        };
                        setIsNewChatOpen(false);
                        setNewChatSearch('');
                        setActiveChat(targetFriend);
                      }}
                      className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      <div className="relative shrink-0">
                        <Avatar className="w-11 h-11 rounded-full border-0 ring-0 shadow-none overflow-hidden">
                          <AvatarImage src={f.otherUser?.avatar_url} className="object-cover w-full h-full" />
                          <AvatarFallback className={`${getAvatarBg(name)} text-white font-bold text-base border-0`}>
                            {name?.[0]?.toUpperCase() || 'P'}
                          </AvatarFallback>
                        </Avatar>
                        {online && (
                          <div className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-black bg-[#00e676]" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-white text-sm truncate leading-tight">{name}</p>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {online ? (
                            <span className="text-[#00e676] font-medium">Online</span>
                          ) : uid ? (
                            `UID: ${uid}`
                          ) : (
                            'Tap to chat'
                          )}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </SheetContent>
        </Sheet>

        {/* Create / Join Group Nested Sheet (Stays directly inside Chats Drawer) */}
        <Sheet open={isCreateJoinOpen} onOpenChange={setIsCreateJoinOpen}>
          <SheetContent 
            side="right"
            onInteractOutside={(e) => e.preventDefault()}
            className="fixed inset-y-0 right-0 z-[600] pointer-events-auto bg-black border-l border-white/10 p-0 gap-0 flex flex-col w-full sm:max-w-none sm:w-[480px] md:w-[500px] overflow-hidden [&>button]:hidden shadow-2xl"
          >
            <SheetTitle className="sr-only">Create or Join Community Group</SheetTitle>
            
            {/* Header */}
            <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 border-b border-white/10">
              <div className="flex items-center gap-3">
                <button 
                  type="button"
                  onClick={() => setIsCreateJoinOpen(false)}
                  className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-[#F35F03]" />
                  <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight">
                    {createJoinTab === 'create' ? 'Create New Group' : 'Join A Group'}
                  </h2>
                </div>
              </div>
            </div>

            {/* Sub-Tabs: Create vs Join with Sliding Indicator */}
            <div className="grid grid-cols-2 bg-black shrink-0 relative border-b border-white/10">
              <button
                type="button"
                onClick={() => setCreateJoinTab('create')}
                className={`py-2 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                  createJoinTab === 'create' ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Create Group
                {createJoinTab === 'create' && (
                  <motion.div
                    layoutId="createJoinTabLine"
                    className="absolute -bottom-[1px] left-0 right-0 h-0.5 bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.8)]"
                    transition={{ type: "spring", stiffness: 450, damping: 35 }}
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setCreateJoinTab('join')}
                className={`py-2 text-center text-xs sm:text-sm font-bold tracking-wide transition-colors relative cursor-pointer ${
                  createJoinTab === 'join' ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Join with Code / QR
                {createJoinTab === 'join' && (
                  <motion.div
                    layoutId="createJoinTabLine"
                    className="absolute -bottom-[1px] left-0 right-0 h-0.5 bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.8)]"
                    transition={{ type: "spring", stiffness: 450, damping: 35 }}
                  />
                )}
              </button>
            </div>

            {/* Form Content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-black scrollbar-none">
              {createJoinTab === 'create' ? (
                <div className="space-y-4 max-w-md mx-auto">
                  {/* Group Icon (DP) Upload */}
                  <div className="flex flex-col items-center justify-center pt-1 pb-3">
                    <input 
                      type="file" 
                      ref={dpInputRef} 
                      accept="image/*" 
                      className="hidden" 
                      onChange={handleDpUpload} 
                      disabled={uploadingDp} 
                    />
                    <div 
                      onClick={() => dpInputRef.current?.click()}
                      className="relative group cursor-pointer w-20 h-20 rounded-full border-2 border-white/20 hover:border-[#F35F03] overflow-hidden bg-zinc-900 flex items-center justify-center shadow-lg transition-all"
                      title="Upload Group Icon"
                    >
                      {newGroupDp ? (
                        <img src={newGroupDp} alt="Group DP" className="w-full h-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-zinc-500 group-hover:text-white transition-colors">
                          <CameraIcon className="w-6 h-6 mb-1 text-zinc-400 group-hover:text-[#F35F03] transition-colors" />
                          <span className="text-[9px] font-bold uppercase tracking-wider">Icon</span>
                        </div>
                      )}
                      {uploadingDp && (
                        <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                          <Loader2 className="w-5 h-5 text-[#F35F03] animate-spin" />
                        </div>
                      )}
                      <div className="absolute bottom-0 right-0 p-1.5 bg-[#F35F03] rounded-full text-white shadow-md">
                        <Upload className="w-3 h-3" />
                      </div>
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-2 font-medium">Tap to upload group icon (optional)</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-zinc-400 uppercase tracking-wider mb-1.5">
                      Group Name <span className="text-[#F35F03]">*</span>
                    </label>
                    <input 
                      type="text"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="e.g. Apex Legends Squad, Soul Clan"
                      maxLength={30}
                      className="w-full bg-[#0c0c0e] border border-white/10 focus:border-[#F35F03] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-zinc-400 uppercase tracking-wider mb-1.5">
                      Group Tag / Acronym (Optional)
                    </label>
                    <input 
                      type="text"
                      value={newGroupTag}
                      onChange={(e) => setNewGroupTag(e.target.value.toUpperCase())}
                      placeholder="e.g. APEX, SOUL"
                      maxLength={6}
                      className="w-full bg-[#0c0c0e] border border-white/10 focus:border-[#F35F03] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-zinc-400 uppercase tracking-wider mb-1.5">
                      Description (Optional)
                    </label>
                    <textarea 
                      value={newGroupDesc}
                      onChange={(e) => setNewGroupDesc(e.target.value)}
                      placeholder="What is your group about?"
                      rows={2}
                      maxLength={150}
                      className="w-full bg-[#0c0c0e] border border-white/10 focus:border-[#F35F03] rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-600 outline-none transition-all resize-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-zinc-400 uppercase tracking-wider mb-1.5">
                      Privacy
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNewGroupPrivacy('public');
                          setNewGroupSettingsApproveNew(false);
                        }}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                          newGroupPrivacy === 'public'
                            ? 'bg-[#F35F03]/15 text-[#F35F03] border-[#F35F03]'
                            : 'bg-[#0c0c0e] text-zinc-400 border-white/10 hover:text-white'
                        }`}
                      >
                        Public (Instant Join)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNewGroupPrivacy('private');
                          setNewGroupSettingsApproveNew(true);
                        }}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                          newGroupPrivacy === 'private'
                            ? 'bg-[#F35F03]/15 text-[#F35F03] border-[#F35F03]'
                            : 'bg-[#0c0c0e] text-zinc-400 border-white/10 hover:text-white'
                        }`}
                      >
                        Private (Approval needed)
                      </button>
                    </div>
                  </div>

                  {/* Advanced Admin Permissions Collapsible */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedSettings(!showAdvancedSettings)}
                      className="flex items-center justify-between w-full py-2 text-xs font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-[#F35F03]" />
                        Admin Permissions & Rules
                      </span>
                      <span className="text-[10px] text-zinc-500">{showAdvancedSettings ? "Hide" : "Show"}</span>
                    </button>

                    {showAdvancedSettings && (
                      <div className="mt-2 space-y-3 bg-[#0c0c0e] border border-white/10 p-3.5 rounded-xl">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs font-medium text-zinc-200">Edit Group Info</p>
                            <p className="text-[10px] text-zinc-500">Who can change name and DP</p>
                          </div>
                          <Select value={newGroupSettingsEditInfo} onValueChange={setNewGroupSettingsEditInfo}>
                            <SelectTrigger className="bg-black border-white/10 h-8 w-[120px] rounded-lg text-xs text-white">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent className="z-[600] bg-zinc-950 border-white/10 text-white">
                              <SelectItem value="admins">Admins Only</SelectItem>
                              <SelectItem value="all">All Members</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs font-medium text-zinc-200">Send Messages</p>
                            <p className="text-[10px] text-zinc-500">Who can chat in the group</p>
                          </div>
                          <Select value={newGroupSettingsSendMessages} onValueChange={setNewGroupSettingsSendMessages}>
                            <SelectTrigger className="bg-black border-white/10 h-8 w-[120px] rounded-lg text-xs text-white">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent className="z-[600] bg-zinc-950 border-white/10 text-white">
                              <SelectItem value="all">All Members</SelectItem>
                              <SelectItem value="admins">Admins Only</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs font-medium text-zinc-200">Add Members</p>
                            <p className="text-[10px] text-zinc-500">Who can invite new players</p>
                          </div>
                          <Select value={newGroupSettingsAddMembers} onValueChange={setNewGroupSettingsAddMembers}>
                            <SelectTrigger className="bg-black border-white/10 h-8 w-[120px] rounded-lg text-xs text-white">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent className="z-[600] bg-zinc-950 border-white/10 text-white">
                              <SelectItem value="all">All Members</SelectItem>
                              <SelectItem value="admins">Admins Only</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-white/10">
                          <div>
                            <p className="text-xs font-medium text-zinc-200">Require Approval</p>
                            <p className="text-[10px] text-zinc-500">New joiners need admin acceptance</p>
                          </div>
                          <Switch 
                            checked={newGroupSettingsApproveNew} 
                            onCheckedChange={setNewGroupSettingsApproveNew}
                            className="data-[state=checked]:bg-[#F35F03] data-[state=unchecked]:bg-zinc-800"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-3">
                    <button
                      type="button"
                      disabled={!newGroupName.trim() || isSubmittingGroup || uploadingDp}
                      onClick={handleCreateGroupInternal}
                      className="w-full py-3 bg-[#F35F03] hover:bg-[#d95302] disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-sm rounded-xl transition-all shadow-lg active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                    >
                      {isSubmittingGroup ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <Plus className="w-4 h-4" />
                          <span>Create Group</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                /* Join Group with Code OR Scan QR */
                <div className="space-y-4 max-w-md mx-auto pt-2">
                  <div className="text-center py-2">
                    <div className="w-12 h-12 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mx-auto mb-3 text-[#F35F03]">
                      <Hash className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-bold text-white mb-1">Enter Invite Code or Scan QR</h3>
                    <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                      Join any squad or clan using their 9-digit code or scan their group QR code directly.
                    </p>
                  </div>

                  {/* Code Input with Embedded Scan Button */}
                  <div className="relative">
                    <input 
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.trim().toUpperCase())}
                      placeholder="ENTER 9-DIGIT CODE"
                      maxLength={14}
                      className="w-full text-center tracking-widest font-mono text-base font-bold bg-[#0c0c0e] border border-white/10 focus:border-[#F35F03] rounded-xl pl-4 pr-12 py-3 text-white placeholder:text-zinc-600 outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={handleScanClick}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#F35F03] hover:text-[#ff7426] border border-white/10 transition-all cursor-pointer flex items-center justify-center active:scale-95"
                      title="Scan QR Code with Camera"
                    >
                      <AnimatedScanIcon className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Join with Code Action Button */}
                  <div>
                    <button
                      type="button"
                      disabled={!joinCodeInput.trim() || isSubmittingGroup}
                      onClick={() => handleJoinGroupInternal()}
                      className="w-full py-3 bg-[#F35F03] hover:bg-[#d95302] disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-sm rounded-xl transition-all shadow-lg active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                    >
                      {isSubmittingGroup ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <ArrowRight className="w-4 h-4" />
                          <span>Join With Code</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Visual Divider */}
                  <div className="relative flex items-center my-3">
                    <div className="flex-grow border-t border-white/10" />
                    <span className="flex-shrink mx-3 text-[10px] font-bold text-zinc-500 uppercase tracking-widest">OR SCAN DIRECTLY</span>
                    <div className="flex-grow border-t border-white/10" />
                  </div>

                  {/* Big QR Camera Scan Card */}
                  <button
                    type="button"
                    onClick={handleScanClick}
                    className="w-full p-4 rounded-2xl bg-[#0c0c0e] hover:bg-[#121216] border border-white/10 hover:border-[#F35F03]/50 transition-all flex items-center justify-between group cursor-pointer shadow-lg active:scale-98 text-left"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-[#F35F03]/15 border border-[#F35F03]/30 flex items-center justify-center text-[#F35F03] group-hover:scale-105 transition-transform shrink-0">
                        <AnimatedScanIcon className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-xs sm:text-sm font-bold text-white group-hover:text-[#F35F03] transition-colors leading-tight">
                          Scan Group QR Code
                        </p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          Point camera to instantly join group
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-zinc-500 group-hover:text-[#F35F03] transition-all transform group-hover:translate-x-1 shrink-0" />
                  </button>
                </div>
              )}
            </div>
          </SheetContent>
        </Sheet>

        {/* QR Scanner Dialog - Ultra Clean, Minimal & Professional */}
        <Dialog open={isScannerOpen} onOpenChange={(val) => {
          if (!val) {
            setIsScannerOpen(false);
            setScannerTorchOn(false);
          }
        }}>
          <DialogContent className="bg-black border-none p-0 max-w-none w-screen h-screen m-0 overflow-hidden rounded-none flex flex-col z-[100000] [&>button]:hidden">
            {/* Minimal Top Bar */}
            <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between bg-zinc-950 relative z-10 shrink-0">
              <button 
                type="button"
                onClick={() => {
                  setIsScannerOpen(false);
                  setScannerTorchOn(false);
                }}
                className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all cursor-pointer active:scale-90"
                title="Back"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h1 className="text-white font-bold text-base tracking-wide">Scan QR Code</h1>
              <div className="w-9" />
            </div>
            
            {/* Viewfinder Area */}
            <div className="flex-1 relative bg-black flex flex-col items-center justify-center overflow-hidden p-6">
              {/* Scan Box */}
              <div className="w-[270px] h-[270px] rounded-3xl overflow-hidden relative shadow-[0_0_50px_rgba(243,95,3,0.18)] ring-2 ring-[#F35F03]/40 ring-offset-4 ring-offset-black">
                <CustomScanner 
                  ref={scannerRef} 
                  onScan={handleScan} 
                  onError={(err) => console.log(err)}
                  onTorchChange={(on) => setScannerTorchOn(on)}
                  onCameraReady={({ camerasCount }) => setScannerCamerasCount(camerasCount)}
                />
                
                {/* Clean Corner Guides */}
                <div className="absolute inset-0 pointer-events-none z-10">
                  <div className="absolute top-0 left-0 w-8 h-8 border-t-2 border-l-2 border-[#F35F03] rounded-tl-2xl" />
                  <div className="absolute top-0 right-0 w-8 h-8 border-t-2 border-r-2 border-[#F35F03] rounded-tr-2xl" />
                  <div className="absolute bottom-0 left-0 w-8 h-8 border-b-2 border-l-2 border-[#F35F03] rounded-bl-2xl" />
                  <div className="absolute bottom-0 right-0 w-8 h-8 border-b-2 border-r-2 border-[#F35F03] rounded-br-2xl" />
                  
                  {/* Subtle Scan Line */}
                  <motion.div 
                    initial={{ top: "10%" }}
                    animate={{ top: ["10%", "85%", "10%"] }}
                    transition={{ repeat: Infinity, duration: 2.2, ease: "easeInOut" }}
                    className="absolute left-3 right-3 h-0.5 bg-[#F35F03] shadow-[0_0_12px_#F35F03]"
                  />
                </div>
              </div>
              
              {/* Minimal 1-Line Text */}
              <p className="mt-6 text-zinc-400 text-xs tracking-wide font-medium">
                Scan group QR code to join
              </p>

              {/* Minimal Clean Circular Controls (WhatsApp Style) */}
              <div className="flex items-center gap-4 mt-6">
                <button
                  type="button"
                  onClick={() => scannerRef.current?.toggleTorch()}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-90 border cursor-pointer ${
                    scannerTorchOn 
                      ? 'bg-[#F35F03] text-white border-[#F35F03] shadow-[0_0_20px_rgba(243,95,3,0.5)]' 
                      : 'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border-white/10'
                  }`}
                  title="Flashlight"
                >
                  {scannerTorchOn ? <FlashlightOff className="w-5 h-5" /> : <Flashlight className="w-5 h-5" />}
                </button>

                {scannerCamerasCount > 1 && (
                  <button
                    type="button"
                    onClick={() => scannerRef.current?.flipCamera()}
                    className="w-12 h-12 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                    title="Switch Camera"
                  >
                    <RefreshCw className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}
