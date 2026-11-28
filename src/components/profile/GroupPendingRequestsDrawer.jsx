import React, { useState, useEffect, useRef } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ChevronLeft, Loader2, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { User, UserGroup, Notification } from "@/api/entities";
import { supabase } from "@/lib/supabaseClient";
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

export default function GroupPendingRequestsDrawer({ group, isOpen, onClose, onGroupUpdated }) {
  const { user: currentUser } = useAuth();
  const isAdmin = (group?.admins || []).includes(currentUser?.id) || 
                  (group?.admins || []).includes(currentUser?.auth_id) || 
                  group?.admin_id === currentUser?.id || 
                  group?.admin_id === currentUser?.auth_id;

  // Security guard: If non-admin somehow opens, close immediately
  useEffect(() => {
    if (isOpen && !isAdmin) {
      onClose();
    }
  }, [isOpen, isAdmin, onClose]);
  
  const [pendingData, setPendingData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processingMap, setProcessingMap] = useState({});
  const lastLoadedKeyRef = useRef(null);

  useEffect(() => {
    async function loadPending(force = false) {
      if (!group || !isOpen) return;

      let freshPendingList = group.pending_members || [];
      try {
        if (group.id) {
          const { data: gData } = await supabase
            .from('user_groups')
            .select('pending_members')
            .eq('id', group.id)
            .maybeSingle();
          if (gData && Array.isArray(gData.pending_members)) {
            freshPendingList = gData.pending_members;
          }
        }
      } catch (e) {
        console.warn("Error fetching fresh pending list:", e);
      }

      const rawPendingList = (freshPendingList || []).filter(Boolean);
      const currentListKey = `${group.id}_${rawPendingList.join(',')}`;
      
      if (!force && lastLoadedKeyRef.current === currentListKey) return;
      
      if (!lastLoadedKeyRef.current || !lastLoadedKeyRef.current.startsWith(group.id)) {
        setLoading(true);
      }
      
      if (rawPendingList.length === 0) {
        setPendingData([]);
        setLoading(false);
        lastLoadedKeyRef.current = currentListKey;
        return;
      }

      try {
        // 1. Parallel batched queries to Supabase by id and by auth_id
        const [usersById, usersByAuthId] = await Promise.all([
          supabase
            .from('users')
            .select('id, auth_id, ign, full_name, avatar_url, role')
            .in('id', rawPendingList)
            .then(res => res.data || [])
            .catch(() => []),
          supabase
            .from('users')
            .select('id, auth_id, ign, full_name, avatar_url, role')
            .in('auth_id', rawPendingList)
            .then(res => res.data || [])
            .catch(() => [])
        ]);

        const allFoundUsers = [...(usersById || []), ...(usersByAuthId || [])];
        const foundKeys = new Set(allFoundUsers.flatMap(u => [u.id, u.auth_id].filter(Boolean)));

        // 2. Fallback check for any pendingIds not found in Supabase
        const missingIds = rawPendingList.filter(id => !foundKeys.has(id));
        const fallbackUsers = [];
        for (const mid of missingIds) {
          try {
            const u = await User.get(mid);
            if (u) fallbackUsers.push(u);
            else fallbackUsers.push({ id: mid, ign: mid, _isFallback: true });
          } catch (e) {
            fallbackUsers.push({ id: mid, ign: mid, _isFallback: true });
          }
        }

        const combinedUsers = [...allFoundUsers, ...fallbackUsers];

        // 3. Smart deduplication:
        // Group by user's unique identity (user.id or user.auth_id).
        // Each entry keeps track of all matching IDs present in rawPendingList so approve/reject clears all duplicates!
        const uniqueMap = new Map();
        for (const u of combinedUsers) {
          const canonicalKey = u.id || u.auth_id;
          if (!canonicalKey) continue;

          if (!uniqueMap.has(canonicalKey)) {
            const associated = rawPendingList.filter(pid => 
              pid === u.id || pid === u.auth_id || pid === u._matchedMemberId
            );
            uniqueMap.set(canonicalKey, {
              ...u,
              _associatedIds: associated.length > 0 ? associated : [canonicalKey]
            });
          } else {
            const existing = uniqueMap.get(canonicalKey);
            const moreIds = rawPendingList.filter(pid => 
              pid === u.id || pid === u.auth_id
            );
            existing._associatedIds = Array.from(new Set([...existing._associatedIds, ...moreIds]));
          }
        }

        setPendingData(Array.from(uniqueMap.values()));
        lastLoadedKeyRef.current = currentListKey;
      } catch (err) {
        console.error("Failed to load pending requests", err);
      }
      setLoading(false);
    }
    loadPending();

    let channel = null;
    if (group?.id && isOpen) {
      channel = supabase.channel(`group-requests-${group.id}-${Math.random()}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'user_groups', filter: `id=eq.${group.id}` }, () => {
          loadPending(true);
        })
        .subscribe();
    }

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [group?.id, isOpen]);

  const handleApprovePending = async (member) => {
    if (!group?.id) return;
    const primaryKey = member.id || member.auth_id || member._associatedIds?.[0];
    const idsToRemove = member._associatedIds || Array.from(new Set([member.id, member.auth_id].filter(Boolean)));

    if (processingMap[primaryKey]) return;
    setProcessingMap(prev => ({ ...prev, [primaryKey]: true }));

    // 1. Instant Optimistic UI Update (0ms delay)
    const previousPendingData = [...pendingData];
    setPendingData(prev => prev.filter(m => (m.id || m.auth_id) !== primaryKey));

    const memberDisplayName = (member.ign || member.full_name || member.name || "Player").trim();
    toast.success(`Accepted ${memberDisplayName}! Added to group.`);

    try {
      // 2. Fetch fresh group directly from Supabase
      const { data: freshGroup } = await supabase
        .from('user_groups')
        .select('*')
        .eq('id', group.id)
        .single();

      const baseGroup = freshGroup || group;
      const currentPending = Array.isArray(baseGroup.pending_members) ? baseGroup.pending_members : [];
      const currentMembers = Array.isArray(baseGroup.members) ? baseGroup.members : [];

      // Filter out all variants of the member's IDs from pending_members
      const newPending = currentPending.filter(id => !idsToRemove.includes(id));

      // Add user to members (primary user ID)
      const idToAdd = member.id || member.auth_id || primaryKey;
      const newMembers = Array.from(new Set([...currentMembers, idToAdd]));

      // 3. Fast direct update to Supabase
      const { error: updateErr } = await supabase
        .from('user_groups')
        .update({
          pending_members: newPending,
          members: newMembers,
          updated_date: new Date().toISOString()
        })
        .eq('id', group.id);

      if (updateErr) throw updateErr;

      // Also update Firestore to keep databases in sync
      try {
        await UserGroup.update(group.id, {
          pending_members: newPending,
          members: newMembers
        });
      } catch (fsErr) {
        console.warn("Firestore group update note:", fsErr);
      }

      const updatedGroupObj = {
        ...baseGroup,
        pending_members: newPending,
        members: newMembers
      };

      // Update cache key so loadPending doesn't reset anything
      lastLoadedKeyRef.current = `${group.id}_${newPending.join(',')}`;

      // 4. Update parent drawers
      onGroupUpdated?.(updatedGroupObj);

      // 5. Send notification to approved member
      try {
        const notifRecipient = member.id || member.auth_id;
        if (notifRecipient) {
          await Notification.create({
            recipient_id: notifRecipient,
            type: "group_join_approved",
            title: "Join Request Approved",
            message: `Your request to join "${group.name}" was approved!`,
            action_url: `/chat?group=${group.id}`,
            group_id: group.id,
            group_name: group.name,
            read: false,
            status: "approved"
          });
        }
      } catch (notifErr) {
        console.warn("Approval notification error:", notifErr);
      }
    } catch (err) {
      console.error("Failed to approve join request:", err);
      // Rollback optimistic state
      setPendingData(previousPendingData);
      toast.error("Failed to approve request. Please try again.");
    } finally {
      setProcessingMap(prev => {
        const next = { ...prev };
        delete next[primaryKey];
        return next;
      });
    }
  };
  
  const handleRejectPending = async (member) => {
    if (!group?.id) return;
    const primaryKey = member.id || member.auth_id || member._associatedIds?.[0];
    const idsToRemove = member._associatedIds || Array.from(new Set([member.id, member.auth_id].filter(Boolean)));

    if (processingMap[primaryKey]) return;
    setProcessingMap(prev => ({ ...prev, [primaryKey]: true }));

    // 1. Instant Optimistic UI Update (0ms delay)
    const previousPendingData = [...pendingData];
    setPendingData(prev => prev.filter(m => (m.id || m.auth_id) !== primaryKey));

    toast.info("Request rejected");

    try {
      // 2. Fetch fresh group directly from Supabase
      const { data: freshGroup } = await supabase
        .from('user_groups')
        .select('*')
        .eq('id', group.id)
        .single();

      const baseGroup = freshGroup || group;
      const currentPending = Array.isArray(baseGroup.pending_members) ? baseGroup.pending_members : [];

      // Filter out all variants of the member's IDs from pending_members
      const newPending = currentPending.filter(id => !idsToRemove.includes(id));

      // 3. Fast direct update to Supabase
      const { error: updateErr } = await supabase
        .from('user_groups')
        .update({
          pending_members: newPending,
          updated_date: new Date().toISOString()
        })
        .eq('id', group.id);

      if (updateErr) throw updateErr;

      // Also update Firestore to keep databases in sync
      try {
        await UserGroup.update(group.id, {
          pending_members: newPending
        });
      } catch (fsErr) {
        console.warn("Firestore group update note:", fsErr);
      }

      const updatedGroupObj = {
        ...baseGroup,
        pending_members: newPending
      };

      // Update cache key
      lastLoadedKeyRef.current = `${group.id}_${newPending.join(',')}`;

      // 4. Update parent drawers
      onGroupUpdated?.(updatedGroupObj);
    } catch (err) {
      console.error("Failed to reject join request:", err);
      // Rollback optimistic state
      setPendingData(previousPendingData);
      toast.error("Failed to reject request. Please try again.");
    } finally {
      setProcessingMap(prev => {
        const next = { ...prev };
        delete next[primaryKey];
        return next;
      });
    }
  };

  if (!group) return null;

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()} >
      <SheetContent side="right" className="fixed inset-y-0 right-0 z-[600] w-full sm:max-w-md p-0 bg-black border-l border-white/10 text-white overflow-y-auto pb-24 shadow-2xl pointer-events-auto">
        <SheetHeader className="sr-only">
          <SheetTitle>Join Requests</SheetTitle>
        </SheetHeader>

        <div className="sticky top-0 z-10 bg-black/95 backdrop-blur-md border-b border-white/10 px-4 h-14 flex items-center justify-between">
          <button 
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="text-center">
            <h2 className="text-base font-bold text-amber-400">Join Requests</h2>
            <p className="text-[11px] text-zinc-400 font-medium">{pendingData.length} request{pendingData.length !== 1 ? "s" : ""}</p>
          </div>
          <div className="w-9" />
        </div>

        <div className="p-4 space-y-2.5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16">
              <Loader2 className="w-8 h-8 text-amber-500 animate-spin mb-3" />
              <p className="text-xs text-zinc-400 font-medium">Loading requests...</p>
            </div>
          ) : pendingData.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
              <p className="text-sm">No pending requests.</p>
            </div>
          ) : (
            pendingData.map((member) => {
              const displayName = (member.ign || member.full_name || member.username || member.name || "Player").trim();
              const isProcessing = !!processingMap[member.id || member.auth_id || member._associatedIds?.[0]];
              return (
                <div key={member.id || member.auth_id} className="group flex items-center justify-between p-3.5 rounded-2xl transition-all border bg-zinc-900/40 border-white/5 hover:bg-zinc-900 hover:border-white/10">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative shrink-0">
                      <Avatar className="w-11 h-11 border-0 ring-0 shadow-none overflow-hidden">
                        <AvatarImage src={member.avatar_url || member.dp || member.avatar || member.photoURL} className="object-cover w-full h-full" />
                        <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-sm border-0 select-none`}>
                          {displayName.substring(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    </div>
                    <div className="flex flex-col justify-center min-w-0">
                      <h4 className="font-bold text-sm text-white truncate">
                        {displayName}
                      </h4>
                      <span className="text-xs text-zinc-400 mt-0.5">Wants to join</span>
                    </div>
                  </div>
                  
                  {isAdmin ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button 
                        size="icon" 
                        variant="ghost" 
                        className="w-9 h-9 rounded-full text-emerald-400 hover:bg-emerald-500/20 bg-emerald-500/10 transition-all active:scale-90" 
                        title="Approve" 
                        onClick={(e) => {
                          e.stopPropagation();
                          handleApprovePending(member);
                        }}
                        disabled={isProcessing}
                      >
                        <Check className="w-4 h-4" />
                      </Button>
                      <Button 
                        size="icon" 
                        variant="ghost" 
                        className="w-9 h-9 rounded-full text-red-400 hover:bg-red-500/20 bg-red-500/10 transition-all active:scale-90" 
                        title="Reject" 
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRejectPending(member);
                        }}
                        disabled={isProcessing}
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>
                  ) : (
                    <div className="text-xs text-amber-400 font-bold bg-amber-500/10 px-3 py-1 rounded-full border border-amber-500/20">
                      Pending
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
