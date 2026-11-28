import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getPendingShare, clearPendingShare } from '@/lib/nativeBridge';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Search, Send, X, FileText, Image as ImageIcon, Check } from 'lucide-react';
import { toast } from 'sonner';

export default function ShareTargetModal() {
  const { user: authUser } = useAuth();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [shareData, setShareData] = useState(null);
  const [friends, setFriends] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // 1. Cold start check
    const checkShare = async () => {
      try {
        const res = await getPendingShare();
        if (res?.hasShare && res.share) {
          setShareData(res.share);
          setIsOpen(true);
        }
      } catch (e) {}
    };
    checkShare();

    // 2. Runtime event listener
    const onShareEvent = (e) => {
      if (e.detail) {
        setShareData(e.detail);
        setIsOpen(true);
      }
    };

    window.addEventListener('bh_incoming_share', onShareEvent);
    return () => window.removeEventListener('bh_incoming_share', onShareEvent);
  }, []);

  // Fetch recent contacts when modal opens
  useEffect(() => {
    if (!isOpen || !authUser?.id) return;

    const fetchContacts = async () => {
      setLoading(true);
      try {
        const myId = authUser.id;
        const myAuthId = authUser.auth_id || myId;

        // Fetch recent active users
        const { data: usersData } = await supabase
          .from('users')
          .select('id, auth_id, ign, full_name, avatar_url, activity_status')
          .neq('id', myId)
          .neq('auth_id', myAuthId)
          .order('last_active', { ascending: false, nullsFirst: false })
          .limit(15);

        if (usersData) {
          setFriends(usersData);
        }
      } catch (err) {
        console.warn('Failed to load share contacts:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchContacts();
  }, [isOpen, authUser?.id]);

  const handleClose = async () => {
    setIsOpen(false);
    setShareData(null);
    try {
      await clearPendingShare();
    } catch (e) {}
  };

  const handleSelectContact = async (targetUser) => {
    if (!targetUser || !shareData) return;

    try {
      const myId = authUser?.id || '';
      const recipientId = targetUser.id;
      const sortedIds = [myId, recipientId].sort();
      const chatId = `direct_${sortedIds[0]}_${sortedIds[1]}`;

      await clearPendingShare();
      setIsOpen(false);

      toast.success(`Opening chat with ${targetUser.ign || targetUser.full_name}...`);

      // Dispatch direct chat navigation
      window.dispatchEvent(new CustomEvent('bh-open-direct-chat-id', {
        detail: { chatId }
      }));

      // Navigate to Profile
      navigate(`/Profile?openDrawer=message&chatId=${encodeURIComponent(chatId)}`);
    } catch (err) {
      toast.error('Failed to open chat.');
    }
  };

  if (!isOpen || !shareData) return null;

  const isImage = shareData.mimeType?.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/i.test(shareData.filePath || '');
  const isVideo = shareData.mimeType?.startsWith('video/') || /\.(mp4|mov|avi)$/i.test(shareData.filePath || '');
  const filtered = friends.filter(f => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (f.ign && f.ign.toLowerCase().includes(q)) || (f.full_name && f.full_name.toLowerCase().includes(q));
  });

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && handleClose()}>
      <DialogContent className="w-[92vw] max-w-md bg-zinc-950 border border-white/10 rounded-2xl p-0 overflow-hidden shadow-2xl text-white z-[999999]">
        <DialogHeader className="p-4 pb-2 border-b border-white/10 flex flex-row items-center justify-between">
          <div>
            <DialogTitle className="text-base font-black uppercase tracking-wider text-white">
              Share to BattleHub
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-400 mt-0.5">
              Select a friend to send this media
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </DialogHeader>

        {/* Media Preview Strip */}
        <div className="p-3 bg-zinc-900/60 border-b border-white/5 flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-zinc-800 border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
            {isImage && shareData.fileUrl ? (
              <img src={shareData.fileUrl} alt="Shared" className="w-full h-full object-cover" />
            ) : isVideo ? (
              <span className="text-xl">🎥</span>
            ) : (
              <FileText className="w-6 h-6 text-[#F35F03]" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white truncate">
              {shareData.text || shareData.filePath?.split(/[\\/]/).pop() || "Shared Content"}
            </p>
            <p className="text-[10px] text-zinc-400 uppercase tracking-wide">
              {shareData.mimeType || "Attachment"}
            </p>
          </div>
        </div>

        {/* Search bar */}
        <div className="p-3 border-b border-white/5">
          <div className="relative flex items-center bg-zinc-900 border border-white/10 rounded-xl px-3 py-1.5">
            <Search className="w-3.5 h-3.5 text-zinc-400 mr-2 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search chats or friends..."
              className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </div>
        </div>

        {/* Contacts list */}
        <div className="max-h-64 overflow-y-auto p-2 divide-y divide-white/5">
          {loading ? (
            <div className="py-8 text-center text-xs text-zinc-500 animate-pulse">
              Loading recent chats...
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              No contacts found
            </div>
          ) : (
            filtered.map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => handleSelectContact(f)}
                className="w-full p-2.5 flex items-center gap-3 rounded-xl hover:bg-white/5 active:bg-[#F35F03]/10 transition-colors text-left cursor-pointer group"
              >
                <Avatar className="w-10 h-10 border border-white/10 shrink-0">
                  <AvatarImage src={f.avatar_url} />
                  <AvatarFallback className="bg-zinc-800 text-xs font-bold text-white">
                    {(f.ign || f.full_name || 'U').slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-white group-hover:text-[#F35F03] transition-colors truncate">
                    {f.ign || f.full_name || 'Player'}
                  </p>
                  <p className="text-[10px] text-zinc-400 truncate">
                    Tap to send directly
                  </p>
                </div>
                <div className="w-7 h-7 rounded-full bg-[#F35F03]/10 text-[#F35F03] flex items-center justify-center group-hover:bg-[#F35F03] group-hover:text-white transition-all shrink-0">
                  <Send className="w-3.5 h-3.5" />
                </div>
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
