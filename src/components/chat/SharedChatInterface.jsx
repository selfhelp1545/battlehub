import { createPortal } from "react-dom";
import { openDocument } from "@/lib/nativeBridge";
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import EmojiPicker, { Theme, EmojiStyle } from 'emoji-picker-react';
import { GiphyFetch } from '@giphy/js-fetch-api';
import { Grid } from '@giphy/react-components';
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { User } from "@/entities/User";
import { GlobalChat as GlobalChatEntity } from "@/entities/GlobalChat";
import { TournamentChat as TournamentChatEntity } from "@/entities/TournamentChat";
import { GroupChatMessage as GroupChatMessageEntity } from "@/api/entities";
import { ActiveUser } from "@/entities/ActiveUser";
import { supabase } from '@/lib/supabaseClient';
import { db } from '@/lib/supabaseAdapter';
import { collection, query, orderBy, limit, onSnapshot, where, doc, setDoc, deleteDoc, serverTimestamp, increment, writeBatch } from '@/lib/supabaseAdapter';

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from '@/lib/AuthContext';
import { useCall } from '@/lib/CallContext';
import SharedReelCard from '@/components/chat/SharedReelCard';
import { ChatMessagesSkeleton } from "@/components/chat/ChatSkeletonLoader";
import BunnyPlayer from '@/components/ui/BunnyPlayer';
import { Badge } from "@/components/ui/badge";
import { createPageUrl } from "@/utils";
import { useRegisterBackHandler } from '@/lib/backNavigation';
import {
  Send, Pin, Trash2, Reply, X, Ban,
  MoreVertical, Shield, Flame, Megaphone, Pencil, Image as ImageIcon,
  ChevronDown, ChevronLeft, ChevronRight, ArrowLeft, SmilePlus, Check, CheckCheck, Clock, ArrowDown, Maximize2, Search, BadgeCheck,
  Paperclip, Mic, Square, FileText, Headphones, Phone, Video, PhoneMissed, VideoOff, BarChart2, Plus, Link, Play, ArrowUpRight, ArrowDownLeft, Pause, ExternalLink, Trophy, Camera, Download, Forward, Copy, RotateCw, Sparkles, AlertCircle, Loader2
} from "lucide-react";
import { format, isToday, isYesterday } from "date-fns";
import { ChatSettings } from "@/entities/ChatSettings";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from 'sonner';
import { uploadFileToAWS } from '@/utils/awsStorage';
import { compressImageForChat } from '@/utils/imageCompressor';
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import PlayerProfile from "@/pages/PlayerProfile";
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import { useHideBottomNav } from "@/utils/bottomNavManager";
import { isUserOnline, getUserDisplayName, getUserAvatarUrl, getAllUserIds, getCanonicalDirectChatKey, isSameChatConversation } from "@/lib/utils";
import { usePresence } from "@/lib/PresenceContext";
import { sendChatMessagePush, resolveFcmToken } from "@/lib/pushNotificationService";
import ShareDrawer from "@/components/shared/ShareDrawer";
import ForwardModal from "@/components/chat/ForwardModal";
import ImageEditorModal from "@/components/chat/ImageEditorModal";
import MessageInfoDrawer from "@/components/chat/MessageInfoDrawer";
import MessageReactionsModal from "@/components/chat/MessageReactionsModal";

import { nativeCopy, nativeCopyImage, hapticImpact } from "@/lib/nativeBridge";
import { localChatDB, getPersistedDeletedIds, recordDeletedMessageIds, getPersistedDeletedForEveryoneIds, recordDeletedForEveryoneIds, normalizeMessageTombstone, isMessageVisibleForUser } from "@/lib/localChatDB";
import { playChatSound } from "@/utils/chatSound";

export const sanitizeAndApplyTombstones = (msgList, userIds = []) => {
  if (!Array.isArray(msgList)) return [];
  const deletedForMe = getPersistedDeletedIds();
  const deletedEveryone = getPersistedDeletedForEveryoneIds();
  const idArr = Array.isArray(userIds) ? userIds.filter(Boolean).map(String) : (userIds ? [String(userIds)] : []);
  const idSet = new Set(idArr);

  return msgList
    .filter(m => {
      if (!m || !m.id) return false;
      const sId = String(m.id);
      const norm = sId.replace('_alias', '');
      const isDelEveryone = m.is_deleted === true || deletedEveryone.has(sId) || deletedEveryone.has(norm) || deletedEveryone.has(`${norm}_alias`);
      if (!isDelEveryone && (deletedForMe.has(sId) || deletedForMe.has(norm) || deletedForMe.has(`${norm}_alias`))) {
        return false;
      }
      if (idSet.size > 0) {
        const checkMatch = (val) => {
          if (!val) return false;
          if (Array.isArray(val)) return val.some(x => idSet.has(String(x)));
          if (typeof val === 'string') {
            if (idSet.has(val)) return true;
            try {
              const p = JSON.parse(val);
              if (Array.isArray(p)) return p.some(x => idSet.has(String(x)));
            } catch {}
            if (val.includes(',')) return val.split(',').some(x => idSet.has(x.trim()));
          }
          return false;
        };
        if (checkMatch(m.cleared_by) || checkMatch(m.deleted_for)) return false;
      }
      return true;
    })
    .map(m => {
      const sId = String(m.id);
      const norm = sId.replace('_alias', '');
      const isDelEveryone = m.is_deleted === true || deletedEveryone.has(sId) || deletedEveryone.has(norm) || deletedEveryone.has(`${norm}_alias`);
      if (isDelEveryone) {
        const isAdmin = m.deleted_by === 'admin';
        return {
          ...m,
          is_deleted: true,
          deleted_by: m.deleted_by || 'user',
          message: isAdmin ? '🚫 Removed by admin' : '🚫 This message was deleted',
          message_type: 'text',
          reactions: {},
          is_pinned: false
        };
      }
      return m;
    });
};

const gf = new GiphyFetch(import.meta.env.VITE_GIPHY_API_KEY || 'sXpGFDGZs0Dv1mmNFvYaGUvYwKX0PWIh');

const getYouTubeId = (url) => {
  const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
};

const filterBadWords = (text) => text;

let lastHapticTimestamp = 0;
const triggerHaptic = (style = 'light') => {
  const now = Date.now();
  // Debounce haptic by 350ms to completely prevent double-vibration
  if (now - lastHapticTimestamp < 350) return;
  lastHapticTimestamp = now;

  let nativeHandled = false;
  try {
    if (typeof window !== 'undefined' && (window?.Capacitor?.isNativePlatform?.() || window?.Capacitor?.isNative)) {
      hapticImpact(style);
      nativeHandled = true;
    }
  } catch {}

  // Single ultra-subtle 12ms pulse fallback if not native
  if (!nativeHandled) {
    try {
      if (typeof navigator !== 'undefined' && navigator?.vibrate) {
        navigator.vibrate(12);
      }
    } catch {}
  }
};

const formatTimeIST = (dateString) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "";
  return date.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
};

const getDateLabel = (dateString) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "";
  const now = new Date();
  
  const toISTDateString = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const msgDay = toISTDateString(date);
  const today = toISTDateString(now);
  if (msgDay === today) return "Today";

  const yesterdayObj = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterday = toISTDateString(yesterdayObj);
  if (msgDay === yesterday) return "Yesterday";

  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays >= 0 && diffDays < 7) {
    return date.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' });
  }
  return date.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });
};

const REACTIONS = [
  { key: 'likes', emoji: '👍' },
  { key: 'hearts', emoji: '❤️' },
  { key: 'laughs', emoji: '😂' },
  { key: 'fire', emoji: '🔥' },
  { key: 'claps', emoji: '👏' },
];

const EMOJIS = [
  '😀','😃','😄','😁','😆','😅','😂','🤣','😊','😇','🙂','🙃','😉','😌','😍','🥰','😘','😗','😙','😚','😋','😛','😝','😜','🤪','🤨','🧐','🤓','😎','🤩','🥳','😏','😒','😞','😔','😟','😕','🙁','☹️','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🤭','🤫','🤥','😶','😐','😑','😬','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕','🤑','🤠','😈','👿','👹','👺','🤡','💩','👻','💀','☠️','👽','👾','🤖','🎃','😺','😸','😹','😻','😼','😽','🙀','😿','😾',
  '👍','👎','👊','✊','🤛','🤜','🤞','✌️','🤘','🤟','👌','🤏','👈','👉','👆','👇','☝️','👋','🤚','🖐️','✋','🖖','👏','🙌','👐','🤲','🤝','🙏','✍️','💅','🤳','💪','🦾','🦿','🦵','🦶','👂','🦻','👃','🧠','🦷','🦴','👀','👁️','👅','👄','💋','🩸'
];

const BanBanner = ({ group, user }) => {
  const [timeLeft, setTimeLeft] = useState("");
  const [showAppeal, setShowAppeal] = useState(false);
  const [appealReason, setAppealReason] = useState("");
  const [appealImage, setAppealImage] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!group?.ban_until) return;
    const updateTimer = () => {
      const end = new Date(group.ban_until).getTime();
      const now = new Date().getTime();
      const diff = end - now;
      if (diff <= 0) {
        setTimeLeft("Ban expired (refresh required)");
        return;
      }
      const d = Math.floor(diff / (1000 * 60 * 60 * 24));
      const h = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const s = Math.floor((diff % (1000 * 60)) / 1000);
      let str = "";
      if (d > 0) str += `${d}d `;
      str += `${h}h ${m}m ${s}s`;
      setTimeLeft(str);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [group?.ban_until]);

  const isOwner = group?.admin_id === user?.id;

  const handleAppeal = async () => {
    if (!appealReason.trim()) return alert("Please enter a reason");
    setSubmitting(true);
    try {
      const { Report } = await import("@/entities/Report");
      let evidenceUrls = [];
      if (appealImage) {
        const { UploadFile } = await import("@/integrations/Core");
        const { file_url } = await UploadFile({ file: appealImage });
        evidenceUrls.push(file_url);
      }
      await Report.create({
        type: "group_appeal",
        reporter_id: user.id,
        reporter_ign: user.ign || user.username || "Unknown",
        group_id: group.id,
        reason: "Group Ban Appeal",
        description: appealReason,
        evidence_urls: evidenceUrls,
        status: "Pending",
        created_date: new Date().toISOString()
      });
      alert("Appeal submitted successfully! Admins will review it.");
      setShowAppeal(false);
    } catch (e) {
      console.error(e);
      alert("Failed to submit appeal");
    }
    setSubmitting(false);
  };

  return (
    <div className="w-full bg-red-500/10 border border-red-500/20 p-4 rounded-xl flex flex-col items-center justify-center m-2 mx-auto max-w-3xl">
      <p className="text-red-400 text-sm font-bold text-center">This group has been banned by an admin.</p>
      {group.ban_reason && (
        <p className="text-red-400/80 text-xs mt-1 text-center max-w-md">Reason: {group.ban_reason}</p>
      )}
      {group.ban_until && (
        <p className="text-yellow-400 text-xs mt-3 font-mono bg-yellow-500/10 px-3 py-1.5 rounded-full border border-yellow-500/20 font-semibold tracking-wide">
          Unban in: {timeLeft}
        </p>
      )}
      
      {isOwner && (
        <Button 
          variant="outline" 
          size="sm" 
          className="mt-4 border-red-500/30 text-red-400 hover:bg-red-500/20 bg-red-500/5 font-semibold"
          onClick={() => setShowAppeal(true)}
        >
          Request Review
        </Button>
      )}

      <Dialog open={showAppeal} onOpenChange={setShowAppeal}>
        <DialogContent className="bg-slate-900 border-slate-800 text-white sm:max-w-md ]">
          <h2 className="text-xl font-bold mb-2">Appeal Group Ban</h2>
          <p className="text-sm text-gray-400 mb-4">Provide a reason why your group should be unbanned. You can optionally attach proof.</p>
          <div className="space-y-4">
            <textarea
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm min-h-[100px] text-white focus:outline-none focus:border-violet-500"
              placeholder="Explain the situation..."
              value={appealReason}
              onChange={e => setAppealReason(e.target.value)}
            />
            <div>
              <p className="text-xs text-gray-400 mb-2">Optional Proof (Image)</p>
              <input 
                type="file" 
                accept="image/*"
                onChange={e => setAppealImage(e.target.files[0])}
                className="text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-violet-500/10 file:text-violet-400 hover:file:bg-violet-500/20"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setShowAppeal(false)} disabled={submitting}>Cancel</Button>
              <Button className="bg-violet-600 hover:bg-violet-700" onClick={handleAppeal} disabled={submitting}>
                {submitting ? "Submitting..." : "Submit Appeal"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const CustomAudioPlayer = ({ src, isOwn, avatarUrl, isUploading, msg, onCancel }) => {
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [playbackRate, setPlaybackRate] = React.useState(1);
  const audioRef = React.useRef(null);

  const cyclePlaybackSpeed = (e) => {
    e.stopPropagation();
    const nextRate = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  const heights = React.useMemo(() => {
    let seed = src ? src.length : 100;
    return Array.from({ length: 30 }, () => {
      seed = (seed * 9301 + 49297) % 233280;
      let rnd = seed / 233280;
      return Math.floor(rnd * 16) + 6;
    });
  }, [src]);

  const togglePlay = (e) => {
    e.stopPropagation();
    if (!audioRef.current || isUploading) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play().catch(e => console.error(e));
    }
    setIsPlaying(!isPlaying);
  };

  const onTimeUpdate = () => {
    if (!audioRef.current) return;
    const current = audioRef.current.currentTime;
    setCurrentTime(current);
    if (duration > 0) {
      setProgress((current / duration) * 100);
    }
  };

  const onLoadedMetadata = () => {
    if (audioRef.current) {
      if (audioRef.current.duration !== Infinity && !isNaN(audioRef.current.duration)) {
        setDuration(audioRef.current.duration);
      }
    }
  };

  const onEnded = () => {
    setIsPlaying(false);
    setProgress(0);
    setCurrentTime(0);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
  };

  const handleSeek = (e) => {
    e.stopPropagation();
    if (!audioRef.current || duration === 0 || isUploading) return;
    const percentage = e.target.value / 100;
    const newTime = percentage * duration;
    audioRef.current.currentTime = newTime;
    setCurrentTime(newTime);
    setProgress(e.target.value);
  };

  const formatTime = (time) => {
    if (isNaN(time) || !isFinite(time)) return "0:00";
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="relative flex items-center gap-2.5 sm:gap-3 w-[250px] sm:w-[280px] p-1.5 pr-2 rounded-xl select-none bg-black/15">
      <div className="relative">
        <img src={avatarUrl || 'https://api.dicebear.com/6.x/bottts/svg?seed=audio'} className="w-11 h-11 sm:w-12 sm:h-12 rounded-full shrink-0 object-cover bg-black/20" />
        <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-[#00a884] rounded-full flex items-center justify-center border-2 border-black/30">
          <Mic className="w-3 h-3 text-white" />
        </div>
      </div>

      <button 
        onClick={togglePlay}
        className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center shrink-0 text-gray-300 hover:text-white disabled:opacity-50 transition-colors"
        disabled={isUploading}
      >
        {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-1" />}
      </button>
      
      <div className="flex-1 flex flex-col justify-center gap-1.5 overflow-hidden">
        <div className="flex items-center gap-[2px] h-6 w-full relative">
          <input 
            type="range"
            min="0"
            max="100"
            step="0.1"
            value={progress}
            onChange={handleSeek}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
            disabled={isUploading}
          />
          {heights.map((h, i) => {
            const barProgress = (i / heights.length) * 100;
            const isFilled = barProgress <= progress;
            return (
              <div 
                key={i}
                className={`flex-1 rounded-full transition-colors duration-75 ${isFilled ? (isOwn ? 'bg-[#00a884]' : 'bg-cyan-500') : (isOwn ? 'bg-white/30' : 'bg-white/20')}`}
                style={{ height: `${h}px`, minWidth: '2px' }}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between w-full">
          <span className="text-[11px] text-gray-300 font-medium tracking-wide">
            {isPlaying ? formatTime(currentTime) : formatTime(duration)}
          </span>
          <button
            type="button"
            onClick={cyclePlaybackSpeed}
            className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tracking-tight bg-white/10 hover:bg-white/20 text-gray-200 transition-colors ml-auto shrink-0 select-none border border-white/5 active:scale-95"
            title="Playback Speed"
          >
            {playbackRate}x
          </button>
        </div>
      </div>
      <audio 
        ref={audioRef}
        src={src}
        onTimeUpdate={onTimeUpdate}
        onLoadedMetadata={onLoadedMetadata}
        onEnded={onEnded}
        preload="metadata"
        className="hidden"
      />
      {isUploading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-20 bg-black/20 rounded-2xl ">
           <div className="relative w-8 h-8 flex items-center justify-center bg-black/60 rounded-full ">
              <svg className="absolute inset-0 w-8 h-8 transform -rotate-90">
                  <circle cx="16" cy="16" r="14" stroke="white" strokeWidth="3" fill="none" className="opacity-20" />
                  <circle cx="16" cy="16" r="14" stroke="#06b6d4" strokeWidth="3" fill="none" 
                          strokeDasharray="88" 
                          strokeDashoffset={88 - ((msg.progress || 0) / 100) * 88} 
                          className="transition-all duration-300" />
              </svg>
              <button 
                  onClick={(e) => {
                      e.stopPropagation();
                      onCancel?.();
                  }} 
                  className="absolute w-full h-full flex items-center justify-center"
              >
                  <X className="w-4 h-4 text-white hover:text-red-400 transition-colors" />
              </button>
           </div>
        </div>
      )}
    </div>
  );
};

const WhatsAppStatusIndicator = ({
  recipient,
  realtimeRecipient,
  presenceUsers = new Set(),
  typingUsers = [],
  customSubtitle,
  roomType,
  groupId,
  onlineCount
}) => {
  const { isOnline: isPresenceOnline, getLastSeen: getPresenceLastSeen } = usePresence();
  const t = realtimeRecipient || recipient;

  if (recipient?.isSelfChat || t?.isSelfChat || (groupId && groupId.startsWith("direct_") && groupId.replace("direct_", "").split("_")[0] === groupId.replace("direct_", "").split("_")[1])) {
    return <p className="text-[12px] font-normal text-[#8696a0] truncate">Message yourself</p>;
  }

  if (customSubtitle) {
    return <p className="text-[12px] font-normal text-[#00a884] truncate">{customSubtitle}</p>;
  }

  const isDirect = Boolean(t || roomType === "direct" || (groupId && String(groupId).startsWith("direct_")));

  // Group / Tournament Chat
  if (!isDirect) {
    const isGroupTyping = Array.isArray(typingUsers) && typingUsers.length > 0;
    if (isGroupTyping) {
      const names = typingUsers.map(u => (typeof u === 'object' ? u.name : u)).filter(Boolean);
      const typingLabel = names.length === 1 
        ? `${names[0]} is typing...` 
        : (names.length === 2 ? `${names[0]} and ${names[1]} are typing...` : `${names.length} people typing...`);
      return (
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[12px] font-normal text-[#25d366] leading-none truncate">{typingLabel}</span>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-1.5 h-1.5 rounded-full inline-block bg-[#00a884] shrink-0" />
        <p className="text-[12px] font-normal text-[#8696a0] truncate">{onlineCount || 1} online</p>
      </div>
    );
  }

  if (!t) {
    return (
      <div className="min-w-0 flex items-center overflow-hidden">
        <p className="text-[12px] font-normal text-[#8696a0] truncate">offline</p>
      </div>
    );
  }

  // 1. Authentic WhatsApp Typing Indicator (Signature green with 3 jumping dots)
  const recipientIds = new Set(getAllUserIds(t));
  const isRecipientTyping = Array.isArray(typingUsers) && typingUsers.length > 0 && typingUsers.some(u => {
    const uId = typeof u === 'object' ? String(u.id) : String(u);
    const uName = typeof u === 'object' ? u.name : u;
    return recipientIds.has(uId) || 
           (t.id && String(t.id) === uId) ||
           (t.auth_id && String(t.auth_id) === uId) ||
           (t.ign && uName === t.ign) ||
           (t.full_name && uName === t.full_name) ||
           (t.username && uName === t.username);
  });

  if (isRecipientTyping) {
    return (
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[12px] font-medium text-[#25d366] leading-none tracking-tight">typing</span>
        <span className="inline-flex items-center gap-[3px] ml-0.5">
          <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce [animation-delay:-0.3s]" />
          <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce [animation-delay:-0.15s]" />
          <span className="w-1 h-1 rounded-full bg-[#25d366] animate-bounce" />
        </span>
      </div>
    );
  }

  // 2. In Match status
  const status = t.activity_status || 'Offline';
  if (status === 'In Match') {
    return (
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-1.5 h-1.5 rounded-full inline-block bg-[#0ea5e9] shrink-0" />
        <p className="text-[12px] font-normal text-[#0ea5e9] truncate">In Match</p>
      </div>
    );
  }

  // 3. Online status (active in chat presence OR active in app via presenceManager)
  const isPresentInChat = (t.id && presenceUsers?.has?.(String(t.id))) || (t.auth_id && presenceUsers?.has?.(String(t.auth_id)));
  const isOnline = isPresentInChat || isPresenceOnline(t) || isUserOnline(t);

  if (isOnline) {
    return (
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-1.5 h-1.5 rounded-full inline-block bg-[#00a884] shrink-0 shadow-[0_0_6px_rgba(0,168,132,0.6)]" />
        <p className="text-[12px] font-normal text-[#00a884] truncate">online</p>
      </div>
    );
  }

  // 4. Offline (WhatsApp-standard last seen)
  const activeLastActive = getPresenceLastSeen(t) || t.last_active;
  if (activeLastActive) {
    const date = new Date(activeLastActive);
    if (!isNaN(date.getTime())) {
      const diffMs = Date.now() - date.getTime();
      let lastSeenText = '';

      if (diffMs < 60 * 1000) {
        lastSeenText = 'last seen just now';
      } else {
        const timeStr = formatTimeIST(activeLastActive);
        if (isToday(date)) {
          lastSeenText = `last seen today at ${timeStr}`;
        } else if (isYesterday(date)) {
          lastSeenText = `last seen yesterday at ${timeStr}`;
        } else {
          const now = new Date();
          if (date.getFullYear() === now.getFullYear()) {
            lastSeenText = `last seen ${format(date, 'd MMM')} at ${timeStr}`;
          } else {
            lastSeenText = `last seen ${format(date, 'dd/MM/yy')} at ${timeStr}`;
          }
        }
      }

      return (
        <div className="min-w-0 flex items-center overflow-hidden">
          <span className="text-[12px] font-normal text-[#8696a0] truncate">
            {lastSeenText}
          </span>
        </div>
      );
    }
  }

  return (
    <div className="min-w-0 flex items-center overflow-hidden">
      <p className="text-[12px] font-normal text-[#8696a0] truncate">offline</p>
    </div>
  );
};

// ── Global Preload Cache for Chat Images (WhatsApp Standard 0ms Display) ──
const loadedImageUrls = new Set();

const preloadChatImage = (url) => {
  if (typeof window === 'undefined' || !url || typeof url !== 'string' || !url.startsWith('http') || loadedImageUrls.has(url)) return;
  try {
    const ImgConstructor = (typeof window !== 'undefined' && window.Image) ? window.Image : null;
    if (!ImgConstructor) return;
    const img = new ImgConstructor();
    img.decoding = 'async';
    img.onload = () => loadedImageUrls.add(url);
    img.src = url;
  } catch {}
};

export const preloadAllChatImages = (msgList) => {
  if (!Array.isArray(msgList)) return;
  for (let i = 0; i < msgList.length; i++) {
    const m = msgList[i];
    if (!m || m.is_deleted) continue;
    const raw = typeof m.message === 'string' ? m.message : '';
    const isImg = m.message_type === 'image' || /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(raw);
    if (isImg) {
      const url = raw.split('::')[0];
      if (url && url.startsWith('http')) preloadChatImage(url);
    }
  }
};

// ── Image Message Component (WhatsApp-Level Pre-Allocated Dimensions, Zero Layout Shift) ────
const ChatImageMessage = ({
  fileUrl,
  msg,
  isOwn,
  isDelivered,
  handleOpenMedia,
  formatTimeIST,
  userInteractedRef,
  targetScrollUnreadRef,
  performScrollToUnread,
  performScrollToBottom,
  renderTicks
}) => {
  const parts = typeof msg.message === 'string' ? msg.message.split('::') : [];
  const caption = parts[3] || "";
  const [retryCount, setRetryCount] = useState(0);
  const currentUrl = retryCount > 0 ? `${fileUrl}${fileUrl.includes('?') ? '&' : '?'}retry=${retryCount}` : fileUrl;

  const [isLoaded, setIsLoaded] = useState(() => loadedImageUrls.has(currentUrl));
  const [imgError, setImgError] = useState(false);
  const imgRef = useRef(null);

  // Background preloading & immediate cache check (Zero-wait WhatsApp standard)
  useEffect(() => {
    preloadChatImage(currentUrl);
    if (loadedImageUrls.has(currentUrl)) {
      setIsLoaded(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      loadedImageUrls.add(currentUrl);
      setIsLoaded(true);
      setImgError(false);
    }
  }, [currentUrl]);

  return (
    <div className={`relative group w-auto min-w-[210px] max-w-[290px] sm:max-w-[330px] rounded-xl overflow-hidden flex flex-col ${isOwn ? 'bg-[#F35F03]/10' : 'bg-white/[0.04]'}`}>
      <div className="relative w-full min-h-[160px] max-h-[360px] overflow-hidden bg-[#101920] flex items-center justify-center">
        {/* Ambient Blurred Background (WhatsApp Web & Telegram standard) */}
        {!imgError && (
          <div 
            className={`absolute inset-0 bg-cover bg-center blur-md scale-110 pointer-events-none transition-opacity duration-300 ${isLoaded ? 'opacity-35' : 'opacity-20'}`}
            style={{ backgroundImage: `url(${currentUrl})` }}
          />
        )}

        {/* Minimal WhatsApp Spinner: NO text labels */}
        {!isLoaded && !imgError && !msg.isUploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[2px] z-10 transition-opacity">
            <div className="w-9 h-9 rounded-full bg-black/70 border border-white/15 flex items-center justify-center shadow-lg">
              <Loader2 className="w-4 h-4 text-[#25d366] animate-spin" />
            </div>
          </div>
        )}

        {/* Error State with WhatsApp Retry Circle */}
        {imgError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-900/90 text-zinc-400 gap-2 p-3 z-10">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setImgError(false);
                setIsLoaded(false);
                setRetryCount(c => c + 1);
              }}
              className="w-11 h-11 rounded-full bg-black/60 border border-white/20 flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition-all shadow-xl group/retry cursor-pointer"
              title="Tap to retry"
            >
              <RotateCw className="w-5 h-5 text-[#25d366] group-hover/retry:rotate-180 transition-transform duration-300" />
            </button>
            <span className="text-[11px] font-medium text-center text-zinc-300">Tap to retry download</span>
          </div>
        )}

        {/* The Image itself */}
        <img
          ref={imgRef}
          key={currentUrl}
          src={currentUrl}
          alt={caption || "Shared image"}
          draggable={false}
          loading="eager"
          decoding="async"
          onLoad={() => {
            loadedImageUrls.add(currentUrl);
            setIsLoaded(true);
            setImgError(false);
            if (!userInteractedRef?.current && performScrollToBottom) {
              performScrollToBottom(true);
            }
          }}
          onError={() => {
            setImgError(true);
            setIsLoaded(false);
          }}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative z-[1] w-full max-h-[360px] object-cover object-top rounded-t-xl ${caption ? 'rounded-b-none' : 'rounded-b-xl'} cursor-pointer select-none block transition-opacity duration-300 ${
            isLoaded ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.98]'
          } ${msg.isUploading ? 'opacity-50 blur-[2px]' : ''}`}
          onClick={(e) => {
            if (msg.isUploading) return;
            e.stopPropagation();
            handleOpenMedia(fileUrl, 'image');
          }}
        />

        {/* Floating Time & Status overlay on bottom-right of image (when no caption) */}
        {!msg.isUploading && !caption && (
          <div className="absolute bottom-1.5 right-1.5 bg-black/65 text-white/95 rounded-full px-2 py-0.5 text-[10px] leading-none flex items-center gap-1 select-none pointer-events-none shadow-md z-10 backdrop-blur-md border border-white/5">
            {msg.edited && <span className="text-[8px] opacity-75 italic mr-0.5">edited</span>}
            <span className="font-normal">{formatTimeIST(msg.created_at || msg.created_date)}</span>
            {renderTicks && renderTicks("w-3 h-3")}
          </div>
        )}
      </div>

      {/* 5. Caption bar (if caption exists) */}
      {caption && (
        <div className={`relative px-2.5 pt-1.5 pb-2 text-[13.5px] text-white leading-relaxed break-words select-none ${isOwn ? 'bg-black/15' : 'bg-black/25'}`}>
          <div className="flex items-end justify-between gap-2">
            <span className="flex-1">{caption}</span>
            {!msg.isUploading && (
              <div className="shrink-0 bg-black/50 text-white/90 rounded-full px-2 py-0.5 text-[10px] leading-none flex items-center gap-1 select-none pointer-events-none shadow-sm backdrop-blur-sm">
                {msg.edited && <span className="text-[8px] opacity-75 italic mr-0.5">edited</span>}
                <span className="font-normal">{formatTimeIST(msg.created_at || msg.created_date)}</span>
                {renderTicks && renderTicks("w-3 h-3")}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. Upload progress */}
      {msg.isUploading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-20 bg-black/40 backdrop-blur-xs">
          <div className="relative w-14 h-14 flex items-center justify-center bg-black/70 rounded-full border border-white/20 shadow-2xl">
            <svg className="absolute inset-0 w-14 h-14 transform -rotate-90">
              <circle cx="28" cy="28" r="23" stroke="white" strokeWidth="3.5" fill="none" className="opacity-20" />
              <circle
                cx="28" cy="28" r="23" stroke="#25d366" strokeWidth="3.5" fill="none"
                strokeDasharray="144.5"
                strokeDashoffset={144.5 - ((msg.progress || 0) / 100) * 144.5}
                className="transition-all duration-200"
              />
            </svg>
            <button
              onClick={(e) => {
                e.stopPropagation();
                msg.abortController?.abort();
              }}
              className="absolute w-full h-full flex items-center justify-center active:scale-90 transition-transform cursor-pointer"
              title="Cancel upload"
            >
              <X className="w-5 h-5 text-white hover:text-red-400 transition-colors" />
            </button>
          </div>
          <div className="mt-2 text-[10.5px] font-bold text-white bg-black/80 px-2.5 py-0.5 rounded-full border border-white/10 shadow-md">
            {msg.progress !== undefined ? `${msg.progress}%` : ''} {msg.loaded ? `(${(msg.loaded / (1024 * 1024)).toFixed(1)} / ${(msg.total / (1024 * 1024)).toFixed(1)} MB)` : ''}
          </div>
        </div>
      )}
    </div>
  );
};

const ChatVideoMessage = ({
  fileUrl,
  msg,
  isOwn,
  isDelivered,
  handleOpenMedia,
  formatTimeIST,
  renderTicks
}) => {
  const parts = typeof msg.message === 'string' ? msg.message.split('::') : [];
  const caption = parts[3] || "";

  return (
    <div className={`relative group w-[240px] sm:w-[260px] ${caption ? 'min-h-[240px]' : 'h-[240px] sm:h-[260px]'} bg-black/60 rounded-xl overflow-hidden flex flex-col`}>
      <div 
        className={`relative w-full ${caption ? 'h-[200px] sm:h-[220px]' : 'h-full'} overflow-hidden cursor-pointer bg-black`}
        onClick={(e) => {
          if (msg.isUploading) return;
          e.stopPropagation();
          handleOpenMedia(fileUrl, 'video');
        }}
      >
        <video 
          src={msg.isUploading ? fileUrl : `${fileUrl}#t=0.001`} 
          className={`w-full h-full object-cover pointer-events-none [&::-webkit-media-controls]:hidden [&::-webkit-media-controls-start-playback-button]:hidden ${
            msg.isUploading ? 'opacity-50 blur-[2px]' : 'opacity-100 hover:opacity-95'
          }`} 
          muted 
          playsInline
          preload="metadata"
        />

        {!msg.isUploading && (
          <div className="absolute inset-0 bg-black/25 flex items-center justify-center group-hover:bg-black/35 transition-colors">
            <div className="w-12 h-12 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/30 shadow-lg">
              <Play className="w-6 h-6 text-white ml-0.5 fill-white" />
            </div>
          </div>
        )}

        {/* Floating Time & Read status overlay on bottom-right of video (when no caption) */}
        {!msg.isUploading && !caption && (
          <div className="absolute bottom-1.5 right-1.5 bg-black/60 text-white/90 rounded-full px-1.5 py-0.5 text-[10px] leading-none flex items-center gap-1 select-none pointer-events-none shadow-sm z-10 backdrop-blur-sm">
            {msg.edited && <span className="text-[8px] opacity-75 italic mr-0.5">edited</span>}
            <span className="font-normal">{formatTimeIST(msg.created_at || msg.created_date)}</span>
            {renderTicks && renderTicks("w-3 h-3")}
          </div>
        )}

        {/* Real-time upload progress indicator with percentage, size & abort cancel */}
        {msg.isUploading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center z-20 bg-black/40">
            <div className="relative w-14 h-14 flex items-center justify-center bg-black/60 rounded-full border border-white/20 shadow-2xl">
              <svg className="absolute inset-0 w-14 h-14 transform -rotate-90">
                <circle cx="28" cy="28" r="23" stroke="white" strokeWidth="3.5" fill="none" className="opacity-20" />
                <circle
                  cx="28" cy="28" r="23" stroke="#06b6d4" strokeWidth="3.5" fill="none"
                  strokeDasharray="144.5"
                  strokeDashoffset={144.5 - ((msg.progress || 0) / 100) * 144.5}
                  className="transition-all duration-200"
                />
              </svg>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  msg.abortController?.abort();
                }}
                className="absolute w-full h-full flex items-center justify-center active:scale-90 transition-transform"
                title="Cancel upload"
              >
                <X className="w-5 h-5 text-white hover:text-red-400 transition-colors" />
              </button>
            </div>
            <div className="mt-2 text-[10.5px] font-bold text-white bg-black/75 px-2.5 py-0.5 rounded-full border border-white/10 shadow-md">
              {msg.progress !== undefined ? `${msg.progress}%` : ''} {msg.loaded ? `(${(msg.loaded / (1024 * 1024)).toFixed(1)} / ${(msg.total / (1024 * 1024)).toFixed(1)} MB)` : ''}
            </div>
          </div>
        )}
      </div>

      {caption && (
        <div className={`relative px-2.5 pt-1.5 pb-2 text-[13.5px] text-white leading-relaxed break-words select-none ${isOwn ? 'bg-black/10' : 'bg-black/20'}`}>
          <div className="flex items-end justify-between gap-2">
            <span className="flex-1">{caption}</span>
            {!msg.isUploading && (
              <div className="shrink-0 bg-black/40 text-white/90 rounded-full px-1.5 py-0.5 text-[10px] leading-none flex items-center gap-1 select-none pointer-events-none shadow-sm">
                {msg.edited && <span className="text-[8px] opacity-75 italic mr-0.5">edited</span>}
                <span className="font-normal">{formatTimeIST(msg.created_at || msg.created_date)}</span>
                {renderTicks && renderTicks("w-3 h-3")}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ── Fast In-Memory Cache for Instant Zero-Lag Chat Opening ───────────────────
if (typeof window !== 'undefined' && !window.__BH_CHAT_MEMORY_CACHE__) {
  window.__BH_CHAT_MEMORY_CACHE__ = new Map();
}
export const chatMemoryCache = typeof window !== 'undefined' && window.__BH_CHAT_MEMORY_CACHE__ 
  ? window.__BH_CHAT_MEMORY_CACHE__ 
  : new Map();

/**
 * Actively purge a deleted message ID across memory, local storage, session storage, and IndexedDB
 * Guarantees deleted messages NEVER flash or resurrect upon re-entering the chat (0ms).
 */
export const purgeMessageFromAllCaches = (messageId) => {
  if (!messageId) return;
  const sId = String(messageId);
  const normId = sId.replace('_alias', '');
  const targetIds = new Set([sId, normId, `${normId}_alias`]);

  // Atomically persist to client deleted ID blacklist (0ms guarantee)
  recordDeletedMessageIds(targetIds);

  // 1. Purge from in-memory Map cache
  if (chatMemoryCache && chatMemoryCache.forEach) {
    chatMemoryCache.forEach((msgList, key) => {
      if (Array.isArray(msgList)) {
        const filtered = msgList.filter(m => m && !targetIds.has(String(m.id)) && !targetIds.has(String(m.id).replace('_alias', '')));
        if (filtered.length !== msgList.length) {
          chatMemoryCache.set(key, filtered);
        }
      }
    });
  }

  // 2. Purge from localStorage safely (snapshot keys first to prevent iteration skip)
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const keys = Object.keys(localStorage).filter(k => k.startsWith('chat_cache_'));
      for (const key of keys) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            const filtered = list.filter(m => m && !targetIds.has(String(m.id)) && !targetIds.has(String(m.id).replace('_alias', '')));
            if (filtered.length !== list.length) {
              localStorage.setItem(key, JSON.stringify(filtered));
            }
          }
        }
      }
    } catch {}
  }

  // 3. Purge from sessionStorage safely (snapshot keys first)
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const keys = Object.keys(sessionStorage).filter(k => k.startsWith('chat_cache_'));
      for (const key of keys) {
        const raw = sessionStorage.getItem(key);
        if (raw) {
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            const filtered = list.filter(m => m && !targetIds.has(String(m.id)) && !targetIds.has(String(m.id).replace('_alias', '')));
            if (filtered.length !== list.length) {
              sessionStorage.setItem(key, JSON.stringify(filtered));
            }
          }
        }
      }
    } catch {}
  }

  // 4. Purge from localChatDB (IndexedDB & memory store)
  try {
    localChatDB.deleteMessage(normId).catch(() => {});
  } catch {}
};

export default function SharedChatInterface({ 
  roomType = "global", 
  roomId = null, 
  groupId = null,
  group: propGroup = null,
  roomTitle = "BATTLEHUB", 
  roomAvatar = null,
  isClosed = false, 
  isRegistered = true, 
  onExpand, 
  onShrink, 
  user: propUser,
  customHeaderActions,
  customMenuItems: propCustomMenuItems,
  recipient = null,
  isGlobal = false,
  hideHeader = false,
  disableCalling = false,
  customSubtitle = null,
  tournamentContext = null,
  availableChats = [],
  groups = [],
  isSelfChat: propIsSelfChat = false,
  onViewProfile = null
}) {
  const navigate = useNavigate();
  const authContext = useAuth();
  const authUser = authContext?.user || null;
  const [user, setUser] = useState(() => {
    if (propUser) return propUser;
    if (authUser) return authUser;
    if (typeof localStorage !== 'undefined') {
      try {
        const u1 = localStorage.getItem('user');
        if (u1) return JSON.parse(u1);
        const u2 = localStorage.getItem('bh_cached_profile_v2');
        if (u2) return JSON.parse(u2);
      } catch {}
    }
    return null;
  });

  useEffect(() => {
    if (propUser?.id) setUser(propUser);
    else if (authUser?.id && !user?.id) setUser(authUser);
  }, [propUser, authUser]);

  const myIdsSet = React.useMemo(() => {
    let storedUser = null;
    try {
      const rawUser = typeof window !== 'undefined' ? (localStorage.getItem('user') || localStorage.getItem('bh_cached_profile_v2')) : null;
      if (rawUser) storedUser = JSON.parse(rawUser);
    } catch {}
    return new Set(getAllUserIds(user, propUser, authUser, storedUser));
  }, [user, propUser, authUser]);
  const Entity = roomType === "global" ? GlobalChatEntity : 
                 (roomType === "group" || roomType === "direct") ? GroupChatMessageEntity : 
                 TournamentChatEntity;

  const roomBaseKey = roomId || groupId || 'global';
  const isDirectChat = Boolean(
    roomType === "direct" || 
    recipient || 
    (groupId && String(groupId).startsWith("direct_"))
  );
  const isSelfChat = Boolean(
    propIsSelfChat || 
    recipient?.isSelfChat || 
    (recipient?.id && (user?.id || propUser?.id) && String(recipient.id) === String(user?.id || propUser?.id)) ||
    (groupId && groupId.startsWith("direct_") && groupId.replace("direct_", "").split("_")[0] === groupId.replace("direct_", "").split("_")[1])
  );
  const effectiveRoomTitle = isSelfChat ? 'You' : (recipient ? getUserDisplayName(recipient) : roomTitle);
  const canonicalDirectKey = useMemo(() => {
    if (!isDirectChat) return null;
    const myId = user?.id || propUser?.id;
    const otherId = recipient?.id || recipient?.user_id || recipient?.uid;
    if (myId && otherId) {
      return getCanonicalDirectChatKey(myId, otherId);
    }
    if (groupId && String(groupId).startsWith("direct_")) {
      const parts = String(groupId).replace("direct_", "").split("_");
      if (parts.length >= 2) {
        return getCanonicalDirectChatKey(parts[0], parts[1]);
      }
    }
    return null;
  }, [isDirectChat, user?.id, propUser?.id, recipient?.id, recipient?.user_id, recipient?.uid, groupId]);

  const activeRoomKey = canonicalDirectKey || `${roomType}_${roomBaseKey}`;
  useHideBottomNav(true, `shared-chat-${activeRoomKey}`);

  const getDirectChatKeys = () => {
    const list = [];
    if (groupId) list.push(groupId);
    if (roomId) list.push(roomId);
    if ((roomType === "group" || roomType === "direct") && groupId?.startsWith("direct_")) {
      const rawParts = groupId.replace("direct_", "").split("_");
      if (rawParts.length >= 2) {
        const canFromGroup = getCanonicalDirectChatKey(rawParts[0], rawParts[1]);
        if (canFromGroup) list.push(canFromGroup);
        list.push(`direct_${rawParts[0]}_${rawParts[1]}`);
        list.push(`direct_${rawParts[1]}_${rawParts[0]}`);

        // Automatically expand all alias clusters directly from the room ID
        const partAIds = getAllUserIds(rawParts[0]);
        const partBIds = getAllUserIds(rawParts[1]);
        partAIds.forEach(a => partBIds.forEach(b => {
          list.push(`direct_${a}_${b}`);
          list.push(`direct_${b}_${a}`);
          const cKey = getCanonicalDirectChatKey(a, b);
          if (cKey) list.push(cKey);
        }));
      }
      if (recipient) {
        const myIds = getAllUserIds(user, propUser);
        const otherIds = getAllUserIds(recipient);
        const canDirect = getCanonicalDirectChatKey(user?.id || propUser?.id, recipient.id || recipient.user_id || recipient.uid);
        if (canDirect) list.push(canDirect);
        myIds.forEach(m => otherIds.forEach(o => {
          list.push(`direct_${m}_${o}`);
          list.push(`direct_${o}_${m}`);
          const canKey = getCanonicalDirectChatKey(m, o);
          if (canKey) list.push(canKey);
        }));
      }
    }
    if (list.length === 0) list.push(roomBaseKey);
    return Array.from(new Set(list));
  };

  const syncCaches = (msgs) => {
    if (!Array.isArray(msgs)) return;
    const directKeys = getDirectChatKeys();
    const allKeys = Array.from(new Set([activeRoomKey, roomBaseKey, ...directKeys]));
    const trimmed = msgs.slice(-50);
    allKeys.forEach(k => {
      chatMemoryCache.set(k, msgs);
      chatMemoryCache.set(`group_${k}`, msgs);
      try {
        const serialized = JSON.stringify(trimmed);
        localStorage.setItem(`chat_cache_${k}`, serialized);
        sessionStorage.setItem(`chat_cache_${k}`, serialized);
      } catch {}
    });
  };

  const getInitialCachedMessages = () => {
    const directKeys = getDirectChatKeys();
    const keysToCheck = [
      activeRoomKey,
      roomBaseKey,
      `group_${roomBaseKey}`,
      roomBaseKey.replace(/^group_/, '')
    ];
    directKeys.forEach(k => {
      keysToCheck.push(k);
      keysToCheck.push(`group_${k}`);
      keysToCheck.push(`${roomType}_${k}`);
    });
    const uniqueKeys = Array.from(new Set(keysToCheck));

    let storedUser = null;
    try {
      const rawUser = typeof window !== 'undefined' ? localStorage.getItem('user') : null;
      if (rawUser) storedUser = JSON.parse(rawUser);
    } catch {}
    const myIds = getAllUserIds(user, propUser, storedUser);

    const sanitizeMessages = (list) => {
      if (!Array.isArray(list)) return [];
      return list.map(m => {
        if (!m || !m.id) return m;
        const isTemp = String(m.id).startsWith('temp_') || String(m.id).startsWith('opt_') || String(m.id).startsWith('upload_') || m.isFailed || m.delivery_status === 'failed';
        if (!isTemp) {
          return {
            ...m,
            isPending: false,
            delivery_status: (m.delivery_status === 'pending' || !m.delivery_status)
              ? (m.is_read ? 'read' : m.is_delivered ? 'delivered' : 'sent')
              : m.delivery_status
          };
        }
        return m;
      });
    };

    const aggregated = [];
    const seenIds = new Set();

    // 0. Synchronous query to localChatDB Memory Store & Fast Disk Cache
    try {
      const syncLocal = localChatDB.getSynchronousMessages(uniqueKeys, 35, myIds);
      if (Array.isArray(syncLocal) && syncLocal.length > 0) {
        syncLocal.forEach(m => {
          if (!m || !m.id) return;
          if (!isMessageVisibleForUser(m, myIds)) return;
          const normId = String(m.id).replace('_alias', '');
          if (!seenIds.has(normId)) {
            seenIds.add(normId);
            aggregated.push(m);
          }
        });
      }
    } catch {}

    for (const k of uniqueKeys) {
      let list = null;
      if (chatMemoryCache.has(k)) {
        const cached = chatMemoryCache.get(k);
        if (Array.isArray(cached) && cached.length > 0) {
          list = cached;
        }
      }
      if (!list) {
        try {
          const stored = localStorage.getItem(`chat_cache_${k}`) || 
                         sessionStorage.getItem(`chat_cache_${k}`) || 
                         localStorage.getItem(`bh_recent_messages_${k}`);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
              list = parsed;
            }
          }
        } catch {}
      }

      if (Array.isArray(list)) {
        list.forEach(m => {
          if (!m || !m.id) return;
          if (!isMessageVisibleForUser(m, myIds)) return;
          const normId = String(m.id).replace('_alias', '');
          if (!seenIds.has(normId)) {
            seenIds.add(normId);
            aggregated.push(m);
          }
        });
      }
    }

    if (aggregated.length > 0) {
      aggregated.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
      const sanitized = sanitizeMessages(aggregated);
      const tombstoned = sanitizeAndApplyTombstones(sanitized, myIds);
      chatMemoryCache.set(activeRoomKey, tombstoned);
      chatMemoryCache.set(roomBaseKey, tombstoned);
      preloadAllChatImages(tombstoned);
      return tombstoned;
    }
    return [];
  };

  const initialCached = getInitialCachedMessages();
  const [messages, setMessages] = useState(initialCached);
  const [newMessage, setNewMessage] = useState("");
  const [loading, setLoading] = useState(initialCached.length === 0);

  // Failsafe timer: NEVER keep chat skeleton loading for more than 400ms
  useEffect(() => {
    const failsafe = setTimeout(() => {
      setLoading(false);
    }, 400);
    return () => clearTimeout(failsafe);
  }, [activeRoomKey]);

  // Asynchronously hydrate from LocalChatDB (IndexedDB) on mount
  useEffect(() => {
    let isMounted = true;
    const directKeys = getDirectChatKeys();
    let storedUser = null;
    try {
      const rawUser = typeof window !== 'undefined' ? localStorage.getItem('user') : null;
      if (rawUser) storedUser = JSON.parse(rawUser);
    } catch {}
    const myIds = getAllUserIds(user, propUser, storedUser);

    localChatDB.getMessages(directKeys, 50, myIds).then(localMsgs => {
      if (isMounted && Array.isArray(localMsgs) && localMsgs.length > 0) {
        setMessages(prev => {
          const sanitizedLocal = sanitizeAndApplyTombstones(localMsgs, myIds);
          const existingIds = new Set(sanitizedLocal.map(m => String(m.id).replace('_alias', '')));
          const pending = prev.filter(m => {
            if (!m || !m.id) return false;
            const isUnsentOrFailed = (String(m.id).startsWith('temp_') || String(m.id).startsWith('opt_') || String(m.id).startsWith('upload_')) || m.isPending || m.isFailed || m.delivery_status === 'failed';
            if (!isUnsentOrFailed) return false;
            const mTime = new Date(m.created_at || m.created_date || 0).getTime();
            const alreadySaved = sanitizedLocal.some(l => {
              if (l.id === m.id) return true;
              const isSameSender = (l.user_id === m.user_id) || (myIds.includes(l.user_id) && myIds.includes(m.user_id));
              if (isSameSender && l.message === m.message) {
                const lTime = new Date(l.created_at || l.created_date || 0).getTime();
                return (mTime > 0 && lTime > 0 && Math.abs(lTime - mTime) < 600000) || !mTime || !lTime;
              }
              return false;
            });
            if (alreadySaved && (String(m.id).startsWith('temp_') || String(m.id).startsWith('opt_') || m.isFailed)) {
              localChatDB.deleteMessage(m.id).catch(() => {});
            }
            return !alreadySaved && !existingIds.has(String(m.id).replace('_alias', ''));
          });
          const extraPrev = prev.filter(p => {
            if (!p || !isMessageVisibleForUser(p, myIds)) return false;
            return !existingIds.has(String(p.id).replace('_alias', '')) && !pending.includes(p);
          });
          const combined = sanitizeAndApplyTombstones([...sanitizedLocal, ...extraPrev, ...pending], myIds);
          combined.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
          if (prev.length === combined.length && prev.length > 0) {
            const prevLast = prev[prev.length - 1];
            const combLast = combined[combined.length - 1];
            if (prevLast?.id === combLast?.id && prevLast?.delivery_status === combLast?.delivery_status && prevLast?.message === combLast?.message) {
              return prev;
            }
          }
          syncCaches(combined);
          return combined;
        });
        setLoading(false);
        setTimeout(() => prefillLookaheadQueue(), 250);
      }
    }).catch(e => console.warn('[SharedChatInterface] LocalDB load error:', e));
    return () => { isMounted = false; };
  }, [groupId, roomId, recipient?.id]);

  // Track active chat window & listen for global realtime delivery tick updates
  useEffect(() => {
    const activeTarget = groupId || roomId || 'global';
    const directKeys = getDirectChatKeys();
    const recipientIds = recipient ? getAllUserIds(recipient) : [];

    window.ACTIVE_CHAT_GROUP_ID = activeTarget;
    window.ACTIVE_CHAT_KEYS = new Set(directKeys);
    window.ACTIVE_CHAT_RECIPIENT_IDS = new Set(recipientIds);
    window.ACTIVE_CHAT_RECIPIENT_ID = recipient?.id || null;

    // Clear active Android notification card for this conversation upon entering
    try {
      if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform()) {
        import('@capacitor/core').then(({ registerPlugin }) => {
          const NativeCall = registerPlugin('NativeCall');
          if (NativeCall && NativeCall.clearChatNotification) {
            NativeCall.clearChatNotification({ chatId: activeTarget }).catch(() => {});
          }
          const callerName = recipient?.ign || recipient?.full_name || '';
          if (NativeCall && NativeCall.clearMissedCalls && callerName) {
            NativeCall.clearMissedCalls({ callerName }).catch(() => {});
          }
        }).catch(() => {});
      }
    } catch (_) {}

    const handleMsgUpdate = (e) => {
      const updated = e.detail;
      if (updated && updated.id) {
        const myIds = getAllUserIds(user, propUser);
        const normId = String(updated.id).replace('_alias', '');
        const isDeletedForMe = Boolean(
          (myIds.length > 0 && Array.isArray(updated.cleared_by) && updated.cleared_by.some(id => myIds.includes(id))) ||
          (myIds.length > 0 && Array.isArray(updated.deleted_for) && updated.deleted_for.some(id => myIds.includes(id)))
        );

        if (isDeletedForMe) {
          setMessages(prev => {
            const filtered = prev.filter(m => String(m.id).replace('_alias', '') !== normId && m.id !== updated.id);
            syncCaches(filtered);
            return filtered;
          });
          localChatDB.deleteMessage(normId).catch(() => {});
          localChatDB.deleteMessage(updated.id).catch(() => {});
          return;
        }

        if (updated.is_deleted) {
          setMessages(prev => {
            const next = prev.map(m => {
              const mNorm = String(m.id).replace('_alias', '');
              if (mNorm === normId || m.id === updated.id) {
                return { ...m, ...updated, is_deleted: true, message: "🚫 This message was deleted", message_type: "text", reactions: {} };
              }
              return m;
            });
            syncCaches(next);
            return next;
          });
          localChatDB.saveMessage({ ...updated, is_deleted: true, message: "🚫 This message was deleted", message_type: "text", reactions: {} }).catch(() => {});
          return;
        }

        setMessages(prev => {
          const next = prev.map(m => (m.id === updated.id || String(m.id).replace('_alias', '') === normId) ? { ...m, ...updated } : m);
          syncCaches(next);
          return next;
        });
      }
    };

    const handleMsgDelete = (e) => {
      const { id, normId } = e.detail || {};
      if (id || normId) {
        setMessages(prev => {
          const filtered = prev.filter(m => m.id !== id && String(m.id).replace('_alias', '') !== normId);
          syncCaches(filtered);
          return filtered;
        });
        if (normId) localChatDB.deleteMessage(normId).catch(() => {});
        if (id) localChatDB.deleteMessage(id).catch(() => {});
      }
    };

    window.addEventListener('bh_message_updated', handleMsgUpdate);
    window.addEventListener('bh_message_deleted', handleMsgDelete);

    return () => {
      if (window.ACTIVE_CHAT_GROUP_ID === activeTarget) {
        window.ACTIVE_CHAT_GROUP_ID = null;
        window.ACTIVE_CHAT_KEYS = null;
        window.ACTIVE_CHAT_RECIPIENT_IDS = null;
        window.ACTIVE_CHAT_RECIPIENT_ID = null;
      }
      window.removeEventListener('bh_message_updated', handleMsgUpdate);
      window.removeEventListener('bh_message_deleted', handleMsgDelete);
    };
  }, [groupId, roomId, recipient?.id]);
  const { onlineUserIds, isOnline: checkIsPresenceOnline } = usePresence();
  const [messagesLimit, setMessagesLimit] = useState(30);
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [pinnedMessage, setPinnedMessage] = useState(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadDividerId, setUnreadDividerId] = useState(null);
  const unreadCalculatedRef = useRef(false);
  const chatRealtimeChannelRef = useRef(null);
  const targetScrollUnreadRef = useRef(null);
  const unreadDividerTimerRef = useRef(null);
  const userHasManuallyScrolled = useRef(false);
  const userInteractedRef = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [activeUploads, setActiveUploads] = useState({});
  const [mediaViewer, setMediaViewer] = useState(null);
  const [activeUsersList, setActiveUsersList] = useState([]);
  const [viewProfileId, setViewProfileId] = useState(null);

  const handleOpenProfile = useCallback((targetUid) => {
    if (!targetUid) return;
    if (typeof onViewProfile === 'function') {
      onViewProfile(targetUid);
    } else {
      setViewProfileId(targetUid);
    }
  }, [onViewProfile]);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [messageInfoTarget, setMessageInfoTarget] = useState(null);

  const [selectedReactionMsg, setSelectedReactionMsg] = useState(null);
  const [editText, setEditText] = useState("");
  const [chatBgImage, setChatBgImage] = useState(() => {
    try {
      return localStorage.getItem("chat_bg_image") || "/CHAT%20BACKGROUND.png?v=2";
    } catch {
      return "/CHAT%20BACKGROUND.png?v=2";
    }
  });
  const [chatDP, setChatDP] = useState(roomAvatar || "");

  useEffect(() => {
    // Load custom chat background from ChatSettings if configured by admin
    const loadChatSettings = async () => {
      try {
        const { ChatSettings } = await import("@/entities/ChatSettings");
        const allSettings = await ChatSettings.list().catch(() => []);
        if (allSettings?.[0]?.background_url) {
          const bg = allSettings[0].background_url;
          setChatBgImage((prev) => {
            if (prev !== bg) {
              try { localStorage.setItem("chat_bg_image", bg); } catch {}
              return bg;
            }
            return prev;
          });
        }
      } catch (e) {
        // keep default /CHAT%20BACKGROUND.png?v=2
      }
    };
    loadChatSettings();
  }, []);

  useEffect(() => {
    if (roomAvatar) setChatDP(roomAvatar);
  }, [roomAvatar]);
  const [showReactionPicker, setShowReactionPicker] = useState(null);
  const [showReactors, setShowReactors] = useState(null); // { emoji, users }
  const [showPinnedFull, setShowPinnedFull] = useState(false);
  const [mediaFeedback, setMediaFeedback] = useState(null);
  const [mediaMenuOpen, setMediaMenuOpen] = useState(false);
  const [mediaControlsVisible, setMediaControlsVisible] = useState(true);
  const [mediaRotation, setMediaRotation] = useState(0);
  const [mediaReplyText, setMediaReplyText] = useState("");
  const [showMediaEmojiPicker, setShowMediaEmojiPicker] = useState(false);
  const [mediaDismissOffset, setMediaDismissOffset] = useState(0);
  const [forwardModalData, setForwardModalData] = useState(null);
  const [imageEditorOpen, setImageEditorOpen] = useState(false);
  const [pendingImageAttachment, setPendingImageAttachment] = useState(null);
  const mediaTouchStartRef = useRef(null);
  const lastMediaClickTimeRef = useRef(0);
  const [quickReactions, setQuickReactions] = useState(() => {
    try {
      const saved = localStorage.getItem('user_quick_reactions');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length === 5) return parsed;
      }
    } catch {}
    return REACTIONS;
  });
  const [showAllEmojis, setShowAllEmojis] = useState(false);
  const lastDropdownCloseTime = useRef(0);
  const [ytViewer, setYtViewer] = useState(null); 
  const [customMenuItems, setCustomMenuItems] = useState(propCustomMenuItems || null);
  useEffect(() => {
    setCustomMenuItems(propCustomMenuItems || null);
  }, [propCustomMenuItems]);
  const { initiateCall, activeCall, endCall } = useCall();

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const attachmentMenuRef = useRef(null);
  const emojiPickerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (attachmentMenuRef.current && !attachmentMenuRef.current.contains(e.target)) {
        setShowAttachmentMenu(false);
      }
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(e.target)) {
        setShowEmojiPicker(false);
      }
    };
    if (showAttachmentMenu || showEmojiPicker) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showAttachmentMenu, showEmojiPicker]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [swipedMessageId, setSwipedMessageId] = useState(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [selectedMessageIds, setSelectedMessageIds] = useState([]);
  const [isSelection3DotOpen, setIsSelection3DotOpen] = useState(false);
  const [isMain3DotOpen, setIsMain3DotOpen] = useState(false);

  useEffect(() => {
    if (selectedMessageIds.length === 0) {
      setIsSelection3DotOpen(false);
    }
  }, [selectedMessageIds.length]);
  const [shareDrawerData, setShareDrawerData] = useState(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [failedActionMessage, setFailedActionMessage] = useState(null);
  const longPressFired = useRef(false);
  const lastActionTime = useRef(0);
  const isSelectionMode = selectedMessageIds.length > 0;

  const selectMessage = (msgId) => {
    triggerHaptic('light');
    setSelectedMessageIds(prev => prev.includes(msgId) ? prev : [...prev, msgId]);
  };

  const toggleSelectMessage = (msgId) => {
    triggerHaptic('light');
    setSelectedMessageIds(prev => {
      if (prev.includes(msgId)) {
        return prev.filter(id => id !== msgId);
      } else {
        return [...prev, msgId];
      }
    });
  };

  const clearSelection = () => {
    setSelectedMessageIds([]);
    setShowAllEmojis(false);
  };

  const [typingUsers, setTypingUsers] = useState([]);
  const typingTimersRef = useRef({});
  const [presenceUsers, setPresenceUsers] = useState(new Set());
  
  const [realtimeRecipient, setRealtimeRecipient] = useState(recipient);

  useEffect(() => {
    let targetId = recipient?.id;
    if (!targetId && (groupId?.startsWith("direct_") || roomId?.startsWith("direct_")) && user?.id) {
      const activeDirectId = groupId || roomId;
      const parts = activeDirectId.replace("direct_", "").split("_");
      targetId = parts.find(id => id && id.toString() !== user.id.toString());
    }
    if (!targetId) return;

    // 1. Initial fetch of latest recipient profile & last_active
    supabase.from('users').select('*').or(`id.eq.${targetId},auth_id.eq.${targetId}`).maybeSingle().then(({ data }) => {
      if (data) setRealtimeRecipient(data);
    }).catch(() => {});

    // 2. Realtime postgres_changes subscription for sub-second status & last seen sync
    const recipientStatusChannel = supabase.channel(`recipient_status_${targetId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'users',
        filter: `id=eq.${targetId}`
      }, (payload) => {
        if (payload?.new) {
          setRealtimeRecipient(prev => ({ ...(prev || {}), ...payload.new }));
        }
      })
      .subscribe();

    // 3. Fallback poll every 30 seconds
    const intervalId = setInterval(() => {
      supabase.from('users').select('*').or(`id.eq.${targetId},auth_id.eq.${targetId}`).maybeSingle().then(({ data }) => {
        if (data) setRealtimeRecipient(prev => ({ ...(prev || {}), ...data }));
      }).catch(() => {});
    }, 30000);

    return () => {
      supabase.removeChannel(recipientStatusChannel);
      clearInterval(intervalId);
    };
  }, [recipient?.id, groupId, roomId, user?.id]);

  const [realtimeUser, setRealtimeUser] = useState(propUser);
  useEffect(() => {
    if (!propUser?.id) return;
    supabase.from('users').select('*').eq('id', propUser.id).maybeSingle().then(({ data }) => {
      if (data) setRealtimeUser(data);
    }).catch(() => {});
  }, [propUser?.id]);

  const [realtimeGroup, setRealtimeGroup] = useState(() => {
    if (propGroup) return propGroup;
    if (typeof localStorage !== 'undefined' && groupId) {
      try {
        const raw = localStorage.getItem(`bh_active_group_${groupId}`);
        if (raw) return JSON.parse(raw);
      } catch(e) {}
    }
    return null;
  });

  useEffect(() => {
    if (propGroup) setRealtimeGroup(propGroup);
  }, [propGroup]);

  useEffect(() => {
    if (roomType !== "group" || !groupId) return;
    supabase.from('user_groups').select('*').eq('id', groupId).maybeSingle().then(async ({ data }) => {
      if (data) {
        setRealtimeGroup(data);
        try { localStorage.setItem(`bh_active_group_${groupId}`, JSON.stringify(data)); } catch(e) {}
      } else {
        // Also check if this groupId is an active Party from parties table
        const { data: partyData } = await supabase.from('parties').select('*').eq('id', groupId).maybeSingle();
        if (partyData) {
          const partyGroup = {
            id: partyData.id,
            name: partyData.name ? `${partyData.name} Party` : 'Party Chat',
            members: Array.isArray(partyData.members) ? partyData.members : [],
            admin_id: partyData.leader_id,
            admins: [partyData.leader_id],
            is_party: true
          };
          setRealtimeGroup(partyGroup);
          try { localStorage.setItem(`bh_active_group_${groupId}`, JSON.stringify(partyGroup)); } catch(e) {}
        }
      }
    }).catch(() => {});
  }, [roomType, groupId]);

  const [groupMembersData, setGroupMembersData] = useState([]);
  useEffect(() => {
    if (roomType !== "group") return;
    const memberIds = Array.isArray(realtimeGroup?.members) ? realtimeGroup.members : [];
    if (memberIds.length === 0) return;

    let isMounted = true;
    supabase
      .from('users')
      .select('id, full_name, ign, avatar_url, last_active, activity_status, role')
      .in('id', memberIds)
      .then(({ data, error }) => {
        if (!error && data && isMounted) {
          const mappedData = data.map(u => ({
            ...u,
            username: u.ign || u.full_name || 'Player'
          }));
          setGroupMembersData(mappedData);
        }
      })
      .catch((err) => {
        console.error("Error loading group members:", err);
      });

    return () => { isMounted = false; };
  }, [roomType, realtimeGroup?.members]);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);

  const isBlocked = user?.blocked_users?.includes(realtimeRecipient?.id);
  const amIBlocked = realtimeRecipient?.blocked_users?.includes(user?.id);
  const isChatBlocked = isBlocked || amIBlocked;
  
  const isGroupAdmin = realtimeGroup?.admins?.includes(user?.id) || realtimeGroup?.admin_id === user?.id;
  const canSendGroupMessage = roomType === "group" && realtimeGroup ? !(realtimeGroup?.settings_send_messages === "admins" && !isGroupAdmin) : true;
  
  const onlineCount = useMemo(() => {
    if (roomType === "group" && realtimeGroup) {
      const members = Array.isArray(realtimeGroup?.members) ? realtimeGroup.members : [];
      const activeMembers = members.filter(mId => checkIsPresenceOnline(mId));
      return Math.max(1, activeMembers.length);
    }
    return Math.max(1, onlineUserIds.size);
  }, [roomType, realtimeGroup?.members, onlineUserIds, checkIsPresenceOnline]);
    
  const recordingTimerRef = useRef(null);
  const cancelRecordingRef = useRef(false);

  // Poll states
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState([{ id: '1', text: '' }, { id: '2', text: '' }]);

  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const chatContainerRef = useRef(null);
  const messagesContentRef = useRef(null);
  const textareaRef = useRef(null);
  const isUserScrolledUp = useRef(false);
  const initialScrollDone = useRef(false);
  const prevMessagesLength = useRef(0);
  const lastMessageIdRef = useRef(null);
  const touchStartRef = useRef(0);
  const touchStartYRef = useRef(0);
  const longPressTimer = useRef(null);

  // Performance: Pagination & windowing to eliminate chat lag (WhatsApp Level Smoothness)
  const [visibleCount, setVisibleCount] = useState(60);
  const isLoadingEarlier = useRef(false);
  const scrollAnchorRef = useRef(null);
  const [isFetchingOlder, setIsFetchingOlder] = useState(false);
  const hasMoreServerMessages = useRef(true);

  // ⚡ WhatsApp-Pipeline: Proactive Double-Buffering Lookahead Queue in RAM
  // Pre-fetches the next batch of older messages into memory BEFORE user reaches the scroll threshold!
  const lookaheadOlderQueueRef = useRef([]);
  const isRefillingLookaheadRef = useRef(false);

  const filteredMessages = React.useMemo(() => {
    const myIds = getAllUserIds(realtimeUser || user, propUser);
    const list = messages.filter(m => {
      if (!m || !isMessageVisibleForUser(m, myIds)) return false;
      if (searchQuery.trim() && !m.message?.toLowerCase().includes(searchQuery.toLowerCase())) return false;

      let notClearedByMe = true;
      if (roomType === "group" && groupId && !groupId.startsWith("direct_")) {
        const clearedTime = (realtimeUser || user)?.cleared_group_chats?.[groupId] || 0;
        const msgTime = new Date(m.created_at || m.created_date || 0).getTime() || 0;
        notClearedByMe = msgTime > clearedTime;
      }

      // Hide messages from blocked users
      const isSenderBlocked = (realtimeUser || user)?.blocked_users?.includes(m.sender_id || m.user_id);
      if (isSenderBlocked) return false;

      return notClearedByMe;
    });

    // WhatsApp Standard: Strict chronological ascending sort (oldest to newest)
    list.sort((a, b) => {
      const timeA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
      const timeB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
      if (timeA !== timeB) return timeA - timeB;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    return list;
  }, [messages, searchQuery, roomType, groupId, realtimeUser, user]);

  const totalFilteredCount = filteredMessages.length;
  const displayedMessages = searchQuery.trim() || totalFilteredCount <= visibleCount
    ? filteredMessages
    : filteredMessages.slice(totalFilteredCount - visibleCount);

  // WhatsApp-Level Smooth Scroll Anchoring (Zero Jitter / Zero Jumping when older messages load)
  useLayoutEffect(() => {
    if (scrollAnchorRef.current && chatContainerRef.current) {
      const container = chatContainerRef.current;
      const { prevScrollHeight, prevScrollTop } = scrollAnchorRef.current;
      const newScrollHeight = container.scrollHeight;
      const heightDiff = newScrollHeight - prevScrollHeight;
      if (heightDiff > 0) {
        container.scrollTop = prevScrollTop + heightDiff;
      }
      scrollAnchorRef.current = null;
      isLoadingEarlier.current = false;
      setIsFetchingOlder(false);
    }
  }, [displayedMessages.length]);

  // ⚡ WhatsApp Lookahead Background Prefetcher
  // Refills RAM queue in background before user reaches scroll boundary
  const prefillLookaheadQueue = useCallback(async () => {
    if (isRefillingLookaheadRef.current || !hasMoreServerMessages.current || messages.length === 0) return;

    // Determine oldest timestamp from either lookahead queue or active messages
    const currentOldest = (lookaheadOlderQueueRef.current && lookaheadOlderQueueRef.current.length > 0)
      ? lookaheadOlderQueueRef.current[0]
      : messages[0];
    const oldestTime = currentOldest ? (currentOldest.created_at || currentOldest.created_date) : null;
    if (!oldestTime) return;

    isRefillingLookaheadRef.current = true;
    try {
      const currentUserId = user?.id || propUser?.id;
      const directKeys = (roomType === "group" || roomType === "direct") && groupId
        ? (groupId.startsWith('direct_') ? getDirectChatKeys() : [groupId])
        : [roomId || roomType];

      // 1. Fast Layer: Check Local IndexedDB (0ms)
      const localOlder = await localChatDB.getOlderMessages(directKeys, oldestTime, 50, currentUserId).catch(() => []);
      const existingIds = new Set([
        ...messages.map(p => p.id),
        ...lookaheadOlderQueueRef.current.map(p => p.id)
      ]);
      const localUnique = (localOlder || []).filter(f => !existingIds.has(f.id));

      if (localUnique.length > 0) {
        lookaheadOlderQueueRef.current = [...localUnique, ...lookaheadOlderQueueRef.current];
        lookaheadOlderQueueRef.current.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
      }

      // 2. Network Layer: If lookahead buffer is shallow (< 20) and server has more, fill from Supabase in background
      if (lookaheadOlderQueueRef.current.length < 20 && hasMoreServerMessages.current) {
        const queueOldest = lookaheadOlderQueueRef.current[0] || currentOldest;
        const refOldestTime = queueOldest ? (queueOldest.created_at || queueOldest.created_date) : oldestTime;

        const colName = roomType === "global" ? "global_chats" : 
                        (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                        "tournament_chats";
        let q = supabase.from(colName).select('*');
        if (roomType === "tournament" && roomId) {
          q = q.eq('tournament_id', roomId);
        } else if ((roomType === "group" || roomType === "direct") && groupId) {
          if (groupId.startsWith('direct_') && directKeys.length > 0) {
            q = q.in('group_id', directKeys);
          } else {
            q = q.eq('group_id', groupId);
          }
        }
        q = q.lt('created_at', refOldestTime).order('created_at', { ascending: false }).limit(50);
        const { data, error } = await q;

        if (error || !data || data.length === 0) {
          hasMoreServerMessages.current = false;
        } else {
          const myIds = getAllUserIds(user, propUser, authUser);
          const filteredOlder = sanitizeAndApplyTombstones(data || [], myIds).reverse();
          if (filteredOlder.length === 0) {
            hasMoreServerMessages.current = false;
          } else {
            const currentIds = new Set([
              ...messages.map(p => p.id),
              ...lookaheadOlderQueueRef.current.map(p => p.id)
            ]);
            const newUnique = filteredOlder.filter(f => !currentIds.has(f.id));
            if (newUnique.length > 0) {
              lookaheadOlderQueueRef.current = [...newUnique, ...lookaheadOlderQueueRef.current];
              lookaheadOlderQueueRef.current.sort((a, b) => new Date(a.created_at || a.created_date || 0) - new Date(b.created_at || b.created_date || 0));
              localChatDB.saveMessages(newUnique).catch(() => {});
            } else {
              hasMoreServerMessages.current = false;
            }
          }
        }
      }
    } catch (err) {
      console.warn('[SharedChatInterface] Lookahead prefill error:', err);
    } finally {
      isRefillingLookaheadRef.current = false;
    }
  }, [messages, roomType, roomId, groupId, user?.id, propUser?.id]);

  // Fetch older history from Supabase without tearing down the realtime channel
  const fetchOlderMessages = useCallback(async () => {
    if (!hasMoreServerMessages.current || isFetchingOlder || messages.length === 0) return;
    const oldestTime = messages.reduce((min, m) => {
      const t = m.created_at || m.created_date;
      if (!t) return min;
      if (!min) return t;
      return new Date(t).getTime() < new Date(min).getTime() ? t : min;
    }, null) || messages[0]?.created_at || messages[0]?.created_date;
    if (!oldestTime) return;

    setIsFetchingOlder(true);
    isLoadingEarlier.current = true;

    try {
      const currentUserId = user?.id || propUser?.id;
      const directKeys = (roomType === "group" || roomType === "direct") && groupId
        ? (groupId.startsWith('direct_') ? getDirectChatKeys() : [groupId])
        : [roomId || roomType];

      // WhatsApp Layer 1: Check Local IndexedDB (0ms instant response - accepts ANY local messages >= 1)
      const localOlder = await localChatDB.getOlderMessages(directKeys, oldestTime, 50, currentUserId).catch(() => []);
      const existingIds = new Set(messages.map(p => p.id));
      const localUnique = (localOlder || []).filter(f => !existingIds.has(f.id));

      if (localUnique.length > 0) {
        if (chatContainerRef.current) {
          scrollAnchorRef.current = {
            prevScrollHeight: chatContainerRef.current.scrollHeight,
            prevScrollTop: chatContainerRef.current.scrollTop
          };
        }
        setMessages(prev => {
          const prevIds = new Set(prev.map(p => p.id));
          const finalUnique = localUnique.filter(f => !prevIds.has(f.id));
          const merged = [...finalUnique, ...prev];
          merged.sort((a, b) => {
            const tA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
            const tB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
            return tA - tB;
          });
          syncCaches(merged);
          return merged;
        });
        setVisibleCount(prev => prev + localUnique.length);

        // If local count was small (< 25), silently ask Supabase for more in background
        if (localUnique.length < 25 && hasMoreServerMessages.current) {
          setTimeout(() => prefillLookaheadQueue(), 100);
        }
        return;
      }

      // WhatsApp Layer 2: Fetch next batch from Supabase
      const colName = roomType === "global" ? "global_chats" : 
                      (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                      "tournament_chats";
      let q = supabase.from(colName).select('*');
      if (roomType === "tournament" && roomId) {
        q = q.eq('tournament_id', roomId);
      } else if ((roomType === "group" || roomType === "direct") && groupId) {
        if (groupId.startsWith('direct_') && directKeys.length > 0) {
          q = q.in('group_id', directKeys);
        } else {
          q = q.eq('group_id', groupId);
        }
      }

      q = q.lt('created_at', oldestTime).order('created_at', { ascending: false }).limit(50);
      const { data, error } = await q;

      if (error || !data || data.length === 0) {
        hasMoreServerMessages.current = false;
        setIsFetchingOlder(false);
        isLoadingEarlier.current = false;
        return;
      }

      const myIds = getAllUserIds(user, propUser, authUser);
      const filteredOlder = sanitizeAndApplyTombstones(data || [], myIds).reverse();

      if (filteredOlder.length === 0) {
        hasMoreServerMessages.current = false;
        setIsFetchingOlder(false);
        isLoadingEarlier.current = false;
        return;
      }

      const currentIds = new Set(messages.map(p => p.id));
      const newUnique = filteredOlder.filter(f => !currentIds.has(f.id));

      if (newUnique.length === 0) {
        hasMoreServerMessages.current = false;
        setIsFetchingOlder(false);
        isLoadingEarlier.current = false;
        return;
      }

      if (chatContainerRef.current) {
        scrollAnchorRef.current = {
          prevScrollHeight: chatContainerRef.current.scrollHeight,
          prevScrollTop: chatContainerRef.current.scrollTop
        };
      }

      setMessages(prev => {
        const merged = [...newUnique, ...prev];
        merged.sort((a, b) => {
          const tA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
          const tB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
          return tA - tB;
        });
        syncCaches(merged);
        localChatDB.saveMessages(newUnique).catch(() => {});
        return merged;
      });
      setVisibleCount(prev => prev + newUnique.length);

      // Immediately queue next lookahead fill in background
      setTimeout(() => prefillLookaheadQueue(), 150);
    } catch (e) {
      console.error("Failed to fetch older messages:", e);
      setIsFetchingOlder(false);
      isLoadingEarlier.current = false;
    }
  }, [messages, roomType, roomId, groupId, isFetchingOlder, user?.id, propUser?.id, prefillLookaheadQueue]);

  // ⚡ WhatsApp Smooth Continuous Pagination
  const loadOlderMessages = useCallback(() => {
    if (!chatContainerRef.current || isLoadingEarlier.current) return;
    const container = chatContainerRef.current;

    // Safety watchdog: ensure loading flag never stays hung
    setTimeout(() => {
      if (isLoadingEarlier.current && !isFetchingOlder) {
        isLoadingEarlier.current = false;
      }
    }, 2500);

    // Case 1: We have cached/local messages in memory that are above current visibleCount
    if (totalFilteredCount > visibleCount) {
      isLoadingEarlier.current = true;
      scrollAnchorRef.current = {
        prevScrollHeight: container.scrollHeight,
        prevScrollTop: container.scrollTop
      };
      setVisibleCount(prev => prev + 50);

      // Proactively pre-fetch next batch from IndexedDB/Supabase in the background
      if (totalFilteredCount - (visibleCount + 50) < 30) {
        prefillLookaheadQueue();
      }
      return;
    }

    // Case 2: We have messages already sitting in our RAM Lookahead Queue!
    // Instant 0ms synchronous render - zero pause, zero waiting!
    if (lookaheadOlderQueueRef.current && lookaheadOlderQueueRef.current.length > 0) {
      isLoadingEarlier.current = true;
      const batchToPrepend = [...lookaheadOlderQueueRef.current];
      lookaheadOlderQueueRef.current = [];

      scrollAnchorRef.current = {
        prevScrollHeight: container.scrollHeight,
        prevScrollTop: container.scrollTop
      };

      setMessages(prev => {
        const prevIds = new Set(prev.map(p => p.id));
        const finalUnique = batchToPrepend.filter(f => !prevIds.has(f.id));
        const merged = [...finalUnique, ...prev];
        merged.sort((a, b) => {
          const tA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
          const tB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
          return tA - tB;
        });
        syncCaches(merged);
        return merged;
      });
      setVisibleCount(prev => prev + batchToPrepend.length);

      // Refill lookahead queue asynchronously in background
      setTimeout(() => prefillLookaheadQueue(), 100);
      return;
    }

    // Case 3: All memory messages are displayed & Lookahead Queue empty -> fetch next batch
    if (hasMoreServerMessages.current && !isFetchingOlder && messages.length > 0) {
      fetchOlderMessages();
    }
  }, [totalFilteredCount, visibleCount, isFetchingOlder, messages, fetchOlderMessages, prefillLookaheadQueue]);

  // Open native camera (Capacitor) or mobile HTML5 camera capture
  const handleOpenCamera = async () => {
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform()) {
        const { Camera: CapCamera, CameraResultType, CameraSource } = await import('@capacitor/camera');
        const photo = await CapCamera.getPhoto({
          quality: 85,
          allowEditing: false,
          resultType: CameraResultType.Base64,
          source: CameraSource.Camera,
        });

        if (photo?.base64String) {
          const byteCharacters = atob(photo.base64String);
          const byteNumbers = new Array(byteCharacters.length);
          for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
          }
          const byteArray = new Uint8Array(byteNumbers);
          const format = photo.format || 'jpg';
          const mimeType = `image/${format === 'jpg' ? 'jpeg' : format}`;
          const blob = new Blob([byteArray], { type: mimeType });
          const file = new File([blob], `camera_${Date.now()}.${format}`, {
            type: mimeType
          });
          await uploadAndSendFile(file);
          return;
        }
      }
    } catch (err) {
      console.warn("Native camera failed or dismissed:", err);
      const msg = err?.message?.toLowerCase() || '';
      if (msg.includes('cancel') || msg.includes('user cancelled') || msg.includes('closed')) {
        return;
      }
    }

    // Web / Browser Fallback: HTML5 Camera input
    if (cameraInputRef.current) {
      const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || ('ontouchstart' in window);
      if (isMobile) {
        cameraInputRef.current.setAttribute('capture', 'environment');
      } else {
        cameraInputRef.current.removeAttribute('capture');
      }
      cameraInputRef.current.value = '';
      cameraInputRef.current.click();
    }
  };

  const handleOpenMedia = (url, type) => {
    if (selectedMessageIds.length > 0) return;
    window.history.pushState({ mediaViewer: true }, '');
    setMediaControlsVisible(true);
    setMediaRotation(0);
    setMediaReplyText("");
    setShowMediaEmojiPicker(false);
    setMediaDismissOffset(0);
    
    // Find all media messages in current chat
    const mediaMsgs = messages.filter(m => (m.message_type === 'image' || m.message_type === 'video') && !m.is_deleted);
    
    // URL could be a raw url or include ::filename
    const currentIndex = mediaMsgs.findIndex(m => m.message?.split('::')[0] === url);
    
    if (currentIndex !== -1) {
      setMediaViewer({ items: mediaMsgs, currentIndex, type: 'gallery' });
    } else {
      setMediaViewer({ url, type });
    }
  };

  const handleCloseMedia = () => {
    setMediaViewer(null);
    setMediaMenuOpen(false);
    setMediaControlsVisible(true);
    setMediaRotation(0);
    setMediaReplyText("");
    setShowMediaEmojiPicker(false);
    setMediaDismissOffset(0);
  };

  useRegisterBackHandler(Boolean(mediaViewer), handleCloseMedia);

  const handleDownloadCurrentMedia = () => {
    const currentItem = mediaViewer?.items?.[mediaViewer.currentIndex];
    const rawUrl = currentItem?.message?.split('::')[0] || mediaViewer?.url;
    if (!rawUrl) return;
    let downloadUrl = rawUrl;
    if (downloadUrl.includes('cloudinary.com') && downloadUrl.includes('/upload/')) {
      downloadUrl = downloadUrl.replace('/upload/', '/upload/fl_attachment/');
    }
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.download = `BattleHub_${Date.now()}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setMediaFeedback('Downloading media...');
    setTimeout(() => setMediaFeedback(null), 2500);
  };

  const handleForwardCurrentMedia = () => {
    const currentItem = mediaViewer?.items?.[mediaViewer.currentIndex];
    const rawUrl = currentItem?.message?.split('::')[0] || mediaViewer?.url;
    if (!rawUrl) return;
    setForwardModalData({
      mediaUrl: rawUrl,
      mediaType: currentItem?.message_type || mediaViewer?.type || 'image',
      text: rawUrl
    });
  };

  const handleShowInChat = (targetMsgId) => {
    handleCloseMedia();
    setTimeout(() => {
      const el = document.getElementById(`msg-${targetMsgId}`);
      const container = chatContainerRef.current;
      if (el && container) {
        // Calculate exact scroll position so the element is centered vertically in container
        const elRect = el.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const relativeTop = elRect.top - containerRect.top + container.scrollTop;
        const targetScrollTop = relativeTop - (container.clientHeight / 2) + (el.clientHeight / 2);
        
        container.scrollTo({
          top: Math.max(0, targetScrollTop),
          behavior: 'smooth'
        });

        // Highlight thumbnail or message bubble with pulsing orange ring
        const imgBox = el.querySelector('img') || el.querySelector('.chat-image-box') || el;
        imgBox.classList.add('ring-4', 'ring-[#F35F03]', 'shadow-[0_0_24px_rgba(243,95,3,0.7)]', 'transition-all', 'duration-300');
        setTimeout(() => {
          imgBox.classList.remove('ring-4', 'ring-[#F35F03]', 'shadow-[0_0_24px_rgba(243,95,3,0.7)]');
        }, 2500);
      }
    }, 280);
  };

  const handleDeleteMediaItem = () => {
    setMediaMenuOpen(false);
    const currentItem = mediaViewer?.items?.[mediaViewer.currentIndex];
    if (!currentItem) return;
    setSelectedMessageIds([currentItem.id]);
    setDeleteConfirmOpen(true);
  };

  const handleMediaReaction = async (emojiKey) => {
    const currentItem = mediaViewer?.items?.[mediaViewer.currentIndex];
    if (!currentItem) return;
    await addReaction(currentItem, emojiKey);
    setMediaFeedback(`${emojiKey} reacted`);
    setTimeout(() => setMediaFeedback(null), 1500);
  };

  const sendMediaReply = async () => {
    if (!mediaReplyText.trim() || !user || sending) return;
    const currentItem = mediaViewer?.items?.[mediaViewer.currentIndex];
    const replyTarget = currentItem || (mediaViewer?.url ? { message: mediaViewer.url, message_type: mediaViewer.type, id: null, username: recipient?.ign || recipient?.full_name || 'Media' } : null);
    
    const textToSend = mediaReplyText.trim();
    setMediaReplyText("");
    
    try {
      setSending(true);
      const filteredMessage = filterBadWords(textToSend);
      await Entity.create({
        user_id: user?.id || "",
        username: user?.full_name || user?.username || user?.ign || "Player",
        user_ign: user?.ign || user?.full_name || "Player",
        avatar_url: user?.avatar_url || "",
        sender_email: user?.email || "",
        sender_role: user?.role || "user",
        message: filteredMessage,
        message_type: 'text',
        reply_to_id: replyTarget?.id || null,
        reply_to_text: replyTarget?.message_type === 'image' ? replyTarget.message : (replyTarget?.message?.substring(0, 50) || null),
        reply_to_user: replyTarget?.username || replyTarget?.user_ign || null,
        reply_to_type: replyTarget?.message_type || 'image',
        is_deleted: false,
        is_pinned: false,
        is_read: false,
        reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
        created_date: new Date().toISOString(),
        ...(roomType === "tournament" ? { tournament_id: roomId } : 
            (roomType === "group" || roomType === "direct") ? { group_id: groupId } : {})
      });
      
      setMediaFeedback('Reply sent!');
      setTimeout(() => setMediaFeedback(null), 2000);
    } catch (e) {
      console.error("Failed to send quick reply from media viewer:", e);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    const handlePopState = () => setMediaViewer(null);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const markChatAsRead = useCallback(() => {
    try {
      const activeId = groupId || roomId || "global";
    const currentUserId = user?.id || propUser?.id;
    if (!currentUserId) return;

    localStorage.setItem(`chat_read_${activeId}`, Date.now().toString());
    localStorage.setItem('unreadChatCount', '0');
    window.dispatchEvent(new CustomEvent('chatRead', { detail: { chatId: activeId } }));

    if (activeId.startsWith("direct_")) {
      try {
        const otherUserId = recipient?.id || activeId.replace('direct_', '').replace(currentUserId, '').replace('_', '');
        
        // 1. Reset unread counts on direct_chats across ALL key variations
        const directChatIds = Array.from(new Set([
          activeId,
          `direct_${currentUserId}_${otherUserId}`,
          `direct_${otherUserId}_${currentUserId}`,
          `direct_${[currentUserId, otherUserId].sort().join('_')}`,
          getCanonicalDirectChatKey(currentUserId, otherUserId)
        ].filter(Boolean)));

        const nowStr = Date.now().toString();
        directChatIds.forEach(id => {
          localStorage.setItem(`chat_read_${id}`, nowStr);
        });
        if (otherUserId) {
          localStorage.setItem(`chat_read_${otherUserId}`, nowStr);
        }

        supabase.from('direct_chats').update({
          unread_count: 0,
          unread_counts: {
            [currentUserId]: 0
          }
        }).in('id', directChatIds).then(() => {}).catch(() => {});

        // 2. Mark incoming messages as read in Supabase
        const myIdsSet = new Set(getAllUserIds(user, currentUserId));
        const unreadMsgs = messages.filter(m => !myIdsSet.has(m.user_id) && (m.is_read !== true || m.delivery_status !== 'read'));
        if (unreadMsgs.length > 0) {
          const unreadIds = unreadMsgs.map(m => m.id).filter(id => id && !id.startsWith('temp_'));
          if (unreadIds.length > 0) {
            supabase.from('group_chat_messages')
              .update({ is_read: true, delivery_status: 'read' })
              .in('id', unreadIds)
              .then(() => {})
              .catch(e => console.error("Error marking messages read:", e));

            setMessages(prev => prev.map(m => unreadIds.includes(m.id) ? { ...m, is_read: true, delivery_status: 'read' } : m));
          }
        }

        // WhatsApp Standard: Ensure all unread messages in this direct chat are marked as read in database
        if (directChatIds.length > 0) {
          const myIdArray = Array.from(myIdsSet).filter(Boolean);
          supabase.from('group_chat_messages')
            .update({ is_read: true, delivery_status: 'read' })
            .in('group_id', directChatIds)
            .not('user_id', 'in', `(${myIdArray.join(',')})`)
            .eq('is_read', false)
            .then(() => {})
            .catch(() => {});
        }
      } catch (e) {
        console.error("Direct chat read update error:", e);
      }
    } else if (roomType === "group" && groupId && !groupId.startsWith("direct_")) {
      // 🌟 WhatsApp Standard Group Read Receipts:
      // Mark current user as having read incoming group messages
      try {
        const myIds = getAllUserIds(user, currentUserId);
        const myIdSet = new Set(myIds);
        const unreadGroupMsgs = messages.filter(m => 
          m && m.id && !m.id.startsWith('temp_') &&
          !myIdSet.has(m.user_id) && 
          (!Array.isArray(m.read_by) || !myIds.some(uid => m.read_by.includes(uid)))
        );

        if (unreadGroupMsgs.length > 0) {
          const allMembers = Array.isArray(realtimeGroup?.members) ? realtimeGroup.members : [];

          unreadGroupMsgs.forEach(m => {
            const currentReadBy = Array.isArray(m.read_by) ? [...m.read_by] : [];
            if (!currentReadBy.includes(currentUserId)) {
              currentReadBy.push(currentUserId);
            }
            // Check if every single other member of the group (excluding sender) has now read this message
            const senderIds = new Set(getAllUserIds({ id: m.user_id }, m.user_id));
            const otherMembersOfSender = allMembers.filter(mid => 
              mid && !senderIds.has(mid) && (typeof getCanonicalUserId !== 'function' || !senderIds.has(getCanonicalUserId(mid)))
            );
            const allOtherMembersRead = otherMembersOfSender.length > 0 && otherMembersOfSender.every(mid => 
              currentReadBy.includes(mid) || (typeof getCanonicalUserId === 'function' && currentReadBy.includes(getCanonicalUserId(mid)))
            );

            const updatePayload = {
              read_by: currentReadBy,
              ...(allOtherMembersRead ? { is_read: true, delivery_status: 'read' } : {})
            };

            supabase.from('group_chat_messages')
              .update(updatePayload)
              .eq('id', m.id)
              .then(() => {}, () => {});
          });

          // Optimistically update local message read_by state
          setMessages(prev => prev.map(m => {
            const found = unreadGroupMsgs.find(u => u.id === m.id);
            if (found) {
              const currentReadBy = Array.isArray(m.read_by) ? [...m.read_by] : [];
              if (!currentReadBy.includes(currentUserId)) currentReadBy.push(currentUserId);
              const senderIds = new Set(getAllUserIds({ id: m.user_id }, m.user_id));
              const otherMembersOfSender = allMembers.filter(mid => 
                mid && !senderIds.has(mid) && (typeof getCanonicalUserId !== 'function' || !senderIds.has(getCanonicalUserId(mid)))
              );
              const allOtherMembersRead = otherMembersOfSender.length > 0 && otherMembersOfSender.every(mid => 
                currentReadBy.includes(mid) || (typeof getCanonicalUserId === 'function' && currentReadBy.includes(getCanonicalUserId(mid)))
              );
              return {
                ...m,
                read_by: currentReadBy,
                ...(allOtherMembersRead ? { is_read: true, delivery_status: 'read' } : {})
              };
            }
            return m;
          }));
        }
      } catch (groupReadErr) {
        console.warn('[SharedChatInterface] Group mark-read error:', groupReadErr);
      }
    }

    // WhatsApp Standard: Broadcast chat read event immediately across all open drawers & UI
    window.dispatchEvent(new CustomEvent('bh_chat_read', {
      detail: { chatId: activeId, recipientId: recipient?.id }
    }));

        // WhatsApp Standard: Auto-dismiss Android tray notification when chat is read
        try {
          const targetKey = roomId || groupId;
          if (targetKey && typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform()) {
            import('@capacitor/core').then(({ registerPlugin }) => {
              const NativeCall = registerPlugin('NativeCall');
              if (NativeCall && typeof NativeCall.clearChatNotification === 'function') {
                NativeCall.clearChatNotification({ chatId: targetKey }).catch(() => {});
              }
            }).catch(() => {});
          }
        } catch (_) {}
      } catch (e) {
        console.error("markChatAsRead error:", e);
      }
  }, [groupId, roomId, user?.id, propUser?.id, recipient?.id, messages]);

  // Mark as read when component unmounts (leaving chat)
  useEffect(() => {
    return () => {
      markChatAsRead();
    };
  }, [markChatAsRead]);

  // Auto-mark as read when viewing messages (triggers Blue Double Tick for sender)
  useEffect(() => {
    if (messages.length > 0 && !isUserScrolledUp.current) {
      const timer = setTimeout(() => {
        markChatAsRead();
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [messages.length, markChatAsRead]);

  const getLastReadTimestamp = useCallback(() => {
    const activeId = groupId || roomId || "global";
    const currentUserId = user?.id || propUser?.id;
    const otherId = recipient?.id || (activeId.startsWith('direct_') ? activeId.replace('direct_', '').replace(currentUserId, '').replace('_', '') : null);
    const candidateKeys = [
      `chat_read_${activeId}`,
      otherId ? `chat_read_${otherId}` : null,
      otherId && currentUserId ? `chat_read_direct_${currentUserId}_${otherId}` : null,
      otherId && currentUserId ? `chat_read_direct_${otherId}_${currentUserId}` : null,
      otherId && currentUserId ? `chat_read_direct_${[currentUserId, otherId].sort().join('_')}` : null,
    ].filter(Boolean);

    let maxRead = 0;
    try {
      for (const k of candidateKeys) {
        const val = parseInt(localStorage.getItem(k) || '0');
        if (val > maxRead) maxRead = val;
      }
    } catch {}
    return maxRead;
  }, [groupId, roomId, user?.id, propUser?.id, recipient?.id]);

  const calculateUnreadInfo = useCallback((msgList) => {
    if (!Array.isArray(msgList) || msgList.length === 0) {
      return { firstUnread: null, unreadCount: 0 };
    }

    const currentUserId = user?.id || propUser?.id;
    const initialLastRead = getLastReadTimestamp();
    const passedUnreadCount = Number(recipient?.unreadCount) || 0;

    const incomingIndices = [];
    for (let i = 0; i < msgList.length; i++) {
      const m = msgList[i];
      const isIncoming = currentUserId ? m.user_id !== currentUserId : (recipient ? m.user_id === recipient.id : true);
      if (isIncoming) {
        incomingIndices.push(i);
      }
    }

    if (incomingIndices.length === 0) {
      return { firstUnread: null, unreadCount: 0 };
    }

    // 1. Check against last read timestamp
    if (initialLastRead > 0) {
      let firstIdx = -1;
      let count = 0;
      for (const idx of incomingIndices) {
        const m = msgList[idx];
        const msgTime = new Date(m.created_at || m.created_date || 0).getTime();
        if (msgTime > initialLastRead) {
          if (firstIdx === -1) firstIdx = idx;
          count++;
        }
      }
      if (firstIdx !== -1) {
        return { firstUnread: msgList[firstIdx], unreadCount: count };
      }
      return { firstUnread: null, unreadCount: 0 };
    }

    // 2. Check against unreadCount prop if passed from drawer
    if (passedUnreadCount > 0) {
      const count = Math.min(passedUnreadCount, incomingIndices.length);
      const firstIdx = incomingIndices[incomingIndices.length - count];
      return { firstUnread: msgList[firstIdx], unreadCount: count };
    }

    // 3. Fallback: recent unread messages with is_read === false
    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
    let firstIdx = -1;
    let count = 0;
    for (const idx of incomingIndices) {
      const m = msgList[idx];
      const msgTime = new Date(m.created_at || m.created_date || 0).getTime();
      if (m.is_read === false && msgTime > twoHoursAgo) {
        if (firstIdx === -1) firstIdx = idx;
        count++;
      }
    }
    if (firstIdx !== -1) {
      return { firstUnread: msgList[firstIdx], unreadCount: count };
    }

    return { firstUnread: null, unreadCount: 0 };
  }, [user?.id, propUser?.id, recipient, getLastReadTimestamp]);

  const applyUnreadState = useCallback((info) => {
    if (info?.firstUnread) {
      setUnreadDividerId(info.firstUnread.id);
      setUnreadCount(info.unreadCount);
      targetScrollUnreadRef.current = info.firstUnread.id;
      isUserScrolledUp.current = true;
      setShowScrollBtn(true);
    } else {
      setUnreadDividerId(null);
      setUnreadCount(0);
      targetScrollUnreadRef.current = null;
      isUserScrolledUp.current = false;
      setShowScrollBtn(false);
      markChatAsRead();
    }
  }, [markChatAsRead]);

  // Auto-dismiss unread divider capsule after user has viewed the chat for 2.5 seconds (WhatsApp standard)
  useEffect(() => {
    if (unreadDividerId) {
      if (unreadDividerTimerRef.current) clearTimeout(unreadDividerTimerRef.current);
      unreadDividerTimerRef.current = setTimeout(() => {
        setUnreadDividerId(null);
        setUnreadCount(0);
        targetScrollUnreadRef.current = null;
        markChatAsRead();
      }, 2500);
    }
    return () => {
      if (unreadDividerTimerRef.current) clearTimeout(unreadDividerTimerRef.current);
    };
  }, [unreadDividerId, markChatAsRead]);

  const performScrollToBottom = useCallback((instant = true) => {
    if (unreadDividerTimerRef.current) clearTimeout(unreadDividerTimerRef.current);
    setUnreadDividerId(null);
    setUnreadCount(0);
    targetScrollUnreadRef.current = null;
    if (!chatContainerRef.current) return;
    const container = chatContainerRef.current;
    if (instant) {
      container.scrollTop = container.scrollHeight;
    } else {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    }
    isUserScrolledUp.current = false;
    setShowScrollBtn(false);
  }, []);

  const performScrollToUnread = useCallback(() => {
    if (!chatContainerRef.current) return false;
    const container = chatContainerRef.current;
    const targetId = targetScrollUnreadRef.current;
    if (!targetId) return false;

    const dividerEl = document.getElementById('unread-divider');
    const msgEl = document.getElementById(`msg-${targetId}`);
    const el = dividerEl || msgEl;

    if (el) {
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const relativeTop = elRect.top - containerRect.top + container.scrollTop;

      container.scrollTop = Math.max(0, relativeTop - 20);
      isUserScrolledUp.current = true;
      setShowScrollBtn(true);
      return true;
    }
    return false;
  }, []);

  const attemptScrollToUnreadOrBottom = useCallback(() => {
    if (!chatContainerRef.current) return;

    if (targetScrollUnreadRef.current) {
      const scrolled = performScrollToUnread();
      if (!scrolled) {
        requestAnimationFrame(() => {
          const secondTry = performScrollToUnread();
          if (!secondTry) {
            setTimeout(() => {
              if (targetScrollUnreadRef.current) {
                performScrollToUnread();
              }
            }, 60);
          }
        });
      }
      initialScrollDone.current = true;
      prevMessagesLength.current = messages.length;
      return;
    }

    performScrollToBottom(true);
    initialScrollDone.current = true;
    prevMessagesLength.current = messages.length;
  }, [messages.length, performScrollToBottom, performScrollToUnread]);

  useLayoutEffect(() => {
    if (chatContainerRef.current && !initialScrollDone.current) {
      if (targetScrollUnreadRef.current) return;
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const setChatContainerCallbackRef = useCallback((node) => {
    chatContainerRef.current = node;
    if (node && !initialScrollDone.current) {
      if (targetScrollUnreadRef.current) return;
      node.scrollTop = node.scrollHeight;
    }
  }, []);

  // ⚡ Industry-Standard Rock-Solid Auto-Scroll Anchor
  // Observes content resizes (media loaded, font loaded, text render).
  // If the user hasn't manually scrolled up, it firmly holds the scroll at the bottom.
  useEffect(() => {
    const innerNode = messagesContentRef.current;
    const container = chatContainerRef.current;
    if (!innerNode || !container || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver(() => {
      if (!userInteractedRef.current && !targetScrollUnreadRef.current) {
        container.scrollTop = container.scrollHeight;
        isUserScrolledUp.current = false;
        setShowScrollBtn(false);
      }
    });

    ro.observe(innerNode);
    return () => ro.disconnect();
  }, []);

  const scrollToBottom = useCallback(() => {
    if (unreadDividerTimerRef.current) clearTimeout(unreadDividerTimerRef.current);
    setUnreadDividerId(null);
    userInteractedRef.current = false;
    userHasManuallyScrolled.current = false;
    targetScrollUnreadRef.current = null;
    performScrollToBottom(false);
    setUnreadCount(0);
    isUserScrolledUp.current = false;
    setShowScrollBtn(false);
    markChatAsRead();
  }, [performScrollToBottom, markChatAsRead]);

  const lastScrollTopRef = useRef(0);

  const handleScroll = () => {
    if (!chatContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
    
    const atBottom = scrollHeight - scrollTop - clientHeight <= 45;
    setShowScrollBtn(!atBottom);
    isUserScrolledUp.current = !atBottom;

    if (atBottom) {
      userInteractedRef.current = false;
      userHasManuallyScrolled.current = false;
      if (unreadDividerTimerRef.current) clearTimeout(unreadDividerTimerRef.current);
      setUnreadDividerId(null);
      targetScrollUnreadRef.current = null;
      setUnreadCount(0);
      markChatAsRead();
    } else {
      userInteractedRef.current = true;
    }

    // ⚡ WhatsApp-Level Silent Predictive Prefetch Buffer:
    // Triggers well in advance (within 2400px or 3.0x viewport height) so messages are pre-rendered into RAM before user reaches the top
    const isScrollingUp = scrollTop < (lastScrollTopRef.current || scrollTop);
    lastScrollTopRef.current = scrollTop;
    const prefetchBuffer = isScrollingUp 
      ? Math.max(2400, clientHeight * 3.0) 
      : Math.max(1400, clientHeight * 2.0);

    if (userInteractedRef.current && (scrollTop < prefetchBuffer) && !isLoadingEarlier.current) {
      loadOlderMessages();
    }
  };

  // Instant unread calculation on mount from cache
  useEffect(() => {
    if (initialCached && initialCached.length > 0 && !unreadCalculatedRef.current) {
      const info = calculateUnreadInfo(initialCached);
      applyUnreadState(info);
      unreadCalculatedRef.current = true;
      requestAnimationFrame(() => {
        attemptScrollToUnreadOrBottom();
      });
    }
  }, [calculateUnreadInfo, applyUnreadState, attemptScrollToUnreadOrBottom]);

  // Seamless Virtual Keyboard & Mobile Viewport Synchronization
  useEffect(() => {
    let showSub = null;
    let hideSub = null;
    let isCancelled = false;

    import('@capacitor/keyboard').then(({ Keyboard }) => {
      if (isCancelled) return;
      showSub = Keyboard.addListener('keyboardWillShow', () => {
        setTimeout(() => performScrollToBottom(false), 60);
        setTimeout(() => performScrollToBottom(false), 260);
      });
      hideSub = Keyboard.addListener('keyboardWillHide', () => {
        setTimeout(() => performScrollToBottom(false), 60);
      });
    }).catch(() => {});

    const handleVisualViewportResize = () => {
      if (typeof window !== 'undefined' && window.visualViewport) {
        setTimeout(() => performScrollToBottom(false), 80);
      }
    };

    if (typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleVisualViewportResize);
    }

    return () => {
      isCancelled = true;
      try { showSub?.remove?.(); } catch(_) {}
      try { hideSub?.remove?.(); } catch(_) {}
      if (typeof window !== 'undefined' && window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleVisualViewportResize);
      }
    };
  }, [performScrollToBottom]);

  useEffect(() => {
    loadData();
    loadChatSettings();
    localStorage.setItem('unreadChatCount', '0');
    localStorage.setItem('lastChatSeen', Date.now().toString());

    const colName = roomType === "global" ? "global_chats" : 
                    (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                    "tournament_chats";

    const possibleGroupIds = [];
    if (groupId) possibleGroupIds.push(groupId);
    if ((roomType === "group" || roomType === "direct") && groupId?.startsWith("direct_")) {
      const rawParts = groupId.replace("direct_", "").split("_");
      if (rawParts.length >= 2) {
        const canFromGroup = getCanonicalDirectChatKey(rawParts[0], rawParts[1]);
        if (canFromGroup) possibleGroupIds.push(canFromGroup);
        possibleGroupIds.push(`direct_${rawParts[0]}_${rawParts[1]}`);
        possibleGroupIds.push(`direct_${rawParts[1]}_${rawParts[0]}`);

        // Automatically expand all alias clusters directly from the room ID
        const partAIds = getAllUserIds(rawParts[0]);
        const partBIds = getAllUserIds(rawParts[1]);
        partAIds.forEach(a => partBIds.forEach(b => {
          possibleGroupIds.push(`direct_${a}_${b}`);
          possibleGroupIds.push(`direct_${b}_${a}`);
          const cKey = getCanonicalDirectChatKey(a, b);
          if (cKey) possibleGroupIds.push(cKey);
        }));
      }
      if (recipient) {
        const myIds = getAllUserIds(user, propUser);
        const otherIds = getAllUserIds(recipient);
        const canDirect = getCanonicalDirectChatKey(user?.id || propUser?.id, recipient.id || recipient.user_id || recipient.uid);
        if (canDirect) possibleGroupIds.push(canDirect);
        myIds.forEach(m => otherIds.forEach(o => {
          possibleGroupIds.push(`direct_${m}_${o}`);
          possibleGroupIds.push(`direct_${o}_${m}`);
          const canKey = getCanonicalDirectChatKey(m, o);
          if (canKey) possibleGroupIds.push(canKey);
        }));
      }
    }
    const uniqueGroupIds = Array.from(new Set(possibleGroupIds));

    const fetchMessages = async () => {
      try {
        const targetGroupId = groupId || roomId || "global";
        const latestLocalTime = await localChatDB.getLatestMessageTimestamp(uniqueGroupIds.length > 0 ? uniqueGroupIds : targetGroupId);

        let q = supabase.from(colName).select('*');
        if (roomType === "tournament" && roomId) {
          q = q.eq('tournament_id', roomId);
        } else if ((roomType === "group" || roomType === "direct") && groupId) {
          if (groupId.startsWith('direct_') && uniqueGroupIds.length > 0) {
            q = q.in('group_id', uniqueGroupIds);
          } else {
            q = q.eq('group_id', groupId);
          }
        }

        // Fetch latest messages from Supabase to ensure authentic read receipts, delivery ticks, and reactions
        q = q.order('created_at', { ascending: false }).limit(messagesLimit || 50);

        const { data, error } = await q;

        if (error) {
          console.error("Supabase fetch error:", error);
          setLoading(false);
          return;
        }

        const myIds = getAllUserIds(user, propUser, authUser);
        let incomingList = sanitizeAndApplyTombstones(data || [], myIds);

        if ((roomType === "group" || roomType === "direct") && groupId?.startsWith("direct_")) {
          const seenMsgIds = new Set();
          const dedupedList = [];
          incomingList.forEach(m => {
            const norm = String(m.id).replace('_alias', '');
            if (!seenMsgIds.has(norm)) {
              seenMsgIds.add(norm);
              dedupedList.push(m);
            }
          });
          incomingList = dedupedList;
        }

        // Sync fresh server messages with device local database
        if (incomingList.length > 0) {
          preloadAllChatImages(incomingList);
          localChatDB.saveMessages(incomingList).catch(() => {});
        }

        let allMessages = incomingList;
        if (roomType === "global") {
          const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
          allMessages = allMessages.filter(m => {
            return new Date(m.created_at || m.created_date) >= twentyFourHoursAgo;
          });
        }

        allMessages.sort((a, b) => {
          const tA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
          const tB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
          return tA - tB;
        });
        const ascendingList = allMessages;

        // Save to device local IndexedDB
        localChatDB.saveMessages(ascendingList);

        if (!initialScrollDone.current || !unreadCalculatedRef.current) {
          const info = calculateUnreadInfo(ascendingList);
          applyUnreadState(info);
          unreadCalculatedRef.current = true;
        }

        setMessages(prev => {
          const newLastId = ascendingList[ascendingList.length - 1]?.id;
          const oldLastId = prev[prev.length - 1]?.id;
          const currentUserId = user?.id || propUser?.id;

          if (initialScrollDone.current && prev.length > 0) {
            const newMsgs = ascendingList.filter(m => !prev.some(p => p.id === m.id));
            if (newMsgs.length > 0) {
              if (isUserScrolledUp.current && newLastId !== oldLastId) {
                setUnreadCount(c => c + newMsgs.length);
              } else if (!isUserScrolledUp.current && newLastId !== oldLastId) {
                markChatAsRead();
              }
            }
          }

          const myIdsSet = new Set(myIds);
          const pendingOptimistic = prev.filter(m => (m.id && (String(m.id).startsWith('temp_') || String(m.id).startsWith('opt_') || String(m.id).startsWith('upload_'))) || m.isPending || m.isFailed || m.delivery_status === 'failed');
          const stillPending = pendingOptimistic.filter(opt => {
            const optTime = new Date(opt.created_at || opt.created_date || 0).getTime();
            const isFoundOnServer = ascendingList.some(r => {
              if (r.id === opt.id) return true;
              const isSameSender = (r.user_id === opt.user_id) || (myIdsSet.has(r.user_id) && myIdsSet.has(opt.user_id));
              if (isSameSender && r.message === opt.message) {
                const rTime = new Date(r.created_at || r.created_date || 0).getTime();
                return (optTime > 0 && rTime > 0 && Math.abs(rTime - optTime) < 600000) || !optTime || !rTime;
              }
              return false;
            });
            if (isFoundOnServer) {
              if (String(opt.id).startsWith('temp_') || String(opt.id).startsWith('opt_') || opt.isFailed) {
                localChatDB.deleteMessage(opt.id).catch(() => {});
              }
              return false;
            }
            return true;
          });
          if (prev.length === ascendingList.length && stillPending.length === 0) {
            const isIdentical = prev.every((m, idx) => {
              const r = ascendingList[idx];
              return r && m.id === r.id && m.delivery_status === r.delivery_status && m.is_read === r.is_read && m.message === r.message && m.reactions === r.reactions && m.is_deleted === r.is_deleted;
            });
            if (isIdentical) return prev;
          }
          const combined = sanitizeAndApplyTombstones([...ascendingList, ...stillPending], myIds);
          combined.sort((a, b) => {
            const tA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
            const tB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
            return tA - tB;
          });
          syncCaches(combined);
          return combined;
        });

        if (!initialScrollDone.current) {
          requestAnimationFrame(() => {
            attemptScrollToUnreadOrBottom();
          });
        }

        const pinned = allMessages.find(m => m.is_pinned && !m.is_deleted);
        setPinnedMessage(pinned);
        setLoading(false);
      } catch (err) {
        console.error("Error loading chat messages:", err);
        setLoading(false);
      }
    };

    fetchMessages();

    const isDirectChat = (roomType === "group" || roomType === "direct") && Boolean(groupId?.startsWith("direct_"));
    const filterStr = isDirectChat 
      ? undefined 
      : ((roomType === "group" || roomType === "direct") && groupId) 
        ? `group_id=eq.${groupId}` 
        : (roomType === "tournament" && roomId) 
          ? `tournament_id=eq.${roomId}` 
          : undefined;

    const channel = supabase.channel(`realtime_chat_${activeRoomKey}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: colName,
        filter: filterStr
      }, (payload) => {
        const rawNewMsg = payload.new;
        if (!rawNewMsg) return;
        const sId = String(rawNewMsg.id);
        const normId = sId.replace('_alias', '');
        const deletedForMe = getPersistedDeletedIds();
        if (deletedForMe.has(sId) || deletedForMe.has(normId) || deletedForMe.has(`${normId}_alias`)) {
          return;
        }
        const newMsg = normalizeMessageTombstone(rawNewMsg);
        if (isDirectChat) {
          const isMatch = (uniqueGroupIds.length > 0 && uniqueGroupIds.includes(newMsg.group_id)) ||
                          isSameChatConversation(groupId, newMsg.group_id) ||
                          (uniqueGroupIds.length === 0);
          if (!isMatch) return;
        }
        setMessages(prev => {
          if (prev.some(m => m.id === newMsg.id)) return prev;
          const isMyMsg = myIdsSet.has(newMsg.user_id);
          if (!isMyMsg) {
            playChatSound('receive');
          }
          const filtered = prev.filter(m => {
            const isTemp = m.id && (String(m.id).startsWith('temp_') || String(m.id).startsWith('opt_') || String(m.id).startsWith('upload_')) || m.isPending || m.isFailed;
            if (isTemp && isMyMsg && m.message === newMsg.message) {
              const mTime = new Date(m.created_at || m.created_date || 0).getTime();
              const newTime = new Date(newMsg.created_at || newMsg.created_date || 0).getTime();
              if ((mTime > 0 && newTime > 0 && Math.abs(newTime - mTime) < 600000) || !mTime || !newTime) {
                localChatDB.deleteMessage(m.id).catch(() => {});
                return false;
              }
            }
            return true;
          });
          const updated = [...filtered, newMsg];
          updated.sort((a, b) => {
            const tA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
            const tB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
            return tA - tB;
          });
          localChatDB.saveMessage(newMsg);
          syncCaches(updated);
          return updated;
        });
        requestAnimationFrame(() => {
          if (!isUserScrolledUp.current) {
            performScrollToBottom(true);
            markChatAsRead();
          } else {
            setUnreadCount(c => c + 1);
            setShowScrollBtn(true);
          }
        });
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: colName,
        filter: filterStr
      }, (payload) => {
        const rawUpdatedMsg = payload.new;
        if (!rawUpdatedMsg) return;
        const updatedMsg = normalizeMessageTombstone(rawUpdatedMsg);
        const myIds = getAllUserIds(user, propUser, authUser);
        const sId = String(updatedMsg.id);
        const normId = sId.replace('_alias', '');

        // 1. Delete For Me check: local persistent blacklist + server cleared_by
        const deletedForMeSet = getPersistedDeletedIds();
        const isExplicitDeleteForMe = Boolean(
          (myIds.length > 0 && Array.isArray(updatedMsg.cleared_by) && updatedMsg.cleared_by.some(id => myIds.includes(id))) ||
          (myIds.length > 0 && Array.isArray(updatedMsg.deleted_for) && updatedMsg.deleted_for.some(id => myIds.includes(id)))
        );
        const isDeletedForMe = isExplicitDeleteForMe || (!updatedMsg.is_deleted && (
          deletedForMeSet.has(sId) ||
          deletedForMeSet.has(normId) ||
          deletedForMeSet.has(`${normId}_alias`)
        ));

        if (isDeletedForMe) {
          setMessages(prev => {
            const filtered = prev.filter(m => {
              const mNorm = String(m.id).replace('_alias', '');
              return mNorm !== normId && m.id !== updatedMsg.id;
            });
            syncCaches(filtered);
            return filtered;
          });
          localChatDB.deleteMessage(normId).catch(() => {});
          localChatDB.deleteMessage(updatedMsg.id).catch(() => {});
          return;
        }

        // 2. Delete For Everyone check: local persistent blacklist + server is_deleted
        const isLocallyDeletedEveryone = getPersistedDeletedForEveryoneIds().has(sId) || getPersistedDeletedForEveryoneIds().has(normId);
        if (updatedMsg.is_deleted || isLocallyDeletedEveryone) {
          const deleteText = updatedMsg.deleted_by === 'admin' ? "🚫 Removed by admin" : "🚫 This message was deleted";
          setMessages(prev => {
            const updated = prev.map(m => {
              const mNorm = String(m.id).replace('_alias', '');
              if (mNorm === normId || m.id === updatedMsg.id) {
                return {
                  ...m,
                  ...updatedMsg,
                  is_deleted: true,
                  message: deleteText,
                  message_type: 'text',
                  reactions: {}
                };
              }
              return m;
            });
            syncCaches(updated);
            return updated;
          });
          localChatDB.saveMessage({
            ...updatedMsg,
            is_deleted: true,
            message: deleteText,
            message_type: 'text',
            reactions: {}
          }).catch(() => {});
          if (isDirectChat) {
            window.dispatchEvent(new CustomEvent('bh_message_deleted', {
              detail: { groupId, lastMessage: deleteText }
            }));
          }
          return;
        }

        if (isDirectChat && updatedMsg.group_id) {
          const isMatch = (uniqueGroupIds.length > 0 && uniqueGroupIds.includes(updatedMsg.group_id)) ||
                          isSameChatConversation(groupId, updatedMsg.group_id) ||
                          (uniqueGroupIds.length === 0);
          if (!isMatch) return;
        }
        setMessages(prev => {
          const updated = prev.map(m => {
            if (m.id === updatedMsg.id || String(m.id).replace('_alias', '') === normId) {
              if (m.is_deleted) {
                // Lock tombstone: NEVER revert a deleted message back to normal!
                return { ...m, delivery_status: updatedMsg.delivery_status || m.delivery_status };
              }
              return { ...m, ...updatedMsg };
            }
            return m;
          });
          syncCaches(updated);
          return updated;
        });
        localChatDB.saveMessage(updatedMsg).catch(() => {});
      })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: colName,
        filter: filterStr
      }, (payload) => {
        const deletedId = payload.old?.id;
        if (!deletedId) return;
        const normId = String(deletedId).replace('_alias', '');
        setMessages(prev => {
          const filtered = prev.filter(m => m.id !== deletedId && String(m.id).replace('_alias', '') !== normId);
          syncCaches(filtered);
          return filtered;
        });
        localChatDB.deleteMessage(normId).catch(() => {});
        localChatDB.deleteMessage(deletedId).catch(() => {});
      })
      .on('presence', { event: 'sync' }, () => {
        try {
          const state = channel.presenceState();
          const activeIds = new Set();
          Object.values(state).forEach(presences => {
            if (Array.isArray(presences)) {
              presences.forEach(p => {
                if (p?.userId) activeIds.add(String(p.userId));
              });
            }
          });
          setPresenceUsers(activeIds);
        } catch {}
      })
      .on('presence', { event: 'join' }, ({ newPresences }) => {
        try {
          setPresenceUsers(prev => {
            const updated = new Set(prev);
            if (Array.isArray(newPresences)) {
              newPresences.forEach(p => {
                if (p?.userId) updated.add(String(p.userId));
              });
            }
            return updated;
          });
        } catch {}
      })
      .on('presence', { event: 'leave' }, ({ leftPresences }) => {
        try {
          setPresenceUsers(prev => {
            const updated = new Set(prev);
            if (Array.isArray(leftPresences)) {
              leftPresences.forEach(p => {
                if (p?.userId) updated.delete(String(p.userId));
              });
            }
            return updated;
          });
        } catch {}
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!payload || !payload.userId) return;
        const myIds = new Set(getAllUserIds(user, propUser, authUser));
        if (myIds.has(String(payload.userId))) return;
        const senderId = String(payload.userId);
        const senderName = payload.ign || payload.name || 'Someone';

        if (payload.isTyping) {
          try {
            window.dispatchEvent(new CustomEvent('bh_user_typing', { detail: { userId: senderId, isTyping: true } }));
          } catch (_) {}
          setTypingUsers(prev => {
            const clean = Array.isArray(prev) ? prev : [];
            const exists = clean.some(u => (typeof u === 'object' ? String(u.id) === senderId : String(u) === senderId));
            if (exists) return clean;
            return [...clean, { id: senderId, name: senderName }];
          });
          if (typingTimersRef.current[senderId]) {
            clearTimeout(typingTimersRef.current[senderId]);
          }
          typingTimersRef.current[senderId] = setTimeout(() => {
            setTypingUsers(prev => (Array.isArray(prev) ? prev.filter(u => (typeof u === 'object' ? String(u.id) !== senderId : String(u) !== senderId && u !== senderName)) : []));
            delete typingTimersRef.current[senderId];
            try {
              window.dispatchEvent(new CustomEvent('bh_user_typing', { detail: { userId: senderId, isTyping: false } }));
            } catch (_) {}
          }, 3500);
        } else {
          try {
            window.dispatchEvent(new CustomEvent('bh_user_typing', { detail: { userId: senderId, isTyping: false } }));
          } catch (_) {}
          if (typingTimersRef.current[senderId]) {
            clearTimeout(typingTimersRef.current[senderId]);
            delete typingTimersRef.current[senderId];
          }
          setTypingUsers(prev => (Array.isArray(prev) ? prev.filter(u => (typeof u === 'object' ? String(u.id) !== senderId : String(u) !== senderId && u !== senderName)) : []));
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          const myId = user?.id || propUser?.id;
          if (myId) {
            await channel.track({
              userId: String(myId),
              ign: user?.ign || user?.full_name || 'Player',
              online_at: new Date().toISOString()
            }).catch(() => {});
          }
        }
      });

    chatRealtimeChannelRef.current = channel;

    const settingsInterval = setInterval(loadChatSettings, 5 * 60 * 1000);

    return () => {
      try { channel.untrack().catch(() => {}); } catch {}
      supabase.removeChannel(channel);
      clearInterval(settingsInterval);
    };
  }, [roomId, groupId, roomType, user?.id, propUser?.id]);

  const loadChatSettings = async () => {
    try {
      if (roomType === "tournament" && roomAvatar) return;
      const settings = await ChatSettings.list();
      if (settings.length > 0) {
        if (settings[0].chat_dp_url && !roomAvatar) setChatDP(settings[0].chat_dp_url);
      }
    } catch {}
  };

  const loadData = async () => {
    try {
      if (!user && !propUser) {
        const currentUser = await User.me().catch(() => null);
        if (currentUser) setUser(currentUser);
      }
      setTimeout(() => {
        loadOnlineUsers().catch(() => {});
      }, 500);
    } catch {}
  };

  const loadOnlineUsers = async () => {
    try {
      const activeUsers = await ActiveUser.list("-last_active");
      setActiveUsersList(activeUsers);
    } catch { }
  };

  const loadMessages = async () => {};

  // WhatsApp Debounced Typing System
  const typingDebounceTimerRef = useRef(null);
  const isTypingBroadcastingRef = useRef(false);

  const stopTyping = useCallback(() => {
    if (typingDebounceTimerRef.current) {
      clearTimeout(typingDebounceTimerRef.current);
      typingDebounceTimerRef.current = null;
    }
    if (isTypingBroadcastingRef.current) {
      isTypingBroadcastingRef.current = false;
      const myId = user?.id || propUser?.id;
      if (myId && chatRealtimeChannelRef.current) {
        chatRealtimeChannelRef.current.send({
          type: 'broadcast',
          event: 'typing',
          payload: {
            userId: myId,
            ign: user?.ign || user?.full_name || user?.username || 'Player',
            isTyping: false
          }
        }).catch(() => {});

        const targetOtherId = recipient?.id || recipient?.user_id || recipient?.uid;
        if (targetOtherId && isDirectChat) {
          const inboxChannel = supabase.channel(`user_inbox_${targetOtherId}`);
          inboxChannel.send({
            type: 'broadcast',
            event: 'typing',
            payload: {
              userId: myId,
              ign: user?.ign || user?.full_name || user?.username || 'Player',
              isTyping: false
            }
          }).catch(() => {});
        }
      }
    }
  }, [user?.id, propUser?.id, user?.ign, user?.full_name, user?.username]);

  const notifyTyping = useCallback((isTyping) => {
    const myId = user?.id || propUser?.id;
    if (!myId || !chatRealtimeChannelRef.current) return;

    if (isTyping) {
      if (!isTypingBroadcastingRef.current) {
        isTypingBroadcastingRef.current = true;
        chatRealtimeChannelRef.current.send({
          type: 'broadcast',
          event: 'typing',
          payload: {
            userId: myId,
            ign: user?.ign || user?.full_name || user?.username || 'Player',
            isTyping: true
          }
        }).catch(() => {});

        const targetOtherId = recipient?.id || recipient?.user_id || recipient?.uid;
        if (targetOtherId && isDirectChat) {
          const inboxChannel = supabase.channel(`user_inbox_${targetOtherId}`);
          inboxChannel.send({
            type: 'broadcast',
            event: 'typing',
            payload: {
              userId: myId,
              ign: user?.ign || user?.full_name || user?.username || 'Player',
              isTyping: true
            }
          }).catch(() => {});
        }
      }
      // 2-second debounce auto-stop
      if (typingDebounceTimerRef.current) clearTimeout(typingDebounceTimerRef.current);
      typingDebounceTimerRef.current = setTimeout(() => {
        stopTyping();
      }, 2000);
    } else {
      stopTyping();
    }
  }, [user?.id, propUser?.id, user?.ign, user?.full_name, user?.username, stopTyping]);

  const updateTypingStatus = (isTyping) => notifyTyping(isTyping);

  // ResizeObserver: Keeps scroll anchored to bottom during image loads and layout shifts smoothly without fighting
  useEffect(() => {
    const container = chatContainerRef.current;
    if (!container) return;

    let prevHeight = container.scrollHeight;
    const observer = new ResizeObserver(() => {
      if (!userInteractedRef.current && !isUserScrolledUp.current) {
        if (Math.abs(container.scrollHeight - prevHeight) > 5) {
          prevHeight = container.scrollHeight;
          container.scrollTop = container.scrollHeight;
        }
      }
    });

    if (container.firstElementChild) {
      observer.observe(container.firstElementChild);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  // Handle new message arrivals and initial mount without fighting timeouts
  useEffect(() => {
    if (!messages.length || !chatContainerRef.current) return;

    if (!initialScrollDone.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
      initialScrollDone.current = true;
      prevMessagesLength.current = messages.length;
      lastMessageIdRef.current = messages[messages.length - 1]?.id;
      return;
    }

    const latestMsg = messages[messages.length - 1];
    const latestId = latestMsg?.id;

    // Check if a brand-new message was appended at the bottom
    const isNewMessageAtBottom = Boolean(latestId && lastMessageIdRef.current && latestId !== lastMessageIdRef.current);
    lastMessageIdRef.current = latestId;
    prevMessagesLength.current = messages.length;

    if (isNewMessageAtBottom) {
      const currentUserId = user?.id || propUser?.id;
      const isOwnMessage = latestMsg?.user_id === currentUserId;

      // Only scroll to bottom if user is already at the bottom, OR if it's their own newly sent message
      if (!isUserScrolledUp.current || isOwnMessage) {
        performScrollToBottom(true);
        setUnreadCount(0);
        if (!isOwnMessage) {
          markChatAsRead();
        }
      } else {
        setUnreadCount(c => c + 1);
        setShowScrollBtn(true);
      }
    }
  }, [messages, user, performScrollToBottom, markChatAsRead]);

  const sendMessage = async (mediaUrl = null, mediaType = "text") => {
    const rawText = mediaUrl ? mediaUrl : newMessage;
    if (!rawText.trim() || !user) return;
    
    if (unreadDividerTimerRef.current) clearTimeout(unreadDividerTimerRef.current);
    setUnreadDividerId(null);
    setUnreadCount(0);
    targetScrollUnreadRef.current = null;
    
    updateTypingStatus(false);
    
    if (!mediaUrl && user.chat_muted_until && new Date(user.chat_muted_until) > new Date()) {
      alert(`You are muted until ${new Date(user.chat_muted_until).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
      return;
    }
    
    if (mediaUrl) {
      setSending(true);
    }
    const msgText = rawText.trim();
    if (!mediaUrl) {
      setNewMessage("");
      if (textareaRef.current) {
        textareaRef.current.value = "";
        textareaRef.current.style.height = 'auto';
        textareaRef.current.focus();
      }
    }
    const currentReplyTo = replyTo;
    setReplyTo(null);
    setShowEmojiPicker(false);
    
    const filteredMessage = mediaUrl ? mediaUrl : filterBadWords(msgText);
    // Big-Tech Monotonic Ordering: Clamp optimistic message timestamp to be >= latest message + 1000ms
    // Prevents clock skew bugs where subsequent replies appear before earlier incoming messages!
    let optimisticEpoch = Date.now();
    if (Array.isArray(messages) && messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      const lastMsgEpoch = new Date(lastMsg.created_at || lastMsg.created_date || 0).getTime() || 0;
      if (optimisticEpoch <= lastMsgEpoch) {
        optimisticEpoch = lastMsgEpoch + 1000;
      }
    }
    const nowIso = new Date(optimisticEpoch).toISOString();
    const tempId = `temp_${optimisticEpoch}_${Math.random().toString(36).slice(2, 7)}`;

    const targetSendingGroupId = ((roomType === "group" || roomType === "direct") && groupId?.startsWith("direct_"))
      ? (getCanonicalDirectChatKey(user?.id || propUser?.id, recipient?.id || recipient?.user_id || recipient?.uid) ||
         (() => {
           const p = groupId.replace("direct_", "").split("_");
           return p.length >= 2 ? getCanonicalDirectChatKey(p[0], p[1]) : groupId;
         })() || groupId)
      : groupId;

    const activeCurrent = user || authUser || (() => {
      try {
        const raw = localStorage.getItem('user') || localStorage.getItem('bh_cached_profile_v2');
        return raw ? JSON.parse(raw) : null;
      } catch { return null; }
    })();
    const senderId = activeCurrent?.id || activeCurrent?.auth_id || activeCurrent?.uid || "";
    const senderUsername = activeCurrent?.full_name || activeCurrent?.username || activeCurrent?.ign || "Player";
    const senderIgn = activeCurrent?.ign || activeCurrent?.full_name || "Player";
    const senderAvatar = activeCurrent?.avatar_url || "";
    const senderEmail = activeCurrent?.email || "";
    const senderRole = activeCurrent?.role || "user";

    // 1. Optimistic Message Insertion (0ms instant bubble display)
    const optimisticMsg = {
      id: tempId,
      client_id: tempId,
      user_id: senderId,
      username: senderUsername,
      user_ign: senderIgn,
      avatar_url: senderAvatar,
      sender_email: senderEmail,
      sender_role: senderRole,
      message: filteredMessage,
      message_type: mediaType,
      reply_to_id: currentReplyTo?.id || null,
      reply_to_text: currentReplyTo?.message_type === 'image' ? currentReplyTo.message : (currentReplyTo?.message?.substring(0, 50) || null),
      reply_to_user: currentReplyTo?.username || currentReplyTo?.user_ign || null,
      reply_to_type: currentReplyTo?.message_type || 'text',
      is_deleted: false,
      is_pinned: false,
      is_read: Boolean(isSelfChat),
      is_delivered: Boolean(isSelfChat),
      delivery_status: isSelfChat ? 'read' : 'pending',
      isPending: true,
      reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
      created_at: nowIso,
      created_date: nowIso,
      ...(roomType === "tournament" ? { tournament_id: roomId } : 
          (roomType === "group" || roomType === "direct") ? { group_id: targetSendingGroupId } : {})
    };

    setMessages(prev => {
      const next = [...prev, optimisticMsg];
      next.sort((a, b) => {
        const tA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
        const tB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
        return tA - tB;
      });
      return next;
    });
    localChatDB.saveMessage(optimisticMsg);
    playChatSound('send');
    performScrollToBottom(true);

    try {
      // 2. Persist to Supabase Database (Background asynchronous with timeout & offline guard)
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Device is offline');
      }

      const sendPromise = Entity.create({
        user_id: senderId,
        username: senderUsername,
        user_ign: senderIgn,
        avatar_url: senderAvatar,
        sender_email: senderEmail,
        sender_role: senderRole,
        message: filteredMessage,
        message_type: mediaType,
        reply_to_id: currentReplyTo?.id || null,
        reply_to_text: currentReplyTo?.message_type === 'image' ? currentReplyTo.message : (currentReplyTo?.message?.substring(0, 50) || null),
        reply_to_user: currentReplyTo?.username || currentReplyTo?.user_ign || null,
        reply_to_type: currentReplyTo?.message_type || 'text',
        is_deleted: false,
        is_pinned: false,
        is_read: Boolean(isSelfChat),
        is_delivered: Boolean(isSelfChat),
        delivery_status: isSelfChat ? 'read' : 'sent',
        reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
        created_at: nowIso,
        created_date: nowIso,
        ...(roomType === "tournament" ? { tournament_id: roomId } : 
            (roomType === "group" || roomType === "direct") ? { group_id: targetSendingGroupId } : {})
      });

      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Send message timed out')), 30000)
      );

      Promise.race([sendPromise, timeoutPromise]).then(res => {
        if (res?.id) {
          setMessages(prev => {
            const updated = prev.map(m => m.id === tempId ? { ...m, id: res.id, client_id: tempId, delivery_status: 'sent', isPending: false, isFailed: false } : m);
            syncCaches(updated);
            return updated;
          });
          localChatDB.updateMessageStatus(tempId, 'sent', res.id);
        } else {
          throw new Error('Empty response from server');
        }
      }).catch(error => {
        console.warn("Message delivery failed:", error?.message || error);
        setMessages(prev => {
          const updated = prev.map(m => m.id === tempId ? { ...m, delivery_status: 'failed', isFailed: true, isPending: false } : m);
          syncCaches(updated);
          return updated;
        });
        localChatDB.updateMessageStatus(tempId, 'failed');
      }).finally(() => {
        if (mediaUrl) setSending(false);
      });

      // 3. Direct Chat Update in Supabase
      if ((roomType === "group" || roomType === "direct") && groupId && groupId.startsWith("direct_") && recipient?.id && user?.id) {
        try {
          let displayLastMessage = filteredMessage.substring(0, 50);
          const mediaParts = typeof filteredMessage === 'string' ? filteredMessage.split('::') : [];
          const mediaCaption = mediaParts[3] || "";
          if (mediaType === 'image') displayLastMessage = mediaCaption ? `📸 ${mediaCaption}` : '🖼️ Photo';
          else if (mediaType === 'video') displayLastMessage = mediaCaption ? `🎥 ${mediaCaption}` : '🎥 Video';
          else if (mediaType === 'document' || mediaType === 'file') displayLastMessage = `📄 ${mediaParts[1] || 'Document'}`;
          else if (mediaType === 'audio') displayLastMessage = '🎵 Voice message';
          else if (filteredMessage.startsWith('http://') || filteredMessage.startsWith('https://')) displayLastMessage = '🔗 Link';

          const canonicalId = (recipient?.id && user?.id) 
            ? getCanonicalDirectChatKey(user.id, recipient.id) 
            : groupId;

          supabase.from('direct_chats')
            .select('unread_count, unread_counts')
            .in('id', Array.from(new Set([groupId, canonicalId].filter(Boolean))))
            .order('last_message_timestamp', { ascending: false })
            .limit(1)
            .then(({ data: existingChats }) => {
              const existingChat = (existingChats && existingChats[0]) || null;
              const currentUnread = (existingChat && typeof existingChat.unread_count === 'number') 
                ? existingChat.unread_count 
                : 0;
              const nextUnread = isSelfChat ? 0 : currentUnread + 1;

              const prevCounts = (existingChat?.unread_counts && typeof existingChat.unread_counts === 'object') ? existingChat.unread_counts : {};
              const recipientCount = isSelfChat ? 0 : ((Number(prevCounts[recipient.id]) || 0) + 1);
              const nextUnreadCounts = {
                ...prevCounts,
                [recipient.id]: recipientCount,
                [user.id]: 0
              };

              const payload = {
                id: groupId,
                participants: [user.id, recipient.id],
                last_message: displayLastMessage,
                last_message_timestamp: nowIso,
                last_message_sender_id: user.id,
                last_sender_name: user?.ign || user?.full_name || "Player",
                unread_count: nextUnread,
                unread_counts: nextUnreadCounts
              };

              supabase.from('direct_chats').upsert(payload, { onConflict: 'id' }).then(({ error }) => {
                if (error) console.error("Direct chat upsert error:", error);
              }).catch(console.error);

              if (canonicalId && canonicalId !== groupId) {
                supabase.from('direct_chats').upsert({ ...payload, id: canonicalId }, { onConflict: 'id' }).catch(() => {});
              }
            });

          try {
            window.dispatchEvent(new CustomEvent('bh_message_sent', {
              detail: {
                group_id: groupId,
                recipient_id: recipient.id,
                message: displayLastMessage,
                created_at: nowIso,
                user_id: user.id
              }
            }));
          } catch (e) {}
        } catch(e) {
          console.error("Direct chat update error:", e);
        }
      }

      // 4. Real Group Update in Supabase (last_message and last_message_timestamp)
      if (roomType === "group" && groupId && !groupId.startsWith("direct_")) {
        try {
          let displayLastMessage = filteredMessage.substring(0, 50);
          const mediaParts = typeof filteredMessage === 'string' ? filteredMessage.split('::') : [];
          const mediaCaption = mediaParts[3] || "";
          if (mediaType === 'image') displayLastMessage = mediaCaption ? `📸 ${mediaCaption}` : '🖼️ Photo';
          else if (mediaType === 'video') displayLastMessage = mediaCaption ? `🎥 ${mediaCaption}` : '🎥 Video';
          else if (mediaType === 'document' || mediaType === 'file') displayLastMessage = `📄 ${mediaParts[1] || 'Document'}`;
          else if (mediaType === 'audio') displayLastMessage = '🎵 Voice message';

          const sentPayload = {
            group_id: groupId,
            message: displayLastMessage,
            message_type: mediaType || 'text',
            created_at: nowIso,
            user_id: user.id,
            user_ign: user.ign || user.full_name || 'You',
            username: user.username || user.full_name || 'You'
          };

          try {
            window.dispatchEvent(new CustomEvent('bh_message_sent', { detail: sentPayload }));
            window.dispatchEvent(new CustomEvent('bh_group_message_sent', { detail: sentPayload }));
          } catch (e) {}

          if (typeof localStorage !== 'undefined') {
            try {
              const cachedRaw = localStorage.getItem(`bh_active_group_${groupId}`);
              if (cachedRaw) {
                const gObj = JSON.parse(cachedRaw);
                gObj.last_message = displayLastMessage;
                gObj.last_message_timestamp = nowIso;
                localStorage.setItem(`bh_active_group_${groupId}`, JSON.stringify(gObj));
              }
            } catch {}
          }
        } catch (e) {}
      }

      // 5. WhatsApp-grade FCM Push Notification if recipient is offline or app is closed
      try {
        let displayPushMessage = filteredMessage.substring(0, 100);
        if (mediaType === 'image') displayPushMessage = '📸 Photo';
        else if (mediaType === 'video') displayPushMessage = '🎥 Video';
        else if (mediaType === 'document' || mediaType === 'file') displayPushMessage = '📄 Document';
        else if (mediaType === 'audio') displayPushMessage = '🎵 Voice message';

        if (roomType === "direct" || (groupId && String(groupId).startsWith("direct_"))) {
          const userIds = [String(user?.id || ''), String(user?.auth_id || '')].filter(Boolean);
          const parts = String(groupId || roomId).replace("direct_", "").split("_");
          const otherUserId = parts.find(id => id && !userIds.includes(String(id)));
          const targetRecipId = recipient?.id || recipient?.auth_id || realtimeRecipient?.id || realtimeRecipient?.auth_id || otherUserId;

          if (targetRecipId) {
            sendChatMessagePush({
              recipientId: targetRecipId,
              recipientToken: recipient?.fcm_token || realtimeRecipient?.fcm_token || null,
              senderName: user.ign || user.full_name || 'Player',
              senderAvatar: user.avatar_url || '',
              messageText: displayPushMessage,
              chatId: groupId || roomId,
              messageId: optimisticMsg?.id || '',
              senderId: user.id || ''
            }).catch(() => {});
          }
        } else if (roomType === "group") {
          const activeGroup = realtimeGroup || propGroup;
          if (activeGroup && Array.isArray(activeGroup.members)) {
            const myIdSet = new Set(getAllUserIds(user, user?.id));
            const seenMemberKeys = new Set();
            const otherMembers = activeGroup.members.filter(mId => {
              if (!mId || myIdSet.has(mId) || (typeof getCanonicalUserId === 'function' && myIdSet.has(getCanonicalUserId(mId)))) return false;
              const canId = (typeof getCanonicalUserId === 'function') ? getCanonicalUserId(mId) : mId;
              if (seenMemberKeys.has(canId)) return false;
              seenMemberKeys.add(canId);
              return true; // Always send push so backgrounded or locked devices receive alerts
            });
            const isPartyChat = Boolean(activeGroup.is_party || (activeGroup.name && activeGroup.name.toLowerCase().includes('party')) || roomTitle?.toLowerCase().includes('party'));
            const groupLogoUrl = (activeGroup.dp && !activeGroup.dp.startsWith('data:')) ? activeGroup.dp : ((activeGroup.banner && !activeGroup.banner.startsWith('data:')) ? activeGroup.banner : '');
            const cleanSenderAvatar = (user.avatar_url && !user.avatar_url.startsWith('data:')) ? user.avatar_url : '';
            const resolvedGroupName = activeGroup.name || (isPartyChat ? 'Party Chat' : 'Group');

            // Resolve all member tokens in parallel, then deduplicate by physical device token
            Promise.all(
              otherMembers.slice(0, 20).map(async (mId) => {
                const token = await resolveFcmToken(mId).catch(() => null);
                return { mId, token };
              })
            ).then(results => {
              const seenTokens = new Set();
              for (const { mId, token } of results) {
                if (!token || seenTokens.has(token)) continue;
                seenTokens.add(token);
                sendChatMessagePush({
                  recipientId: mId,
                  recipientToken: token,
                  senderName: user.ign || user.full_name || 'Player',
                  groupName: resolvedGroupName,
                  isGroup: true,
                  isParty: isPartyChat,
                  groupAvatar: groupLogoUrl,
                  senderAvatar: cleanSenderAvatar,
                  messageText: displayPushMessage,
                  chatId: groupId || roomId,
                  messageId: optimisticMsg?.id || '',
                  senderId: user.id || ''
                }).catch(() => {});
              }
            }).catch(() => {});
          }
        }
      } catch (e) {
        console.warn('Chat push error:', e);
      }
      
      // Trigger Support Ticket Push Notification if Admin replies
      if (user.role === 'admin' && roomType === "group" && groupId) {
        try {
          const { SupportTicket, User: EntityUser } = await import('@/api/entities');
          const tickets = await SupportTicket.filter({ id: groupId });
          if (tickets && tickets.length > 0) {
            const ticketOwner = await EntityUser.get(tickets[0].user_id);
            if (ticketOwner && ticketOwner.fcm_token) {
              const pushUrl = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform())
                ? 'https://www.battlehubff.site/api/sendPush'
                : '/api/sendPush';
              fetch(pushUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  token: ticketOwner.fcm_token,
                  title: 'Support Ticket Update',
                  body: 'An admin has replied to your support ticket: ' + tickets[0].subject
                })
              }).catch(e => console.error(e));
            }
          }
        } catch(e) { console.error("Support Push Error:", e); }
      }
      
      User.addXP(user.id, 1).catch(() => {});
      markChatAsRead();
    } catch (error) {
      console.error("Error sending:", error);
      setMessages(prev => {
        const updated = prev.map(m => m.id === tempId ? { ...m, delivery_status: 'failed', isFailed: true, isPending: false } : m);
        syncCaches(updated);
        return updated;
      });
      localChatDB.updateMessageStatus(tempId, 'failed');
      if (mediaUrl) setSending(false);
    }
  };

  // WhatsApp Standard: Retry sending failed message
  const retrySendMessage = async (failedMsg) => {
    if (!failedMsg || !failedMsg.id) return;
    const tempId = failedMsg.id;

    setMessages(prev => {
      const updated = prev.map(m => m.id === tempId ? { ...m, delivery_status: 'pending', isPending: true, isFailed: false } : m);
      syncCaches(updated);
      return updated;
    });
    localChatDB.updateMessageStatus(tempId, 'pending');

    const targetSendingGroupId = failedMsg.group_id || ((roomType === "group" || roomType === "direct") && groupId?.startsWith("direct_")
      ? (getCanonicalDirectChatKey(user?.id || propUser?.id, recipient?.id || recipient?.user_id || recipient?.uid) || groupId)
      : groupId);

    const nowIso = new Date().toISOString();

    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Device is offline');
      }

      const sendPromise = Entity.create({
        user_id: failedMsg.user_id,
        username: failedMsg.username,
        user_ign: failedMsg.user_ign,
        avatar_url: failedMsg.avatar_url,
        sender_email: failedMsg.sender_email,
        sender_role: failedMsg.sender_role,
        message: failedMsg.message,
        message_type: failedMsg.message_type || 'text',
        reply_to_id: failedMsg.reply_to_id || null,
        reply_to_text: failedMsg.reply_to_text || null,
        reply_to_user: failedMsg.reply_to_user || null,
        reply_to_type: failedMsg.reply_to_type || 'text',
        is_deleted: false,
        is_pinned: false,
        is_read: Boolean(isSelfChat),
        is_delivered: Boolean(isSelfChat),
        delivery_status: isSelfChat ? 'read' : 'sent',
        reactions: failedMsg.reactions || { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
        created_at: nowIso,
        created_date: nowIso,
        ...(roomType === "tournament" ? { tournament_id: roomId } : 
            (roomType === "group" || roomType === "direct") ? { group_id: targetSendingGroupId } : {})
      });

      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Retry send timed out')), 12000)
      );

      const res = await Promise.race([sendPromise, timeoutPromise]);

      if (res?.id) {
        setMessages(prev => {
          const updated = prev.map(m => m.id === tempId ? { ...m, id: res.id, delivery_status: 'sent', isPending: false, isFailed: false } : m);
          syncCaches(updated);
          return updated;
        });
        localChatDB.updateMessageStatus(tempId, 'sent', res.id);
        playChatSound('send');
      } else {
        throw new Error('Empty response from server');
      }
    } catch (err) {
      console.warn('Retry send failed:', err);
      setMessages(prev => {
        const updated = prev.map(m => m.id === tempId ? { ...m, delivery_status: 'failed', isFailed: true, isPending: false } : m);
        syncCaches(updated);
        return updated;
      });
      localChatDB.updateMessageStatus(tempId, 'failed');
    }
  };

  // WhatsApp Standard: Delete failed message locally
  const deleteFailedMessage = async (failedMsgId) => {
    if (!failedMsgId) return;
    setMessages(prev => {
      const updated = prev.filter(m => m.id !== failedMsgId);
      syncCaches(updated);
      return updated;
    });
    try {
      await localChatDB.deleteMessage(failedMsgId);
    } catch (e) {}
    try {
      hapticImpact('light');
    } catch (e) {}
  };

  const logCall = async (isVideo) => {
    if (!user) return null;
    
    try {
      const res = await Entity.create({
        user_id: user?.id || "",
        username: user?.full_name || user?.username || user?.ign || "Player",
        user_ign: user?.ign || user?.full_name || "Player",
        avatar_url: user?.avatar_url || "",
        sender_email: user?.email || "",
        sender_role: user?.role || "user",
        message: isVideo ? "Video Call" : "Audio Call",
        message_type: 'call_log',
        reply_to_id: null,
        reply_to_text: null,
        reply_to_user: null,
        reply_to_type: 'text',
        is_deleted: false,
        is_pinned: false,
        is_read: false,
        reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
        created_date: new Date().toISOString(),
        ...(roomType === "tournament" ? { tournament_id: roomId } : 
            (roomType === "group" || roomType === "direct") ? { group_id: groupId } : {})
      });

      if ((roomType === "group" || roomType === "direct") && groupId && groupId.startsWith("direct_") && recipient?.id && user?.id) {
        try {
          let displayLastMessage = isVideo ? '🎥 Video Call' : '📞 Audio Call';
          supabase.from('direct_chats').upsert({
            id: groupId,
            participants: [user.id, recipient.id],
            last_message: displayLastMessage,
            last_message_timestamp: new Date().toISOString(),
            last_message_sender_id: user.id,
            last_sender_name: user?.ign || user?.full_name || "Player",
            unread_count: 1
          }, { onConflict: 'id' }).then(({ error }) => {
            if (error) console.error("direct_chats update error:", error);
          }).catch(console.error);
        } catch (e) { console.error("direct_chats update error:", e); }
      }

      const colName = roomType === "global" ? "global_chats" : 
                      (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                      "tournament_chats";

      return { msgId: res?.id || "", collection: colName, groupId };
    } catch (error) {
      console.error("Error logging call:", error);
      return null;
    }
  };

  const sendPoll = async () => {
    if (!pollQuestion.trim() || pollOptions.some(o => !o.text.trim()) || !user) return;
    
    setSending(true);
    setShowPollModal(false);
    
    try {
      await Entity.create({
        user_id: user.id,
        username: user.full_name,
        user_ign: user.ign || user.full_name,
        avatar_url: user.avatar_url,
        sender_email: user.email,
        sender_role: user.role,
        message: "Created a poll",
        message_type: "poll",
        poll_data: {
          question: pollQuestion,
          options: pollOptions.map(o => ({ id: o.id, text: o.text, votes: [] }))
        },
        is_deleted: false,
        is_pinned: false,
        is_read: false,
        reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
        created_date: new Date().toISOString(),
        ...(roomType === "tournament" ? { tournament_id: roomId } : 
            (roomType === "group" || roomType === "direct") ? { group_id: groupId } : {})
      });

      if ((roomType === "group" || roomType === "direct") && groupId && groupId.startsWith("direct_") && recipient) {
        try {
          supabase.from('direct_chats').upsert({
            id: groupId,
            participants: [user.id, recipient.id],
            unread_count: 1,
            [`unread_count_${recipient.id}`]: 1,
            [`unread_count_${user.id}`]: 0,
            last_message: "📊 Poll",
            last_message_timestamp: new Date().toISOString(),
            last_sender_name: user.ign || user.full_name
          }, { onConflict: 'id' }).then(() => {}).catch(() => {});
        } catch(e) {
          console.error(e);
        }
      }

      playChatSound('send'); 
      setPollQuestion("");
      setPollOptions([{ id: '1', text: '' }, { id: '2', text: '' }]);
    } catch (error) {
      console.error("Error sending poll:", error);
    }
    setSending(false);
  };

  const handleVotePoll = async (msg, optionId) => {
    if (!user) return;
    try {
      const updatedOptions = msg.poll_data.options.map(opt => {
        const newVotes = opt.votes.filter(id => id !== user.id);
        if (opt.id === optionId) {
          newVotes.push(user.id);
        }
        return { ...opt, votes: newVotes };
      });
      await Entity.update(msg.id, { poll_data: { ...msg.poll_data, options: updatedOptions } });
    } catch(e) { console.error("Vote error", e); }
  };

  const saveEditMessage = async (msgId) => {
    if (!editText.trim()) return;
    try {
      await Entity.update(msgId, { message: filterBadWords(editText.trim()), edited: true, edited_at: new Date().toISOString() });
      setEditingMessageId(null);
      setEditText("");
      await loadMessages();
    } catch {}
  };

  const updateDirectChatLastMessageAfterDeletion = async (deletedNormIds) => {
    try {
      const idsSet = new Set(Array.isArray(deletedNormIds) ? deletedNormIds : [deletedNormIds]);
      const directKeys = getDirectChatKeys();
      if (!directKeys || directKeys.length === 0) return;

      setMessages(current => {
        const remaining = current.filter(m => {
          const norm = String(m.id).replace('_alias', '');
          return !idsSet.has(norm) && !m.is_deleted;
        });
        const lastMsg = remaining[remaining.length - 1];
        let newPreview = '';
        if (lastMsg) {
          const mType = lastMsg.message_type;
          const msgStr = typeof lastMsg.message === 'string' ? lastMsg.message : '';
          if (mType === 'image' || /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(msgStr)) newPreview = '🖼️ Photo';
          else if (mType === 'video' || /\.(mp4|mov|webm|m4v)($|\?|::)/i.test(msgStr)) newPreview = '🎥 Video';
          else if (mType === 'document' || mType === 'file' || /\.(pdf|doc|docx|zip)($|\?|::)/i.test(msgStr)) newPreview = '📄 Document';
          else if (mType === 'audio') newPreview = '🎵 Audio';
          else if (msgStr.startsWith('http://') || msgStr.startsWith('https://')) newPreview = '🔗 Link';
          else newPreview = msgStr ? msgStr.substring(0, 50) : '';
        }
        const newTimestamp = lastMsg ? (lastMsg.created_at || lastMsg.created_date) : new Date().toISOString();

        supabase.from('direct_chats').update({
          last_message: newPreview,
          last_message_timestamp: newTimestamp
        }).in('id', directKeys).then(() => {}).catch(() => {});

        window.dispatchEvent(new CustomEvent('bh_message_deleted', {
          detail: { groupId, lastMessage: newPreview || "Tap to start chatting..." }
        }));

        return current;
      });
    } catch (err) {}
  };

  const deleteForEveryone = async (msg) => {
    try {
      if (!msg || !msg.id) return;
      const msgId = msg.id;
      const normId = String(msgId).replace('_alias', '');
      const idsToUpdate = [normId, `${normId}_alias`];
      recordDeletedForEveryoneIds(idsToUpdate);

      const isMyMsg = isSelfChat || myIds.has(msg.user_id) || (user?.id && (msg.user_id === user.id || msg.user_id === user.auth_id));
      const isRoomGroup = roomType === 'group' || (groupId && !groupId.startsWith('direct_') && groupId !== 'global');
      const deletedBy = (!isMyMsg && isRoomGroup && (user?.role === "admin" || propUser?.role === "admin" || isGroupAdmin)) ? "admin" : "user";
      const deleteText = deletedBy === "admin" ? "🚫 Removed by admin" : "🚫 This message was deleted";

      // 1. Instant local update across React state and caches (WhatsApp standard: preserve tombstone)
      setMessages(prev => {
        const updated = prev.map(m => {
          const mNorm = String(m.id).replace('_alias', '');
          if (mNorm === normId || m.id === msgId) {
            return {
              ...m,
              is_deleted: true,
              deleted_by: deletedBy,
              message: deleteText,
              message_type: "text",
              reactions: {},
              is_pinned: false
            };
          }
          return m;
        });
        syncCaches(updated);
        return updated;
      });
      localChatDB.saveMessage({
        ...msg,
        is_deleted: true,
        deleted_by: deletedBy,
        message: deleteText,
        message_type: "text",
        reactions: {},
        is_pinned: false
      }).catch(() => {});

      // 2. Persist to Supabase if not a temp message
      if (!String(msgId).startsWith('temp_') && !String(msgId).startsWith('opt_')) {
        const table = roomType === "global" ? "global_chats" : 
                      (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                      "tournament_chats";

        const updatePayload = {
          is_deleted: true,
          deleted_by: deletedBy,
          message: deleteText,
          message_type: "text"
        };

        const { error } = await supabase
          .from(table)
          .update(updatePayload)
          .in('id', idsToUpdate);

        if (error) {
          console.error('[SharedChatInterface] Supabase deleteForEveryone error:', error);
        }

        if (isDirectChat) {
          const directKeys = getDirectChatKeys();
          if (directKeys && directKeys.length > 0) {
            supabase.from('direct_chats').update({
              last_message: deleteText,
              last_message_timestamp: new Date().toISOString()
            }).in('id', directKeys).then(() => {}).catch(() => {});
          }
          window.dispatchEvent(new CustomEvent('bh_message_deleted', {
            detail: { groupId, lastMessage: deleteText }
          }));
        }
      }
    } catch (e) {
      console.error('[SharedChatInterface] deleteForEveryone error:', e);
    }
  };

  const deleteForMe = async (msg) => {
    try {
      if (!msg || !msg.id) return;
      const msgId = msg.id;
      const currentUserId = user?.id || propUser?.id;
      if (!currentUserId) return;
      const normId = String(msgId).replace('_alias', '');
      const idsToUpdate = [normId, `${normId}_alias`];

      recordDeletedMessageIds(idsToUpdate);
      purgeMessageFromAllCaches(normId);
      purgeMessageFromAllCaches(msgId);
      localChatDB.deleteMessage(normId).catch(() => {});
      localChatDB.deleteMessage(msgId).catch(() => {});

      // 1. Instant local removal for current user across React state and caches (0ms)
      setMessages(prev => {
        const updated = prev.filter(m => {
          const mNorm = String(m.id).replace('_alias', '');
          return mNorm !== normId && m.id !== msgId;
        });
        syncCaches(updated);
        return updated;
      });

      // 2. Persist to Supabase if not a temp message
      if (!String(msgId).startsWith('temp_') && !String(msgId).startsWith('opt_')) {
        const table = roomType === "global" ? "global_chats" : 
                      (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                      "tournament_chats";

        const myIds = getAllUserIds(user, propUser, authUser);
        const currentCleared = Array.isArray(msg.cleared_by) ? msg.cleared_by : [];
        const updatedCleared = Array.from(new Set([...currentCleared, ...myIds]));

        const updatePayload = {
          cleared_by: updatedCleared
        };

        const { error } = await supabase
          .from(table)
          .update(updatePayload)
          .in('id', idsToUpdate);

        if (error) {
          console.error('[SharedChatInterface] Supabase deleteForMe error:', error);
        }

        if (isDirectChat) {
          updateDirectChatLastMessageAfterDeletion(normId);
        }
      }
    } catch (e) {
      console.error('[SharedChatInterface] deleteForMe error:', e);
    }
  };

  const deleteMessage = async (msg) => {
    return deleteForEveryone(msg);
  };

  const togglePin = async (msg) => {
    if (!msg || !msg.id) return;
    try {
      const isNowPinned = !msg.is_pinned;
      const targetTable = roomType === "global" ? "global_chats" : 
                          (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                          "tournament_chats";

      // 1. Instant local UI update (0ms)
      setPinnedMessage(isNowPinned ? { ...msg, is_pinned: true } : null);
      setMessages(prev => {
        const updated = prev.map(m => {
          if (m.id === msg.id) return { ...m, is_pinned: isNowPinned };
          if (isNowPinned && m.is_pinned) return { ...m, is_pinned: false };
          return m;
        });
        syncCaches(updated);
        localChatDB.saveMessages(updated).catch(() => {});
        return updated;
      });

      toast.success(isNowPinned ? "Message pinned" : "Message unpinned");

      // 2. Persist to database in background
      if (pinnedMessage && isNowPinned) {
        supabase.from(targetTable).update({ is_pinned: false }).eq('id', pinnedMessage.id).then(() => {});
      }
      supabase.from(targetTable).update({ is_pinned: isNowPinned }).eq('id', msg.id).then(() => {});
    } catch (e) {
      console.error('[SharedChatInterface] togglePin error:', e);
    }
  };

  const markAsAnnouncement = async (msg) => {
    if (!msg || !msg.id) return;
    try {
      const isNowAnnouncement = !msg.is_announcement;
      const targetTable = roomType === "global" ? "global_chats" : 
                          (roomType === "group" || roomType === "direct") ? "group_chat_messages" : 
                          "tournament_chats";

      // 1. Instant local UI update (0ms)
      setMessages(prev => {
        const updated = prev.map(m => m.id === msg.id ? { ...m, is_announcement: isNowAnnouncement } : m);
        syncCaches(updated);
        return updated;
      });

      toast.success(isNowAnnouncement ? "Marked as announcement" : "Removed announcement");

      // 2. Persist to database in background
      supabase.from(targetTable).update({ is_announcement: isNowAnnouncement }).eq('id', msg.id).then(() => {});
    } catch (e) {
      console.error('[SharedChatInterface] markAsAnnouncement error:', e);
    }
  };

  const getReactorNames = (userIds) => {
    if (!userIds || !userIds.length) return "";
    return userIds.map(id => {
      if (id === user?.id) return "You";
      const uMsg = messages.find(m => m.user_id === id);
      return uMsg ? (uMsg.username || uMsg.user_ign || "Someone") : "Someone";
    }).join(", ");
  };

  const getLatestReactor = (userIds) => {
    if (!userIds || !userIds.length) return null;
    const id = userIds[userIds.length - 1];
    if (id === user?.id) return { ign: user.username || 'U' };
    const uMsg = messages.find(m => m.user_id === id);
    return { ign: uMsg?.username || uMsg?.user_ign || 'U' };
  };

  const addReaction = async (msg, type) => {
    try {
      try { hapticImpact('light'); } catch(_) {}
      const reactions = { ...(msg.reactions || {}) };
      const alreadyHasThisReaction = Array.isArray(reactions[type]) && reactions[type].includes(user.id);
      
      // Remove user from ALL reaction lists on this message
      Object.keys(reactions).forEach(key => {
        if (Array.isArray(reactions[key])) {
          reactions[key] = reactions[key].filter(id => id !== user.id);
        }
      });
      
      // If user did not already have this reaction, add it (toggle on)
      // If user already had this exact reaction, it remains removed (toggle off)
      if (!alreadyHasThisReaction) {
        reactions[type] = [...(reactions[type] || []), user.id];
      }
      
      await Entity.update(msg.id, { reactions });
      setShowReactionPicker(null);
      await loadMessages();
    } catch {}
  };

  const handleSelectCustomEmoji = (msg, emoji) => {
    addReaction(msg, emoji);
    setQuickReactions(prev => {
      const exists = prev.some(r => r.emoji === emoji || r.key === emoji);
      if (exists) return prev;
      const updated = [
        prev[0] || REACTIONS[0],
        prev[1] || REACTIONS[1],
        prev[2] || REACTIONS[2],
        prev[3] || REACTIONS[3],
        { key: emoji, emoji: emoji }
      ];
      try {
        localStorage.setItem('user_quick_reactions', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setShowAllEmojis(false);
    setSelectedMessageIds([]);
  };

  const getActiveReactionsForMsg = (msg) => {
    const result = [];
    if (!msg.reactions) return result;
    const knownKeys = {
      likes: '👍',
      hearts: '❤️',
      laughs: '😂',
      fire: '🔥',
      claps: '👏'
    };
    Object.entries(msg.reactions).forEach(([key, userIds]) => {
      if (Array.isArray(userIds) && userIds.length > 0) {
        const emoji = knownKeys[key] || key;
        result.push({ key, emoji, count: userIds.length, userIds });
      }
    });
    return result;
  };

  const abortControllerRef = useRef(null);

  const uploadAndSendFile = async (rawFile, caption = "") => {
    if (!rawFile || !user) return;
    
    // Normalize file & filename especially for camera captures
    let file = rawFile;
    const fallbackName = `photo_${Date.now()}.jpg`;
    const rawName = file.name || fallbackName;
    
    let type = "file";
    if (file.type?.startsWith('image/') || rawName.match(/\.(jpg|jpeg|png|gif|webp|heic|bmp)$/i)) type = "image";
    else if (file.type?.startsWith('audio/') || rawName.match(/\.(mp3|wav|ogg|m4a|aac|webm)$/i)) type = "audio";
    else if (file.type?.startsWith('video/') || rawName.match(/\.(mp4|mov|avi|mkv|webm)$/i)) type = "video";
    else if (file.type === 'application/pdf' || rawName.endsWith('.pdf') || file.type?.startsWith('text/') || file.type?.includes('document')) type = "document";
    else type = "document";

    // WhatsApp-Grade Client-Side Image Compression: Reduces 5MB-15MB camera capture to ~180KB in < 50ms
    if (type === "image") {
      try {
        file = await compressImageForChat(file);
      } catch (e) {
        console.warn('Image compression bypassed:', e);
      }
    }

    if (!file.name || !file.type || (type === "image" && !file.name.match(/\.(jpg|jpeg|png|gif|webp|heic|bmp)$/i))) {
      const ext = type === "image" ? "jpg" : type === "audio" ? "mp3" : type === "video" ? "mp4" : "bin";
      const finalName = rawName.includes('.') ? rawName : `${rawName}.${ext}`;
      file = new File([rawFile], finalName, {
        type: rawFile.type || (type === "image" ? "image/jpeg" : "application/octet-stream")
      });
    }

    const tempId = `upload_${Date.now()}`;
    const previewUrl = URL.createObjectURL(file);
    const abortController = new AbortController();

    setActiveUploads(prev => ({
      ...prev,
      [tempId]: { file, progress: 0, loaded: 0, total: file.size, type, previewUrl, abortController, caption }
    }));
    
    try {
      const file_url = await uploadFileToAWS(file, (loaded, total) => {
        if (total > 0) {
          const progress = Math.round((loaded / total) * 100);
          setActiveUploads(prev => {
            if (!prev[tempId]) return prev;
            return { ...prev, [tempId]: { ...prev[tempId], progress, loaded, total } };
          });
        }
      }, abortController.signal);
      
      const payload = caption ? `${file_url}::${file.name}::${file.size}::${caption}` : `${file_url}::${file.name}::${file.size}`;
      await sendMessage(payload, type);
    } catch (err) {
      if (err.message === "AbortError" || err.code === 'storage/canceled') {
        toast.info("Upload cancelled.");
      } else {
        console.error("Upload error:", err);
        toast.error(`Upload failed: ${err.code || err.message || 'Unknown error'}`);
      }
    } finally {
      setActiveUploads(prev => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
      URL.revokeObjectURL(previewUrl);
    }
  };

  const handleSendChat = () => {
    try { hapticImpact('light'); } catch(_) {}
    if (pendingImageAttachment) {
      const staged = pendingImageAttachment;
      setPendingImageAttachment(null);
      const caption = newMessage.trim();
      setNewMessage("");
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
      uploadAndSendFile(staged.file, caption);
    } else {
      const text = newMessage.trim();
      if (!text) return;
      sendMessage();
    }
  };

  const handlePaste = (e) => {
    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) return;

    const items = clipboardData.items;
    const files = clipboardData.files;

    let foundFile = null;
    if (files && files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        if (files[i].type?.startsWith('image/') || files[i].size > 0) {
          foundFile = files[i];
          break;
        }
      }
    } else if (items && items.length > 0) {
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          foundFile = items[i].getAsFile();
          break;
        }
      }
    }

    if (foundFile) {
      e.preventDefault();
      if (foundFile.type?.startsWith('image/')) {
        const previewUrl = URL.createObjectURL(foundFile);
        setPendingImageAttachment({
          file: foundFile,
          previewUrl
        });
        // [Attachment preview rendered without toast]
      } else {
        uploadAndSendFile(foundFile);
      }
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile.type?.startsWith('image/')) {
        const previewUrl = URL.createObjectURL(droppedFile);
        setPendingImageAttachment({
          file: droppedFile,
          previewUrl
        });
        // [Attachment preview rendered without toast]
      } else {
        uploadAndSendFile(droppedFile);
      }
    }
  };

  const startRecording = async () => {
    try {
      try { hapticImpact('medium'); } catch(_) {}
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];
      cancelRecordingRef.current = false;
      
      mediaRecorder.ondataavailable = e => audioChunksRef.current.push(e.data);
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        clearInterval(recordingTimerRef.current);
        setRecordingTime(0);
        
        if (!cancelRecordingRef.current) {
          const mimeType = mediaRecorderRef.current.mimeType || 'audio/webm';
          const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
          const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
          const file = new File([audioBlob], `voice-note.${ext}`, { type: mimeType });
          uploadAndSendFile(file);
        }
      };
      
      mediaRecorder.start();
      setIsRecording(true);
      setRecordingTime(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } catch (e) {
      toast.error("Microphone access denied");
    }
  };

  const stopRecording = (shouldSend = true) => {
    try { hapticImpact('light'); } catch(_) {}
    if (mediaRecorderRef.current && isRecording) {
      cancelRecordingRef.current = !shouldSend;
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };


  const handleTouchStart = (e, msg) => {
    if (isSelectionMode) return;
    touchStartRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    longPressFired.current = false;
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
       if (!msg.is_deleted) {
          try { hapticImpact('medium'); } catch(_) {}
          longPressFired.current = true;
          lastActionTime.current = Date.now();
          selectMessage(msg.id);
       }
    }, 380);
  };

  const handleTouchMove = (e, msgId) => {
    const diff = e.touches[0].clientX - touchStartRef.current;
    const diffY = e.touches[0].clientY - (touchStartYRef.current || e.touches[0].clientY);
    
    // 20px threshold to allow natural thumb contact spreading without cancelling long press
    if (Math.abs(diff) > 20 || Math.abs(diffY) > 20) {
       if (longPressTimer.current) clearTimeout(longPressTimer.current);
    }
    
    // Only swipe right if horizontal swipe is intentional and not in selection mode
    if (!isSelectionMode && diff > 15 && Math.abs(diff) > Math.abs(diffY) * 1.4) {
      const dampened = Math.min(diff * 0.55, 65);
      setSwipedMessageId(msgId);
      setSwipeOffset(dampened);
    }
  };

  const handleTouchEnd = (msg) => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    if (longPressFired.current || (Date.now() - lastActionTime.current < 600)) {
      setSwipedMessageId(null);
      setSwipeOffset(0);
      return;
    }
    // Professional 35px threshold
    if (swipeOffset >= 35) {
      setReplyTo(msg);
      triggerHaptic('light');
    }
    setSwipedMessageId(null);
    setSwipeOffset(0);
  };

  const highlightText = (text, query) => {
    if (!query) return text;
    const parts = text.split(new RegExp(`(${query})`, 'gi'));
    return (
      <>
        {parts.map((part, i) =>
          part.toLowerCase() === query.toLowerCase() ? (
            <mark key={i} className="bg-yellow-400 text-black rounded px-0.5">{part}</mark>
          ) : (
            part
          )
        )}
      </>
    );
  };

  // WhatsApp Standard: Strict Chronological Date Grouping
  const dateGroups = React.useMemo(() => {
    // Double guarantee: strictly ascending order (oldest -> newest)
    const sorted = [...displayedMessages].sort((a, b) => {
      const timeA = new Date(a.created_at || a.created_date || 0).getTime() || 0;
      const timeB = new Date(b.created_at || b.created_date || 0).getTime() || 0;
      if (timeA !== timeB) return timeA - timeB;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    const groups = [];
    let curGroup = null;

    sorted.forEach((msg) => {
      const dateLabel = getDateLabel(msg.created_at || msg.created_date) || "Today";
      if (!curGroup || curGroup.dateLabel !== dateLabel) {
        curGroup = { dateLabel, messages: [] };
        groups.push(curGroup);
      }
      curGroup.messages.push(msg);
    });

    const activeUploadsList = Object.values(activeUploads);
    if (activeUploadsList.length > 0) {
      const uploadMsgs = activeUploadsList.map((upload, index) => ({
        id: `upload-${index}`,
        isUploading: true,
        user_id: user?.id,
        sender_id: user?.id,
        user_name: user?.full_name,
        user_ign: user?.ign,
        message_type: upload.type,
        message: upload.caption 
          ? `${upload.previewUrl}::${upload.file.name}::${upload.file.size}::${upload.caption}` 
          : `${upload.previewUrl}::${upload.file.name}::${upload.file.size}`,
        created_date: new Date().toISOString(),
        created_at: new Date().toISOString(),
        progress: upload.progress,
        loaded: upload.loaded,
        total: upload.total,
        abortController: upload.abortController
      }));

      if (groups.length === 0 || groups[groups.length - 1].dateLabel !== "Today") {
        groups.push({ dateLabel: "Today", messages: uploadMsgs });
      } else {
        groups[groups.length - 1].messages.push(...uploadMsgs);
      }
    }

    return groups;
  }, [displayedMessages, activeUploads, user]);

  // Replaced full screen loader with inline loader to make chat feel faster

  // Allow unauthenticated users to view the chat, but not send messages.

  let storedUserForIds = null;
  try {
    const rawUser = typeof window !== 'undefined' ? localStorage.getItem('user') : null;
    if (rawUser) storedUserForIds = JSON.parse(rawUser);
  } catch {}
  const myIds = new Set(getAllUserIds(user, propUser, storedUserForIds));
  const canDeleteForEveryone = isSelfChat || (selectedMessageIds.length > 0 && selectedMessageIds.every(id => {
    const m = messages.find(msg => msg.id === id);
    return m && (myIds.has(m.user_id) || user?.role === 'admin' || propUser?.role === 'admin' || isGroupAdmin);
  }));

  const handleExecuteDeleteForEveryone = async () => {
    const selectedMsgs = messages.filter(m => selectedMessageIds.includes(m.id));
    if (selectedMsgs.length === 0) {
      setSelectedMessageIds([]);
      setDeleteConfirmOpen(false);
      return;
    }

    const normIdsSet = new Set(selectedMsgs.map(m => String(m.id).replace('_alias', '')));
    const rawIdsSet = new Set(selectedMsgs.map(m => m.id));
    const allIds = [];
    selectedMsgs.forEach(m => {
      const sId = String(m.id);
      const norm = sId.replace('_alias', '');
      allIds.push(sId, norm, `${norm}_alias`);
    });
    recordDeletedForEveryoneIds(allIds);

    const isLatest = messages.length > 0 && selectedMsgs.some(m => m.id === messages[messages.length - 1]?.id);

    // Instant local update across React state and caches (WhatsApp standard: preserve tombstone)
    const deleteText = "🚫 This message was deleted";
    setMessages(prev => {
      const updated = prev.map(m => {
        if (normIdsSet.has(String(m.id).replace('_alias', '')) || rawIdsSet.has(m.id)) {
          return {
            ...m,
            is_deleted: true,
            message: deleteText,
            message_type: 'text',
            reactions: {},
            is_pinned: false
          };
        }
        return m;
      });
      syncCaches(updated);
      return updated;
    });

    selectedMsgs.forEach(m => {
      localChatDB.saveMessage({
        ...m,
        is_deleted: true,
        message: deleteText,
        message_type: 'text',
        reactions: {},
        is_pinned: false
      }).catch(() => {});
    });

    if (isDirectChat && isLatest) {
      const deleteText = "🚫 This message was deleted";
      const directKeys = getDirectChatKeys();
      if (directKeys && directKeys.length > 0) {
        supabase.from('direct_chats').update({
          last_message: deleteText,
          last_message_timestamp: new Date().toISOString()
        }).in('id', directKeys).then(() => {}).catch(() => {});
      }
      window.dispatchEvent(new CustomEvent('bh_message_deleted', {
        detail: { groupId, lastMessage: deleteText }
      }));
    }

    setSelectedMessageIds([]);
    setDeleteConfirmOpen(false);
    if (mediaViewer) handleCloseMedia();
    toast.success(selectedMsgs.length > 1 ? `${selectedMsgs.length} messages deleted for everyone` : 'Message deleted for everyone');

    // Background server updates
    for (const m of selectedMsgs) {
      if (isSelfChat || myIds.has(m.user_id) || user?.role === 'admin' || propUser?.role === 'admin' || isGroupAdmin) {
        try { await deleteForEveryone(m); } catch (e) {}
      }
    }
  };

  const handleExecuteDeleteForMe = async () => {
    const selectedMsgs = messages.filter(m => selectedMessageIds.includes(m.id));
    if (selectedMsgs.length === 0) {
      setSelectedMessageIds([]);
      setDeleteConfirmOpen(false);
      return;
    }

    const normIdsSet = new Set(selectedMsgs.map(m => String(m.id).replace('_alias', '')));
    const rawIdsSet = new Set(selectedMsgs.map(m => m.id));
    const allIds = [];
    selectedMsgs.forEach(m => {
      const sId = String(m.id);
      const norm = sId.replace('_alias', '');
      allIds.push(sId, norm, `${norm}_alias`);
      localChatDB.deleteMessage(norm).catch(() => {});
      localChatDB.deleteMessage(sId).catch(() => {});
    });
    recordDeletedMessageIds(allIds);

    const isLatestForMe = messages.length > 0 && selectedMsgs.some(m => m.id === messages[messages.length - 1]?.id);

    // Instant local removal across React state and caches (0ms)
    setMessages(prev => {
      const updated = prev.filter(m => !normIdsSet.has(String(m.id).replace('_alias', '')) && !rawIdsSet.has(m.id));
      syncCaches(updated);
      return updated;
    });

    selectedMsgs.forEach(m => {
      const norm = String(m.id).replace('_alias', '');
      purgeMessageFromAllCaches(norm);
      purgeMessageFromAllCaches(m.id);
    });

    if (isDirectChat && isLatestForMe) {
      const remaining = messages.filter(m => !normIdsSet.has(String(m.id).replace('_alias', '')) && !rawIdsSet.has(m.id));
      const lastRemaining = remaining[remaining.length - 1];
      let newPreview = '';
      if (lastRemaining) {
        const mType = lastRemaining.message_type;
        const msgStr = typeof lastRemaining.message === 'string' ? lastRemaining.message : '';
        if (mType === 'image' || /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(msgStr)) newPreview = '🖼️ Photo';
        else if (mType === 'video' || /\.(mp4|mov|webm|m4v)($|\?|::)/i.test(msgStr)) newPreview = '🎥 Video';
        else if (mType === 'document' || mType === 'file' || /\.(pdf|doc|docx|zip)($|\?|::)/i.test(msgStr)) newPreview = '📄 Document';
        else if (mType === 'audio') newPreview = '🎵 Audio';
        else if (msgStr.startsWith('http://') || msgStr.startsWith('https://')) newPreview = '🔗 Link';
        else newPreview = msgStr ? msgStr.substring(0, 50) : '';
      }
      const directKeys = getDirectChatKeys();
      if (directKeys && directKeys.length > 0) {
        supabase.from('direct_chats').update({
          last_message: newPreview,
          last_message_timestamp: lastRemaining ? (lastRemaining.created_at || lastRemaining.created_date) : new Date().toISOString()
        }).in('id', directKeys).then(() => {}).catch(() => {});
      }
      window.dispatchEvent(new CustomEvent('bh_message_deleted', {
        detail: { groupId, lastMessage: newPreview || "Tap to start chatting..." }
      }));
    }

    setSelectedMessageIds([]);
    setDeleteConfirmOpen(false);
    if (mediaViewer) handleCloseMedia();
    toast.success(selectedMsgs.length > 1 ? `${selectedMsgs.length} messages deleted for you` : 'Message deleted for you');

    // Background server updates
    for (const m of selectedMsgs) {
      try { await deleteForMe(m); } catch (e) {}
    }
  };

      const handleCopySelected = async () => {
    const selectedMsgs = messages.filter(m => selectedMessageIds.includes(m.id));
    if (selectedMsgs.length === 0) return;

    try {
      if (selectedMsgs.length === 1) {
        const msg = selectedMsgs[0];
        const isImg = msg.message_type === "image" || (msg.message_type !== "video" && msg.message_type !== "audio" && msg.message_type !== "file" && msg.message_type !== "call_log" && typeof msg.message === "string" && /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(msg.message));
        if (isImg) {
          const imgUrl = (typeof msg.message === "string" ? msg.message.split("::")[0] : "") || msg.media_url || "";
          if (imgUrl) {
            toast.loading("Copying image...", { id: "copy-action" });
            try {
              const ok = await nativeCopyImage(imgUrl);
              if (ok) {
                toast.success("Image copied to clipboard!", { id: "copy-action" });
                setSelectedMessageIds([]);
                return;
              }
            } catch (imgErr) {
              toast.error("Browser does not support direct image copying", { id: "copy-action" });
              setSelectedMessageIds([]);
              return;
            }
          }
        }
      }

      const textPieces = selectedMsgs.map(m => {
        if (m.is_deleted) return "This message was deleted";
        const raw = m.message || m.media_url || "";
        if (typeof raw === "string" && raw.includes("::")) {
          const parts = raw.split("::");
          return parts[1] || parts[0];
        }
        return raw;
      }).filter(Boolean);

      const combinedText = textPieces.join("\n");
      if (!combinedText) {
        toast.error("Nothing to copy");
        setSelectedMessageIds([]);
        return;
      }

      const copied = nativeCopy(combinedText);
      if (copied) {
        toast.success(selectedMsgs.length > 1 ? selectedMsgs.length + " messages copied" : "Message copied");
      } else {
        toast.error("Failed to copy");
      }
    } catch (err) {
      console.error("Copy error:", err);
      toast.error("Failed to copy");
    }
    setSelectedMessageIds([]);
  };

  const handleForwardSelected = () => {
    const selectedMsgs = messages.filter(m => selectedMessageIds.includes(m.id));
    if (selectedMsgs.length === 0) return;
    setForwardModalData({ messages: selectedMsgs });
    setSelectedMessageIds([]);
  };

  const canChat = Boolean(user && (user.role === "admin" || roomType === "global" || roomType === "group" || roomType === "direct" || isDirectChat || isRegistered));

  const activeBg = chatBgImage || "/CHAT%20BACKGROUND.png?v=2";

  return (
    <div className="w-full h-full flex-1 min-h-0 flex flex-col relative bg-[#0b141a] overflow-hidden">
      {/* WhatsApp / Telegram Doodle Wallpaper */}
      <div
        className="absolute inset-0 pointer-events-none z-0 select-none overflow-hidden transition-opacity duration-300"
        style={{
          backgroundImage: `url("${activeBg}")`,
          backgroundPosition: 'center',
          backgroundSize: 'cover',
          backgroundRepeat: 'no-repeat',
          opacity: activeBg.includes("CHAT") ? 0.36 : 0.65,
        }}
      />

      {/* ── Header ── */}
      <div className={`relative z-10 flex-shrink-0 ${isSelectionMode ? 'bg-[#F35F03]' : 'bg-gray-950'} px-3 py-2.5 sm:px-4 sm:py-3 shadow-2xl${hideHeader && !isSearching && !isSelectionMode ? ' hidden' : ''} transition-colors duration-200`}>
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          {isSelectionMode ? (
            <div className="flex items-center justify-between w-full animate-in fade-in duration-200 text-white">
              <div className="flex items-center gap-4">
                <button 
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { 
                    e.stopPropagation(); 
                    setSelectedMessageIds([]); 
                    setShowAllEmojis(false); 
                  }} 
                  className="p-1 hover:bg-white/20 rounded-full cursor-pointer transition-colors outline-none text-white"
                  title="Cancel selection"
                >
                  <ArrowLeft className="w-[22px] h-[22px]" />
                </button>
                <span className="font-semibold text-[19px] select-none">{selectedMessageIds.length}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0 text-white">
                {selectedMessageIds.length === 1 && (
                  <button 
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      const msg = messages.find(m => m.id === selectedMessageIds[0]);
                      if (msg) setReplyTo(msg);
                      setSelectedMessageIds([]);
                    }} 
                    className="w-10 h-10 flex items-center justify-center hover:bg-black/10 active:bg-black/20 rounded-full cursor-pointer transition-colors outline-none" 
                    title="Reply"
                  >
                    <Reply className="w-[22px] h-[22px]" />
                  </button>
                )}
                
                <button 
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteConfirmOpen(true);
                  }} 
                  className="w-10 h-10 flex items-center justify-center hover:bg-black/10 active:bg-black/20 rounded-full cursor-pointer transition-colors outline-none" 
                  title="Delete"
                >
                  <Trash2 className="w-[22px] h-[22px]" />
                </button>

                <button 
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopySelected();
                  }} 
                  className="w-10 h-10 flex items-center justify-center hover:bg-black/10 active:bg-black/20 rounded-full cursor-pointer transition-colors outline-none" 
                    title="Copy"
                >
                  <Copy className="w-[22px] h-[22px]" />
                </button>
                
                <button 
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleForwardSelected();
                  }} 
                  className="w-10 h-10 flex items-center justify-center hover:bg-black/10 active:bg-black/20 rounded-full cursor-pointer transition-colors outline-none" 
                  title="Forward"
                >
                  <Forward className="w-[22px] h-[22px]" />
                </button>

                {selectedMessageIds.length === 1 && (() => {
                  const singleMsg = messages.find(m => m.id === selectedMessageIds[0]);
                  if (!singleMsg) return null;
                  return (
                    <button 
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePin(singleMsg);
                        setSelectedMessageIds([]);
                      }} 
                      className="w-10 h-10 flex items-center justify-center hover:bg-black/10 active:bg-black/20 rounded-full cursor-pointer transition-colors outline-none" 
                      title={singleMsg.is_pinned ? "Unpin message" : "Pin message"}
                    >
                      <Pin className={`w-[20px] h-[20px] ${singleMsg.is_pinned ? 'fill-white' : ''}`} />
                    </button>
                  );
                })()}

                <DropdownMenu modal={false} open={isSelection3DotOpen} onOpenChange={setIsSelection3DotOpen}>
                  <DropdownMenuTrigger asChild>
                    <button 
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      className={`w-10 h-10 rounded-full relative flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 outline-none shrink-0 ${
                        isSelection3DotOpen 
                          ? 'bg-black/25 text-white shadow-sm' 
                          : 'hover:bg-black/10 active:bg-black/20 text-white'
                      }`}
                      title={isSelection3DotOpen ? "Close menu" : "More options"}
                    >
                      <MoreVertical 
                        className={`w-5 h-5 absolute transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                          isSelection3DotOpen 
                            ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                            : 'opacity-100 rotate-0 scale-100'
                        }`} 
                      />
                      <X 
                        className={`w-5 h-5 absolute transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                          isSelection3DotOpen 
                            ? 'opacity-100 rotate-0 scale-100 text-white' 
                            : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                        }`} 
                      />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent 
                    align="end" 
                    sideOffset={8}
                    className="w-44 bg-zinc-950/95 backdrop-blur-xl border border-white/10 text-white rounded-2xl p-1.5 shadow-2xl z-[99999] origin-top-right transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                  >
                    {selectedMessageIds.length === 1 && (() => {
                      const singleMsg = messages.find(m => m.id === selectedMessageIds[0]);
                      if (!singleMsg) return null;
                      return (
                        <>
                          <DropdownMenuItem 
                            onClick={() => {
                              setMessageInfoTarget(singleMsg);
                              setSelectedMessageIds([]);
                            }} 
                            className="text-zinc-200 hover:text-white focus:text-white data-[highlighted]:text-white hover:bg-zinc-800/90 focus:bg-zinc-800/90 data-[highlighted]:bg-zinc-800/90 cursor-pointer text-xs font-semibold py-2.5 px-3.5 rounded-xl transition-all select-none"
                          >
                            Info
                          </DropdownMenuItem>
                          {singleMsg.user_id === user?.id && !singleMsg.isImage && !singleMsg.isVideo && (
                            <DropdownMenuItem onClick={() => {
                              setEditingMessageId(singleMsg.id);
                              setEditText(singleMsg.message);
                              setSelectedMessageIds([]);
                            }} className="text-gray-300 hover:text-white cursor-pointer py-2.5 px-3">
                              <Pencil className="w-4 h-4 mr-2" /> Edit
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => {
                            togglePin(singleMsg);
                            setSelectedMessageIds([]);
                          }} className="text-gray-300 hover:text-white cursor-pointer py-2.5 px-3">
                            <Pin className="w-4 h-4 mr-2" /> {singleMsg.is_pinned ? 'Unpin' : 'Pin'}
                          </DropdownMenuItem>
                          {user?.role === "admin" && (
                            <DropdownMenuItem onClick={() => {
                              markAsAnnouncement(singleMsg);
                              setSelectedMessageIds([]);
                            }} className="text-orange-400 hover:text-orange-300 cursor-pointer py-2.5 px-3">
                              <Megaphone className="w-4 h-4 mr-2" /> {singleMsg.is_announcement ? 'Un-announce' : 'Announce'}
                            </DropdownMenuItem>
                          )}
                        </>
                      );
                    })()}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          ) : isSearching ? (
            <div className="flex items-center gap-2 w-full animate-in fade-in duration-200">
              <Input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search messages..."
                className="bg-gray-900 border-gray-800 text-white text-sm h-10 w-full focus:border-cyan-500/50"
                autoFocus
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsSearching(false);
                  setSearchQuery("");
                }}
                className="text-gray-400 hover:text-white px-2.5 shrink-0"
              >
                Cancel
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-2">
                {onShrink && (
                  <button 
                    type="button"
                    onClick={onShrink} 
                    className="w-9 h-9 rounded-full bg-gray-800/80 border border-white/10 flex items-center justify-center text-gray-300 hover:text-white hover:bg-gray-700 transition-all active:scale-95 cursor-pointer shrink-0"
                    title="Back"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="relative shrink-0">
                  <Avatar
                    className="w-10 h-10 sm:w-11 sm:h-11 ring-2 ring-cyan-500/50 cursor-pointer shadow-lg shadow-cyan-900/30 overflow-hidden shrink-0 active:scale-95 transition-transform"
                    onClick={(e) => {
                      e.stopPropagation();
                      const currentGroupData = realtimeGroup || propGroup;
                      const activeAvatar = roomType === "group"
                        ? (currentGroupData?.dp || currentGroupData?.avatar_url || currentGroupData?.image_url || currentGroupData?.logo || roomAvatar || chatDP || null)
                        : (isSelfChat
                            ? (getUserAvatarUrl(user) || getUserAvatarUrl(authUser))
                            : (getUserAvatarUrl(realtimeRecipient) || getUserAvatarUrl(recipient) || roomAvatar || chatDP || null)
                          );
                      if (activeAvatar) {
                        handleOpenMedia(activeAvatar, 'image');
                      } else {
                        const targetId = recipient?.id || recipient?.user_id || recipient?.uid;
                        if (targetId && !isSelfChat) handleOpenProfile(targetId);
                      }
                    }}
                    title="View photo"
                  >
                    <AvatarImage 
                      src={(() => {
                        const currentGroupData = realtimeGroup || propGroup;
                        const activeAvatar = roomType === "group"
                          ? (currentGroupData?.dp || currentGroupData?.avatar_url || currentGroupData?.image_url || currentGroupData?.logo || roomAvatar || chatDP || null)
                          : (isSelfChat
                              ? (getUserAvatarUrl(user) || getUserAvatarUrl(authUser))
                              : (getUserAvatarUrl(realtimeRecipient) || getUserAvatarUrl(recipient) || roomAvatar || chatDP || null)
                            );
                        return (typeof activeAvatar === 'string' && activeAvatar.trim().length > 0 && (activeAvatar.startsWith('http') || activeAvatar.startsWith('data:') || activeAvatar.startsWith('/'))) ? activeAvatar.trim() : undefined;
                      })()} 
                      className="object-cover w-full h-full"
                      loading="eager"
                    />
                    <AvatarFallback className="bg-gradient-to-br from-amber-600 to-orange-700 text-white font-black text-sm select-none">
                      {effectiveRoomTitle ? effectiveRoomTitle.charAt(0).toUpperCase() : 'U'}
                    </AvatarFallback>
                  </Avatar>
                </div>
                <div 
                  className="min-w-0 flex-1 overflow-hidden cursor-pointer"
                  onClick={() => {
                    const targetId = recipient?.id || recipient?.user_id || recipient?.uid;
                    if (targetId && !isSelfChat) handleOpenProfile(targetId);
                  }}
                  title="View contact info"
                >
                  <h1 className="font-bold text-white text-[15px] leading-tight tracking-tight truncate flex items-center gap-1.5">
                      <span>{effectiveRoomTitle}</span>
                      {isSelfChat && <span className="text-[12px] font-normal text-zinc-400">(Message yourself)</span>}
                    </h1>
                  <WhatsAppStatusIndicator
                    recipient={recipient}
                    realtimeRecipient={realtimeRecipient}
                    presenceUsers={presenceUsers}
                    typingUsers={typingUsers}
                    customSubtitle={customSubtitle}
                    roomType={roomType}
                    groupId={groupId}
                    onlineCount={onlineCount}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {roomType === "direct" && !disableCalling && !isSelfChat && (
                  <>
                    <button 
                      type="button"
                      onClick={async () => {
                        let targetRecipient = realtimeRecipient || recipient;
                        if (!targetRecipient && groupId && String(groupId).startsWith("direct_")) {
                          const parts = String(groupId).replace("direct_", "").split("_");
                          const myIds = new Set(getAllUserIds(user));
                          const otherId = parts.find(p => !myIds.has(p)) || parts[0];
                          targetRecipient = { id: otherId, ign: roomTitle, avatar_url: roomAvatar, isGroup: false };
                        }
                        if (targetRecipient) {
                          targetRecipient = {
                            ...targetRecipient,
                            avatar_url: targetRecipient.avatar_url || roomAvatar || recipient?.avatar_url || null,
                            fcm_token: targetRecipient.fcm_token || realtimeRecipient?.fcm_token || null
                          };
                        }

                        if (targetRecipient) {
                          let chatContext = null;
                          try { chatContext = await logCall(true); } catch (e) {}
                          initiateCall({ ...targetRecipient, isGroup: false }, 'webrtc', true, chatContext || { groupId });
                        }
                      }} 
                      className="w-9 h-9 rounded-full bg-gray-800/60 border border-white/5 flex items-center justify-center text-gray-400 hover:text-white transition-all active:scale-95 cursor-pointer shrink-0"
                      title="Video Call"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                    <button 
                      type="button"
                      onClick={async () => {
                        let targetRecipient = realtimeRecipient || recipient;
                        if (!targetRecipient && groupId && String(groupId).startsWith("direct_")) {
                          const parts = String(groupId).replace("direct_", "").split("_");
                          const myIds = new Set(getAllUserIds(user));
                          const otherId = parts.find(p => !myIds.has(p)) || parts[0];
                          targetRecipient = { id: otherId, ign: roomTitle, avatar_url: roomAvatar, isGroup: false };
                        }
                        if (targetRecipient) {
                          targetRecipient = {
                            ...targetRecipient,
                            avatar_url: targetRecipient.avatar_url || roomAvatar || recipient?.avatar_url || null,
                            fcm_token: targetRecipient.fcm_token || realtimeRecipient?.fcm_token || null
                          };
                        }

                        if (targetRecipient) {
                          let chatContext = null;
                          try { chatContext = await logCall(false); } catch (e) {}
                          initiateCall({ ...targetRecipient, isGroup: false }, 'webrtc', false, chatContext || { groupId });
                        }
                      }} 
                      className="w-9 h-9 rounded-full bg-gray-800/60 border border-white/5 flex items-center justify-center text-gray-400 hover:text-white transition-all active:scale-95 cursor-pointer shrink-0"
                      title="Voice Call"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                  </>
                )}

                <DropdownMenu modal={false} open={isMain3DotOpen} onOpenChange={setIsMain3DotOpen}>
                  <DropdownMenuTrigger asChild>
                    <button 
                      type="button"
                      className={`w-9 h-9 rounded-full border relative flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 shrink-0 ${
                        isMain3DotOpen 
                          ? 'bg-zinc-800 text-white border-white/20 shadow-md' 
                          : 'bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border-white/10'
                      }`}
                      title={isMain3DotOpen ? "Close menu" : "More Options"}
                    >
                      <MoreVertical 
                        className={`w-4 h-4 absolute transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                          isMain3DotOpen 
                            ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                            : 'opacity-100 rotate-0 scale-100'
                        }`} 
                      />
                      <X 
                        className={`w-4 h-4 absolute transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                          isMain3DotOpen 
                            ? 'opacity-100 rotate-0 scale-100 text-white' 
                            : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                        }`} 
                      />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent 
                    align="end" 
                    sideOffset={8}
                    className="w-48 bg-zinc-950/95 backdrop-blur-xl border border-white/10 text-white rounded-2xl p-1.5 shadow-2xl z-[99999] origin-top-right transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                  >
                    {recipient?.id && !isSelfChat && (
                      <DropdownMenuItem onClick={() => handleOpenProfile(recipient.id)} className="text-gray-300 hover:text-white hover:bg-slate-800 cursor-pointer">
                        <User className="w-4 h-4 mr-2 text-cyan-400" /> View Profile
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => setIsSearching(true)} className="text-gray-300 hover:text-white hover:bg-slate-800 cursor-pointer">
                      <Search className="w-4 h-4 mr-2" /> Search Messages
                    </DropdownMenuItem>

                    {customMenuItems && customMenuItems}
                  </DropdownMenuContent>
                </DropdownMenu>

                {onExpand && (
                  <button 
                    type="button"
                    onClick={onExpand} 
                    className="w-9 h-9 rounded-full bg-gray-800/60 border border-white/5 flex items-center justify-center text-cyan-400 hover:text-white hover:bg-cyan-900/50 transition-all active:scale-95 cursor-pointer shrink-0"
                    title="Fullscreen"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>




      {/* ── Active / Ongoing Group Voice Call Banner ── */}
      {Boolean(roomType === 'group' || (groupId && !String(groupId).startsWith('direct_'))) && (
        <>
          {activeCall?.isGroup && String(activeCall.groupId) === String(groupId || roomId) && (
            <div className="relative z-10 flex-shrink-0 px-3 py-2 bg-emerald-950/80 border-b border-emerald-500/30 backdrop-blur-md">
              <div className="max-w-3xl mx-auto flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-xs font-bold text-emerald-200">Connected in Group Voice Call</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('bh_maximize_call'))}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs px-3 py-1 rounded-full font-semibold shadow cursor-pointer active:scale-95 transition-all"
                  >
                    Open Call
                  </button>
                  <button
                    type="button"
                    onClick={() => endCall()}
                    className="bg-red-600/80 hover:bg-red-600 text-white text-xs px-2.5 py-1 rounded-full font-semibold shadow cursor-pointer active:scale-95 transition-all"
                  >
                    Leave
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Pinned Message ── */}
      {pinnedMessage && !pinnedMessage.is_deleted && (
        <div className="relative z-10 flex-shrink-0 px-3 pt-0 pb-1 -mt-1 sm:-mt-1.5">
          <div
            className="max-w-3xl mx-auto bg-[#161822]/95  border border-white/10 rounded-xl px-3 py-1.5 flex items-center gap-2.5 shadow-md cursor-pointer hover:bg-[#1f2230]/90 transition-all active:scale-[0.99]"
            onClick={() => {
              const el = document.getElementById(`msg-${pinnedMessage.id}`);
              if (el && chatContainerRef.current) {
                chatContainerRef.current.scrollTo({ top: el.offsetTop - 80, behavior: 'smooth' });
                el.classList.add('whatsapp-dim-light');
                setTimeout(() => el.classList.remove('whatsapp-dim-light'), 1300);
              } else {
                setShowPinnedFull(true);
              }
            }}
          >
            <div className="w-1 h-7 rounded-full bg-gradient-to-b from-amber-400 to-orange-500 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Pinned Message</span>
                <span className="text-[10px] text-zinc-500">• {pinnedMessage.username || pinnedMessage.user_ign || 'Admin'}</span>
              </div>
              <p className="text-xs text-zinc-200 truncate mt-0.5 font-medium">{pinnedMessage.message}</p>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <span className="text-[10.5px] font-semibold text-amber-400/90 bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/20">View</span>
            </div>
          </div>
        </div>
      )}

      {/* ── Pinned Full Popup ── */}
      {showPinnedFull && pinnedMessage && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70  px-4 pb-4" onClick={() => setShowPinnedFull(false)}>
          <div className="bg-gray-900 border border-amber-500/30 rounded-2xl p-5 max-w-sm w-full shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-amber-400 font-bold text-sm flex items-center gap-1.5">
                <Pin className="w-4 h-4" />Pinned Message
              </span>
              <button onClick={() => setShowPinnedFull(false)} className="text-gray-500 hover:text-white p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-white text-sm whitespace-pre-wrap break-words leading-relaxed">{pinnedMessage.message}</p>
            <p className="text-gray-500 text-xs mt-3">— {pinnedMessage.username || pinnedMessage.user_ign}</p>
          </div>
        </div>
      )}

      {/* ── Messages ── */}
      <div
        ref={setChatContainerCallbackRef}
        className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden chat-custom-scroll px-0 pt-3 pb-0"
        style={{
          overflowAnchor: 'none',
          scrollBehavior: 'auto',
          WebkitOverflowScrolling: 'touch',
          overscrollBehavior: 'none',
          overscrollBehaviorY: 'none',
        }}
        onPointerDown={() => setShowReactionPicker(null)}
        onTouchStart={() => { userInteractedRef.current = true; }}
        onTouchMove={() => { userInteractedRef.current = true; }}
        onWheel={() => { userInteractedRef.current = true; }}
        onScroll={handleScroll}
      >
        <div ref={messagesContentRef} data-chat-messages-inner="true" className="max-w-3xl mx-auto px-1.5 sm:px-3 pb-6 sm:pb-8">
          {loading && messages.length === 0 ? (
            <ChatMessagesSkeleton />
          ) : (
            <>
              {/* ⚡ WhatsApp Silent Predictive Prefetch: 100% invisible in background without UI jitter */}

              {dateGroups.map((group, groupIdx) => (
                <div key={`${group.dateLabel}_${groupIdx}`} className="relative">
                  {/* WhatsApp Standard Sticky Date Capsule */}
                  <div className="sticky top-2 z-20 flex justify-center my-3 select-none pointer-events-none">
                    <span className="px-3 py-1 bg-[#182229]/95 backdrop-blur-md text-[#8696a0] text-xs font-medium rounded-lg shadow-sm border border-white/5">
                      {group.dateLabel}
                    </span>
                  </div>

                  {group.messages.map((msg, index) => {
                    // Systematic Grouping Logic (Consistent sender-based grouping)
                    const prevItem = index > 0 ? group.messages[index - 1] : null;
                    const nextItem = index < group.messages.length - 1 ? group.messages[index + 1] : null;
                    const isLastMessageInList = (groupIdx === dateGroups.length - 1) && (index === group.messages.length - 1);
                    
                    const isSameSenderAsPrev = prevItem && prevItem.user_id === msg.user_id;
                    const isSameSenderAsNext = nextItem && nextItem.user_id === msg.user_id;
                    
                    const isFirstInGroup = !isSameSenderAsPrev;
                    const isLastInGroup = !isSameSenderAsNext;
            const isTempMsg = Boolean(msg.id && (String(msg.id).startsWith('temp_') || String(msg.id).startsWith('opt_')));
            const isUploadingMsg = Boolean(msg.isUploading);
            const isOwn = isTempMsg || isUploadingMsg || myIdsSet.has(msg.user_id) || myIdsSet.has(msg.sender_id);
            const isPendingClock = Boolean(isTempMsg || isUploadingMsg);
            const displayIgn = (recipient && !isOwn) ? (recipient.ign || recipient.full_name) : (msg.user_ign || msg.username);
            const displayAvatarUrl = (recipient && !isOwn) ? (getUserAvatarUrl(realtimeRecipient) || getUserAvatarUrl(recipient) || recipient.avatar_url) : (msg.avatar_url || groupMembersData.find(m => m.id === msg.user_id)?.avatar_url || null);
            const targetRecip = realtimeRecipient || recipient;
            const isDirectChat = Boolean(recipient || roomType === 'direct');
            const isRecipientOnline = isDirectChat ? isUserOnline(targetRecip) : true;

            let isRead = false;
            if (isDirectChat) {
              isRead = Boolean(msg.is_read === true || msg.delivery_status === 'read' || isSelfChat);
            } else {
              // 🌟 WhatsApp Standard for Groups:
              // Blue double tick (✓✓) ONLY if ALL other members in the group have viewed/read this message!
              const allMembers = Array.isArray(realtimeGroup?.members) ? realtimeGroup.members : (Array.isArray(propGroup?.members) ? propGroup.members : []);
              const senderMsgIds = new Set(getAllUserIds({ id: msg.user_id }, msg.user_id));
              const otherGroupMembers = allMembers.filter(mid => 
                mid && !senderMsgIds.has(mid) && (typeof getCanonicalUserId !== 'function' || !senderMsgIds.has(getCanonicalUserId(mid)))
              );
              if (otherGroupMembers.length > 0 && Array.isArray(msg.read_by) && msg.read_by.length > 0) {
                isRead = otherGroupMembers.every(mid => 
                  msg.read_by.includes(mid) || (typeof getCanonicalUserId === 'function' && msg.read_by.includes(getCanonicalUserId(mid)))
                );
              } else if (msg.is_read === true && (msg.delivery_status === 'read' || msg.delivery_status === 'delivered')) {
                // If message marked as read on server (e.g. all members read)
                isRead = true;
              } else {
                isRead = false;
              }
            }

            const recipientLastActiveTime = targetRecip?.last_active ? new Date(targetRecip.last_active).getTime() : 0;
            const msgCreatedTime = new Date(msg.created_at || msg.created_date || 0).getTime();
            const wasRecipientActiveAfterMessage = recipientLastActiveTime > 0 && msgCreatedTime > 0 && recipientLastActiveTime >= msgCreatedTime;

            const isDelivered = Boolean(
              !isPendingClock && (
                isRead ||
                msg.is_delivered === true || 
                msg.delivery_status === 'delivered' || 
                isRecipientOnline || 
                wasRecipientActiveAfterMessage ||
                !isDirectChat
              )
            );

            const renderTicks = (iconClass = "w-3.5 h-3.5") => {
              if (!isOwn) return null;

              if (msg.delivery_status === 'failed' || msg.isFailed) {
                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setFailedActionMessage(msg);
                    }}
                    className="inline-flex items-center gap-0.5 text-red-500 hover:text-red-400 active:scale-90 transition-transform p-0.5 rounded cursor-pointer pointer-events-auto"
                    title="Not sent. Tap to retry or delete"
                  >
                    <AlertCircle className={`${iconClass} text-white fill-red-600 shrink-0 inline-block`} />
                  </button>
                );
              }

              // 1. Clock (🕒): ONLY for temporary unconfirmed client IDs or actively uploading media
              if (isPendingClock) {
                return <Clock className={`${iconClass} text-white/50 shrink-0 inline-block animate-pulse`} title="Sending..." />;
              }

              // 2. Double Blue Tick (✓✓): Recipient has opened/viewed the message
              if (isRead) {
                return <CheckCheck className={`${iconClass} text-[#53bdeb] shrink-0 inline-block`} title="Read" />;
              }

              // 3. Double Grey Tick (✓✓): Delivered to recipient device socket / online / group
              if (isDelivered) {
                return <CheckCheck className={`${iconClass} text-white/70 shrink-0 inline-block`} title="Delivered" />;
              }

              // 4. Single Grey Tick (✓): Saved in Supabase database, recipient offline
              return <Check className={`${iconClass} text-white/70 shrink-0 inline-block`} title="Sent" />;
            };
            const isImage = msg.message_type === "image" || (msg.message_type !== "video" && msg.message_type !== "audio" && msg.message_type !== "file" && msg.message_type !== "call_log" && typeof msg.message === 'string' && /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(msg.message));
            const isVideo = msg.message_type === "video" || (msg.message_type !== "image" && msg.message_type !== "audio" && msg.message_type !== "file" && msg.message_type !== "call_log" && typeof msg.message === 'string' && /\.(mp4|mov|avi|mkv|webm)($|\?|::)/i.test(msg.message));
            const isAudio = msg.message_type === "audio" || (msg.message_type !== "image" && msg.message_type !== "video" && msg.message_type !== "file" && msg.message_type !== "call_log" && typeof msg.message === 'string' && /\.(mp3|wav|ogg|m4a|aac)($|\?|::)/i.test(msg.message));
            const isFile = msg.message_type === "file" || msg.message_type === "document";
            const isPoll = msg.message_type === "poll";
            const isCallLog = msg.message_type === "call_log";
            const rawMsgStr = typeof msg.message === 'string' ? msg.message : '';
            const isReelShare = rawMsgStr.includes('/media?postId=') || rawMsgStr.includes('/MediaFeed?postId=');
            let reelPostId = null;
            let reelCaption = rawMsgStr;
            if (isReelShare) {
              const match = rawMsgStr.match(/postId=([^&\s]+)/);
              if (match) {
                reelPostId = match[1];
                reelCaption = rawMsgStr.replace(/https?:\/\/[^\s]+/, '').trim();
                if (!reelCaption || reelCaption === "Sent a reel" || reelCaption.toLowerCase() === "check out this reel!" || reelCaption.toLowerCase().includes("check out this reel")) reelCaption = "";
              }
            }
            const parts = typeof msg.message === 'string' ? msg.message.split('::') : [];
            const fileUrl = parts[0] || msg.message;
            const fileName = parts[1] || 'Attachment';
            const isDeleted = Boolean(
              msg.is_deleted ||
              (typeof msg.message === 'string' && (
                msg.message.startsWith('🚫') ||
                msg.message.toLowerCase().includes('this message was deleted') ||
                msg.message.toLowerCase().includes('you deleted this message') ||
                msg.message.toLowerCase().includes('removed by admin')
              ))
            );
            const isAnnouncement = msg.is_announcement;
            const isMsgSenderGroupAdmin = Boolean(
              realtimeGroup && (
                realtimeGroup.admin_id === msg.user_id ||
                (Array.isArray(realtimeGroup.admins) && realtimeGroup.admins.includes(msg.user_id))
              )
            );
            const isAdmin = msg.sender_email === 'shopecdiv@gmail.com' || msg.sender_role === 'admin' || isMsgSenderGroupAdmin;
            const totalReactions = Object.values(msg.reactions || {}).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);

            // WhatsApp signature corner radius based on sender and group position
            const getBubbleCornerClass = (isOwnMsg, isFirst, isLast) => {
              if (isOwnMsg) {
                if (isFirst && isLast) return 'rounded-2xl rounded-tr-sm rounded-br-sm';
                if (isFirst) return 'rounded-2xl rounded-tr-sm rounded-br-md';
                if (isLast) return 'rounded-2xl rounded-tr-md rounded-br-sm';
                return 'rounded-l-2xl rounded-r-md';
              } else {
                if (isFirst && isLast) return 'rounded-2xl rounded-tl-sm rounded-bl-sm';
                if (isFirst) return 'rounded-2xl rounded-tl-sm rounded-bl-md';
                if (isLast) return 'rounded-2xl rounded-tl-md rounded-bl-sm';
                return 'rounded-r-2xl rounded-l-md';
              }
            };
            const bubbleCorners = getBubbleCornerClass(isOwn, isFirstInGroup, isLastInGroup);

            return (
              <React.Fragment key={msg.client_id || msg.id}>
                {unreadDividerId === msg.id && (
                  <div id="unread-divider" data-unread-divider="true" className="flex items-center justify-center my-3 select-none animate-in fade-in duration-200">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#182229]/95 border border-orange-500/30 shadow-md">
                      <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse" />
                      <span className="text-orange-400 font-bold text-[11px] tracking-wider uppercase">
                        {unreadCount > 1 ? `${unreadCount} Unread Messages` : '1 Unread Message'}
                      </span>
                    </div>
                  </div>
                )}
                <div
                  id={`msg-${msg.id}`}
                  data-client-id={msg.client_id || msg.id}
                  className={`flex ${isOwn ? 'justify-end' : 'justify-start'} group ${isLastMessageInList ? 'mb-0' : (totalReactions > 0 ? 'mb-4' : (isLastInGroup ? 'mb-2' : 'mb-[2px]'))} relative overflow-visible w-full px-0 py-[1px] rounded-lg transition-colors duration-150 select-none cursor-pointer`}
                  style={{ touchAction: 'pan-y' }}
                  onTouchStart={(e) => handleTouchStart(e, msg)}
                  onTouchMove={(e) => handleTouchMove(e, msg.id)}
                  onTouchEnd={() => handleTouchEnd(msg)}
                  onContextMenu={(e) => {
                    if (msg.is_deleted) return;
                    e.preventDefault();
                    e.stopPropagation();
                    lastActionTime.current = Date.now();
                    selectMessage(msg.id);
                  }}
                >
                  {selectedMessageIds.includes(msg.id) && (
                    <div className="absolute inset-y-0 -left-[100vw] -right-[100vw] bg-[#F35F03]/25 z-20 pointer-events-none transition-colors" />
                  )}
                {swipedMessageId === msg.id && swipeOffset > 10 && (
                  <div
                    className="absolute left-1 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gradient-to-br from-[#f97316] to-[#ea580c] text-black shadow-md flex items-center justify-center transition-all duration-150"
                    style={{ 
                      opacity: Math.min(swipeOffset / 35, 1),
                      transform: `translateY(-50%) scale(${Math.min(0.65 + (swipeOffset / 35) * 0.35, 1)})`
                    }}
                  >
                    <Reply className="w-3.5 h-3.5 stroke-[2.5]" />
                  </div>
                )}

                <div
                  className={`flex gap-2 max-w-[85%] sm:max-w-[75%] min-w-0 ${isOwn ? 'flex-row-reverse' : 'flex-row'} items-start`}
                  style={{
                    transform: swipedMessageId === msg.id ? `translateX(${swipeOffset}px)` : 'none',
                    transition: swipedMessageId === msg.id ? 'none' : 'transform 0.15s ease'
                  }}
                >
                  {/* Avatar (only in multi-user group chats when no 1-on-1 recipient) */}
                  {!isOwn && !recipient && roomType !== "direct" && (
                    <div className="w-7 h-7 flex-shrink-0 mt-0.5">
                      {isFirstInGroup && (
                        <button onClick={() => handleOpenProfile(msg.user_id)}>
                          <Avatar className="w-7 h-7 ring-1 ring-white/10 hover:ring-orange-400/50">
                            <AvatarImage src={(typeof displayAvatarUrl === 'string' && displayAvatarUrl.trim().length > 0 && (displayAvatarUrl.startsWith('http') || displayAvatarUrl.startsWith('data:') || displayAvatarUrl.startsWith('/'))) ? displayAvatarUrl.trim() : undefined} />
                            <AvatarFallback className="bg-gradient-to-br from-purple-600 to-cyan-600 text-white text-[10px] font-bold">
                              {displayIgn?.[0]?.toUpperCase() || 'U'}
                            </AvatarFallback>
                          </Avatar>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col min-w-0 max-w-full relative">
                    {/* Floating Quick Reaction Bar (only when exactly 1 message is selected) */}
                    {selectedMessageIds.length === 1 && selectedMessageIds[0] === msg.id && (
                      <div 
                        className={`absolute z-30 -top-12 ${isOwn ? 'right-0' : 'left-0'} flex items-center animate-in zoom-in-75 fade-in duration-200 ease-out select-none`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {showAllEmojis ? (
                          <div className="bg-[#181a22] border border-white/10 rounded-2xl p-3 shadow-2xl w-[280px] max-h-[220px] overflow-y-auto chat-custom-scroll mb-2">
                            <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-2">
                              <span className="text-xs font-semibold text-gray-300">Choose reaction</span>
                              <button 
                                type="button" 
                                onClick={(e) => { e.stopPropagation(); setShowAllEmojis(false); }}
                                className="p-1 text-gray-400 hover:text-white rounded-full hover:bg-white/10 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-6 gap-2">
                              {EMOJIS.map((emoji, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSelectCustomEmoji(msg, emoji);
                                  }}
                                  className="text-2xl hover:scale-130 transition-transform active:scale-90 flex items-center justify-center p-1 rounded-lg hover:bg-white/10 cursor-pointer"
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="bg-[#1e222d]/95 backdrop-blur-md border border-white/15 rounded-full px-2.5 py-1.5 flex items-center gap-1.5 shadow-2xl shadow-black/80 ring-1 ring-white/5 animate-in zoom-in-75 duration-150">
                            {quickReactions.slice(0, 5).map(r => (
                              <button
                                key={r.key}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addReaction(msg, r.key);
                                  setSelectedMessageIds([]);
                                }}
                                className={`text-2xl hover:scale-135 transition-transform duration-150 active:scale-90 outline-none cursor-pointer p-1 rounded-full ${msg.reactions?.[r.key]?.includes(user?.id) ? 'bg-[#F35F03]/25 ring-1 ring-[#F35F03]/50 scale-105' : 'hover:bg-white/10'}`}
                              >
                                {r.emoji}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setShowAllEmojis(true);
                              }}
                              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 hover:scale-110 active:scale-95 flex items-center justify-center text-gray-300 hover:text-white transition-all ml-0.5 cursor-pointer"
                              title="More emojis"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    <div
                      className={`relative min-w-0 max-w-full cursor-pointer transition-all duration-150 active:scale-[0.98] ${
                        isAnnouncement
                          ? 'bg-gradient-to-r from-amber-600/90 to-orange-600/90 border border-amber-400/40 text-white shadow-lg shadow-orange-950/30 rounded-2xl'
                          : isDeleted
                            ? 'bg-white/[0.04] border border-white/5 text-zinc-400 italic rounded-2xl'
                            : isCallLog
                              ? `bg-[#181a24] border border-white/10 hover:border-white/20 text-white shadow-md shadow-black/50 ${bubbleCorners} w-[190px] sm:w-[200px]`
                              : isReelShare
                                ? `bg-[#15161e] border-0 shadow-xl shadow-black/60 ${bubbleCorners}`
                                : (isImage || isVideo)
                                  ? (isOwn 
                                      ? `bg-[#181a22] border border-orange-500/30 text-white shadow-md shadow-black/50 ${bubbleCorners} min-w-[72px]`
                                      : `bg-[#181920] border border-white/[0.08] text-gray-100 shadow-sm shadow-black/50 ${bubbleCorners}`)
                                  : isOwn
                                      ? `bg-[#F35F03] text-white shadow-md shadow-orange-950/20 ${bubbleCorners}`
                                      : `bg-[#181920] text-gray-100 border border-white/[0.07] shadow-sm shadow-black/50 ${bubbleCorners}`
                      } ${isCallLog ? 'p-1' : isReelShare ? 'p-1' : (isImage || isVideo) && !isDeleted ? 'p-[3px]' : isAudio ? 'p-1.5' : 'px-3.5 py-2 min-w-[72px]'}`}
                      onContextMenu={(e) => {
                        if (isDeleted) return;
                        e.preventDefault();
                        e.stopPropagation();
                        lastActionTime.current = Date.now();
                        selectMessage(msg.id);
                      }}
                      onClick={(e) => {
                        if (longPressFired.current || (Date.now() - lastActionTime.current < 600)) {
                          longPressFired.current = false;
                          e.preventDefault();
                          e.stopPropagation();
                          return;
                        }
                        if (msg.delivery_status === 'failed' || msg.isFailed) {
                          e.preventDefault();
                          e.stopPropagation();
                          setFailedActionMessage(msg);
                          return;
                        }
                        if (isSelectionMode) {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleSelectMessage(msg.id);
                        }
                      }}
                    >
                      {isAnnouncement && (
                        <div className="flex items-center gap-1 mb-1.5">
                          <Megaphone className="w-3 h-3 text-amber-200" />
                          <span className="text-[9px] text-amber-200 font-black tracking-widest uppercase">Announcement</span>
                        </div>
                      )}

                      {isFirstInGroup && !isOwn && !recipient && roomType !== "direct" && (
                        <button
                          onClick={() => handleOpenProfile(msg.user_id)}
                          className={`flex items-center gap-1.5 mb-1 ${isImage || isVideo ? 'px-1.5 pt-1' : ''}`}
                        >
                          <span className={`font-semibold text-xs ${isAdmin ? 'text-blue-400 hover:text-blue-300' : 'text-orange-400 hover:text-orange-300'}`}>
                            {displayIgn}
                          </span>
                          {isAdmin && <BadgeCheck className="w-3.5 h-3.5 text-orange-500" />}
                        </button>
                      )}

                      {msg.reply_to_text && !isDeleted && (
                        <div
                          className={`rounded-lg mb-1.5 cursor-pointer flex items-stretch overflow-hidden transition-all hover:opacity-90 active:scale-[0.99] ${
                            isOwn 
                              ? 'bg-black/20 text-white' 
                              : 'bg-white/[0.06] text-gray-200'
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const el = document.getElementById(`msg-${msg.reply_to_id}`);
                            if (el) {
                              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              el.classList.add('whatsapp-dim-light');
                              setTimeout(() => el.classList.remove('whatsapp-dim-light'), 1300);
                            } else {
                              const targetIndex = filteredMessages.findIndex(m => m.id === msg.reply_to_id);
                              if (targetIndex !== -1) {
                                const neededCount = filteredMessages.length - targetIndex + 10;
                                setVisibleCount(Math.max(visibleCount, neededCount));
                                setTimeout(() => {
                                  const targetEl = document.getElementById(`msg-${msg.reply_to_id}`);
                                  if (targetEl) {
                                    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    targetEl.classList.add('whatsapp-dim-light');
                                    setTimeout(() => targetEl.classList.remove('whatsapp-dim-light'), 1300);
                                  }
                                }, 150);
                              }
                            }
                          }}
                        >
                          <div className={`w-1 shrink-0 ${isOwn ? 'bg-amber-300' : 'bg-orange-500'}`} />
                          <div className="flex-1 min-w-0 px-2.5 py-1.5">
                            <p className={`text-[11px] font-bold truncate leading-tight ${isOwn ? 'text-amber-200' : 'text-orange-400'}`}>
                              {msg.reply_to_user || 'User'}
                            </p>
                            <p className="text-[11.5px] text-white/80 truncate mt-0.5 leading-snug">
                              {(msg.reply_to_type === 'image' || (msg.reply_to_text?.startsWith('http') && msg.reply_to_text?.includes('res.cloudinary'))) 
                                ? '📸 Photo' 
                                : (msg.reply_to_text?.includes('/media?postId=') || msg.reply_to_text?.includes('/MediaFeed?postId='))
                                  ? '▶ Shared Reel' 
                                  : msg.reply_to_text}
                            </p>
                          </div>
                          {(msg.reply_to_type === 'image' || (msg.reply_to_text?.startsWith('http') && msg.reply_to_text?.includes('res.cloudinary'))) && (
                            <img src={msg.reply_to_text?.split('::')[0]} alt="Reply" className="w-9 h-9 object-cover rounded shrink-0 m-1 border border-white/10" />
                          )}
                        </div>
                      )}

                      {isDeleted ? (
                        <div className="flex items-center gap-2 py-0.5 px-1 select-none">
                          <Ban className="w-3.5 h-3.5 text-zinc-400/80 shrink-0" />
                          <span className="text-[13px] italic text-zinc-400/90 leading-tight">
                            {isOwn ? 'You deleted this message' : (msg.deleted_by === 'admin' ? 'Removed by admin' : 'This message was deleted')}
                          </span>
                          <span className="text-[10px] text-zinc-500 ml-auto pl-2 shrink-0 self-end">
                            {formatTimeIST(msg.created_at || msg.created_date)}
                          </span>
                        </div>
                      ) : isImage ? (
                        <ChatImageMessage
                          fileUrl={fileUrl}
                          msg={msg}
                          isOwn={isOwn}
                          isDelivered={isDelivered}
                          handleOpenMedia={handleOpenMedia}
                          formatTimeIST={formatTimeIST}
                          userInteractedRef={userInteractedRef}
                          targetScrollUnreadRef={targetScrollUnreadRef}
                          performScrollToUnread={performScrollToUnread}
                          performScrollToBottom={performScrollToBottom}
                          renderTicks={renderTicks}
                        />
                      ) : isVideo ? (
                        <ChatVideoMessage
                          fileUrl={fileUrl}
                          msg={msg}
                          isOwn={isOwn}
                          isDelivered={isDelivered}
                          handleOpenMedia={handleOpenMedia}
                          formatTimeIST={formatTimeIST}
                          renderTicks={renderTicks}
                        />
                      ) : isAudio ? (
                        <CustomAudioPlayer 
                          src={fileUrl} 
                          isOwn={isOwn} 
                          avatarUrl={displayAvatarUrl}
                          isUploading={msg.isUploading}
                          msg={msg}
                          onCancel={() => msg.abortController?.abort()}
                        />
                      ) : isFile ? (
                        <div 
                          onClick={(e) => {
                            if (msg.isUploading) return;
                            e.stopPropagation();
                            openDocument(fileUrl);
                          }}
                          className={`relative flex items-center gap-2 p-3 bg-gray-800 rounded-xl hover:bg-gray-700 transition-colors ${msg.isUploading ? 'cursor-default opacity-70' : 'cursor-pointer'}`}
                        >
                          <FileText className="w-5 h-5 text-cyan-400" />
                          <span className="text-sm font-medium text-white truncate max-w-[150px]">{fileName}</span>
                          <div className="flex flex-col ml-2 items-center">
                            {msg.isUploading && (
                               <div className="relative w-6 h-6 flex items-center justify-center">
                                  <svg className="absolute inset-0 w-6 h-6 transform -rotate-90">
                                      <circle cx="12" cy="12" r="10" stroke="white" strokeWidth="2" fill="none" className="opacity-20" />
                                      <circle cx="12" cy="12" r="10" stroke="#06b6d4" strokeWidth="2" fill="none" 
                                              strokeDasharray="62.8" 
                                              strokeDashoffset={62.8 - ((msg.progress || 0) / 100) * 62.8} 
                                              className="transition-all duration-300" />
                                  </svg>
                                  <button 
                                      onClick={(e) => {
                                          e.stopPropagation();
                                          msg.abortController?.abort();
                                      }} 
                                      className="absolute w-full h-full flex items-center justify-center"
                                  >
                                      <X className="w-3 h-3 text-white hover:text-red-400 transition-colors" />
                                  </button>
                               </div>
                            )}
                            {msg.isUploading && (
                               <span className="text-[8px] font-bold text-cyan-400 mt-1 block">
                                  {msg.loaded ? (msg.loaded / (1024 * 1024)).toFixed(1) : "0.0"}M
                               </span>
                            )}
                          </div>
                        </div>
                      ) : isPoll && msg.poll_data ? (
                        <div className="w-[240px] sm:w-[280px]">
                          <div className="flex items-center gap-2 mb-3">
                            <BarChart2 className="w-4 h-4 text-cyan-400" />
                            <p className="text-sm font-bold text-white break-words">{msg.poll_data.question}</p>
                          </div>
                          <div className="space-y-2">
                            {msg.poll_data.options.map((opt) => {
                              const totalVotes = msg.poll_data.options.reduce((sum, o) => sum + (o.votes?.length || 0), 0);
                              const voteCount = opt.votes?.length || 0;
                              const percentage = totalVotes === 0 ? 0 : Math.round((voteCount / totalVotes) * 100);
                              const hasVoted = opt.votes?.includes(user?.id);
                              
                              return (
                                <div 
                                  key={opt.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleVotePoll(msg, opt.id);
                                  }}
                                  className={`relative overflow-hidden rounded-xl p-2.5 cursor-pointer border transition-colors ${hasVoted ? 'border-cyan-500 bg-cyan-500/20' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
                                >
                                  <div className="absolute inset-y-0 left-0 bg-cyan-500/20 transition-all duration-500" style={{ width: `${percentage}%` }} />
                                  <div className="relative z-10 flex justify-between items-center gap-3">
                                    <span className="text-xs font-semibold text-white truncate">{opt.text}</span>
                                    <span className="text-[10px] text-gray-400 font-bold">{voteCount} ({percentage}%)</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          <p className="text-[9px] text-gray-500 mt-3 text-right uppercase tracking-wider font-bold">
                            Total Votes: {msg.poll_data.options.reduce((sum, o) => sum + (o.votes?.length || 0), 0)}
                          </p>
                        </div>
                      ) : isCallLog ? (
                        (() => {
                          const callText = msg.message || "Call";
                          const isVideoCall = callText.toLowerCase().includes("video");
                          const isMissedRaw = callText.toLowerCase().includes("missed");
                          const durationMatch = callText.match(/-\s*([0-9:]+\s*(?:mins|min|sec|secs)?)/i);
                          const durationStr = durationMatch ? durationMatch[1] : null;

                          let callTitle = isVideoCall ? "Video Call" : "Audio Call";
                          let statusText = "Outgoing";
                          let isCallMissedByMe = false;

                          if (isOwn) {
                            if (durationStr) {
                              callTitle = `${isVideoCall ? "Video Call" : "Audio Call"} (${durationStr.trim()})`;
                              statusText = "Outgoing";
                            } else {
                              callTitle = isVideoCall ? "Outgoing Video Call" : "Outgoing Audio Call";
                              statusText = isMissedRaw ? "Unanswered" : "Outgoing";
                            }
                          } else {
                            if (isMissedRaw || !durationStr) {
                              isCallMissedByMe = true;
                              callTitle = isVideoCall ? "Missed Video Call" : "Missed Audio Call";
                              statusText = "Missed";
                            } else {
                              callTitle = `${isVideoCall ? "Video Call" : "Audio Call"} (${durationStr.trim()})`;
                              statusText = "Incoming";
                            }
                          }

                          return (
                            <div 
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (recipient) {
                                  let chatContext = null;
                                  try { chatContext = await logCall(isVideoCall); } catch (_) {}
                                  initiateCall({ ...recipient, isGroup: false }, 'webrtc', isVideoCall, chatContext);
                                }
                              }}
                              className="w-full rounded-xl py-1.5 px-2 flex items-center gap-2 group/call cursor-pointer select-none transition-all duration-150 bg-black/20 hover:bg-black/30 active:bg-black/40"
                            >
                              {/* Left: Call Icon Badge */}
                              <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-transform group-hover/call:scale-105 ${
                                isCallMissedByMe 
                                  ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' 
                                  : (isOwn 
                                      ? 'bg-orange-500/20 text-orange-400 border border-orange-500/30' 
                                      : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30')
                              }`}>
                                {isVideoCall ? (
                                  isCallMissedByMe ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />
                                ) : (
                                  isCallMissedByMe ? <PhoneMissed className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />
                                )}
                              </div>

                              {/* Right: Full Call Title on top, status and time on bottom */}
                              <div className="min-w-0 flex-1 flex flex-col justify-center">
                                <h4 className={`text-[11.5px] font-bold leading-tight tracking-tight truncate ${isCallMissedByMe ? 'text-rose-400' : 'text-white'}`}>
                                  {callTitle}
                                </h4>
                                <div className="flex items-center justify-between gap-1 mt-1">
                                  <div className="flex items-center gap-1 shrink-0">
                                    {isOwn ? (
                                      <ArrowUpRight className="w-3 h-3 text-orange-400 shrink-0" />
                                    ) : (
                                      <ArrowDownLeft className={`w-3 h-3 shrink-0 ${isCallMissedByMe ? 'text-rose-400' : 'text-emerald-400'}`} />
                                    )}
                                    <span className={`text-[10px] font-medium whitespace-nowrap leading-none ${isOwn ? 'text-zinc-300' : (isCallMissedByMe ? 'text-rose-400 font-semibold' : 'text-zinc-400')}`}>
                                      {statusText}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <span className="text-[9.5px] font-medium whitespace-nowrap leading-none text-zinc-400">
                                      {formatTimeIST(msg.created_at || msg.created_date)}
                                    </span>
                                    {renderTicks("w-3 h-3")}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })()
                      ) : editingMessageId === msg.id ? (
                        <div className="space-y-2 min-w-[180px]">
                          <Input
                            value={editText}
                            onChange={e => setEditText(e.target.value)}
                            className="bg-black/30 border-white/20 text-white text-sm h-8"
                            autoFocus
                            onKeyDown={e => {
                              if (e.key === 'Enter') saveEditMessage(msg.id);
                              if (e.key === 'Escape') { setEditingMessageId(null); setEditText(""); }
                            }}
                          />
                          <div className="flex gap-1.5">
                            <Button size="sm" onClick={() => saveEditMessage(msg.id)} className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 px-3">Save</Button>
                            <Button size="sm" variant="ghost" onClick={() => { setEditingMessageId(null); setEditText(""); }} className="h-7 text-xs text-gray-400 px-2">✕</Button>
                          </div>
                        </div>
                      ) : isReelShare ? (
                        <div className="space-y-1">
                          {reelCaption ? (
                            <p className="text-[13px] text-white font-medium px-1.5 pt-0.5 leading-snug">
                              {reelCaption}
                            </p>
                          ) : null}
                          <SharedReelCard postId={reelPostId} />
                          <div className="flex items-center justify-end gap-1 text-[10px] font-medium text-zinc-400 px-1 pt-0.5 select-none">
                            <span>{formatTimeIST(msg.created_at || msg.created_date)}</span>
                            {renderTicks("w-3.5 h-3.5")}
                          </div>
                        </div>
                      ) : (
                        <div className="min-w-0 max-w-full">
                          {(() => {
                            const rawMessage = msg.message || "";
                            let textContent = rawMessage;
                            
                            return (
                              <p className={`text-[13.5px] leading-[1.4] text-left break-words [overflow-wrap:anywhere] [word-break:break-word] whitespace-pre-wrap select-none after:content-[''] after:table after:clear-both ${isOwn ? 'text-white' : 'text-gray-100'}`}>
                                {textContent.split(/((?:https?:\/\/|battlehub:\/\/|www\.)?[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/[^\s]*)?|battlehub:\/\/[^\s]+)/g).map((part, i) => {
                                  if (part.match(/^(?:https?:\/\/|battlehub:\/\/|www\.)?[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/[^\s]*)?$|^battlehub:\/\/[^\s]+$/)) {
                                    let href = part;
                                    if (!href.startsWith('http://') && !href.startsWith('https://') && !href.startsWith('battlehub://')) {
                                      href = 'https://' + href;
                                    }
                                    const isInternal = href.startsWith('battlehub://app');
                                    return (
                                      <a 
                                        key={i} 
                                        href={href} 
                                        target={isInternal ? "_self" : "_blank"} 
                                        rel="noopener noreferrer" 
                                        className={`underline break-all text-xs font-medium ${isOwn ? 'text-white hover:text-white/80' : 'text-orange-400 hover:text-orange-300'}`}
                                        onClick={(e) => {
                                          if (isInternal) {
                                            e.preventDefault();
                                            try {
                                              const url = new URL(href);
                                              navigate(url.pathname + url.search);
                                            } catch (err) {}
                                          }
                                        }}
                                      >
                                        {part}
                                      </a>
                                    );
                                  }
                                  return highlightText(part, searchQuery);
                                })}

                                <span className="inline-flex items-center gap-1 float-right mt-1.5 ml-2.5 select-none leading-none align-baseline">
                                  {msg.edited && <span className="text-[8.5px] opacity-75 italic mr-0.5">edited</span>}
                                  <span className={`text-[10px] font-medium whitespace-nowrap ${isOwn ? 'text-white/80' : 'text-zinc-400'}`}>
                                    {formatTimeIST(msg.created_at || msg.created_date)}
                                  </span>
                                  {renderTicks("w-3.5 h-3.5")}
                                </span>
                              </p>
                            );
                          })()}
                          
                          {(msg.message || "").split(/\s+/).map((word, wi) => {
                            const ytId = getYouTubeId(word);
                            if (!ytId) return null;
                            return (
                              <div key={wi} className="mt-2 rounded-xl overflow-hidden" style={{ width: '100%', maxWidth: 280, aspectRatio: '16/9' }}>
                                <iframe
                                  width="100%"
                                  height="100%"
                                  src={`https://www.youtube.com/embed/${ytId}`}
                                  title="YouTube video player"
                                  frameBorder="0"
                                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                  allowFullScreen
                                ></iframe>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Footer for non-text messages (audio, document, poll, edit) */}
                      {!isDeleted && !isCallLog && !isReelShare && !isImage && !isVideo && (isAudio || isFile || isPoll || editingMessageId === msg.id) && (
                        <div className="flex items-end justify-end gap-3 mt-1.5 min-h-[16px]">
                          <div className={`text-[10.5px] flex items-center gap-1 shrink-0 ml-auto select-none pb-0.5 ${isOwn ? 'text-white/80' : 'text-zinc-400'}`}>
                            {msg.edited && <span className="text-[8.5px] opacity-75 italic mr-0.5">edited</span>}
                            <span>{formatTimeIST(msg.created_at || msg.created_date)}</span>
                            {renderTicks("w-3.5 h-3.5")}
                          </div>
                        </div>
                      )}

                      {/* WhatsApp Floating Reactions: Clean pill badge with subtle border */}
                      {totalReactions > 0 && !isDeleted && (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedReactionMsg(msg);
                          }}
                          className={`absolute -bottom-3 ${isOwn ? 'right-2' : 'left-2'} z-20 flex items-center gap-1 bg-[#1e222d] border border-white/15 px-1.5 py-0.5 rounded-full shadow-lg cursor-pointer hover:scale-110 transition-transform active:scale-95 select-none`}
                        >
                          <div className="flex items-center -space-x-1">
                            {getActiveReactionsForMsg(msg).slice(0, 3).map(r => (
                              <span key={r.key} className="text-[14px] leading-none select-none">
                                {r.emoji}
                              </span>
                            ))}
                          </div>
                          {totalReactions > 1 && (
                            <span className="text-[10px] font-bold text-white/95 ml-0.5 leading-none select-none">
                              {totalReactions}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
                  </React.Fragment>
                );
              })}
                </div>
              ))}
            </>
          )}
          <div ref={messagesEndRef} className="h-0.5 shrink-0" />
          {/* Buffer space at bottom of messages so last message never cuts off */}
          <div className="h-4 sm:h-6 shrink-0 pointer-events-none" />
        </div>
      </div>

      {showScrollBtn && (
        <div className="absolute z-40 transition-all duration-200" style={{ bottom: replyTo ? '145px' : '78px', right: '12px' }}>
          <div className="relative">
            {unreadCount > 0 && (
              <div className="absolute -top-2.5 -right-1 bg-gradient-to-r from-orange-500 to-amber-500 text-white text-[11px] font-black rounded-full min-w-[20px] h-[20px] flex items-center justify-center px-1 shadow-lg z-10 border-2 border-[#111b21] animate-in zoom-in-50 duration-150">
                {unreadCount > 99 ? '99+' : unreadCount}
              </div>
            )}
            <button
              type="button"
              onClick={scrollToBottom}
              className="w-10 h-10 flex items-center justify-center bg-[#202c33]/95 hover:bg-[#2a3942] text-[#aebac1] hover:text-white rounded-full border border-white/10 shadow-2xl active:scale-95 cursor-pointer transition-colors"
              style={{ boxShadow: '0 4px 20px rgba(0,0,0,0.6)' }}
              title="Scroll to latest messages"
            >
              <ArrowDown className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {replyTo && (
        <div className="relative z-10 flex-shrink-0 px-3 pb-1">
          <div className="max-w-3xl mx-auto bg-[#181a24]  border border-white/10 rounded-2xl px-3 py-2 flex items-center gap-2.5 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="w-1 h-9 rounded-full bg-[#F35F03] shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-orange-400 font-bold flex items-center gap-1">
                <Reply className="w-3 h-3 text-orange-400" /> Replying to {replyTo.username || replyTo.user_ign || 'User'}
              </p>
              <p className="text-[12px] text-zinc-300 truncate mt-0.5 font-normal leading-snug">
                {replyTo.message_type === 'image' ? '📸 Photo' : 
                 replyTo.message_type === 'video' ? '🎥 Video' : 
                 replyTo.message_type === 'audio' ? '🎤 Voice Message' :
                 (replyTo.message?.includes('/media?postId=') || replyTo.message?.includes('/MediaFeed?postId=')) ? '▶ Shared Reel' :
                 replyTo.message}
              </p>
            </div>
            {(replyTo.message_type === 'image' || (replyTo.message?.startsWith('http') && replyTo.message?.includes('res.cloudinary'))) && (
              <img src={replyTo.message?.split('::')[0]} alt="Preview" className="w-9 h-9 object-cover rounded-lg shadow-sm shrink-0 border border-white/10" />
            )}
            <button 
              type="button" 
              onClick={(e) => {
                e.stopPropagation();
                setReplyTo(null);
              }} 
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 text-zinc-300 hover:text-white flex items-center justify-center transition-all shrink-0 cursor-pointer shadow-md ml-1"
              title="Cancel reply"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>
      )}

      {/* ── Pending Attachment Preview Bar (WhatsApp Style) ── */}
      {pendingImageAttachment && (
        <div className="relative z-10 flex-shrink-0 px-3 pb-1.5">
          <div className="max-w-3xl mx-auto bg-[#181a24] border border-orange-500/40 rounded-2xl p-2.5 flex items-center gap-3 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-white/15 bg-black flex items-center justify-center">
              {pendingImageAttachment.type === 'video' ? (
                <video
                  src={pendingImageAttachment.previewUrl}
                  className="w-full h-full object-cover pointer-events-none"
                  muted
                />
              ) : (
                <img
                  src={pendingImageAttachment.previewUrl}
                  alt="Attachment preview"
                  className="w-full h-full object-cover"
                />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs text-orange-400 font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                {pendingImageAttachment.type === 'video' ? 'Video Attached' : 'Photo Attached'}
              </p>
              <p className="text-[11.5px] text-zinc-300 truncate mt-0.5">
                Type your message below or tap send
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (pendingImageAttachment.previewUrl) {
                  try { URL.revokeObjectURL(pendingImageAttachment.previewUrl); } catch (e) {}
                }
                setPendingImageAttachment(null);
              }}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 text-zinc-300 hover:text-white flex items-center justify-center transition-all shrink-0 cursor-pointer shadow-md ml-1"
              title="Remove attachment"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>
      )}

      {/* ── Floating Modern Chat Input Bar (Transparent Dock with Elevated Controls) ── */}
      <div className="relative z-30 flex-shrink-0 bg-transparent px-2.5 sm:px-4 pt-1 pb-3.5 sm:pb-5 pb-safe w-full overflow-visible box-border pointer-events-auto">
        {/* Floating typing pill: ONLY in group / tournament chat, NEVER in direct 1-on-1 chat (WhatsApp standard) */}
        {!isDirectChat && !recipient && !(groupId && String(groupId).startsWith("direct_")) && roomType !== "direct" && Array.isArray(typingUsers) && typingUsers.length > 0 && (
          <div className="absolute -top-10 left-4 z-20 bg-[#202c33]/95 rounded-full px-3.5 py-1.5 border border-white/10 shadow-lg flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
            <div className="flex gap-1 items-center">
              <span className="w-1.5 h-1.5 bg-[#25d366] rounded-full animate-bounce [animation-delay:-0.3s]" />
              <span className="w-1.5 h-1.5 bg-[#25d366] rounded-full animate-bounce [animation-delay:-0.15s]" />
              <span className="w-1.5 h-1.5 bg-[#25d366] rounded-full animate-bounce" />
            </div>
            <span className="text-xs text-[#25d366] font-medium truncate max-w-[200px]">
              {(() => {
                const seen = new Set();
                const names = [];
                typingUsers.forEach(u => {
                  const id = typeof u === 'object' ? (u.id || u.name) : u;
                  const name = typeof u === 'object' ? u.name : u;
                  if (id && !seen.has(id) && name) {
                    seen.add(id);
                    names.push(name);
                  }
                });
                if (names.length === 1) return `${names[0]} is typing...`;
                if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
                return `${names.length} people typing...`;
              })()}
            </span>
          </div>
        )}
        {!user ? (
          <div className="w-full text-center py-2">
            <p className="text-gray-400 text-sm font-medium">Please wait... loading user data.</p>
          </div>
        ) : !canChat ? (
          <div className="w-full text-center py-2">
            <p className="text-gray-400 text-sm font-medium">Only registered participants can chat.</p>
          </div>
        ) : isChatBlocked ? (
          <div className="w-full text-center py-3 bg-red-500/10 rounded-xl border border-red-500/20">
            <p className="text-red-400 text-sm font-medium">
              {isBlocked ? "You have blocked this user." : "You are blocked by this user."}
            </p>
          </div>
        ) : !canSendGroupMessage ? (
          <div className="w-full text-center py-3 bg-slate-900/80 rounded-xl border border-slate-800">
            <p className="text-gray-400 text-sm font-medium">Only admins can send messages</p>
          </div>
        ) : realtimeGroup?.is_banned ? (
          <BanBanner group={realtimeGroup} user={user} />
        ) : (
          <div className="max-w-3xl mx-auto flex items-end gap-2 sm:gap-2.5 relative mb-1 sm:mb-2 w-full" onDragOver={(e) => e.preventDefault()} onDrop={handleDrop}>
            {isRecording ? (
              <div className="min-w-0 flex-1 bg-[#181a20]/95 backdrop-blur-md border border-orange-500/40 shadow-2xl rounded-full h-[46px] sm:h-[48px] px-3.5 sm:px-4 flex items-center justify-between animate-in slide-in-from-right-4 fade-in">
                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <div className="w-2 h-2 sm:w-2.5 sm:h-2.5 bg-red-500 rounded-full animate-pulse" />
                  <span className="text-red-400 font-mono text-xs sm:text-sm">
                    {Math.floor(recordingTime / 60)}:{(recordingTime % 60).toString().padStart(2, '0')}
                  </span>
                </div>
                <div className="flex-1 px-2 sm:px-4 flex items-center gap-1 overflow-hidden justify-end min-w-0">
                  {[...Array(12)].map((_, i) => (
                    <div key={i} className="w-0.5 sm:w-1 bg-[#F35F03] rounded-full animate-pulse opacity-50" style={{ height: `${Math.max(20, Math.random() * 100)}%`, animationDelay: `${i * 100}ms`, minHeight: '4px' }} />
                  ))}
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <button type="button" onClick={() => stopRecording(false)} className="w-8 h-8 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => stopRecording(true)} className="w-8 h-8 rounded-full bg-[#f97316] text-black flex items-center justify-center shrink-0 shadow-md">
                    <Send className="w-4 h-4 -ml-0.5 mt-0.5" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <input 
                  ref={fileInputRef} 
                  type="file" 
                  accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                  className="hidden" 
                  onChange={e => {
                    if (e.target.files && e.target.files[0]) {
                      const selected = e.target.files[0];
                      const isImg = selected.type?.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|heic|bmp)$/i.test(selected.name || '');
                      const isVid = selected.type?.startsWith('video/') || /\.(mp4|mov|avi|mkv|webm)$/i.test(selected.name || '');
                      if (isImg || isVid) {
                        const previewUrl = URL.createObjectURL(selected);
                        setPendingImageAttachment({
                          file: selected,
                          previewUrl,
                          type: isVid ? 'video' : 'image'
                        });
                        // [Attachment preview rendered without toast]
                      } else {
                        uploadAndSendFile(selected);
                      }
                      e.target.value = '';
                    }
                  }} 
                />

                {/* Dedicated Native / HTML5 Camera Capture Input */}
                <input 
                  ref={cameraInputRef} 
                  type="file" 
                  accept="image/*" 
                  capture="environment" 
                  className="hidden" 
                  onChange={e => {
                    if (e.target.files && e.target.files[0]) {
                      const selected = e.target.files[0];
                      const previewUrl = URL.createObjectURL(selected);
                      setPendingImageAttachment({
                        file: selected,
                        previewUrl,
                        type: 'image'
                      });
                      // [Attachment preview rendered without toast]
                      e.target.value = '';
                    }
                  }} 
                />

                {/* Left Side Attachment / Media Select Button (OUTSIDE) */}
                {roomType !== "tournament" && (
                  <div className="relative shrink-0 flex items-center mb-0.5" ref={attachmentMenuRef}>
                    <button 
                      type="button" 
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowAttachmentMenu(!showAttachmentMenu);
                      }}
                      className={`w-11 h-11 rounded-full bg-[#181a20]/95 backdrop-blur-md border border-white/10 hover:border-white/25 text-zinc-300 hover:text-white flex items-center justify-center transition-all active:scale-95 shadow-xl shadow-black/40 shrink-0 ${showAttachmentMenu ? 'border-orange-500/60 text-orange-400' : ''}`}
                      title="Attach Media"
                    >
                      <Paperclip className={`w-5 h-5 rotate-45 transition-transform duration-200 ${showAttachmentMenu ? 'text-orange-400 scale-110' : ''}`} />
                    </button>
                    
                    {showAttachmentMenu && (
                      <div className="absolute bottom-full left-0 mb-3 w-[230px] p-1.5 bg-[#181a24]/95 backdrop-blur-md border border-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.8)] rounded-2xl animate-in fade-in zoom-in-95 z-[999]">
                        <div className="flex flex-col gap-0.5">
                          <button 
                            type="button"
                            onClick={() => {
                              if(fileInputRef.current) {
                                fileInputRef.current.accept = ".pdf,.doc,.docx,.xls,.xlsx,.txt";
                                fileInputRef.current.value = '';
                                fileInputRef.current.click();
                              }
                              setShowAttachmentMenu(false);
                            }} 
                            className="flex items-center gap-3 w-full p-2.5 hover:bg-white/5 rounded-xl transition-colors text-left"
                          >
                            <div className="w-8 h-8 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center flex-shrink-0">
                              <FileText className="w-4 h-4 pointer-events-none" />
                            </div>
                            <span className="text-gray-200 font-medium text-xs pointer-events-none">Document</span>
                          </button>

                          <button 
                            type="button"
                            onClick={() => {
                              if(fileInputRef.current) {
                                fileInputRef.current.accept = "image/*,video/*";
                                fileInputRef.current.value = '';
                                fileInputRef.current.click();
                              }
                              setShowAttachmentMenu(false);
                            }} 
                            className="flex items-center gap-3 w-full p-2.5 hover:bg-white/5 rounded-xl transition-colors text-left"
                          >
                            <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center flex-shrink-0">
                              <ImageIcon className="w-4 h-4 pointer-events-none" />
                            </div>
                            <span className="text-gray-200 font-medium text-xs pointer-events-none">Photos & Videos</span>
                          </button>

                          {!recipient && (
                            <button 
                              type="button"
                              onClick={() => {
                                setShowPollModal(true);
                                setShowAttachmentMenu(false);
                              }} 
                              className="flex items-center gap-3 w-full p-2.5 hover:bg-white/5 rounded-xl transition-colors text-left"
                            >
                              <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center flex-shrink-0">
                                <BarChart2 className="w-4 h-4 pointer-events-none" />
                              </div>
                              <span className="text-gray-200 font-medium text-xs pointer-events-none">Poll</span>
                            </button>
                          )}
                          
                          <button 
                            type="button"
                            onClick={() => {
                              if(fileInputRef.current) {
                                fileInputRef.current.accept = "audio/*";
                                fileInputRef.current.value = '';
                                fileInputRef.current.click();
                              }
                              setShowAttachmentMenu(false);
                            }} 
                            className="flex items-center gap-3 w-full p-2.5 hover:bg-white/5 rounded-xl transition-colors text-left"
                          >
                            <div className="w-8 h-8 rounded-full bg-orange-500/20 text-orange-400 flex items-center justify-center flex-shrink-0">
                              <Headphones className="w-4 h-4 pointer-events-none" />
                            </div>
                            <span className="text-gray-200 font-medium text-xs pointer-events-none">Audio</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Floating Modern Pill Input */}
                <div className={`min-w-0 flex-1 flex items-end bg-[#181a20]/95 backdrop-blur-md border border-white/10 focus-within:border-orange-500/60 shadow-2xl shadow-black/50 ${newMessage.length > 30 || newMessage.includes('\n') ? 'rounded-2xl' : 'rounded-full'} px-2.5 sm:px-3 py-1.5 min-h-[46px] sm:min-h-[48px] relative transition-all duration-150`}>
                  
                  {/* Emoji Picker Button */}
                  {roomType !== "tournament" && (
                    <div className="relative flex-shrink-0 flex items-center justify-center mb-0.5" ref={emojiPickerRef}>
                      <button 
                        type="button" 
                        onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                        className="p-1.5 text-zinc-400 hover:text-white transition-colors rounded-full shrink-0"
                        title="Emoji"
                      >
                        <SmilePlus className="w-5 h-5" />
                      </button>

                      {showEmojiPicker && (
                        <div className="absolute bottom-[54px] left-0 z-[9999] shadow-2xl rounded-2xl overflow-hidden border border-white/10 bg-[#1e1e2d]">
                          <EmojiPicker 
                            theme={Theme.DARK}
                            emojiStyle={EmojiStyle.APPLE}
                            onEmojiClick={(emojiData) => {
                              setNewMessage(prev => prev + emojiData.emoji);
                            }}
                            width={300}
                            height={380}
                            searchDisabled={true}
                            skinTonesDisabled={true}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Textarea */}
                  <textarea
                    ref={textareaRef}
                    value={newMessage}
                    onPaste={handlePaste}
                    onChange={e => {
                      setNewMessage(e.target.value);
                      notifyTyping(true);
                      if (textareaRef.current) {
                        textareaRef.current.style.height = 'auto';
                        const newH = Math.min(textareaRef.current.scrollHeight, 120);
                        textareaRef.current.style.height = `${newH}px`;
                        textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
                      }
                    }}
                    placeholder="Message..."
                    className="min-w-0 flex-1 bg-transparent text-white placeholder-zinc-400/70 py-1.5 px-2 resize-none overflow-y-auto min-h-[32px] max-h-32 focus:outline-none text-[15px] sm:text-[16px] leading-[22px] [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
                    autoComplete="on"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        stopTyping();
                        handleSendChat();
                      } else {
                        notifyTyping(true);
                      }
                    }}
                    onFocus={() => {
                      setTimeout(() => performScrollToBottom(false), 80);
                      setTimeout(() => performScrollToBottom(false), 260);
                    }}
                    onBlur={() => stopTyping()}
                    rows={1}
                  />

                  {/* Camera Button */}
                  {roomType !== "tournament" && (
                    <button 
                      type="button" 
                      onClick={handleOpenCamera}
                      className="p-1.5 text-zinc-400 hover:text-white active:scale-95 transition-all rounded-full shrink-0 mr-0.5 mb-0.5 cursor-pointer"
                      title="Camera"
                    >
                      <Camera className="w-5 h-5 pointer-events-none" />
                    </button>
                  )}
                </div>

                {/* Floating Orange Mic / Send Button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    if (newMessage.trim() || pendingImageAttachment) {
                      handleSendChat();
                    } else {
                      startRecording();
                    }
                  }}
                  className="w-11 h-11 rounded-full bg-[#F35F03] hover:bg-[#F35F03]/90 active:scale-95 shadow-xl shadow-orange-950/60 flex items-center justify-center flex-shrink-0 text-white transition-all cursor-pointer z-10 shrink-0 mb-0.5"
                  title={(newMessage.trim() || pendingImageAttachment) ? "Send message" : "Voice message"}
                >
                  {(newMessage.trim() || pendingImageAttachment) ? (
                    <Send className="w-5 h-5 ml-0.5 pointer-events-none" />
                  ) : (
                    <Mic className="w-5 h-5 pointer-events-none" />
                  )}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <Dialog open={!!mediaViewer} onOpenChange={handleCloseMedia}>
        <DialogContent className="] bg-black border-none max-w-none w-screen h-[100dvh] m-0 p-0 rounded-none overflow-hidden [&>button]:hidden flex justify-center items-center select-none" style={{ touchAction: 'none' }}>
          
          {/* In-Modal Feedback Toast */}
          {mediaFeedback && (
            <div className="absolute top-16 sm:top-20 left-1/2 -translate-x-1/2 z-[999999999] bg-[#181a20]/95 border border-white/10 text-white text-xs px-4 py-2 rounded-full shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-2 pointer-events-none">
              {mediaFeedback}
            </div>
          )}

          {/* WhatsApp-Style Top Header Bar (Works for Gallery & Single Media) */}
          {(mediaViewer?.type === 'gallery' || mediaViewer?.type === 'image' || mediaViewer?.type === 'video') && (
            <div 
              className={`absolute top-0 left-0 right-0 px-2 sm:px-4 py-2 sm:py-3 bg-gradient-to-b from-black/90 via-black/60 to-transparent z-[99999999] flex justify-between items-center transition-all duration-300 pointer-events-auto ${
                mediaControlsVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 !pointer-events-none'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                <button 
                  type="button"
                  onClick={handleCloseMedia} 
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                {mediaViewer.items?.[mediaViewer.currentIndex] ? (() => {
                  const item = mediaViewer.items[mediaViewer.currentIndex];
                  const isItemOwn = item.user_id === user?.id;
                  const displayName = isItemOwn ? 'You' : ((recipient ? (recipient.ign || recipient.full_name) : null) || item.user_ign || item.username || 'Shared Media');
                  const avatarSrc = isItemOwn ? user?.avatar_url : (item.avatar_url || (recipient ? recipient.avatar_url : null));
                  return (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar className="w-8 h-8 rounded-full border border-white/20 shrink-0">
                        <AvatarImage src={avatarSrc} className="object-cover" />
                        <AvatarFallback className="bg-orange-600 text-white text-xs font-bold">
                          {displayName.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex flex-col min-w-0">
                        <span className="text-white font-semibold text-sm leading-tight truncate max-w-[140px] sm:max-w-[220px]">{displayName}</span>
                        <span className="text-white/60 text-[11px] mt-0.5 font-normal leading-tight">
                          {item.created_at || item.created_date ? format(new Date(item.created_at || item.created_date), "d MMM, h:mm a") : 'Today'}
                        </span>
                      </div>
                    </div>
                  );
                })() : (
                  <div className="flex flex-col min-w-0">
                    <span className="text-white font-semibold text-sm leading-tight">
                      {recipient ? (recipient.ign || recipient.full_name) : 'Media Preview'}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                {/* Edit Button (for images) */}
                {((mediaViewer?.type === 'gallery' && mediaViewer.items?.[mediaViewer.currentIndex]?.message_type !== 'video') || mediaViewer?.type === 'image') && (
                  <button 
                    type="button"
                    onClick={() => setImageEditorOpen(true)}
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                    title="Edit Photo"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                )}

                {/* Download Button */}
                <button 
                  type="button"
                  onClick={handleDownloadCurrentMedia}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                  title="Download"
                >
                  <Download className="w-4 h-4" />
                </button>

                {/* Forward Button */}
                <button 
                  type="button"
                  onClick={handleForwardCurrentMedia}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                  title="Forward"
                >
                  <Forward className="w-4 h-4" />
                </button>

                {/* 3-Dots More Button */}
                <div className="relative">
                  <button 
                    type="button"
                    onClick={() => setMediaMenuOpen(!mediaMenuOpen)}
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                    title="More options"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {mediaMenuOpen && (
                    <div 
                      className="absolute right-0 top-full mt-2 w-48 bg-[#1f222e] border border-white/10 rounded-xl shadow-2xl py-1 z-[99999999] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {mediaViewer.items?.[mediaViewer.currentIndex] && (
                        <button
                          type="button"
                          onClick={() => {
                            setMediaMenuOpen(false);
                            const cur = mediaViewer.items[mediaViewer.currentIndex];
                            if (cur?.id) handleShowInChat(cur.id);
                          }}
                          className="w-full text-left px-4 py-2.5 text-xs text-gray-200 hover:bg-white/10 flex items-center gap-2.5 transition-colors cursor-pointer"
                        >
                          <Search className="w-3.5 h-3.5 text-orange-400" />
                          Show in Chat
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMediaMenuOpen(false);
                          const currentItem = mediaViewer.items?.[mediaViewer.currentIndex];
                          const rawUrl = currentItem?.message?.split('::')[0] || mediaViewer.url;
                          if (rawUrl) window.open(rawUrl, '_blank');
                        }}
                        className="w-full text-left px-4 py-2.5 text-xs text-gray-200 hover:bg-white/10 flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
                        Open in Browser
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setMediaMenuOpen(false);
                          const currentItem = mediaViewer.items?.[mediaViewer.currentIndex];
                          const rawUrl = currentItem?.message?.split('::')[0] || mediaViewer.url;
                          if (!rawUrl) return;
                          try {
                            await navigator.clipboard.writeText(rawUrl);
                            setMediaFeedback('Link copied to clipboard!');
                            setTimeout(() => setMediaFeedback(null), 2500);
                          } catch (e) {}
                        }}
                        className="w-full text-left px-4 py-2.5 text-xs text-gray-200 hover:bg-white/10 flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-emerald-400" />
                        Copy link
                      </button>
                      {(() => {
                        const cur = mediaViewer.items?.[mediaViewer.currentIndex];
                        const canDelete = cur && (cur.user_id === user?.id || user?.role === 'admin');
                        if (!canDelete) return null;
                        return (
                          <>
                            <div className="h-[1px] bg-white/10 my-1" />
                            <button
                              type="button"
                              onClick={handleDeleteMediaItem}
                              className="w-full text-left px-4 py-2.5 text-xs text-rose-400 hover:bg-rose-500/10 flex items-center gap-2.5 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                              Delete
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Main Media Stage with Swipe Down & Gestures */}
          <div 
            className="w-full h-full relative flex items-center justify-center transition-transform duration-75"
            style={{
              transform: `translateY(${mediaDismissOffset}px)`,
              opacity: Math.max(0.2, 1 - (mediaDismissOffset / 300))
            }}
            onClick={() => {
              const now = Date.now();
              if (now - lastMediaClickTimeRef.current < 280) {
                lastMediaClickTimeRef.current = now;
                return;
              }
              lastMediaClickTimeRef.current = now;
              setTimeout(() => {
                if (Date.now() - lastMediaClickTimeRef.current >= 280) {
                  setMediaControlsVisible(prev => !prev);
                  setMediaMenuOpen(false);
                  setShowMediaEmojiPicker(false);
                }
              }, 290);
            }}
            onTouchStart={(e) => {
              if (e.touches.length === 1) {
                mediaTouchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
              }
            }}
            onTouchMove={(e) => {
              if (!mediaTouchStartRef.current || e.touches.length !== 1) return;
              const dy = e.touches[0].clientY - mediaTouchStartRef.current.y;
              const dx = e.touches[0].clientX - mediaTouchStartRef.current.x;
              if (dy > 12 && Math.abs(dy) > Math.abs(dx)) {
                setMediaDismissOffset(Math.min(dy, 220));
              }
            }}
            onTouchEnd={(e) => {
              if (mediaDismissOffset > 90) {
                handleCloseMedia();
              } else {
                setMediaDismissOffset(0);
              }
              if (mediaViewer?.type === 'gallery' && mediaTouchStartRef.current && mediaDismissOffset < 30 && e.changedTouches && e.changedTouches[0]) {
                const touchEnd = e.changedTouches[0].clientX;
                const diff = mediaTouchStartRef.current.x - touchEnd;
                if (diff > 50 && mediaViewer.currentIndex < mediaViewer.items.length - 1) {
                  setMediaViewer(prev => ({ ...prev, currentIndex: prev.currentIndex + 1 }));
                  setMediaRotation(0);
                } else if (diff < -50 && mediaViewer.currentIndex > 0) {
                  setMediaViewer(prev => ({ ...prev, currentIndex: prev.currentIndex - 1 }));
                  setMediaRotation(0);
                }
              }
              mediaTouchStartRef.current = null;
            }}
          >
            {mediaViewer?.type === 'gallery' ? (
              <>
                {mediaViewer.currentIndex > 0 && (
                  <button 
                    type="button"
                    className={`absolute left-4 z-40 p-3 bg-black/60 hover:bg-black/90 text-white rounded-full hidden sm:flex items-center justify-center transition-all cursor-pointer ${mediaControlsVisible ? 'opacity-100' : 'opacity-0 !pointer-events-none'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMediaViewer(prev => ({ ...prev, currentIndex: prev.currentIndex - 1 }));
                      setMediaRotation(0);
                    }}
                  >
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                )}
                
                {mediaViewer.currentIndex < mediaViewer.items.length - 1 && (
                  <button 
                    type="button"
                    className={`absolute right-4 z-40 p-3 bg-black/60 hover:bg-black/90 text-white rounded-full hidden sm:flex items-center justify-center transition-all cursor-pointer ${mediaControlsVisible ? 'opacity-100' : 'opacity-0 !pointer-events-none'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMediaViewer(prev => ({ ...prev, currentIndex: prev.currentIndex + 1 }));
                      setMediaRotation(0);
                    }}
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                )}

                <div className="w-full h-full max-w-5xl mx-auto p-2 pt-16 pb-28 flex items-center justify-center">
                  {(() => {
                    const item = mediaViewer.items[mediaViewer.currentIndex];
                    const url = item?.message?.split('::')[0];
                    if (item?.message_type === 'video') {
                      return <BunnyPlayer src={url} autoPlay className="max-w-full max-h-[75vh] sm:max-h-[82vh] rounded-none shadow-2xl" />;
                    }
                    return (
                      <TransformWrapper
                        minScale={0.5}
                        maxScale={8}
                        initialScale={1}
                        centerOnInit
                        doubleClick={{ mode: "toggle" }}
                      >
                        <TransformComponent wrapperStyle={{ width: '100%', height: '100%' }} contentStyle={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <img 
                            src={url} 
                            alt="Shared media"
                            style={{
                              transform: `rotate(${mediaRotation}deg)`,
                              transition: 'transform 0.25s ease-out'
                            }}
                            className="max-w-full max-h-[75vh] sm:max-h-[82vh] object-contain rounded-none shadow-2xl cursor-move pointer-events-auto select-none" 
                          />
                        </TransformComponent>
                      </TransformWrapper>
                    );
                  })()}
                </div>
              </>
            ) : mediaViewer?.type === 'image' ? (
              <div className="w-full h-full max-w-5xl mx-auto p-2 pt-16 pb-28 flex items-center justify-center">
                <TransformWrapper
                  minScale={0.5}
                  maxScale={8}
                  initialScale={1}
                  centerOnInit
                  doubleClick={{ mode: "toggle" }}
                >
                  <TransformComponent wrapperStyle={{ width: '100%', height: '100%' }} contentStyle={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <img 
                      src={mediaViewer.url} 
                      alt="Preview" 
                      style={{
                        transform: `rotate(${mediaRotation}deg)`,
                        transition: 'transform 0.25s ease-out'
                      }}
                      className="max-w-full max-h-[75vh] sm:max-h-[82vh] object-contain rounded-none shadow-2xl cursor-move pointer-events-auto select-none"
                    />
                  </TransformComponent>
                </TransformWrapper>
              </div>
            ) : mediaViewer?.type === 'video' ? (
              <div className="w-full h-full relative flex items-center justify-center bg-black p-2 pt-16 pb-28">
                <BunnyPlayer src={mediaViewer.url} autoPlay className="max-w-full max-h-[75vh] sm:max-h-[82vh] rounded-none shadow-2xl" />
              </div>
            ) : mediaViewer?.type === 'document' || mediaViewer?.type === 'file' ? (
              <div className="w-[92vw] max-w-md bg-zinc-900 border border-white/15 rounded-3xl p-6 shadow-2xl flex flex-col items-center text-center pointer-events-auto" onClick={(e) => e.stopPropagation()}>
                <div className="w-16 h-16 rounded-2xl bg-orange-500/10 border border-[#F35F03]/30 flex items-center justify-center mb-4">
                  <FileText className="w-8 h-8 text-[#F35F03]" />
                </div>
                <h3 className="text-white font-bold text-base mb-1 truncate max-w-full">
                  Shared Document
                </h3>
                <p className="text-zinc-400 text-xs mb-6">
                  Ready to view with your device's PDF or document viewer
                </p>
                <div className="flex flex-col w-full gap-2.5">
                  <button
                    type="button"
                    onClick={() => openDocument(mediaViewer.url)}
                    className="w-full py-3 px-4 rounded-xl bg-[#F35F03] hover:bg-[#e05602] active:scale-95 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20 transition-all cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Open in Document Viewer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const a = document.createElement('a');
                      a.href = mediaViewer.url;
                      a.download = 'document';
                      a.target = '_blank';
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-zinc-300 font-semibold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download File</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseMedia}
                    className="w-full py-2 text-zinc-400 hover:text-white text-xs transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Bottom Bar (Reactions, Reply & Thumbnails) */}
          {(mediaViewer?.type === 'gallery' || mediaViewer?.type === 'image' || mediaViewer?.type === 'video') && (
            <div 
              className={`absolute bottom-0 left-0 right-0 px-2 sm:px-4 pb-3 sm:pb-4 pt-4 bg-gradient-to-t from-black/95 via-black/75 to-transparent z-[99999999] flex flex-col gap-2 transition-all duration-300 ${
                mediaControlsVisible ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 !pointer-events-none'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Thumbnails strip for multi-image gallery */}
              {mediaViewer.type === 'gallery' && mediaViewer.items?.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto py-1 px-1 max-w-xl mx-auto w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {mediaViewer.items.map((item, idx) => {
                    const thumbUrl = item?.message?.split('::')[0];
                    const isSelected = idx === mediaViewer.currentIndex;
                    return (
                      <button
                        key={item.id || idx}
                        type="button"
                        onClick={() => {
                          setMediaViewer(prev => ({ ...prev, currentIndex: idx }));
                          setMediaRotation(0);
                        }}
                        className={`relative w-11 h-11 rounded-lg overflow-hidden shrink-0 transition-all duration-150 cursor-pointer ${
                          isSelected 
                            ? 'ring-2 ring-[#F35F03] ring-offset-1 ring-offset-black scale-105 opacity-100' 
                            : 'opacity-40 hover:opacity-80 scale-95'
                        }`}
                      >
                        {item.message_type === 'video' ? (
                          <div className="w-full h-full bg-gray-900 flex items-center justify-center">
                            <Play className="w-3.5 h-3.5 text-white" />
                          </div>
                        ) : (
                          <img src={thumbUrl} alt="Thumbnail" className="w-full h-full object-cover" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Quick Reactions Bar */}
              {mediaViewer.items?.[mediaViewer.currentIndex] && (() => {
                const currentMsg = mediaViewer.items[mediaViewer.currentIndex];
                return (
                  <div className="relative flex items-center justify-center gap-1 sm:gap-2 max-w-xs mx-auto bg-black/60 backdrop-blur-md px-3 py-1 rounded-full border border-white/10 shadow-xl">
                    {['❤️', '🔥', '😂', '😮', '👍'].map((emoji) => {
                      const activeList = currentMsg.reactions?.[emoji] || [];
                      const isReacted = activeList.includes(user?.id);
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleMediaReaction(emoji)}
                          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-base sm:text-lg hover:scale-125 active:scale-95 transition-transform cursor-pointer ${
                            isReacted ? 'bg-orange-500/25 ring-1 ring-orange-500/50' : ''
                          }`}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                    
                    <button
                      type="button"
                      onClick={() => setShowMediaEmojiPicker(!showMediaEmojiPicker)}
                      className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                      title="More reactions"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>

                    {showMediaEmojiPicker && (
                      <div 
                        className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 z-[999999999] shadow-2xl rounded-2xl overflow-hidden border border-white/10 bg-[#1e1e2d]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <EmojiPicker 
                          theme={Theme.DARK}
                          emojiStyle={EmojiStyle.APPLE}
                          onEmojiClick={(emojiData) => {
                            handleMediaReaction(emojiData.emoji);
                            setShowMediaEmojiPicker(false);
                          }}
                          width={280}
                          height={320}
                          searchDisabled={true}
                          skinTonesDisabled={true}
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Media Caption display if present */}
              {(() => {
                const cur = mediaViewer.items?.[mediaViewer.currentIndex];
                const caption = cur?.message?.split('::')?.[3];
                if (!caption) return null;
                return (
                  <div className="max-w-xl w-full mx-auto px-4 py-2 text-center text-xs sm:text-sm text-white/95 font-medium bg-black/70 backdrop-blur-md rounded-xl border border-white/10 shadow-lg break-words select-none">
                    {caption}
                  </div>
                );
              })()}

              {/* Quick Reply Bar */}
              <div className="max-w-xl w-full mx-auto flex items-center gap-2 bg-[#181a20]/95 backdrop-blur-md border border-white/10 rounded-full px-3 py-1 shadow-2xl">
                <input
                  type="text"
                  value={mediaReplyText}
                  onChange={(e) => setMediaReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      sendMediaReply();
                    }
                  }}
                  placeholder={(() => {
                    const cur = mediaViewer.items?.[mediaViewer.currentIndex];
                    const isItemOwn = cur?.user_id === user?.id;
                    const targetName = isItemOwn ? 'your photo' : (recipient ? (recipient.ign || recipient.full_name) : cur?.user_ign || 'media');
                    return `Reply to ${targetName}...`;
                  })()}
                  className="flex-1 bg-transparent text-white text-xs sm:text-sm placeholder-zinc-500 py-1.5 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={sendMediaReply}
                  disabled={!mediaReplyText.trim() || sending}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#F35F03] hover:bg-[#F35F03]/90 active:scale-95 disabled:opacity-40 flex items-center justify-center text-white transition-all cursor-pointer shrink-0"
                  title="Send reply"
                >
                  <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4 ml-0.5" />
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showPollModal} onOpenChange={setShowPollModal}>
        <DialogContent className="bg-gray-950 border-white/10 p-6 rounded-2xl max-w-sm w-[90vw]">
          <h3 className="text-white font-bold text-lg mb-4 flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-cyan-400" /> Create Poll
          </h3>
          <div className="space-y-4">
            <div>
              <label className="text-xs text-gray-400 font-bold uppercase tracking-wider mb-2 block">Question</label>
              <Input 
                value={pollQuestion}
                onChange={e => setPollQuestion(e.target.value)}
                placeholder="Ask something..."
                className="bg-black/50 border-white/10 text-white"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs text-gray-400 font-bold uppercase tracking-wider block">Options</label>
              {pollOptions.map((opt, i) => (
                <div key={opt.id} className="flex items-center gap-2">
                  <Input 
                    value={opt.text}
                    onChange={e => {
                      const newOpts = [...pollOptions];
                      newOpts[i].text = e.target.value;
                      setPollOptions(newOpts);
                    }}
                    placeholder={`Option ${i + 1}`}
                    className="bg-black/50 border-white/10 text-white"
                  />
                  {pollOptions.length > 2 && (
                    <button 
                      onClick={() => setPollOptions(pollOptions.filter(o => o.id !== opt.id))}
                      className="p-2 text-red-400 hover:bg-red-400/10 rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {pollOptions.length < 5 && (
              <Button 
                variant="outline" 
                onClick={() => setPollOptions([...pollOptions, { id: Date.now().toString(), text: '' }])}
                className="w-full border-dashed border-white/20 text-gray-400 bg-transparent hover:bg-white/5"
              >
                <Plus className="w-4 h-4 mr-2" /> Add Option
              </Button>
            )}
            <Button 
              onClick={sendPoll}
              disabled={!pollQuestion.trim() || pollOptions.some(o => !o.text.trim())}
              className="w-full bg-cyan-600 hover:bg-cyan-700 font-bold text-white mt-4"
            >
              Send Poll
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Failed Message Retry / Delete Action Sheet ── */}
      {failedActionMessage && (
        <div 
          className="fixed inset-0 z-[999999] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
          onClick={() => setFailedActionMessage(null)}
        >
          <div 
            className="w-full sm:max-w-sm bg-[#1e242d] border border-white/10 rounded-t-2xl sm:rounded-2xl p-4 shadow-2xl space-y-4 animate-in slide-in-from-bottom duration-250 text-white"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6 text-red-500" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="font-semibold text-sm text-white">Message not sent</h4>
                <p className="text-xs text-zinc-400 truncate">
                  {typeof failedActionMessage.message === 'string' && failedActionMessage.message.startsWith('http') 
                    ? (failedActionMessage.message_type === 'image' ? '📸 Photo' : failedActionMessage.message_type === 'video' ? '🎥 Video' : 'Attachment') 
                    : (failedActionMessage.message || "Unsent message")}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  const target = failedActionMessage;
                  setFailedActionMessage(null);
                  retrySendMessage(target);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white font-medium text-sm flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
                <span>Retry</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = failedActionMessage;
                  setFailedActionMessage(null);
                  deleteFailedMessage(target.id);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-red-500/15 hover:bg-red-500/25 active:scale-[0.98] text-red-400 hover:text-red-300 font-medium text-sm flex items-center justify-center gap-2 transition-all border border-red-500/20 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>

              <button
                type="button"
                onClick={() => setFailedActionMessage(null)}
                className="w-full py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 active:scale-[0.98] text-zinc-400 font-normal text-xs flex items-center justify-center transition-all mt-1 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── View Profile Overlay ── */}
      {viewProfileId && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[9999] bg-black overflow-y-auto animate-in slide-in-from-right-full duration-200">
           <PlayerProfile 
             inlineUid={viewProfileId} 
             isDrawer={true} 
             onClose={() => setViewProfileId(null)} 
           />
        </div>,
        document.body
      )}

      {ytViewer && (
        <div
          className="fixed inset-0 z-[200] bg-black flex flex-col items-center justify-center p-4"
          onClick={() => setYtViewer(null)}
        >
          <button
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-gray-800 flex items-center justify-center text-gray-300 hover:text-white"
            onClick={() => setYtViewer(null)}
          >
            <X className="w-5 h-5" />
          </button>
          <div className="w-full max-w-2xl aspect-video" onClick={e => e.stopPropagation()}>
            <iframe
              src={`https://www.youtube.com/embed/${ytViewer.id}?autoplay=1`}
              className="w-full h-full rounded-xl"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              title="YouTube video"
            />
          </div>
          <p className="text-gray-500 text-xs mt-3">Tap outside to close</p>
        </div>
      )}

      {shareDrawerData && (
        <ShareDrawer
          open={!!shareDrawerData}
          shareText={shareDrawerData.shareText}
          user={user}
          onClose={() => setShareDrawerData(null)}
        />
      )}

      {/* ── Minimal Standard Delete Confirmation Modal ── */}
      {deleteConfirmOpen && (
        <div 
          className="fixed inset-0 z-[99999] bg-black/60 flex items-center justify-center p-4 animate-in fade-in duration-150 select-none"
          onClick={() => setDeleteConfirmOpen(false)}
        >
          <div 
            className="bg-[#1f222e] border border-white/10 rounded-2xl p-4 shadow-2xl max-w-xs w-full text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-gray-100 mb-3 px-1">
              {selectedMessageIds.length > 1 ? `Delete ${selectedMessageIds.length} messages?` : 'Delete message?'}
            </h3>

            <div className="flex flex-col gap-1">
              {canDeleteForEveryone && (
                <button
                  type="button"
                  onClick={handleExecuteDeleteForEveryone}
                  className="w-full py-2.5 px-3 rounded-xl text-rose-400 hover:bg-rose-500/10 active:bg-rose-500/20 font-medium text-sm transition-colors text-left cursor-pointer"
                >
                  Delete for everyone
                </button>
              )}
              
              <button
                type="button"
                onClick={handleExecuteDeleteForMe}
                className="w-full py-2.5 px-3 rounded-xl text-gray-200 hover:bg-white/5 active:bg-white/10 font-medium text-sm transition-colors text-left cursor-pointer"
              >
                Delete for me
              </button>

              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="w-full py-2.5 px-3 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 active:bg-white/10 font-medium text-sm transition-colors text-left cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── WhatsApp-Style Forwarding Modal (Max 5 Chats) ── */}
      {forwardModalData && (
        <ForwardModal
          isOpen={!!forwardModalData}
          onClose={() => setForwardModalData(null)}
          currentUser={user}
          forwardData={forwardModalData}
          availableChats={availableChats}
          groups={groups}
          onForwardSuccess={() => {
            setSelectedMessageIds([]);
          }}
        />
      )}

      {/* ── WhatsApp/Telegram-Style Image Editor Modal ── */}
      {imageEditorOpen && (
        <ImageEditorModal
          isOpen={imageEditorOpen}
          onClose={() => setImageEditorOpen(false)}
          imageUrl={(() => { const u = mediaViewer?.items?.[mediaViewer.currentIndex]?.message?.split('::')[0] || mediaViewer?.url; return u ? u.replace('https://d3chx8gzg76fvd.cloudfront.net', 'https://battlehub-media-1784210469.s3.us-east-1.amazonaws.com') : u; })()}
          onSave={async (editedDataUrl) => {
            setImageEditorOpen(false);
            setMediaViewer(null);
            try {
              const res = await fetch(editedDataUrl);
              const blob = await res.blob();
              const file = new File([blob], `edited_${Date.now()}.jpg`, { type: 'image/jpeg' });
              setPendingImageAttachment({
                file,
                previewUrl: editedDataUrl,
                type: 'image'
              });
              // [Attachment preview rendered without toast]
              if (textareaRef.current) {
                textareaRef.current.focus();
              }
            } catch (err) {
              console.error("Failed to stage edited photo:", err);
              toast.error("Failed to stage edited photo");
            }
          }}
        />
      )}
          {/* ── WhatsApp-Style Message Info Drawer ── */}
      <MessageInfoDrawer
        isOpen={!!messageInfoTarget}
        onClose={() => setMessageInfoTarget(null)}
        message={messages.find(m => m.id === messageInfoTarget?.id) || messageInfoTarget}
        currentUser={user}
        groupMembers={groupMembersData}
        recipient={realtimeRecipient || recipient}
        onOpenReactions={(targetMsg) => {
          setSelectedReactionMsg(targetMsg);
        }}
      />

      {/* ── WhatsApp-Style Message Reactions Modal ── */}
      <MessageReactionsModal
        isOpen={!!selectedReactionMsg}
        onClose={() => setSelectedReactionMsg(null)}
        message={messages.find(m => m.id === selectedReactionMsg?.id) || selectedReactionMsg}
        currentUser={user}
        groupMembers={groupMembersData}
        messages={messages}
        onToggleReaction={async (msg, reactionKey) => {
          if (!msg || !reactionKey) return;
          await addReaction(msg, reactionKey);
        }}
      />
</div>
  );
}

