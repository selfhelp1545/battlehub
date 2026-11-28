import React, { useState, useEffect } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Shield, ChevronLeft, Loader2, X, MoreVertical, Crown, UserMinus, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { UserGroup, User, Notification } from "@/api/entities";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent } from "@/components/ui/dialog";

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

export default function GroupParticipantsDrawer({ group, isOpen, onClose }) {
  const { user: currentUser } = useAuth();
  const isAdmin = group?.admins?.includes(currentUser?.id);
  
  const [membersData, setMembersData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedImage, setSelectedImage] = useState(null);

  useEffect(() => {
    async function loadMembers() {
      if (!group || !isOpen) return;
      setLoading(true);
      try {
        const promises = group.members.map(async (memberId) => {
           const uList = await User.filter({ id: memberId });
           return uList.length > 0 ? uList[0] : { id: memberId, username: memberId };
        });
        const users = await Promise.all(promises);
        setMembersData(users);
      } catch (err) {
        console.error("Failed to load members", err);
      }
      setLoading(false);
    }
    loadMembers();
  }, [group, isOpen]);

  const handleRemoveMember = async (member) => {
    if(window.confirm(`Remove ${member.ign || member.username || member.name || "User"} from the group?`)) {
      const newMembers = group.members.filter(m => m !== member.id);
      const newAdmins = (group.admins || []).filter(m => m !== member.id);
      await UserGroup.update(group.id, { members: newMembers, admins: newAdmins });
      setMembersData(prev => prev.filter(m => m.id !== member.id));
      alert("User removed.");
    }
  };

  const handleToggleAdmin = async (member, isCurrentlyAdmin) => {
    const newAdmins = [...(group.admins || [])];
    if (isCurrentlyAdmin) {
      if (group.admin_id === member.id) {
        alert("The group creator cannot be removed as admin.");
        return;
      }
      if (window.confirm(`Remove ${member.ign || member.username || member.name || "User"} as admin?`)) {
        const updated = newAdmins.filter(id => id !== member.id);
        await UserGroup.update(group.id, { admins: updated });
        alert("Admin status removed.");
      }
    } else {
      if (window.confirm(`Make ${member.ign || member.username || member.name || "User"} an admin?`)) {
        newAdmins.push(member.id);
        await UserGroup.update(group.id, { admins: newAdmins });
        alert("User is now an admin.");
      }
    }
  };

  const handleBlockUser = async (member) => {
    const isBlocked = currentUser?.blocked_users?.includes(member.id);
    if (isBlocked) {
      if (window.confirm(`Are you sure you want to unblock ${member.ign || member.username || member.name || "User"}?`)) {
        const newBlockedList = (currentUser?.blocked_users || []).filter(id => id !== member.id);
        await User.update(currentUser.id, { blocked_users: newBlockedList });
        if (currentUser) currentUser.blocked_users = newBlockedList;
        setMembersData(prev => [...prev]); // trigger re-render
        alert("User has been unblocked.");
      }
    } else {
      if (window.confirm(`Are you sure you want to block ${member.ign || member.username || member.name || "User"}?`)) {
        const blockedList = currentUser?.blocked_users || [];
        await User.update(currentUser.id, { blocked_users: [...blockedList, member.id] });
        if (currentUser) currentUser.blocked_users = [...blockedList, member.id];
        setMembersData(prev => [...prev]); // trigger re-render
        alert("User has been blocked. They will no longer be able to message you.");
      }
    }
  };

  if (!group) return null;

  return (
    <>
      <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()} >
        <SheetContent 
          side="right" 
          overlayClassName="z-[600] bg-black/60 backdrop-blur-sm"
          className="fixed inset-y-0 right-0 z-[600] w-full sm:max-w-md p-0 bg-black border-l border-white/10 text-white overflow-y-auto pb-24 shadow-2xl pointer-events-auto overscroll-y-contain"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Participants</SheetTitle>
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
              <h2 className="text-base font-bold text-white">Participants</h2>
              <p className="text-[11px] text-zinc-400 font-medium">{group.members.length} participant{group.members.length !== 1 ? "s" : ""}</p>
            </div>
            <div className="w-9" />
          </div>

          <div className="p-4 space-y-2.5">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-16">
                <Loader2 className="w-8 h-8 text-[#F35F03] animate-spin mb-3" />
                <p className="text-xs text-zinc-400 font-medium">Loading participants...</p>
              </div>
            ) : (
              membersData.map((member) => {
                const isMemberAdmin = group.admins?.includes(member.id);
                const isMe = member.id === currentUser?.id;
                const isUserBlocked = currentUser?.blocked_users?.includes(member.id);
                const displayName = member.ign || member.username || member.name || member.id;

                return (
                  <div 
                    key={member.id} 
                    className={`group flex items-center justify-between p-3 rounded-2xl transition-all border ${
                      isMe 
                        ? "bg-[#F35F03]/5 border-[#F35F03]/25" 
                        : "bg-zinc-900/40 border-white/5 hover:bg-zinc-900 hover:border-white/10"
                    } ${isUserBlocked ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="relative shrink-0">
                        <Avatar 
                          className="w-11 h-11 border-0 ring-0 shadow-none overflow-hidden cursor-pointer"
                          onClick={() => {
                            const dp = member.avatar_url || member.dp || member.avatar || member.photoURL;
                            if (dp) setSelectedImage(dp);
                          }}
                        >
                          <AvatarImage src={member.avatar_url || member.dp || member.avatar || member.photoURL} className="object-cover w-full h-full" />
                          <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-sm border-0 select-none`}>
                            {displayName.substring(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        {isMemberAdmin && (
                          <div className="absolute -bottom-1 -right-1 bg-black rounded-full p-0.5">
                            <div className="bg-emerald-500 rounded-full p-1 text-black">
                              <Shield className="w-2.5 h-2.5 fill-current" />
                            </div>
                          </div>
                        )}
                        {member.activity_status === 'Online' && (
                          <div className="absolute top-0 right-0 w-3 h-3 bg-[#00e676] ring-2 ring-black rounded-full" />
                        )}
                      </div>
                      <div className="flex flex-col justify-center min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className={`font-bold text-sm truncate ${isMe ? "text-[#F35F03]" : isUserBlocked ? "text-zinc-500 line-through" : "text-white"}`}>
                            {displayName}
                          </h4>
                          {isMe && (
                            <span className="bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider">
                              You
                            </span>
                          )}
                          {isUserBlocked && (
                            <span className="text-[9px] text-red-400 font-bold uppercase tracking-wider bg-red-500/10 px-1.5 py-0.5 rounded border border-red-500/20">Blocked</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          {!isMe && member.name && member.username && (
                            <span className="text-xs text-zinc-400 truncate">{member.name}</span>
                          )}
                          {isMemberAdmin && (
                            <span className="text-[10px] font-bold text-[#F35F03] tracking-wider uppercase select-none">
                              GROUP ADMIN
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    {!isMe && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button 
                            variant="ghost" 
                            size="icon"
                            className="w-8 h-8 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 bg-zinc-950 border-white/10 text-white rounded-xl shadow-2xl z-[600]">
                          {isAdmin && (
                            <>
                              <DropdownMenuItem 
                                className="text-zinc-200 hover:text-white hover:bg-zinc-850 focus:bg-zinc-850 cursor-pointer text-xs font-medium"
                                onClick={() => handleToggleAdmin(member, isMemberAdmin)}
                              >
                                <Crown className="w-4 h-4 mr-2 text-zinc-400" />
                                {isMemberAdmin ? "Remove Admin" : "Make Admin"}
                              </DropdownMenuItem>
                              {(!isMemberAdmin || group.admin_id === currentUser.id) && (
                                <DropdownMenuItem 
                                  className="text-red-400 hover:bg-red-500/10 focus:bg-red-500/10 cursor-pointer text-xs font-medium"
                                  onClick={() => handleRemoveMember(member)}
                                >
                                  <UserMinus className="w-4 h-4 mr-2" />
                                  Kick from Group
                                </DropdownMenuItem>
                              )}
                            </>
                          )}
                          <DropdownMenuItem 
                            className="text-zinc-300 hover:text-white hover:bg-zinc-850 focus:bg-zinc-850 cursor-pointer text-xs font-medium"
                            onClick={() => handleBlockUser(member)}
                          >
                            <Ban className="w-4 h-4 mr-2 text-zinc-400" />
                            {isUserBlocked ? "Unblock User" : "Block User"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={!!selectedImage} onOpenChange={(open) => !open && setSelectedImage(null)}>
        <DialogContent className="sm:max-w-md p-0 bg-transparent border-none shadow-none flex justify-center items-center">
          {selectedImage && (
            <img 
              src={selectedImage} 
              alt="Profile" 
              className="max-w-full max-h-[80vh] object-contain rounded-2xl shadow-2xl ring-1 ring-white/10" 
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
