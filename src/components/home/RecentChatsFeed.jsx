import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from '@/lib/supabaseClient';
import { MessageSquare, ChevronRight, ChevronLeft, X } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DirectChatWrapper } from "@/components/profile/v2/MessagesDrawer";
import { prefetchChatMessages } from "@/lib/prefetchEngine";
import { User } from "@/api/entities";
import { useHideBottomNav } from "@/utils/bottomNavManager";
import { isUserOnline } from "@/lib/utils";
import { useRegisterBackHandler } from "@/lib/backNavigation";

const getTimeAgo = (timestamp) => {
  if (!timestamp) return "";
  const now = Date.now();
  const time = new Date(timestamp).getTime();
  if (isNaN(time)) return "";
  const diffSec = Math.floor((now - time) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
};

const formatMessageText = (msg) => {
  if (!msg) return "";
  if (typeof msg !== "string") return "New message";
  const lower = msg.toLowerCase();
  if (lower.includes('this message was deleted') || lower.includes('you deleted this message') || lower.includes('message deleted') || lower.includes('removed by admin') || msg.includes('🚫')) {
    return '🚫 This message was deleted';
  }
  if (msg.startsWith("https://res.cloudinary.com/") || msg.startsWith("https://d3chx8gzg76fvd.cloudfront.net/")) {
    if (msg.includes("/image/") || /.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(msg)) return "🖼️ Photo";
    if (msg.includes("/video/") || /.(mp4|mov|webm|m4v)($|\?|::)/i.test(msg)) return "🎥 Video";
    if (msg.includes("/raw/") || /.(pdf|doc|docx|zip)($|\?|::)/i.test(msg)) return "📄 Document";
    return "📎 Media";
  }
  if (msg.includes('::')) {
    if (/.(jpe?g|png|webp|gif)/i.test(msg)) return "🖼️ Photo";
    if (/.(mp4|mov|webm)/i.test(msg)) return "🎥 Video";
    return "📄 Document";
  }
  return msg;
};

// Module-level persistent cache for 0ms instantaneous render on route returns
// Storing up to 3 recent chats with user verification
let memoryRecentChatCache = null;
const globalUserCache = new Map();
try {
  const local = localStorage.getItem("bh_latest_recent_chats_v3");
  if (local) {
    memoryRecentChatCache = JSON.parse(local);
    if (memoryRecentChatCache?.chats && Array.isArray(memoryRecentChatCache.chats)) {
      memoryRecentChatCache.chats.forEach(c => {
        if (c.otherUserId && c.dp) {
          globalUserCache.set(c.otherUserId, {
            data: { id: c.otherUserId, ign: c.title, avatar_url: c.dp },
            _cachedAt: Date.now()
          });
        }
      });
    }
  }
} catch (e) {}

export default function RecentChatsFeed({ user: propUser, initialChats = null }) {
  const { user: authUser } = useAuth();
  const [user, setUser] = useState(propUser || authUser || null);

  useEffect(() => {
    if (propUser?.id) {
      setUser(propUser);
    } else if (authUser?.id) {
      setUser(authUser);
    } else {
      User.me().then((u) => {
        if (u?.id) setUser(u);
      }).catch(() => {});
    }
  }, [propUser, authUser]);

  const activeUser = propUser || authUser || user;

  const navigate = useNavigate();
  const [recentChats, setRecentChats] = useState(() => {
    if (initialChats && Array.isArray(initialChats) && initialChats.length > 0) {
      return initialChats.slice(0, 3);
    }
    if (memoryRecentChatCache?.chats && Array.isArray(memoryRecentChatCache.chats)) {
      if (!user?.id || memoryRecentChatCache.forUserId === user.id) {
        return memoryRecentChatCache.chats.slice(0, 3);
      }
    }
    return [];
  });
  const [loading, setLoading] = useState(() => {
    if (initialChats && Array.isArray(initialChats) && initialChats.length > 0) return false;
    if (memoryRecentChatCache?.chats && memoryRecentChatCache.chats.length > 0) {
      if (!user?.id || memoryRecentChatCache.forUserId === user.id) {
        return false;
      }
    }
    return true;
  });

  const currentChatsRef = useRef(recentChats);
  useEffect(() => {
    currentChatsRef.current = recentChats;
  }, [recentChats]);

  useEffect(() => {
    if (initialChats && Array.isArray(initialChats) && initialChats.length > 0) {
      const top3 = initialChats.slice(0, 3);
      const currIds = (currentChatsRef.current || []).map(c => `${c.id}_${c.rawTime}`).join(',');
      const newIds = top3.map(c => `${c.id}_${c.rawTime}`).join(',');
      if (currIds !== newIds) {
        setRecentChats(top3);
        currentChatsRef.current = top3;
        setLoading(false);
      }
    }
  }, [initialChats]);
  const [activeRecipient, setActiveRecipient] = useState(null);
  const [isChatReady, setIsChatReady] = useState(false);

  useEffect(() => {
    if (activeRecipient) {
      setIsChatReady(true);
    } else {
      setIsChatReady(false);
    }
  }, [activeRecipient]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [typingMap, setTypingMap] = useState({});

  useEffect(() => {
    const handleTyping = (e) => {
      const { userId, isTyping } = e.detail || {};
      if (!userId) return;
      const sId = String(userId);
      setTypingMap(prev => {
        if (isTyping) {
          return { ...prev, [sId]: true };
        } else {
          const next = { ...prev };
          delete next[sId];
          return next;
        }
      });
      if (isTyping) {
        setTimeout(() => {
          setTypingMap(prev => {
            const next = { ...prev };
            delete next[sId];
            return next;
          });
        }, 4000);
      }
    };
    window.addEventListener('bh_user_typing', handleTyping);
    return () => window.removeEventListener('bh_user_typing', handleTyping);
  }, []);

  const sliderRef = useRef(null);
  const isPointerDownRef = useRef(false);
  const hasMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartTimeRef = useRef(0);

  // Manage hide-bottom-nav via reference counting for full immersion and preventing layout overlap while chatting
  useHideBottomNav(Boolean(activeRecipient), "recent-chats-active-recipient");

  const currentUserId = activeUser?.id;

  useEffect(() => {
    if (!currentUserId) {
      setLoading(false);
      return;
    }

    const unsubscribes = [];
    const rawDocsMap = new Map();
    const userCache = new Map();
    let isProcessing = false;
    let pendingEvaluation = false;
    let debounceTimer = null;
    let isMounted = true;

    const fetchUserInfo = async (userId) => {
      if (!userId) return null;
      const cached = userCache.get(userId) || globalUserCache.get(userId);
      if (cached && Date.now() - cached._cachedAt < 120000) return cached.data;
      try {
        const { data: uData } = await supabase
          .from('users')
          .select('id,ign,full_name,avatar_url,activity_status,last_active')
          .eq('id', userId)
          .maybeSingle();
        if (uData) {
          userCache.set(userId, { data: uData, _cachedAt: Date.now() });
          globalUserCache.set(userId, { data: uData, _cachedAt: Date.now() });
          return uData;
        }
      } catch (e) {}
      return cached?.data || null;
    };

    const evaluateLatestChat = async () => {
      if (!isMounted) return;
      if (isProcessing) {
        pendingEvaluation = true;
        return;
      }
      isProcessing = true;
      pendingEvaluation = false;

      try {
        const allRaw = Array.from(rawDocsMap.values()).filter(
          (d) => d && d.last_message && d.last_message_timestamp
        );

        if (allRaw.length === 0) {
          if (isMounted) {
            setRecentChats([]);
            setLoading(false);
            memoryRecentChatCache = null;
            try {
              localStorage.removeItem("bh_latest_recent_chat_v2");
            } catch (e) {}
          }
          return;
        }

        // Sort all candidate chats strictly by latest message timestamp DESCENDING
        allRaw.sort((a, b) => {
          const timeA = new Date(a.last_message_timestamp || 0).getTime();
          const timeB = new Date(b.last_message_timestamp || 0).getTime();
          return timeB - timeA;
        });

        // Max 3 recent chats as requested by the user
        const topCandidates = allRaw.slice(0, 3);
        const processedResults = await Promise.all(
          topCandidates.map(async (raw) => {
            const latestTime = raw.last_message_timestamp;
            const participants = raw.participants || [];
            let otherUserId = participants.find((id) => id !== currentUserId);
            if (!otherUserId && raw.id.startsWith("direct_")) {
              const parts = raw.id.replace("direct_", "").split("_");
              otherUserId = parts.find((id) => id !== currentUserId);
            }
            if (!otherUserId) return null;

            const otherUser = await fetchUserInfo(otherUserId);
            if (!isMounted) return null;

            const existingChat = (currentChatsRef.current || []).find(c => c.otherUserId === otherUserId || c.id === raw.id);
            const friendName = (otherUser?.ign || otherUser?.full_name || raw.last_sender_name || existingChat?.title || "Friend").trim();
            
            // WhatsApp-Standard Persistent Avatar: Never replace a known user photo with a fallback identicon
            let friendAvatar = otherUser?.avatar_url;
            if (!friendAvatar || friendAvatar.includes('dicebear')) {
              if (existingChat?.dp && !existingChat.dp.includes('dicebear')) {
                friendAvatar = existingChat.dp;
              } else {
                friendAvatar = friendAvatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${otherUserId}`;
              }
            }
            const isOnline = isUserOnline(otherUser);

            const lastMsg = formatMessageText(raw.last_message);
            const lastSender = raw.last_sender_name === (activeUser?.ign || activeUser?.full_name) ? "You" : friendName;

            const unreadCount = raw[`unread_count_${currentUserId}`] || 0;
            const isUnread = unreadCount > 0;

            const recipientUser = otherUser || {
              id: otherUserId,
              ign: friendName,
              full_name: otherUser?.full_name || friendName,
              avatar_url: friendAvatar,
              activity_status: otherUser?.activity_status || (isOnline ? "Online" : "Offline")
            };

            return {
              id: raw.id,
              otherUserId,
              title: friendName,
              dp: friendAvatar,
              isOnline,
              lastMessage: lastMsg,
              lastSender,
              rawTime: latestTime,
              timeAgo: getTimeAgo(latestTime),
              isUnread,
              recipientUser
            };
          })
        );
        const processed = processedResults.filter(Boolean);

        if (isMounted) {
          const currIds = (currentChatsRef.current || []).map(c => `${c.id}_${c.rawTime}_${c.isUnread}`).join(',');
          const newIds = processed.map(c => `${c.id}_${c.rawTime}_${c.isUnread}`).join(',');
          if (currIds !== newIds) {
            setRecentChats(processed);
            currentChatsRef.current = processed;
            setLoading(false);

            memoryRecentChatCache = { forUserId: currentUserId, chats: processed };
            try {
              localStorage.setItem("bh_latest_recent_chats_v3", JSON.stringify(memoryRecentChatCache));
            } catch (e) {}
          } else {
            setLoading(false);
          }
        }
      } catch (err) {
        console.error("evaluateLatestChat error:", err);
        if (isMounted) setLoading(false);
      } finally {
        isProcessing = false;
        if (pendingEvaluation && isMounted) {
          evaluateLatestChat();
        }
      }
    };

    const scheduleEvaluation = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        evaluateLatestChat();
      }, 150);
    };

    // 1. Initial direct_chats fetch from Supabase
    const fetchDirectChats = async () => {
      try {
        const orConditions = `id.ilike.%${currentUserId}%,participants.cs.["${currentUserId}"]`;
        const { data, error } = await supabase
          .from('direct_chats')
          .select('*')
          .or(orConditions)
          .order('last_message_timestamp', { ascending: false })
          .limit(10);

        if (data && isMounted) {
          data.forEach((row) => {
            if (row && row.last_message && row.last_message_timestamp) {
              rawDocsMap.set(row.id, row);
            }
          });
          scheduleEvaluation();
        }
      } catch (e) {
        console.error("fetchDirectChats error:", e);
      }
    };
    fetchDirectChats();

    // 2. Realtime Postgres changes subscription on direct_chats
    const realtimeChannel = supabase
      .channel(`home_recent_chats_${currentUserId}_${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'direct_chats' },
        (payload) => {
          const row = payload.new || payload.old;
          if (!row) return;
          const participants = row.participants || [];
          const isParticipant = participants.includes(currentUserId) || (row.id && row.id.includes(currentUserId));
          if (!isParticipant) return;

          if (payload.eventType === 'DELETE') {
            rawDocsMap.delete(row.id);
          } else if (row.last_message && row.last_message_timestamp) {
            rawDocsMap.set(row.id, row);
          }
          scheduleEvaluation();
        }
      )
      .subscribe();

    unsubscribes.push(() => {
      supabase.removeChannel(realtimeChannel);
    });

    // 3. Instant 0ms window event listeners
    const handleIncomingMessage = (e) => {
      const msg = e.detail;
      if (!msg) return;
      const targetChatId = msg.group_id;
      if (!targetChatId || !targetChatId.startsWith('direct_')) return;
      if (!targetChatId.includes(currentUserId)) return;

      const existing = rawDocsMap.get(targetChatId) || { id: targetChatId };
      const updated = {
        ...existing,
        id: targetChatId,
        last_message: msg.message || (msg.media_url ? '📎 Media' : 'New message'),
        last_message_timestamp: msg.created_at || new Date().toISOString(),
        last_sender_id: msg.user_id,
        last_sender_name: msg.user_ign || msg.username || 'Friend',
        participants: existing.participants || [currentUserId, msg.user_id],
        [`unread_count_${currentUserId}`]: (existing[`unread_count_${currentUserId}`] || 0) + (msg.user_id === currentUserId ? 0 : 1)
      };
      rawDocsMap.set(targetChatId, updated);
      scheduleEvaluation();
    };

    const handleDirectChatUpdated = (e) => {
      const chat = e.detail;
      if (!chat || !chat.id) return;
      const isPart = (chat.participants || []).includes(currentUserId) || chat.id.includes(currentUserId);
      if (isPart && chat.last_message && chat.last_message_timestamp) {
        rawDocsMap.set(chat.id, chat);
        scheduleEvaluation();
      }
    };

    const handleMessageSent = (e) => {
      const detail = e.detail;
      if (!detail) return;
      const targetChatId = detail.chatId || detail.groupId || detail.group_id;
      if (!targetChatId || !targetChatId.startsWith('direct_')) return;
      const existing = rawDocsMap.get(targetChatId) || { id: targetChatId };
      const updated = {
        ...existing,
        id: targetChatId,
        last_message: detail.message || 'New message',
        last_message_timestamp: detail.timestamp || new Date().toISOString(),
        last_sender_id: currentUserId,
        last_sender_name: activeUser?.ign || activeUser?.full_name || 'You',
        participants: existing.participants || [currentUserId]
      };
      rawDocsMap.set(targetChatId, updated);
      scheduleEvaluation();
    };

    const handleChatRead = (e) => {
      const { chatId } = e.detail || {};
      if (chatId && rawDocsMap.has(chatId)) {
        const existing = rawDocsMap.get(chatId);
        existing[`unread_count_${currentUserId}`] = 0;
        rawDocsMap.set(chatId, { ...existing });
        scheduleEvaluation();
      }
    };

    window.addEventListener('bh_incoming_message', handleIncomingMessage);
    window.addEventListener('bh_direct_chat_updated', handleDirectChatUpdated);
    window.addEventListener('bh_message_sent', handleMessageSent);
    window.addEventListener('chatRead', handleChatRead);

    unsubscribes.push(() => {
      window.removeEventListener('bh_incoming_message', handleIncomingMessage);
      window.removeEventListener('bh_direct_chat_updated', handleDirectChatUpdated);
      window.removeEventListener('bh_message_sent', handleMessageSent);
      window.removeEventListener('chatRead', handleChatRead);
    });

    return () => {
      isMounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubscribes.forEach((unsub) => {
        try {
          unsub();
        } catch (e) {}
      });
    };
  }, [currentUserId]);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && activeRecipient) {
        handleCloseChat();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeRecipient]);

  // Handle Android Hardware Back Button to close chat
  useEffect(() => {
    if (!activeRecipient) return;
    let removeListener = null;
    const setupBack = async () => {
      try {
        const { App } = await import('@capacitor/app');
        const handle = await App.addListener('backButton', () => {
          handleCloseChat();
        });
        removeListener = handle.remove;
      } catch (_) {}
    };
    setupBack();
    return () => {
      if (removeListener) removeListener();
    };
  }, [activeRecipient]);

  const handleOpenChat = (chat) => {
    if (!chat) return;
    if (chat.id) prefetchChatMessages(chat.id);

    const currUser = activeUser;

    let otherId = chat.recipientUser?.id || chat.otherUserId;
    if (!otherId && chat.id?.startsWith("direct_")) {
      const parts = chat.id.replace("direct_", "").split("_");
      otherId = parts.find((id) => id !== currUser?.id) || parts[0];
    }

    if (activeRecipient && activeRecipient.id === otherId) return;

    const recipient = {
      id: otherId,
      ign: chat.recipientUser?.ign || chat.title || "Friend",
      full_name: chat.recipientUser?.full_name || chat.title || "Friend",
      avatar_url: chat.recipientUser?.avatar_url || chat.dp || "",
      activity_status: chat.recipientUser?.activity_status || (chat.isOnline ? "Online" : "Offline"),
      ...(chat.recipientUser || {})
    };

    if (!recipient.id) {
      recipient.id = otherId;
    }

    setActiveRecipient(recipient);
  };

  const handleCloseChat = () => {
    const currUser = activeUser;
    if (activeRecipient?.id && currUser?.id) {
      const chatId = `direct_${[currUser.id, activeRecipient.id].sort().join("_")}`;
      try {
        localStorage.setItem(`chat_read_${chatId}`, Date.now().toString());
        window.dispatchEvent(new CustomEvent("chatRead", { detail: { chatId } }));
      } catch (e) {}
    }
    setActiveRecipient(null);
  };

  useRegisterBackHandler(Boolean(activeRecipient), () => handleCloseChat());

  // Keep currentIndex bounded if recentChats list changes
  useEffect(() => {
    if (recentChats.length > 0 && currentIndex >= recentChats.length) {
      setCurrentIndex(recentChats.length - 1);
    }
  }, [recentChats.length, currentIndex]);

  const handlePointerDown = (e) => {
    if (recentChats.length <= 1) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    isPointerDownRef.current = true;
    hasMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartTimeRef.current = Date.now();
    setIsDragging(true);
    setDragOffset(0);
  };

  const handlePointerMove = (e) => {
    if (!isPointerDownRef.current) return;
    const deltaX = e.clientX - dragStartXRef.current;
    if (Math.abs(deltaX) > 15) {
      hasMovedRef.current = true;
    }

    let offset = deltaX;
    if (
      (currentIndex === 0 && deltaX > 0) ||
      (currentIndex === recentChats.length - 1 && deltaX < 0)
    ) {
      offset = deltaX * 0.25;
    }
    setDragOffset(offset);
  };

  const handlePointerUp = (e) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    setIsDragging(false);

    const deltaX = e.clientX - dragStartXRef.current;
    const deltaTime = Math.max(Date.now() - dragStartTimeRef.current, 1);
    const velocity = Math.abs(deltaX) / deltaTime;

    const isSwipe = Math.abs(deltaX) > 35 || velocity > 0.25;

    if (isSwipe && deltaX < 0 && currentIndex < recentChats.length - 1) {
      setCurrentIndex((prev) => prev + 1);
      hasMovedRef.current = true;
    } else if (isSwipe && deltaX > 0 && currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
      hasMovedRef.current = true;
    }

    setDragOffset(0);
    setTimeout(() => {
      hasMovedRef.current = false;
    }, 100);
  };

  const handlePointerCancel = () => {
    isPointerDownRef.current = false;
    setIsDragging(false);
    setDragOffset(0);
    setTimeout(() => {
      hasMovedRef.current = false;
    }, 100);
  };

  const handleCardClick = (chat) => {
    if (hasMovedRef.current) return;
    handleOpenChat(chat);
  };

  // If initial load and no cached item, show fixed-height skeleton to prevent layout jumps
  if (loading && recentChats.length === 0) {
    return (
      <section className="px-1.5 sm:px-4 max-w-7xl mx-auto mb-7 space-y-2.5">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-orange-500/40" />
          <div className="h-3 w-28 rounded bh-shimmer" />
        </div>
        <div className="border-y border-white/[0.08] py-2">
          <div className="h-12 rounded-xl bh-shimmer" />
        </div>
      </section>
    );
  }

  // If loaded and genuinely no chats, do not render empty space
  if (!loading && recentChats.length === 0) {
    return null;
  }

  return (
    <section className="px-1.5 sm:px-4 max-w-7xl mx-auto mb-3.5 space-y-2.5">
      {/* Section Header */}
      <div className="flex items-center gap-2">
        <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
        <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">
          Recent Message
        </h2>
      </div>

      {/* Direct Messages Slider (Max 3, 1 Box at a time) with Sleek Hairline Separation on Top & Bottom */}
      {recentChats.length > 0 && (
        <div
          ref={sliderRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          className="relative overflow-hidden select-none touch-pan-y cursor-grab active:cursor-grabbing border-y border-white/[0.08] py-2.5 sm:py-3"
          style={{ touchAction: "pan-y" }}
        >
          <div
            className="flex w-full"
            style={{
              transform: `translateX(calc(-${currentIndex * 100}% + ${dragOffset}px))`,
              transition: isDragging ? "none" : "transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)",
              willChange: "transform"
            }}
          >
            {recentChats.map((chat) => (
              <div
                key={chat.id}
                className="w-full shrink-0 flex-none"
              >
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardClick(chat);
                  }}
                  onPointerEnter={() => { if (chat.id) prefetchChatMessages(chat.id); }}
                  onTouchStart={() => { if (chat.id) prefetchChatMessages(chat.id); }}
                  className="bg-transparent py-1 px-1.5 sm:px-2 flex items-center justify-between gap-3 group cursor-pointer select-none h-full"
                >
                  {/* Left: Avatar with Online Indicator */}
                  <div className="relative shrink-0">
                    <Avatar className="w-11 h-11 rounded-full border border-white/10 bg-zinc-900 pointer-events-none">
                      <AvatarImage src={chat.dp} className="object-cover" />
                      <AvatarFallback className="bg-zinc-900 text-[#F35F03] font-bold text-xs rounded-full">
                        {chat.title?.substring(0, 2).toUpperCase() || "FR"}
                      </AvatarFallback>
                    </Avatar>
                    {chat.isOnline && (
                      <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-black block shrink-0" />
                    )}
                  </div>

                  {/* Middle: Name & Last Message Snippet */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <h3 className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-[#F35F03] transition-colors">
                        {chat.title}
                      </h3>
                    </div>
                    {typingMap[chat.otherUserId] ? (
                      <p className="text-[11px] text-[#25d366] font-semibold flex items-center gap-1.5 animate-pulse">
                        <span className="flex gap-0.5 items-center">
                          <span className="w-1.5 h-1.5 bg-[#25d366] rounded-full animate-bounce [animation-delay:-0.3s]" />
                          <span className="w-1.5 h-1.5 bg-[#25d366] rounded-full animate-bounce [animation-delay:-0.15s]" />
                          <span className="w-1.5 h-1.5 bg-[#25d366] rounded-full animate-bounce" />
                        </span>
                        <span>typing...</span>
                      </p>
                    ) : (
                      <p className="text-[11px] text-zinc-400 truncate">
                        {chat.lastSender && (
                          <span className="text-zinc-300 font-medium">{chat.lastSender}: </span>
                        )}
                        <span>{chat.lastMessage}</span>
                      </p>
                    )}
                  </div>

                  {/* Right: Timestamp & Indicator */}
                  <div className="flex flex-col items-end justify-center gap-1.5 shrink-0 pr-1 py-0.5">
                    <span className="text-[10px] text-zinc-500 font-medium whitespace-nowrap leading-none">
                      {chat.timeAgo}
                    </span>
                    {chat.isUnread ? (
                      <div className="flex items-center justify-center p-0.5">
                        <span className="block w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.85)] animate-pulse shrink-0" />
                      </div>
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-300 transition-colors" />
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* High-Performance Smooth Native Chat Drawer (Portaled to document.body for zero clipping/jitter) */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {activeRecipient && (
              <div 
                className="fixed inset-0 h-full w-full z-[1000] pointer-events-auto flex justify-end overflow-hidden"
                style={{ contain: "strict", isolation: "isolate" }}
              >
                {/* Backdrop Fade */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  onClick={handleCloseChat}
                  className="fixed inset-0 bg-black/85"
                />

                {/* Sliding Drawer Container with GPU Acceleration */}
                <motion.div
                  initial={{ x: "100%" }}
                  animate={{ x: 0 }}
                  exit={{ x: "100%" }}
                  transition={{
                    type: "tween",
                    ease: [0.16, 1, 0.3, 1], // iOS/Android native smooth cubic-bezier
                    duration: 0.22
                  }}
                  style={{ willChange: "transform", WebkitBackfaceVisibility: "hidden", backfaceVisibility: "hidden" }}
                  className="relative z-10 w-full sm:w-[500px] md:w-[600px] h-full bg-black border-l border-white/10 shadow-2xl flex flex-col overflow-hidden"
                >
                  {activeUser?.id && isChatReady ? (
                    <DirectChatWrapper
                      user={activeUser}
                      recipient={activeRecipient}
                      onClose={handleCloseChat}
                    />
                  ) : (
                    <div className="flex flex-col h-full bg-black items-center justify-center p-4">
                      <div className="w-6 h-6 border-2 border-orange-500/20 border-t-orange-500 rounded-full animate-spin" />
                    </div>
                  )}
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </section>
  );
}
