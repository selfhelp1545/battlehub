import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { localChatDB } from '@/lib/localChatDB';
import { toast } from 'sonner';
import { playChatSound } from '@/utils/chatSound';
import { getAllUserIds, isSameChatConversation, getCanonicalUserId } from '@/lib/utils';

const formatPreview = (text, type = null) => {
  if (!text && !type) return 'New message';
  const parts = typeof text === 'string' ? text.split('::') : [];
  const rawUrl = parts[0] || text || '';
  const fileName = parts[1] || '';
  const caption = parts[3] || '';

  const mType = type || (
    (/\.(jpe?g|png|webp|gif)/i.test(rawUrl)) ? 'image' :
    (/\.(mp4|webm|mov|mkv)/i.test(rawUrl)) ? 'video' :
    (/\.(mp3|wav|ogg|m4a|aac)/i.test(rawUrl)) ? 'audio' :
    (/\.(pdf|doc|docx|xls|xlsx|txt)/i.test(rawUrl) || rawUrl.includes('document')) ? 'document' : null
  );

  if (mType === 'image') return caption ? `📸 ${caption}` : '🖼️ Photo';
  if (mType === 'video') return caption ? `🎥 ${caption}` : '🎥 Video';
  if (mType === 'audio') return '🎵 Voice message';
  if (mType === 'document' || mType === 'file') return `📄 ${fileName || 'Document'}`;
  
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return '🔗 Link';
  }
  return text.length > 50 ? text.substring(0, 50) + '...' : text;
};

// Throttle rapid audio bursts (max 1 sound per 1.2s)
let lastGlobalSoundTime = 0;
const playDebouncedSound = (type = 'receive') => {
  const now = Date.now();
  if (now - lastGlobalSoundTime > 1200) {
    lastGlobalSoundTime = now;
    playChatSound(type);
  }
};

export default function GlobalRealtimeInbox() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const channelRef = useRef(null);

  useEffect(() => {
    if (!user?.id) return;

    const myIds = new Set(getAllUserIds(user));

    const channelName = `user_inbox_${user.id}`;
    const channel = supabase.channel(channelName)
      // 1. WhatsApp Standard: Listen for global typing indicator broadcasts
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!payload || !payload.userId) return;
        if (myIds.has(String(payload.userId))) return;
        window.dispatchEvent(new CustomEvent('bh_user_typing', { detail: payload }));
      })
      // 2. Listen for new messages globally across all chats
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'group_chat_messages'
      }, async (payload) => {
        const newMsg = payload.new;
        if (!newMsg || !newMsg.group_id) return;

        // Skip our own sent messages
        if (myIds.has(newMsg.user_id)) return;

        // Verify if this message is intended for this user
        const isDirect = newMsg.group_id.startsWith('direct_');
        let isForMe = false;

        if (isDirect) {
          const parts = newMsg.group_id.replace(/^direct_/, '').split('_');
          isForMe = parts.some(p => myIds.has(p) || myIds.has(getCanonicalUserId(p)));
        } else if (newMsg.group_id === 'global' || newMsg.group_id === 'general') {
          // Public lobby: save to local cache & update unread badge, but NEVER blast loud toasts
          localChatDB.saveMessage(newMsg).catch(() => {});
          window.dispatchEvent(new CustomEvent('bh_incoming_message', { detail: newMsg }));
          return;
        } else {
          // Specific group, squad, party, or tournament chat:
          // Process if user belongs to this group, or is currently viewing it
          let belongsToGroup = false;
          try {
            const myGroups = JSON.parse(localStorage.getItem('bh_my_groups') || '[]');
            if (Array.isArray(myGroups) && myGroups.some(g => (typeof g === 'string' ? g === newMsg.group_id : g.id === newMsg.group_id))) {
              belongsToGroup = true;
            }
          } catch(e) {}

          const activeChatId = window.ACTIVE_CHAT_GROUP_ID;
          isForMe = belongsToGroup || activeChatId === newMsg.group_id || newMsg.group_id.startsWith('squad_') || newMsg.group_id.startsWith('party_');
        }

        if (!isForMe) return;

        // Write to local device storage immediately (Pillar 1)
        localChatDB.saveMessage(newMsg).catch(() => {});

        // Check if user is actively looking at this conversation right now
        const activeChatId = window.ACTIVE_CHAT_GROUP_ID;
        const activeKeys = window.ACTIVE_CHAT_KEYS;
        const activeRecipIds = window.ACTIVE_CHAT_RECIPIENT_IDS;

        const isCurrentlyViewingChat = Boolean(
          (activeChatId && isSameChatConversation(activeChatId, newMsg.group_id, activeRecipIds, newMsg.user_id)) ||
          (activeKeys && activeKeys.has(newMsg.group_id)) ||
          (activeRecipIds && activeRecipIds.has(newMsg.user_id))
        );

        if (isCurrentlyViewingChat) {
          // WHATSAPP RULE 1: User is already inside this chat.
          // - DO NOT show a toast popup banner (annoying/obstructive).
          // - DO NOT play a sound here (SharedChatInterface handles in-chat receive chime).
          const isGroupMsg = Boolean(newMsg.group_id && !newMsg.group_id.startsWith('direct_'));
          if (!isGroupMsg) {
            // Direct chat: Immediate Blue Tick ACK (is_read = true)
            supabase.from('group_chat_messages')
              .update({ delivery_status: 'read', is_read: true })
              .eq('id', newMsg.id)
              .then(() => {})
              .catch(() => {});
          } else {
            // Community Group: Append current user to read_by (Blue tick turns on ONLY when all group members read)
            const currentReadBy = Array.isArray(newMsg.read_by) ? [...newMsg.read_by] : [];
            const myUid = user?.id || '';
            if (myUid && !currentReadBy.includes(myUid)) {
              currentReadBy.push(myUid);
              supabase.from('group_chat_messages')
                .update({ read_by: currentReadBy })
                .eq('id', newMsg.id)
                .then(() => {})
                .catch(() => {});
            }
          }

          window.dispatchEvent(new CustomEvent('bh_message_read_ack', { detail: { id: newMsg.id } }));
        } else {
          // WHATSAPP RULE 2: User is on another screen or app is backgrounded.
          // - Send Double Grey Tick delivery ACK (is_delivered = true).
          if (newMsg.delivery_status !== 'delivered' && newMsg.delivery_status !== 'read') {
            supabase.from('group_chat_messages')
              .update({ delivery_status: 'delivered', is_delivered: true })
              .eq('id', newMsg.id)
              .then(() => {})
              .catch(() => {});
          }

          let isMuted = false;
          try {
            const localMuted = JSON.parse(localStorage.getItem('bh_muted_chats') || '{}');
            const chatMuted = localMuted[newMsg.group_id] || localMuted[newMsg.user_id];
            if (typeof chatMuted === 'number' && chatMuted > Date.now()) {
              isMuted = true;
            }
          } catch(e) {}

          // - Play clean debounced receive chime ONLY if not muted
          if (!isMuted) {
            playDebouncedSound('receive');

            // - Show in-app bottom floating toast banner above bottom nav (Option 1)
            const isGroup = Boolean(newMsg.group_id && !newMsg.group_id.startsWith('direct_'));
            const senderName = newMsg.user_ign || newMsg.username || 'Player';
            const groupTitle = isGroup ? (newMsg.group_name || 'Group Chat') : senderName;
            const messagePreview = formatPreview(newMsg.message, newMsg.message_type);

            const toastTitle = isGroup ? `👥 ${groupTitle}` : senderName;
            const toastDescription = isGroup ? `${senderName}: ${messagePreview}` : messagePreview;

            const handleOpenChat = () => {
              window.dispatchEvent(new CustomEvent('bh_open_direct_chat', {
                detail: {
                  chatId: newMsg.group_id,
                  senderId: newMsg.user_id,
                  senderName: groupTitle
                }
              }));
              navigate(`/profile?openDrawer=message&chatId=${encodeURIComponent(newMsg.group_id)}`);
            };

            const senderAvatar = newMsg.avatar_url || newMsg.user_avatar;

            toast(toastTitle, {
              description: toastDescription,
              icon: senderAvatar ? (
                <img 
                  src={senderAvatar} 
                  alt={senderName} 
                  className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/20" 
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#F35F03] to-[#d64c00] flex items-center justify-center font-black text-white text-[10px] shrink-0 shadow-sm">
                  {(isGroup ? groupTitle : senderName).charAt(0).toUpperCase()}
                </div>
              ),
              action: {
                label: 'Reply',
                onClick: handleOpenChat
              },
              onClick: handleOpenChat,
              duration: 2500
            });
          }
        }

        // Sync direct_chats summary in Supabase so the room list has the latest incoming preview
        if (newMsg.group_id && newMsg.group_id.startsWith('direct_')) {
          const previewText = formatPreview(newMsg.message, newMsg.message_type);
          supabase.from('direct_chats').update({
            last_message: previewText,
            last_message_timestamp: newMsg.created_at || new Date().toISOString(),
            last_message_sender_id: newMsg.user_id,
            last_sender_name: newMsg.user_ign || newMsg.username || 'Player'
          }).eq('id', newMsg.group_id).then(() => {}).catch(() => {});
        }

        // Always broadcast incoming message to drawer list & unread trackers
        window.dispatchEvent(new CustomEvent('bh_incoming_message', { detail: newMsg }));
      })
      // 2. Listen for message delivery / read updates (Single Tick -> Double Tick -> Blue Tick) & Deletions
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'group_chat_messages'
      }, (payload) => {
        const updatedMsg = payload.new;
        if (!updatedMsg) return;

        const currentUserId = user?.id;
        const normId = String(updatedMsg.id).replace('_alias', '');
        const isDeleted = Boolean(
          updatedMsg.is_deleted ||
          (currentUserId && Array.isArray(updatedMsg.cleared_by) && updatedMsg.cleared_by.includes(currentUserId)) ||
          (currentUserId && Array.isArray(updatedMsg.deleted_for) && updatedMsg.deleted_for.includes(currentUserId))
        );

        if (isDeleted) {
          localChatDB.deleteMessage(normId).catch(() => {});
          localChatDB.deleteMessage(updatedMsg.id).catch(() => {});
          window.dispatchEvent(new CustomEvent('bh_message_deleted', { detail: { id: updatedMsg.id, normId } }));
          return;
        }

        // Save updated state (e.g. status='delivered' or status='read') to device storage
        localChatDB.saveMessage(updatedMsg).catch(() => {});

        // Broadcast to any active chat view
        window.dispatchEvent(new CustomEvent('bh_message_updated', { detail: updatedMsg }));
      })
      // 3. Listen for permanent deletions
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'group_chat_messages'
      }, (payload) => {
        const deletedId = payload.old?.id;
        if (!deletedId) return;
        const normId = String(deletedId).replace('_alias', '');
        localChatDB.deleteMessage(normId).catch(() => {});
        localChatDB.deleteMessage(deletedId).catch(() => {});
        window.dispatchEvent(new CustomEvent('bh_message_deleted', { detail: { id: deletedId, normId } }));
      })
      // 4. Listen for direct_chats summary updates (strictly only if current user is a participant)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'direct_chats'
      }, (payload) => {
        const chat = payload.new;
        if (!chat) return;

        // Verify if current user is a participant in this direct chat
        const parts = Array.isArray(chat.participants) ? chat.participants.map(String) : [];
        const isParticipant = parts.some(p => myIds.has(p));
        const isInId = chat.id && Array.from(myIds).some(id => chat.id.includes(id));

        if (!isParticipant && !isInId) {
          return; // Ignore other users' private chats
        }

        localChatDB.saveChat(chat).catch(() => {});
        window.dispatchEvent(new CustomEvent('bh_direct_chat_updated', { detail: chat }));
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [user?.id, user?.auth_id, navigate]);

  return null;
}
