import React, { useState, useEffect, useMemo } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { 
  Search, ArrowLeft, Check, Send, Users, X, MessageSquare
} from "lucide-react";
import { supabase } from '@/lib/supabaseClient';
import { db } from '@/lib/supabaseAdapter';
import { doc, setDoc, increment } from '@/lib/supabaseAdapter';
import { GroupChatMessage as GroupChatMessageEntity } from "@/api/entities";
import { toast } from "sonner";
import { useRegisterBackHandler } from "@/lib/backNavigation";

export default function ForwardModal({
  isOpen,
  onClose,
  currentUser,
  forwardData, // { text, mediaUrl, mediaType, messages }
  availableChats = [],
  groups = [],
  onForwardSuccess
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedChats, setSelectedChats] = useState([]);
  const [sending, setSending] = useState(false);
  const [loadedGroups, setLoadedGroups] = useState([]);

  useRegisterBackHandler(Boolean(isOpen), onClose);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedChats([]);
    setSearchQuery("");
  }, [isOpen]);

  // Fetch / Sync groups from Supabase for guaranteed up-to-date group list
  useEffect(() => {
    if (!isOpen || !currentUser) return;

    let isMounted = true;
    const fetchGroups = async () => {
      try {
        const uId = currentUser.id;
        const uAuthId = currentUser.auth_id;
        const myIds = [uId, uAuthId].filter(Boolean);

        const { data, error } = await supabase
          .from('user_groups')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data) && isMounted) {
          const deletedKey = `bh_deleted_groups_${uId}`;
          const exitedKey = `bh_exited_groups_${uId}`;
          const deletedIds = new Set(JSON.parse(localStorage.getItem(deletedKey) || '[]'));
          const exitedIds = new Set(JSON.parse(localStorage.getItem(exitedKey) || '[]'));

          const filtered = data.filter(g => {
            if (!g || !g.id) return false;
            if (deletedIds.has(g.id) || exitedIds.has(g.id)) return false;
            const members = Array.isArray(g.members) ? g.members : [];
            const admins = Array.isArray(g.admins) ? g.admins : [];
            return (
              members.some(m => myIds.includes(m)) ||
              admins.some(a => myIds.includes(a)) ||
              myIds.includes(g.admin_id)
            );
          });

          setLoadedGroups(filtered);
        }
      } catch (e) {
        console.warn("ForwardModal group fetch error:", e);
      }
    };

    fetchGroups();
    return () => { isMounted = false; };
  }, [isOpen, currentUser]);

  // Instantly map existing groups & chat list with ZERO loading delay
  const allChats = useMemo(() => {
    if (!isOpen || !currentUser) return [];

    const list = [];
    const seenIds = new Set();

    // 1. Groups (from props or direct Supabase fetch)
    const combinedGroups = (groups && groups.length > 0) ? groups : loadedGroups;
    combinedGroups.forEach(g => {
      if (!g || !g.id || seenIds.has(g.id)) return;
      seenIds.add(g.id);

      let lastMsg = g.last_message || "";
      if (lastMsg && typeof lastMsg === "string") {
        if (lastMsg.includes("::")) lastMsg = "📎 Media";
        else if (lastMsg.startsWith("http")) lastMsg = "🔗 Link";
      }

      const memberCount = Array.isArray(g.members) ? g.members.length : 0;
      const subtitle = lastMsg || (memberCount > 0 ? `${memberCount} members` : "Group");

      list.push({
        id: g.id,
        name: g.name || "Group",
        avatar: g.dp || g.banner || g.avatar_url || null,
        subtitle: subtitle,
        type: "group",
        isGroup: true,
        lastTime: g.last_message_timestamp ? new Date(g.last_message_timestamp).getTime() : 0
      });
    });

    // 2. Direct Chats & Friends
    const sourceList = (availableChats && availableChats.length > 0)
      ? availableChats 
      : (typeof window !== "undefined" && window.__MESSAGES_DRAWER_CHATS__ && window.__MESSAGES_DRAWER_CHATS__.length > 0)
        ? window.__MESSAGES_DRAWER_CHATS__
        : [];

    sourceList.forEach(item => {
      const other = item.otherUser || item.user || item;
      const targetId = item.friendId || other?.id || item.id;
      if (!targetId || seenIds.has(targetId)) return;
      seenIds.add(targetId);

      const sortedIds = [currentUser.id, targetId].sort();
      const directChatId = item.chatId || `direct_${sortedIds[0]}_${sortedIds[1]}`;

      let lastMsgText = item.lastMessage || "";
      if (lastMsgText && typeof lastMsgText === "string") {
        if (lastMsgText.includes("::")) lastMsgText = "📎 Media";
        else if (lastMsgText.startsWith("http")) lastMsgText = "🔗 Link";
      }

      list.push({
        id: directChatId,
        recipientId: targetId,
        name: other.ign || other.full_name || other.username || item.rel?.friend_ign || "Player",
        avatar: other.avatar_url || item.rel?.friend_avatar || item.avatar || null,
        subtitle: lastMsgText || (other.role === "admin" ? "Admin" : (other.activity_status || "Tap to forward")),
        type: "direct",
        isGroup: false,
        lastTime: item.lastMessageTime ? new Date(item.lastMessageTime).getTime() : 0
      });
    });

    // Sort: Groups with recent messages first, then recent direct chats
    return list.sort((a, b) => (b.lastTime || 0) - (a.lastTime || 0));
  }, [isOpen, currentUser?.id, availableChats, groups, loadedGroups]);

  // Multi-select toggle (Max 5 chats limit like WhatsApp)
  const toggleSelectChat = (chat) => {
    setSelectedChats(prev => {
      const exists = prev.some(c => c.id === chat.id);
      if (exists) {
        return prev.filter(c => c.id !== chat.id);
      } else {
        if (prev.length >= 5) {
          toast.error("You can only forward to up to 5 chats");
          return prev;
        }
        return [...prev, chat];
      }
    });
  };

  // Send Forward to all selected chats & groups
  const handleSendForward = async () => {
    if (selectedChats.length === 0 || sending || !currentUser) return;
    setSending(true);

    try {
      let messagesToSend = [];
      if (forwardData?.messages && forwardData.messages.length > 0) {
        messagesToSend = forwardData.messages.map(m => ({
          text: m.message || "",
          type: m.message_type || "text"
        }));
      } else if (forwardData?.mediaUrl) {
        messagesToSend = [{
          text: forwardData.mediaUrl,
          type: forwardData.mediaType || "image"
        }];
      } else if (forwardData?.text) {
        messagesToSend = [{
          text: forwardData.text,
          type: forwardData.mediaType || "text"
        }];
      }

      if (messagesToSend.length === 0) {
        toast.error("No content to forward");
        setSending(false);
        return;
      }

      const selectedCopy = [...selectedChats];
      const targetNames = selectedCopy.length === 1 
        ? selectedCopy[0].name 
        : `${selectedCopy.length} chats`;

      // 1. Instantly return user to current chat
      if (onForwardSuccess) onForwardSuccess();
      onClose();

      // 2. High-speed parallel sending
      const forwardPromises = selectedCopy.map(async (chat) => {
        for (const item of messagesToSend) {
          if (!item.text && !item.type) continue;
          
          const nowIso = new Date().toISOString();
          const forwardMsgPayload = {
            id: `fwd_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            group_id: chat.id,
            user_id: currentUser.id,
            username: currentUser.full_name || currentUser.ign || "Player",
            user_ign: currentUser.ign || currentUser.full_name || "Player",
            avatar_url: currentUser.avatar_url || "",
            sender_email: currentUser.email || "",
            sender_role: currentUser.role || "user",
            message: item.text,
            message_type: item.type,
            is_deleted: false,
            is_pinned: false,
            is_read: false,
            is_forwarded: true,
            reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] },
            created_at: nowIso
          };

          // Primary: Direct Supabase insert
          const { error: insErr } = await supabase
            .from('group_chat_messages')
            .insert(forwardMsgPayload);

          if (insErr) {
            console.warn("Supabase insert error, trying entity fallback:", insErr);
            await GroupChatMessageEntity.create(forwardMsgPayload).catch(() => {});
          }

          let displayPreview = item.text.substring(0, 50);
          if (item.type === 'image') displayPreview = '📷 Photo';
          else if (item.type === 'video') displayPreview = '🎥 Video';
          else if (item.type === 'audio') displayPreview = '🎵 Voice message';
          else if (item.type === 'document' || item.type === 'file') displayPreview = '📄 Document';

          // If forwarding to a GROUP: update user_groups last message
          if (chat.isGroup) {
            try {
              await supabase
                .from('user_groups')
                .update({
                  last_message: displayPreview,
                  last_message_timestamp: nowIso,
                  last_message_sender: currentUser.ign || currentUser.full_name || "Player"
                })
                .eq('id', chat.id);
            } catch (grpErr) {
              console.warn("Failed to update user_groups last_message:", grpErr);
            }
          }
          // If forwarding to a DIRECT CHAT: update direct_chats
          else if (chat.type === "direct" && chat.recipientId) {
            try {
              // Supabase direct_chats update
              await supabase
                .from('direct_chats')
                .update({
                  last_message: displayPreview,
                  last_message_time: nowIso,
                  last_sender_id: currentUser.id
                })
                .eq('id', chat.id);

              // Firebase direct_chats update (for legacy listeners)
              const chatRef = doc(db, "direct_chats", chat.id);
              await setDoc(chatRef, {
                participants: [currentUser.id, chat.recipientId],
                [`unread_count_${chat.recipientId}`]: increment(1),
                last_message: displayPreview,
                last_message_timestamp: nowIso,
                last_sender_name: currentUser.ign || currentUser.full_name || "Player"
              }, { merge: true });
            } catch (e) {
              console.warn("Failed to update direct_chats document:", e);
            }
          }
        }
      });

      await Promise.all(forwardPromises);

      toast.success(`✓ Forwarded to ${targetNames}`, {
        duration: 3500
      });
    } catch (err) {
      console.error("Forwarding failed:", err);
      toast.error("Failed to forward message");
    } finally {
      setSending(false);
    }
  };

  if (!isOpen) return null;

  const filteredChats = allChats.filter(c => 
    c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (c.subtitle && c.subtitle.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const groupChats = filteredChats.filter(c => c.isGroup);
  const directChats = filteredChats.filter(c => !c.isGroup);

  return (
    <div 
      className="fixed inset-0 z-[2147483640] bg-[#0b0c10] text-white flex flex-col overflow-hidden select-none animate-in slide-in-from-right-full duration-150"
      style={{ pointerEvents: 'auto' }}
      onTouchStart={e => e.stopPropagation()}
      onTouchMove={e => e.stopPropagation()}
      onTouchEnd={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
    >
      {/* ── WhatsApp Standard Header ── */}
      <div className="px-4 py-3 sm:px-6 bg-[#0e0f15] border-b border-white/[0.08] flex items-center justify-between shrink-0 shadow-sm">
        <div className="flex items-center gap-3">
          <button 
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-all active:scale-95 cursor-pointer"
            title="Back to chat"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h3 className="font-bold text-base text-white leading-tight">
              Forward to...
            </h3>
          </div>
        </div>
      </div>

      {/* ── Search Bar ── */}
      <div className="p-3 px-4 border-b border-white/5 bg-[#12131a] shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search groups or contacts..."
            className="pl-9 pr-8 bg-[#181a24] border-white/10 text-white placeholder-zinc-500 text-sm h-10 rounded-full focus:border-orange-500/50"
          />
          {searchQuery && (
            <button 
              type="button" 
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* ── Selected Horizontal Avatar Carousel ── */}
      {selectedChats.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-2.5 overflow-x-auto border-b border-white/5 bg-[#14151e] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden shrink-0 animate-in fade-in duration-150">
          {selectedChats.map(chat => (
            <div 
              key={chat.id} 
              onClick={() => toggleSelectChat(chat)}
              className="flex flex-col items-center gap-1 shrink-0 relative cursor-pointer group"
            >
              <div className="relative">
                {chat.isGroup ? (
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#F35F03]/20 to-orange-700/30 border-2 border-[#F35F03] flex items-center justify-center overflow-hidden">
                    {chat.avatar ? (
                      <img src={chat.avatar} className="w-full h-full object-cover" alt={chat.name} />
                    ) : (
                      <Users className="w-5 h-5 text-[#F35F03]" />
                    )}
                  </div>
                ) : (
                  <Avatar className="w-11 h-11 border-2 border-[#F35F03]">
                    <AvatarImage src={chat.avatar} className="object-cover" />
                    <AvatarFallback className="bg-gradient-to-br from-orange-500 to-amber-600 text-white font-bold text-xs">
                      {chat.name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                )}
                <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-zinc-700 hover:bg-zinc-600 text-white flex items-center justify-center text-[10px] shadow-sm">
                  <X className="w-2.5 h-2.5" />
                </div>
              </div>
              <span className="text-[11px] text-zinc-300 font-medium truncate max-w-[56px] text-center">
                {chat.name.split(' ')[0]}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ── Instant Chat & Group List ── */}
      <div className="flex-1 overflow-y-auto bg-[#0b0c10] py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-28">
        {filteredChats.length === 0 ? (
          <div className="p-12 text-center text-zinc-500 text-sm">
            {searchQuery ? `No chats or groups found matching "${searchQuery}"` : "No chats or groups available to forward."}
          </div>
        ) : (
          <>
            {/* 1. GROUPS SECTION */}
            {groupChats.length > 0 && (
              <div>
                <p className="px-4 py-1.5 text-[11px] font-bold text-orange-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  Groups ({groupChats.length})
                </p>
                {groupChats.map(chat => {
                  const isSelected = selectedChats.some(c => c.id === chat.id);
                  return (
                    <div
                      key={chat.id}
                      onClick={() => toggleSelectChat(chat)}
                      className={`px-4 sm:px-6 py-3 flex items-center justify-between gap-3.5 cursor-pointer hover:bg-white/[0.04] active:bg-white/[0.08] transition-colors ${
                        isSelected ? 'bg-white/[0.04]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className="w-12 h-12 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center shrink-0 shadow-sm overflow-hidden">
                          {chat.avatar ? (
                            <img src={chat.avatar} className="w-full h-full object-cover" alt={chat.name} />
                          ) : (
                            <Users className="w-6 h-6 text-[#F35F03]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-[15px] text-white truncate">{chat.name}</p>
                            <span className="text-[10px] uppercase font-bold text-[#F35F03] bg-[#F35F03]/15 px-1.5 py-0.5 rounded shrink-0 border border-[#F35F03]/30">
                              Group
                            </span>
                          </div>
                          <p className="text-[13px] text-zinc-400 truncate mt-0.5">{chat.subtitle}</p>
                        </div>
                      </div>

                      {/* WhatsApp Theme Orange Selection Checkmark */}
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center border transition-all shrink-0 ml-2 ${
                        isSelected 
                          ? 'bg-[#F35F03] border-[#F35F03] text-white shadow-sm' 
                          : 'border-white/20 hover:border-white/40'
                      }`}>
                        {isSelected && <Check className="w-4 h-4 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 2. CONTACTS SECTION */}
            {directChats.length > 0 && (
              <div className={groupChats.length > 0 ? "mt-2 pt-2 border-t border-white/5" : ""}>
                <p className="px-4 py-1.5 text-[11px] font-bold text-zinc-500 uppercase tracking-wider">
                  Chats & Contacts ({directChats.length})
                </p>
                {directChats.map(chat => {
                  const isSelected = selectedChats.some(c => c.id === chat.id);
                  return (
                    <div
                      key={chat.id}
                      onClick={() => toggleSelectChat(chat)}
                      className={`px-4 sm:px-6 py-3 flex items-center justify-between gap-3.5 cursor-pointer hover:bg-white/[0.04] active:bg-white/[0.08] transition-colors ${
                        isSelected ? 'bg-white/[0.04]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <Avatar className="w-12 h-12 shrink-0 border border-white/10">
                          <AvatarImage src={chat.avatar} className="object-cover" />
                          <AvatarFallback className="bg-gradient-to-br from-orange-500 to-amber-600 text-white font-bold text-sm">
                            {chat.name.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-[15px] text-white truncate">{chat.name}</p>
                          <p className="text-[13px] text-zinc-400 truncate mt-0.5">{chat.subtitle}</p>
                        </div>
                      </div>

                      <div className={`w-6 h-6 rounded-full flex items-center justify-center border transition-all shrink-0 ml-2 ${
                        isSelected 
                          ? 'bg-[#F35F03] border-[#F35F03] text-white shadow-sm' 
                          : 'border-white/20 hover:border-white/40'
                      }`}>
                        {isSelected && <Check className="w-4 h-4 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Floating Action Button (FAB) at Bottom-Right (Theme Orange) ── */}
      {selectedChats.length > 0 && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-150">
          <button
            type="button"
            onClick={handleSendForward}
            disabled={sending}
            className="w-14 h-14 rounded-full bg-[#F35F03] hover:bg-[#F35F03]/90 text-white flex items-center justify-center shadow-lg shadow-black/40 active:scale-90 transition-transform cursor-pointer"
            title="Send forward"
          >
            {sending ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Send className="w-6 h-6 ml-0.5 fill-current" />
            )}
          </button>
        </div>
      )}
    </div>
  );
}
