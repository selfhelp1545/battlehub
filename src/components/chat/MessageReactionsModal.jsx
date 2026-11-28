import React, { useState, useMemo, useEffect } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";

const AVATAR_COLORS = [
  'bg-[#f57c00]', 'bg-[#e91e63]', 'bg-[#0288d1]', 'bg-[#7b1fa2]',
  'bg-[#00897b]', 'bg-[#e65100]', 'bg-[#3949ab]', 'bg-[#d81b60]'
];

const getAvatarBg = (name = '') => {
  if (!name) return 'bg-[#f57c00]';
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

const KNOWN_REACTIONS = {
  likes: '👍',
  hearts: '❤️',
  laughs: '😂',
  fire: '🔥',
  claps: '👏'
};

// Fast in-memory reactor cache across the entire session for instant 0ms open
const globalUserCache = new Map();

export default function MessageReactionsModal({
  isOpen,
  onClose,
  message,
  currentUser,
  groupMembers = [],
  messages = [],
  onToggleReaction
}) {
  const [activeTab, setActiveTab] = useState("all");
  const [, setForceUpdate] = useState(0);

  // Pre-seed globalUserCache from currentUser, groupMembers, and active messages
  useEffect(() => {
    if (currentUser?.id) {
      globalUserCache.set(currentUser.id, currentUser);
    }
    if (Array.isArray(groupMembers)) {
      groupMembers.forEach(m => {
        if (m?.id) globalUserCache.set(m.id, m);
      });
    }
    if (Array.isArray(messages)) {
      messages.forEach(m => {
        if (m?.user_id && !globalUserCache.has(m.user_id)) {
          globalUserCache.set(m.user_id, {
            id: m.user_id,
            ign: m.user_ign || m.username,
            username: m.username,
            full_name: m.user_ign || m.username,
            avatar_url: m.avatar_url
          });
        }
      });
    }
  }, [currentUser, groupMembers, messages]);

  // Parse reactions on the message
  const reactionGroups = useMemo(() => {
    if (!message || !message.reactions) return [];
    const groups = [];
    Object.entries(message.reactions).forEach(([key, userIds]) => {
      if (Array.isArray(userIds) && userIds.length > 0) {
        const emoji = KNOWN_REACTIONS[key] || key;
        groups.push({ key, emoji, count: userIds.length, userIds });
      }
    });
    return groups;
  }, [message]);

  const totalCount = useMemo(() => {
    return reactionGroups.reduce((acc, g) => acc + g.count, 0);
  }, [reactionGroups]);

  // Collect all unique user IDs who reacted
  const allReactorIds = useMemo(() => {
    const set = new Set();
    reactionGroups.forEach(g => {
      g.userIds.forEach(uid => set.add(uid));
    });
    return Array.from(set);
  }, [reactionGroups]);

  // Load any remaining unknown user profiles in background from Supabase
  useEffect(() => {
    if (!isOpen || allReactorIds.length === 0) return;

    const missingIds = allReactorIds.filter(id => !globalUserCache.has(id));
    if (missingIds.length === 0) return;

    let isMounted = true;
    supabase
      .from('users')
      .select('id, full_name, ign, avatar_url')
      .in('id', missingIds)
      .then(({ data }) => {
        if (data && data.length > 0 && isMounted) {
          data.forEach(u => {
            if (u && u.id) {
              globalUserCache.set(u.id, {
                ...u,
                username: u.ign || u.full_name || 'Member'
              });
            }
          });
          setForceUpdate(n => n + 1);
        }
      })
      .catch(() => {});

    return () => { isMounted = false; };
  }, [isOpen, allReactorIds]);

  // Build reactor items list instantly from cache
  const reactorList = useMemo(() => {
    const list = [];
    reactionGroups.forEach(g => {
      if (activeTab !== "all" && activeTab !== g.key && activeTab !== g.emoji) {
        return;
      }
      g.userIds.forEach(uid => {
        const memberInfo = (currentUser?.id === uid ? currentUser : null) ||
                           globalUserCache.get(uid) ||
                           (Array.isArray(groupMembers) ? groupMembers.find(m => m.id === uid) : null);
        list.push({
          userId: uid,
          emoji: g.emoji,
          reactionKey: g.key,
          isMe: uid === currentUser?.id,
          user: memberInfo
        });
      });
    });

    // Sort: current user first, then alphabetical
    return list.sort((a, b) => {
      if (a.isMe) return -1;
      if (b.isMe) return 1;
      const nameA = a.user?.ign || a.user?.username || a.user?.full_name || a.userId;
      const nameB = b.user?.ign || b.user?.username || b.user?.full_name || b.userId;
      return nameA.localeCompare(nameB);
    });
  }, [reactionGroups, activeTab, groupMembers, currentUser]);

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        hideClose
        overlayClassName="z-[99998] bg-black/60 backdrop-blur-[2px] data-[state=open]:!duration-200 data-[state=closed]:!duration-150"
        className="fixed inset-x-0 bottom-0 z-[99999] max-h-[85vh] sm:max-h-[70vh] w-full sm:max-w-lg mx-auto bg-[#121319] border-t border-x border-white/10 text-white rounded-t-[28px] sm:rounded-t-[32px] p-0 shadow-[0_-12px_48px_rgba(0,0,0,0.85)] flex flex-col outline-none overflow-hidden transform-gpu data-[state=open]:!duration-200 data-[state=closed]:!duration-150 ease-out"
      >
        {/* Top Drag Handle Pill Bar */}
        <div className="w-full pt-3 pb-1.5 flex items-center justify-center shrink-0">
          <div className="w-10 h-1 bg-zinc-700/80 rounded-full" />
        </div>

        {/* Header */}
        <div className="px-5 pt-1 pb-3 border-b border-white/5 flex items-center justify-between shrink-0">
          <SheetTitle className="text-base font-bold text-white tracking-tight">
            Reactions
          </SheetTitle>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Reaction Filter Tabs */}
        <div className="flex items-center gap-2 px-4 py-2.5 overflow-x-auto no-scrollbar border-b border-white/5 shrink-0 bg-zinc-900/40">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === "all"
                ? "bg-[#F35F03] text-white shadow-md shadow-[#F35F03]/30"
                : "bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800 border border-white/5"
            }`}
          >
            <span>All</span>
            <span className="text-[11px] opacity-80 font-bold">{totalCount}</span>
          </button>

          {reactionGroups.map((g) => {
            const isSelected = activeTab === g.key || activeTab === g.emoji;
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => setActiveTab(g.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? "bg-[#F35F03] text-white shadow-md shadow-[#F35F03]/30"
                    : "bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800 border border-white/5"
                }`}
              >
                <span className="text-sm leading-none">{g.emoji}</span>
                <span className="text-[11px] opacity-80 font-bold">{g.count}</span>
              </button>
            );
          })}
        </div>

        {/* Reactor List */}
        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1 min-h-[140px] max-h-[50vh] no-scrollbar pb-8">
          {reactorList.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center italic">No reactions found</p>
          ) : (
            reactorList.map((item, index) => {
              const displayName = item.isMe
                ? "You"
                : item.user?.ign || item.user?.username || item.user?.full_name || "Member";
              const secondaryName = !item.isMe && (item.user?.username ? `@${item.user.username}` : item.user?.full_name);
              const avatarSrc = item.user?.avatar_url;

              return (
                <div
                  key={`${item.userId}_${item.reactionKey}_${index}`}
                  onClick={() => {
                    if (item.isMe && onToggleReaction) {
                      onToggleReaction(message, item.reactionKey);
                    }
                  }}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-2xl transition-colors ${
                    item.isMe ? "hover:bg-zinc-900 cursor-pointer group" : "hover:bg-zinc-900/50"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1 mr-3">
                    <Avatar className="w-10 h-10 border border-white/10 ring-1 ring-white/5 overflow-hidden shrink-0">
                      <AvatarImage src={avatarSrc} className="object-cover w-full h-full" />
                      <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-xs select-none`}>
                        {displayName.substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-white truncate">
                          {displayName}
                        </span>
                        {item.isMe && (
                          <span className="bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider">
                            You
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-zinc-400 block truncate">
                        {item.isMe ? "Tap to remove reaction" : (secondaryName || "BattleHub Player")}
                      </span>
                    </div>
                  </div>

                  {/* Reaction Emoji Badge */}
                  <div className="w-9 h-9 rounded-full bg-zinc-900/90 border border-white/5 flex items-center justify-center text-lg select-none shrink-0 shadow-sm">
                    {item.emoji}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
