import React, { useMemo, useState, useEffect } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ChevronLeft, ChevronRight, CheckCheck, FileText, Play, BarChart2, Headphones } from "lucide-react";
import { format, isToday, isYesterday } from "date-fns";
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

const formatTimeIST = (dateStr) => {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  } catch {
    return "";
  }
};

const formatFullDateIST = (dateStr) => {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    if (isToday(d)) {
      return `Today at ${formatTimeIST(dateStr)}`;
    }
    if (isYesterday(d)) {
      return `Yesterday at ${formatTimeIST(dateStr)}`;
    }
    return `${format(d, 'd MMM yyyy')} at ${formatTimeIST(dateStr)}`;
  } catch {
    return dateStr;
  }
};

const KNOWN_REACTIONS = {
  likes: '👍',
  hearts: '❤️',
  laughs: '😂',
  fire: '🔥',
  claps: '👏'
};

export default function MessageInfoDrawer({
  isOpen,
  onClose,
  message,
  currentUser,
  groupMembers = [],
  recipient = null,
  onOpenReactions
}) {
  const [fetchedUsers, setFetchedUsers] = useState({});

  // Parse message content types
  const msgDetails = useMemo(() => {
    if (!message) return {};
    const rawMsg = typeof message.message === 'string' ? message.message : '';
    const parts = rawMsg.split('::');
    const fileUrl = parts[0] || rawMsg;
    const fileName = parts[1] || 'Attachment';
    const caption = parts[3] || "";

    const isImage = message.message_type === "image" || (
      message.message_type !== "video" &&
      message.message_type !== "audio" &&
      message.message_type !== "file" &&
      message.message_type !== "call_log" &&
      typeof message.message === 'string' &&
      /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(message.message)
    );
    const isVideo = message.message_type === "video";
    const isAudio = message.message_type === "audio";
    const isFile = message.message_type === "file" || message.message_type === "document";
    const isPoll = message.message_type === "poll";

    return { rawMsg, parts, fileUrl, fileName, caption, isImage, isVideo, isAudio, isFile, isPoll };
  }, [message]);

  // Load any unknown users from Supabase for reactions or read_by
  useEffect(() => {
    if (!isOpen || !message) return;

    const knownMap = {};
    if (Array.isArray(groupMembers)) {
      groupMembers.forEach(m => { if (m?.id) knownMap[m.id] = m; });
    }
    if (recipient?.id) knownMap[recipient.id] = recipient;
    if (currentUser?.id) knownMap[currentUser.id] = currentUser;

    const neededIds = new Set();
    if (Array.isArray(message.read_by)) {
      message.read_by.forEach(id => {
        const uid = typeof id === 'string' ? id : id?.user_id;
        if (uid && !knownMap[uid] && !fetchedUsers[uid]) neededIds.add(uid);
      });
    }
    if (message.reactions) {
      Object.values(message.reactions).forEach(arr => {
        if (Array.isArray(arr)) {
          arr.forEach(uid => {
            if (uid && !knownMap[uid] && !fetchedUsers[uid]) neededIds.add(uid);
          });
        }
      });
    }

    if (neededIds.size > 0) {
      supabase
        .from('users')
        .select('id, full_name, ign, avatar_url, last_active, activity_status')
        .in('id', Array.from(neededIds))
        .then(({ data }) => {
          if (data && data.length > 0) {
            setFetchedUsers(prev => {
              const updated = { ...prev };
              data.forEach(u => {
                updated[u.id] = {
                  ...u,
                  username: u.ign || u.full_name || 'Member'
                };
              });
              return updated;
            });
          }
        })
        .catch(() => {});
    }
  }, [isOpen, message, groupMembers, recipient, currentUser, fetchedUsers]);

  const isOwn = message?.user_id === currentUser?.id;
  const isDirect = Boolean(recipient);

  // Group recipients (all members except sender)
  const recipients = useMemo(() => {
    if (!message) return [];
    if (isDirect && recipient) {
      return [recipient];
    }

    const map = new Map();
    if (Array.isArray(groupMembers)) {
      groupMembers.forEach(m => {
        if (m && m.id && m.id !== message.user_id) {
          map.set(m.id, m);
        }
      });
    }
    // Also include any fetched users who were in read_by or reactions
    Object.values(fetchedUsers).forEach(u => {
      if (u && u.id && u.id !== message.user_id && !map.has(u.id)) {
        map.set(u.id, u);
      }
    });

    // If current user is not sender and not already in recipients, add current user
    if (currentUser?.id && currentUser.id !== message.user_id && !map.has(currentUser.id)) {
      map.set(currentUser.id, currentUser);
    }

    return Array.from(map.values());
  }, [groupMembers, fetchedUsers, message?.user_id, isDirect, recipient, currentUser, message]);

  // Determine who has read the message vs delivered
  const { readMembers, deliveredMembers } = useMemo(() => {
    if (!message) return { readMembers: [], deliveredMembers: [] };
    const read = [];
    const delivered = [];

    // Parse reaction user IDs (anyone who reacted definitely read it!)
    const reactedUserIds = new Set();
    if (message.reactions) {
      Object.values(message.reactions).forEach(arr => {
        if (Array.isArray(arr)) {
          arr.forEach(id => reactedUserIds.add(id));
        }
      });
    }

    // Parse read_by array
    const readByIds = new Set();
    if (Array.isArray(message.read_by)) {
      message.read_by.forEach(id => {
        if (typeof id === 'string') readByIds.add(id);
        else if (id && id.user_id) readByIds.add(id.user_id);
      });
    }

    recipients.forEach(member => {
      const isMe = member.id === currentUser?.id;
      const hasRead =
        readByIds.has(member.id) ||
        reactedUserIds.has(member.id) ||
        (isMe && !isOwn) ||
        (message.is_read && isDirect) ||
        (message.delivery_status === 'read' && isDirect) ||
        (message.is_read && member.activity_status === 'Online');

      if (hasRead) {
        read.push(member);
      } else {
        delivered.push(member);
      }
    });

    return { readMembers: read, deliveredMembers: delivered };
  }, [recipients, message, currentUser?.id, isOwn, isDirect]);

  // Parse active reactions
  const activeReactions = useMemo(() => {
    if (!message || !message.reactions) return [];
    const res = [];
    Object.entries(message.reactions).forEach(([key, userIds]) => {
      if (Array.isArray(userIds) && userIds.length > 0) {
        res.push({
          key,
          emoji: KNOWN_REACTIONS[key] || key,
          count: userIds.length,
          userIds
        });
      }
    });
    return res;
  }, [message]);

  if (!isOpen || !message) return null;

  const senderName = isOwn
    ? "You"
    : (message.username || message.user_ign || message.sender_email?.split('@')[0] || "Sender");

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        hideClose
        overlayClassName="z-[649] bg-black/70 data-[state=open]:!duration-200 data-[state=closed]:!duration-150"
        className="fixed inset-y-0 right-0 z-[650] w-full sm:max-w-md bg-[#0e0f14] border-l border-white/10 p-0 shadow-2xl flex flex-col h-full overflow-hidden transform-gpu data-[state=open]:!duration-200 data-[state=closed]:!duration-150 ease-out"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Message Info</SheetTitle>
        </SheetHeader>

        {/* Top Header */}
        <div className="h-14 px-3 sm:px-4 bg-[#121319] border-b border-white/[0.08] flex items-center gap-3 shrink-0 z-10">
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white border border-white/5 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
            title="Back"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="font-bold text-base text-white tracking-wide">
              Message info
            </h1>
          </div>
        </div>

        {/* Seamless Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto no-scrollbar">
          
          {/* 1. Seamless Message Preview Section (WhatsApp Style) */}
          <div className="bg-[#14151e]/80 px-4 sm:px-5 py-4 border-b border-white/[0.08]">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-[#F35F03]">
                {senderName}
              </span>
              <span className="text-[10px] text-zinc-400 font-medium">
                {formatFullDateIST(message.created_at || message.created_date)}
              </span>
            </div>

            {/* Media: Image preview */}
            {msgDetails.isImage && msgDetails.fileUrl && (
              <div className="w-full max-h-52 rounded-xl overflow-hidden my-2 bg-black/60 border border-white/10 flex items-center justify-center">
                <img
                  src={msgDetails.fileUrl}
                  alt="Message media"
                  className="w-full h-auto max-h-52 object-contain"
                />
              </div>
            )}

            {/* Media: Video preview */}
            {msgDetails.isVideo && msgDetails.fileUrl && (
              <div className="w-full h-36 rounded-xl overflow-hidden my-2 bg-black/60 border border-white/10 flex items-center justify-center relative">
                <Play className="w-10 h-10 text-white/80 fill-white/80" />
              </div>
            )}

            {/* Media: Audio preview */}
            {msgDetails.isAudio && (
              <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/40 border border-white/5 my-2">
                <Headphones className="w-5 h-5 text-[#F35F03]" />
                <span className="text-xs text-zinc-300 font-medium">Voice Note / Audio Message</span>
              </div>
            )}

            {/* Poll preview */}
            {msgDetails.isPoll && message.poll_data && (
              <div className="p-3 rounded-xl bg-black/40 border border-white/5 my-2">
                <div className="flex items-center gap-2 text-xs font-bold text-white mb-1.5">
                  <BarChart2 className="w-3.5 h-3.5 text-[#F35F03]" />
                  <span>{message.poll_data.question}</span>
                </div>
                <span className="text-[10px] text-zinc-400">Poll message</span>
              </div>
            )}

            {/* File / Document preview */}
            {msgDetails.isFile && (
              <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/40 border border-white/5 my-2">
                <FileText className="w-5 h-5 text-[#F35F03]" />
                <span className="text-xs text-white truncate flex-1 font-medium">
                  {msgDetails.fileName}
                </span>
              </div>
            )}

            {/* Caption or regular message text */}
            {msgDetails.caption && (
              <p className="text-sm text-zinc-100 whitespace-pre-wrap break-words leading-relaxed mb-1">
                {msgDetails.caption}
              </p>
            )}

            {!msgDetails.isImage && !msgDetails.isVideo && !msgDetails.isAudio && !msgDetails.isFile && !msgDetails.isPoll && (
              <p className="text-sm text-zinc-100 whitespace-pre-wrap break-words leading-relaxed">
                {message.message}
              </p>
            )}

            {/* Time & tick footer */}
            <div className="flex items-center justify-end gap-1.5 mt-2 pt-1.5">
              <span className="text-[10px] text-zinc-400 font-normal">
                {formatTimeIST(message.created_at || message.created_date)}
              </span>
              {message.is_read || readMembers.length > 0 ? (
                <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />
              ) : (
                <CheckCheck className="w-3.5 h-3.5 text-zinc-400" />
              )}
            </div>
          </div>

          {/* 2. Seamless Reactions Bar (if any reactions) */}
          {activeReactions.length > 0 && (
            <div 
              onClick={() => onOpenReactions && onOpenReactions(message)}
              className="px-4 sm:px-5 py-3 border-b border-white/[0.08] flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
                  Reactions
                </span>
                <div className="flex items-center gap-1.5 ml-2">
                  {activeReactions.map(r => (
                    <span key={r.key} className="text-sm leading-none">
                      {r.emoji}
                    </span>
                  ))}
                  <span className="text-xs font-bold text-white ml-1">
                    {activeReactions.reduce((acc, r) => acc + r.count, 0)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 text-xs text-[#F35F03] font-semibold">
                <span>View all</span>
                <ChevronRight className="w-4 h-4" />
              </div>
            </div>
          )}

          {/* 3. READ BY Section (Seamless List) */}
          <div className="border-b border-white/[0.08]">
            <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCheck className="w-4 h-4 text-[#53bdeb]" />
                <span className="text-xs font-bold text-[#53bdeb] uppercase tracking-wider">
                  Read by
                </span>
              </div>
              <span className="text-xs font-bold text-[#53bdeb]">
                {readMembers.length}
              </span>
            </div>

            {readMembers.length === 0 ? (
              <div className="px-4 sm:px-5 py-3 text-xs text-zinc-500 italic">
                Not read by anyone yet
              </div>
            ) : (
              <div className="divide-y divide-white/[0.04]">
                {readMembers.map(member => {
                  const isMe = member.id === currentUser?.id;
                  const displayName = isMe
                    ? "You"
                    : member.ign || member.username || member.full_name || "Member";
                  const avatarSrc = member.avatar_url;

                  return (
                    <div 
                      key={member.id} 
                      className="px-4 sm:px-5 py-3 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1 mr-3">
                        <Avatar className="w-10 h-10 border border-white/10 overflow-hidden shrink-0">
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
                            {isMe && (
                              <span className="bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider">
                                You
                              </span>
                            )}
                          </div>
                          {!isMe && member.username && (
                            <span className="text-xs text-zinc-400 truncate block mt-0.5">
                              @{member.username}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-[#53bdeb] font-medium shrink-0">
                        <CheckCheck className="w-4 h-4" />
                        <span>Read</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. DELIVERED TO Section (Seamless List) */}
          <div>
            <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCheck className="w-4 h-4 text-zinc-400" />
                <span className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
                  Delivered to
                </span>
              </div>
              <span className="text-xs font-bold text-zinc-400">
                {deliveredMembers.length}
              </span>
            </div>

            {deliveredMembers.length === 0 ? (
              <div className="px-4 sm:px-5 py-3 text-xs text-zinc-500 italic">
                {readMembers.length > 0 ? "Read by everyone" : "Delivered"}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.04]">
                {deliveredMembers.map(member => {
                  const isMe = member.id === currentUser?.id;
                  const displayName = isMe
                    ? "You"
                    : member.ign || member.username || member.full_name || "Member";
                  const avatarSrc = member.avatar_url;

                  return (
                    <div 
                      key={member.id} 
                      className="px-4 sm:px-5 py-3 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1 mr-3">
                        <Avatar className="w-10 h-10 border border-white/10 overflow-hidden shrink-0">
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
                            {isMe && (
                              <span className="bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider">
                                You
                              </span>
                            )}
                          </div>
                          {!isMe && member.username && (
                            <span className="text-xs text-zinc-400 truncate block mt-0.5">
                              @{member.username}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-zinc-400 font-medium shrink-0">
                        <CheckCheck className="w-4 h-4" />
                        <span>Delivered</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

        </div>
      </SheetContent>
    </Sheet>
  );
}
