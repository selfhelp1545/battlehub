import React, { useState, useEffect } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Search, ChevronLeft, UserPlus, Check, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/lib/supabaseClient";
import { getAllUserIds, getUserAvatarUrl } from "@/lib/utils";
import { toast } from "sonner";

const AVATAR_COLORS = [
  'bg-[#f57c00]',
  'bg-[#e91e63]',
  'bg-[#0288d1]',
  'bg-[#7b1fa2]',
  'bg-[#00897b]',
  'bg-[#e65100]',
  'bg-[#3949ab]',
  'bg-[#d81b60]',
  'bg-[#ef6c00]',
  'bg-[#c2185b]',
];

const getAvatarBg = (name = '') => {
  if (!name) return 'bg-[#f57c00]';
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

export default function InviteParticipantsDrawer({ group, isOpen, onClose }) {
  const { user } = useAuth();
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [invitedMap, setInvitedMap] = useState({});
  const [addedMap, setAddedMap] = useState({});
  const [processingId, setProcessingId] = useState(null);
  const [currentGroupData, setCurrentGroupData] = useState(group);

  useEffect(() => {
    if (!isOpen || !user) return;
    
    let isMounted = true;

    // Fast-Layer 0ms: hydrate immediately from cached contacts
    try {
      const myIdsInitial = getAllUserIds(user);
      const rawCache = (typeof window !== 'undefined' && window.__MESSAGES_DRAWER_CHATS__) 
        || JSON.parse(localStorage.getItem("bh_messages_drawer_chats_cache_v4") || '[]');
      if (Array.isArray(rawCache) && rawCache.length > 0) {
        const cachedUsers = rawCache
          .map(item => item.otherUser)
          .filter(u => u && (u.id || u.auth_id) && !myIdsInitial.includes(u.id) && !myIdsInitial.includes(u.auth_id));
        if (cachedUsers.length > 0) {
          const seenCached = new Set();
          const uniqueCached = [];
          for (const u of cachedUsers) {
            const k = u.id || u.auth_id;
            if (!seenCached.has(k)) {
              seenCached.add(k);
              uniqueCached.push(u);
            }
          }
          setFriends(uniqueCached);
          setLoading(false);
        }
      }
    } catch (_) {}

    const loadFriendsFromSupabase = async () => {
      try {
        const myIds = getAllUserIds(user);
        if (myIds.length === 0) {
          if (isMounted) setLoading(false);
          return;
        }

        // 1. Fetch fresh group data from Supabase for true member list
        if (group?.id) {
          const { data: gData } = await supabase
            .from('user_groups')
            .select('*')
            .eq('id', group.id)
            .maybeSingle();
          if (gData && isMounted) {
            setCurrentGroupData(gData);
          }
        }

        // 2. Fetch accepted friendships from Supabase
        const targetIds = new Set();
        try {
          const { data: rels } = await supabase
            .from('friendships')
            .select('user_id, friend_id, status')
            .eq('status', 'accepted')
            .or(`user_id.in.(${myIds.join(',')}),friend_id.in.(${myIds.join(',')})`);

          (rels || []).forEach(rel => {
            const fid = myIds.includes(rel.user_id) ? rel.friend_id : rel.user_id;
            if (fid && !myIds.includes(fid)) {
              targetIds.add(fid);
            }
          });
        } catch (fErr) {
          console.warn("Friendships fetch note:", fErr);
        }

        // 3. Also fetch contacts from direct_chats where user is participant
        try {
          const orFilter = myIds.map(uid => `participants.cs.["${uid}"]`).join(',');
          const { data: directChats } = await supabase
            .from('direct_chats')
            .select('participants')
            .or(orFilter);

          (directChats || []).forEach(dc => {
            (dc.participants || []).forEach(p => {
              if (p && !myIds.includes(p)) {
                targetIds.add(p);
              }
            });
          });
        } catch (dcErr) {
          console.warn("Direct chats fetch note:", dcErr);
        }

        const idList = Array.from(targetIds).filter(Boolean);
        if (idList.length === 0) {
          if (isMounted) {
            setFriends([]);
            setLoading(false);
          }
          return;
        }

        // 4. Batch fetch user records from Supabase users table
        const cleanIds = idList.map(id => id.replace(/[(),]/g, ''));
        const chunks = [];
        for (let i = 0; i < cleanIds.length; i += 30) {
          chunks.push(cleanIds.slice(i, i + 30));
        }

        const fetchedUsers = [];
        await Promise.all(chunks.map(async (chunk) => {
          try {
            const { data: uData } = await supabase
              .from('users')
              .select('id, auth_id, unique_id, ign, full_name, avatar_url, role')
              .or(`id.in.(${chunk.join(',')}),auth_id.in.(${chunk.join(',')}),unique_id.in.(${chunk.join(',')})`);

            if (uData) {
              fetchedUsers.push(...uData);
            }
          } catch (e) {
            console.error("Chunk fetch error:", e);
          }
        }));

        if (!isMounted) return;

        // 5. Deduplicate users by canonical ID
        const seen = new Set();
        const unique = [];
        for (const u of fetchedUsers) {
          const key = u.id || u.auth_id;
          if (key && !seen.has(key) && !myIds.includes(key)) {
            seen.add(key);
            unique.push(u);
          }
        }

        // Sort alphabetically by IGN or full_name
        unique.sort((a, b) => {
          const nameA = (a.ign || a.full_name || 'Player').toLowerCase();
          const nameB = (b.ign || b.full_name || 'Player').toLowerCase();
          return nameA.localeCompare(nameB);
        });

        setFriends(unique);
      } catch (err) {
        console.error("Error loading friends in InviteParticipantsDrawer:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadFriendsFromSupabase();

    return () => {
      isMounted = false;
    };
  }, [isOpen, user?.id, group?.id]);

  const liveGroup = currentGroupData || group;
  const myIds = getAllUserIds(user);
  const adminList = Array.isArray(liveGroup?.admins) ? liveGroup.admins : [liveGroup?.admin_id].filter(Boolean);
  const isCurrentUserAdmin = adminList.some(a => myIds.includes(a)) || liveGroup?.admin_id === user?.id || liveGroup?.admin_id === user?.auth_id;

  const handleInvite = async (friend) => {
    if (!liveGroup || !user || !friend) return;
    const friendId = friend.id || friend.auth_id;
    if (!friendId) return;

    try {
      setProcessingId(friendId);
      setInvitedMap(prev => ({ ...prev, [friendId]: true }));
      
      const inviterName = user.ign || user.full_name || user.username || "A player";
      
      // 1. Create notification with instant push
      const { Notification } = await import('@/entities/Notification');
      await Notification.create({
        recipient_id: friendId,
        type: "group_invite",
        title: "Group Invitation",
        message: `${inviterName} invited you to join "${liveGroup.name}"`,
        action_url: `/chat?group=${liveGroup.id}`,
        read: false,
        created_date: new Date().toISOString()
      });
      
      toast.success(`Invitation sent to ${friend.ign || 'friend'}!`);
    } catch (e) {
      console.error("Invite error:", e);
      toast.error("Failed to send invitation");
      setInvitedMap(prev => ({ ...prev, [friendId]: false }));
    } finally {
      setProcessingId(null);
    }
  };

  const handleDirectAdd = async (friend) => {
    if (!liveGroup?.id || !user || !friend) return;
    const friendId = friend.id || friend.auth_id;
    if (!friendId) return;

    try {
      setProcessingId(friendId);
      setAddedMap(prev => ({ ...prev, [friendId]: true }));

      // Fetch latest group from Supabase
      const { data: freshGroup } = await supabase
        .from('user_groups')
        .select('*')
        .eq('id', liveGroup.id)
        .single();

      const existingMembers = Array.isArray(freshGroup?.members) ? freshGroup.members : [];
      const updatedMembers = Array.from(new Set([...existingMembers, friendId]));
      const existingPending = Array.isArray(freshGroup?.pending_members) ? freshGroup.pending_members : [];
      const updatedPending = existingPending.filter(id => id !== friendId);

      const { error: updateErr } = await supabase
        .from('user_groups')
        .update({
          members: updatedMembers,
          pending_members: updatedPending,
          updated_date: new Date().toISOString()
        })
        .eq('id', liveGroup.id);

      if (updateErr) throw updateErr;

      setCurrentGroupData(prev => ({
        ...(prev || liveGroup),
        members: updatedMembers,
        pending_members: updatedPending
      }));

      // Notify the added user in Supabase
      const adderName = user.ign || user.full_name || "Admin";
      await supabase.from('notifications').insert({
        user_id: friendId,
        type: "group_added",
        title: "Added to Group",
        message: `${adderName} added you to group "${liveGroup.name}"`,
        action_url: `/chat?group=${liveGroup.id}`,
        read: false,
        created_date: new Date().toISOString()
      });

      toast.success(`Added ${friend.ign || 'Player'} to group!`);
    } catch (err) {
      console.error("Direct add error:", err);
      toast.error("Failed to add member to group");
      setAddedMap(prev => ({ ...prev, [friendId]: false }));
    } finally {
      setProcessingId(null);
    }
  };

  const filteredFriends = friends.filter(f => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    return (f.full_name && f.full_name.toLowerCase().includes(query)) ||
           (f.ign && f.ign.toLowerCase().includes(query)) ||
           (f.unique_id && f.unique_id.toLowerCase().includes(query));
  });

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent 
        side="right" 
        overlayClassName="z-[600] bg-black/60 backdrop-blur-sm"
        className="fixed inset-y-0 right-0 z-[600] w-full sm:max-w-md bg-black border-l border-white/10 p-0 overflow-y-auto pb-24 shadow-2xl pointer-events-auto overscroll-y-contain font-sans"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Invite Friends</SheetTitle>
        </SheetHeader>

        {/* Top Header */}
        <div className="h-14 px-4 bg-black/95 backdrop-blur-md border-b border-white/10 sticky top-0 z-20 flex items-center justify-between">
          <button 
            type="button" 
            onClick={onClose} 
            className="w-9 h-9 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="text-center">
            <h1 className="text-white font-bold text-base tracking-wide">Invite Friends</h1>
            <p className="text-[11px] text-zinc-400 font-medium">Add friends to {liveGroup?.name || 'group'}</p>
          </div>
          <div className="w-9" />
        </div>
        
        <div className="p-4 space-y-4">
          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <Input 
              placeholder="Search friends by IGN or name..." 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-10 h-11 bg-zinc-900/80 border-white/10 rounded-xl text-white focus:border-[#F35F03]/50 focus:ring-1 focus:ring-[#F35F03]/30 placeholder:text-zinc-500 text-sm"
            />
          </div>

          {/* Friends List */}
          <div className="space-y-2">
            {loading ? (
              <div className="space-y-2.5">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex items-center justify-between p-3.5 bg-zinc-900/40 rounded-2xl border border-white/5 animate-pulse">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-zinc-800" />
                      <div className="space-y-1.5">
                        <div className="w-28 h-4 rounded bg-zinc-800" />
                        <div className="w-16 h-3 rounded bg-zinc-850" />
                      </div>
                    </div>
                    <div className="w-16 h-8 rounded-xl bg-zinc-800" />
                  </div>
                ))}
              </div>
            ) : filteredFriends.length === 0 ? (
              <div className="text-center py-16 flex flex-col items-center justify-center">
                <div className="w-14 h-14 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-500 mb-3">
                  <UserPlus className="w-6 h-6" />
                </div>
                <p className="text-zinc-300 font-medium text-sm">No friends found</p>
                <p className="text-zinc-500 text-xs mt-1 max-w-xs">
                  {searchQuery ? "Try searching with a different name or IGN" : "Add friends or chat with players to invite them to this group"}
                </p>
              </div>
            ) : (
              filteredFriends.map(friend => {
                const displayName = friend.ign || friend.full_name || "Player";
                const friendIds = [friend.id, friend.auth_id, friend.unique_id].filter(Boolean);
                
                const groupMembers = Array.isArray(liveGroup?.members) ? liveGroup.members : [];
                const groupPending = Array.isArray(liveGroup?.pending_members) ? liveGroup.pending_members : [];

                const isMember = friendIds.some(id => groupMembers.includes(id)) || addedMap[friend.id] || addedMap[friend.auth_id];
                const isPending = friendIds.some(id => groupPending.includes(id));
                const isInvited = invitedMap[friend.id] || invitedMap[friend.auth_id];
                const isBusy = processingId === friend.id || processingId === friend.auth_id;
                
                const avatar = getUserAvatarUrl(friend);

                return (
                  <div 
                    key={friend.id || friend.auth_id} 
                    className="flex items-center justify-between p-3 hover:bg-zinc-900/60 rounded-2xl transition-all border border-transparent hover:border-white/10"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="w-10 h-10 border-0 ring-0 shadow-none overflow-hidden shrink-0">
                        <AvatarImage src={avatar} className="object-cover w-full h-full" />
                        <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-sm border-0 select-none`}>
                          {displayName.substring(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white leading-tight truncate">
                          {displayName}
                        </p>
                        {friend.full_name && friend.ign && friend.full_name !== friend.ign && (
                          <p className="text-[11px] text-zinc-400 mt-0.5 truncate">{friend.full_name}</p>
                        )}
                      </div>
                    </div>
                    
                    <div className="shrink-0 ml-2">
                      {isMember ? (
                        <span className="text-xs text-zinc-400 bg-zinc-900 border border-white/5 px-3 py-1.5 rounded-xl font-medium select-none">
                          Joined
                        </span>
                      ) : isPending ? (
                        <span className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-1.5 rounded-xl font-medium select-none">
                          Requested
                        </span>
                      ) : isInvited ? (
                        <span className="inline-flex items-center text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-xl font-medium select-none">
                          <Check className="w-3.5 h-3.5 mr-1" /> Sent
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          {isCurrentUserAdmin && (
                            <Button 
                              size="sm" 
                              disabled={isBusy}
                              onClick={() => handleDirectAdd(friend)} 
                              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 rounded-xl h-8 text-xs transition-all active:scale-95 cursor-pointer shadow-sm"
                              title="Add directly to group"
                            >
                              {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Add"}
                            </Button>
                          )}
                          <Button 
                            size="sm" 
                            disabled={isBusy}
                            onClick={() => handleInvite(friend)} 
                            className="bg-[#F35F03] text-white hover:bg-[#d95302] font-bold px-3.5 rounded-xl h-8 text-xs shadow-md shadow-[#F35F03]/20 transition-all active:scale-95 cursor-pointer"
                          >
                            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Invite"}
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
