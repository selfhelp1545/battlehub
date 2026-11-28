import React, { useState, useEffect } from 'react';
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { 
  Users, UserPlus, Save, Trash2, Edit2, ChevronLeft, ArrowLeft, Shield, X, Plus, 
  Upload, Loader2, ImageIcon, Crown, CheckCircle2, QrCode, ScanLine, Copy, Search, 
  UserCheck, Send, UserMinus, Check, Sparkles, Settings, ExternalLink 
} from 'lucide-react';
import { User, Squad, SquadRequest, Notification, Friendship } from '@/api/entities';
import { db } from '@/lib/supabaseAdapter';
import { collection, query, where, onSnapshot, doc, deleteDoc, updateDoc, setDoc } from '@/lib/supabaseAdapter';
import { useAuth } from '@/lib/AuthContext';
import { UploadFile } from '@/integrations/Core';
import { QRCodeSVG } from 'qrcode.react';
import CustomScanner from '@/components/CustomScanner';
import { Camera } from '@capacitor/camera';
import { toast } from 'sonner';
import SquadIcon from '@/components/ui/SquadIcon';
import PlayerProfile from '@/pages/PlayerProfile';
import * as SliderPrimitive from "@radix-ui/react-slider";

export default function SquadsDrawer({ children, isOpen: externalIsOpen, onOpenChange: externalOnOpenChange }) {
  const { user, reloadUser } = useAuth();
  const [internalIsOpen, setInternalIsOpen] = useState(false);

  const isOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen;
  const setIsOpen = (val) => {
    setInternalIsOpen(val);
    if (externalOnOpenChange) externalOnOpenChange(val);
  };

  useEffect(() => {
    const handleGlobalOpen = () => {
      setIsOpen(true);
    };
    window.addEventListener('openSquadsDrawer', handleGlobalOpen);
    return () => window.removeEventListener('openSquadsDrawer', handleGlobalOpen);
  }, []);

  const [mySquad, setMySquad] = useState(null);
  const [squadMembers, setSquadMembers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [incomingInvites, setIncomingInvites] = useState([]);
  const [loading, setLoading] = useState(true);

  // Profile modal state
  const [viewProfileId, setViewProfileId] = useState(null);

  const handleScanClick = async () => {
    try {
      const status = await Camera.checkPermissions();
      if (status.camera !== 'granted') {
        const reqStatus = await Camera.requestPermissions({ permissions: ['camera'] });
        if (reqStatus.camera !== 'granted') {
          toast.error('Camera permission is required to scan QR codes.');
          return;
        }
      }
    } catch (e) {
      console.log('Web environment or permission check failed, proceeding to scan...', e);
    }
    setView('scan');
  };

  // Views: 'main' | 'create' | 'join' | 'scan' | 'requests' | 'edit_squad'
  const [view, setView] = useState('main'); 
  const [showInvite, setShowInvite] = useState(false);
  const [showFriendSheet, setShowFriendSheet] = useState(false);
  
  // Friend Invite States
  const [friends, setFriends] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [invitedFriends, setInvitedFriends] = useState([]);
  
  // Create / Edit States
  const [squadName, setSquadName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);

  // Join States
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);

  // Role State
  const [editingRoleId, setEditingRoleId] = useState(null);
  const [editingRoleValue, setEditingRoleValue] = useState("");

  const [leaveTimer, setLeaveTimer] = useState(null);

  useEffect(() => {
    let interval;
    if (leaveTimer !== null && leaveTimer > 0) {
      interval = setInterval(() => {
        setLeaveTimer(prev => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [leaveTimer]);

  useEffect(() => {
    if (!isOpen) {
      setLeaveTimer(null);
      setViewProfileId(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && user) {
      loadData();
    }
  }, [isOpen, user]);

  const loadData = async (forcedSquadId = undefined) => {
    setLoading(true);
    try {
      const dbUser = user ? await User.get(user.id) : null;
      const currentSquadId = forcedSquadId !== undefined ? forcedSquadId : dbUser?.squad_id;
      
      if (currentSquadId) {
        const sq = await Squad.get(currentSquadId);
        setMySquad(sq);
      } else {
        setMySquad(null);
      }
    } catch (err) {
      console.error("[SquadsDrawer] loadData error:", err);
    }
    setLoading(false);
  };

  // Real-time listeners for Members, Requests, User Data, and Incoming Invites
  useEffect(() => {
    let unsubMembers = () => {};
    let unsubRequests = () => {};
    let unsubUser = () => {};
    let unsubInvites = () => {};

    if (user?.uid || user?.id) {
      const uid = user.id;
      unsubUser = onSnapshot(doc(db, "users", uid), (docSnap) => {
        if (docSnap.exists()) {
          const dbUser = docSnap.data();
          if (dbUser.squad_id && dbUser.squad_id !== mySquad?.id) {
            loadData(dbUser.squad_id);
          } else if (!dbUser.squad_id && mySquad?.id) {
            setMySquad(null);
            setSquadMembers([]);
          }
        }
      });

      // Listen for incoming squad invites sent to this user
      const qInvites = query(
        collection(db, "squad_invites"),
        where("invitee_id", "==", uid),
        where("status", "==", "pending")
      );
      unsubInvites = onSnapshot(qInvites, (snapshot) => {
        setIncomingInvites(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
      });
    }

    if (mySquad?.id) {
      // Listen for squad members
      const qMembers = query(collection(db, "users"), where("squad_id", "==", mySquad.id));
      unsubMembers = onSnapshot(qMembers, (snapshot) => {
        setSquadMembers(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
      });

      // Listen for pending requests
      const qRequests = query(collection(db, "squad_requests"), where("squad_id", "==", mySquad.id), where("status", "==", "pending"));
      unsubRequests = onSnapshot(qRequests, (snapshot) => {
        setRequests(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
      });
    }

    return () => {
      unsubMembers();
      unsubRequests();
      unsubUser();
      unsubInvites();
    };
  }, [mySquad?.id, user]);

  const generateJoinCode = () => {
    return Math.floor(100000 + Math.random() * 900000).toString();
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setUploadingLogo(true);
    try {
      const { file_url } = await UploadFile({ file });
      setLogoUrl(file_url);
      toast.success("Logo uploaded!");
    } catch (err) {
      toast.error("Logo upload failed.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const createSquad = async () => {
    if (!squadName.trim()) {
      toast.error("Team Name is required!");
      return;
    }

    const finalLeaderIgn = user?.ign || user?.displayName || user?.name || user?.email?.split('@')[0] || "Leader";
    const finalLeaderUid = user?.game_id || user?.uid || user?.id || "";

    setSaving(true);
    try {
      const newSquad = await Squad.create({
        name: squadName.trim(),
        logo_url: logoUrl || "",
        leader_id: user.id,
        leader_uid: finalLeaderUid,
        join_code: generateJoinCode(),
        max_players: maxPlayers,
        members: [{ id: user.id, uid: finalLeaderUid, ign: finalLeaderIgn, role: 'leader', avatar_url: user.avatar_url || "" }]
      });

      await User.updateMyUserData({ 
        squad_id: newSquad.id, 
        squad_name: squadName.trim(),
        squad_role: 'leader',
        ign: finalLeaderIgn, 
        game_id: finalLeaderUid 
      });

      await reloadUser();
      await loadData(newSquad.id);
      toast.success("Team created successfully!");
      setView('main');
    } catch (err) {
      console.error(err);
      toast.error("Failed to create team");
    }
    setSaving(false);
  };

  const handleOpenEditSquad = () => {
    if (!mySquad) return;
    setSquadName(mySquad.name || "");
    setLogoUrl(mySquad.logo_url || "");
    setMaxPlayers(mySquad.max_players || 4);
    setView('edit_squad');
  };

  const handleSaveSquadChanges = async () => {
    if (!mySquad?.id) return;
    if (!squadName.trim()) {
      toast.error("Team Name is required!");
      return;
    }

    setSaving(true);
    try {
      await Squad.update(mySquad.id, {
        name: squadName.trim(),
        logo_url: logoUrl || "",
        max_players: maxPlayers
      });

      // Update squad_name on current leader
      await User.updateMyUserData({ squad_name: squadName.trim() });
      await loadData(mySquad.id);
      toast.success("Team details updated!");
      setView('main');
    } catch (err) {
      console.error(err);
      toast.error("Failed to update team details.");
    } finally {
      setSaving(false);
    }
  };

  const joinSquad = async (code = joinCode) => {
    if (!code) return;
    const cleanCode = code.trim().toUpperCase();
    setJoining(true);
    try {
      const sqList = await Squad.filter({ join_code: cleanCode });
      if (sqList.length === 0) {
        toast.error("Invalid Team Code or Team not found!");
        setJoining(false);
        return;
      }
      
      const targetSquad = sqList[0];

      // Check if squad is already full
      const targetSquadMembers = await User.filter({ squad_id: targetSquad.id });
      if (targetSquadMembers.length >= (targetSquad.max_players || 4)) {
        toast.error(`This team is already full (${targetSquad.max_players || 4}/${targetSquad.max_players || 4} members)!`);
        setJoining(false);
        return;
      }
      
      // Check existing pending request
      const existingReqs = await SquadRequest.filter({ requester_uid: user.id, squad_id: targetSquad.id, status: 'pending' });
      if (existingReqs.length > 0) {
        toast.info("You have already requested to join this team. Please wait for approval.");
        setJoining(false);
        return;
      }

      const req = await SquadRequest.create({
        squad_id: targetSquad.id,
        squad_name: targetSquad.name,
        requester_uid: user.id,
        requester_ign: user.ign || user.displayName || user.name || 'Player',
        status: 'pending'
      });

      await Notification.create({
        recipient_id: targetSquad.leader_id || targetSquad.leader_uid,
        title: "Team Join Request",
        message: `${user.ign || 'A player'} requested to join your team: ${targetSquad.name}`,
        type: "squad_request",
        related_id: req.id,
        action_url: "/profile?drawer=squads"
      });

      toast.success("Request sent successfully! Awaiting leader approval.");
      setView('main');
    } catch (err) {
      console.error(err);
      toast.error("Error sending join request.");
    }
    setJoining(false);
  };

  const acceptRequest = async (reqId, requesterUid) => {
    if (squadMembers.length >= (mySquad?.max_players || 4)) {
      toast.error(`Your team is already full! (${mySquad?.max_players || 4} members).`);
      return;
    }
    try {
      await SquadRequest.update(reqId, { status: 'accepted' });
      
      let targetUser = await User.get(requesterUid).catch(() => null);
      if (!targetUser) {
        const userRes = await User.filter({ uid: requesterUid });
        if (userRes.length > 0) targetUser = userRes[0];
      }

      if (targetUser) {
        await User.update(targetUser.id, { 
          squad_id: mySquad.id,
          squad_name: mySquad.name,
          squad_role: 'member'
        });

        // Sync members array in Squad doc
        const existingMembers = mySquad.members || [];
        const memberEntry = {
          id: targetUser.id,
          uid: targetUser.game_id || targetUser.uid || targetUser.id,
          ign: targetUser.ign || targetUser.displayName || 'Player',
          role: 'member',
          avatar_url: targetUser.avatar_url || ""
        };
        await Squad.update(mySquad.id, {
          members: [...existingMembers.filter(m => m.id !== targetUser.id), memberEntry]
        });

        await Notification.create({
          recipient_id: targetUser.id,
          title: "Team Request Accepted",
          message: `Your request to join ${mySquad.name} was accepted!`,
          type: "squad_accepted",
          related_id: mySquad.id,
          action_url: "/profile?drawer=squads"
        });

        toast.success("Player added to your team!");
        loadData(mySquad.id);
      } else {
        toast.error("Player profile not found.");
        loadData(mySquad.id);
      }
    } catch (err) {
      console.error(err);
      toast.error("Failed to accept request.");
    }
  };

  const rejectRequest = async (reqId, requesterUid) => {
    try {
      await SquadRequest.update(reqId, { status: 'rejected' });
      await Notification.create({
        recipient_id: requesterUid,
        title: "Team Request Rejected",
        message: `Your request to join ${mySquad.name} was rejected.`,
        type: "squad_rejected"
      });
      toast.info("Request rejected.");
      loadData(mySquad.id);
    } catch (err) {
      console.error(err);
    }
  };

  // Accept incoming invite sent to this user
  const acceptIncomingInvite = async (invite) => {
    try {
      const targetSquad = await Squad.get(invite.squad_id).catch(() => null);
      if (!targetSquad) {
        toast.error("Team not found or was dissolved.");
        await deleteDoc(doc(db, "squad_invites", invite.id));
        return;
      }

      const currentSquadMembers = await User.filter({ squad_id: targetSquad.id });
      if (currentSquadMembers.length >= (targetSquad.max_players || 4)) {
        toast.error("This team is already full.");
        await deleteDoc(doc(db, "squad_invites", invite.id));
        return;
      }

      await User.updateMyUserData({
        squad_id: targetSquad.id,
        squad_name: targetSquad.name,
        squad_role: 'member'
      });

      // Update invite doc
      await updateDoc(doc(db, "squad_invites", invite.id), { status: 'accepted' });

      // Notify leader
      await Notification.create({
        recipient_id: targetSquad.leader_id || targetSquad.leader_uid,
        title: "Team Invitation Accepted",
        message: `${user?.ign || 'A player'} joined your team: ${targetSquad.name}!`,
        type: "squad_accepted",
        action_url: "/profile?drawer=squads"
      });

      toast.success(`Joined ${targetSquad.name}!`);
      await reloadUser();
      await loadData(targetSquad.id);
    } catch (e) {
      console.error(e);
      toast.error("Failed to accept invitation.");
    }
  };

  // Decline incoming invite
  const declineIncomingInvite = async (invite) => {
    try {
      await updateDoc(doc(db, "squad_invites", invite.id), { status: 'declined' });
      toast.info("Invitation declined.");
    } catch (e) {
      console.error(e);
    }
  };

  const loadFriends = async () => {
    setFriendsLoading(true);
    try {
      const [sent, received] = await Promise.all([
        Friendship.filter({ user_id: user.id }),
        Friendship.filter({ friend_id: user.id })
      ]);
      const allRelations = [...sent, ...received].filter(rel => rel.status === 'accepted');
      const friendIds = [...new Set(allRelations.map(rel => rel.user_id === user.id ? rel.friend_id : rel.user_id))];
      
      if (friendIds.length > 0) {
        const friendData = await Promise.all(friendIds.map(id => User.get(id).catch(() => null)));
        setFriends(friendData.filter(Boolean));
      } else {
        setFriends([]);
      }
    } catch (e) { console.error(e); }
    setFriendsLoading(false);
  };

  const inviteFriend = async (friend) => {
    if (squadMembers.length >= (mySquad?.max_players || 4)) {
      toast.error("Team is already full!");
      return;
    }
    try {
      const inviteDocId = `${mySquad.id}_${friend.id || friend.uid}`;
      await setDoc(doc(db, "squad_invites", inviteDocId), {
        squad_id: mySquad.id,
        squad_name: mySquad.name,
        squad_logo: mySquad.logo_url || "",
        inviter_id: user.id,
        inviter_ign: user.ign || user.displayName || 'Leader',
        invitee_id: friend.id || friend.uid,
        invitee_ign: friend.ign || friend.displayName || 'Friend',
        status: 'pending',
        created_at: new Date().toISOString()
      });

      await Notification.create({
        recipient_id: friend.id || friend.uid,
        sender_id: user.id || user.uid,
        title: "Team Invitation",
        message: `${user.ign || 'A friend'} invited you to join their team: ${mySquad.name}!`,
        type: "squad_invite",
        related_id: mySquad.id,
        action_url: "/profile?drawer=squads"
      });

      setInvitedFriends(prev => [...prev, friend.id || friend.uid]);
      toast.success(`Invitation sent to ${friend.ign || 'your friend'}!`);
    } catch (e) {
      console.error(e);
      toast.error("Failed to send invitation.");
    }
  };

  const openInviteView = () => {
    if (squadMembers.length >= (mySquad?.max_players || 4)) {
      toast.error("Team is full! Remove a member first.");
      return;
    }
    setShowFriendSheet(true);
    loadFriends();
  };

  const handleLeaveClick = () => {
    if (leaveTimer === null) {
      setLeaveTimer(3);
    } else if (leaveTimer === 0) {
      leaveSquad();
      setLeaveTimer(null);
    }
  };

  const leaveSquad = async () => {
    const isLeader = mySquad.leader_id === user.id || mySquad.leader_uid === user.uid;
    const confirmMessage = isLeader && squadMembers.length === 1
      ? "Are you sure you want to dissolve the team? This cannot be undone."
      : "Are you sure you want to leave the team?";

    if (confirm(confirmMessage)) {
      try {
        if (isLeader && squadMembers.length === 1) {
          // Dissolve squad
          await Squad.delete(mySquad.id);
        } else if (isLeader && squadMembers.length > 1) {
          // Auto-promote next member to Leader
          const nextLeader = squadMembers.find(m => (m.id || m.uid) !== user.id);
          if (nextLeader) {
            await Squad.update(mySquad.id, {
              leader_id: nextLeader.id,
              leader_uid: nextLeader.game_id || nextLeader.uid || nextLeader.id
            });
            await User.update(nextLeader.id, { squad_role: 'leader' });
            await Notification.create({
              recipient_id: nextLeader.id,
              title: "Promoted to Team Leader",
              message: `You are now the leader of ${mySquad.name}!`,
              type: "squad_promoted",
              action_url: "/profile?drawer=squads"
            });
          }
        }

        // Clean up current user squad fields
        await User.updateMyUserData({ squad_id: null, squad_role: null, squad_name: null });
        toast.success("Left team successfully.");
        await reloadUser();
        loadData(null);
      } catch (err) {
        console.error(err);
        toast.error("Failed to leave team.");
      }
    }
  };

  const kickMember = async (member) => {
    if (confirm(`Are you sure you want to kick ${member.ign || 'this player'} from the team?`)) {
      try {
        await User.update(member.id, { squad_id: null, squad_role: null, squad_name: null });

        // Sync squad doc members array
        if (mySquad?.members) {
          await Squad.update(mySquad.id, {
            members: mySquad.members.filter(m => m.id !== member.id && m.uid !== member.uid)
          });
        }

        await Notification.create({
          recipient_id: member.id || member.uid,
          title: "Removed from Team",
          message: `You were removed from ${mySquad.name} by the leader.`,
          type: "squad_kicked"
        });
        toast.success(`${member.ign || 'Player'} removed from team.`);
        loadData(mySquad.id);
      } catch (err) {
        console.error(err);
        toast.error("Failed to kick member.");
      }
    }
  };

  const saveMemberRole = async (memberId) => {
    try {
      await User.update(memberId, { squad_role: editingRoleValue.trim().toUpperCase() });
      setEditingRoleId(null);
      toast.success("Role updated!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to update role");
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    toast.success("Team code copied to clipboard!");
  };

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      {children && (
        <SheetTrigger asChild>
          {children}
        </SheetTrigger>
      )}
      
      <SheetContent 
        side="right" 
        hideClose={true}
        className="w-full sm:w-[480px] sm:max-w-md h-full bg-black border-l border-white/10 p-0 flex flex-col overflow-hidden [&>button]:hidden gap-0"
      >
        {/* Modern BattleHub Header */}
        <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 border-b border-white/[0.08] z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button 
              type="button"
              onClick={() => {
                if (view !== 'main') {
                  setView('main');
                  setSquadName("");
                  setLogoUrl("");
                  setJoinCode("");
                  setShowInvite(false);
                } else {
                  setIsOpen(false);
                }
              }}
              className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 select-none">
              <SquadIcon className="w-5 h-5 text-[#F35F03] shrink-0" />
              <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight truncate">
                {view === 'create' ? 'CREATE TEAM' : 
                 view === 'edit_squad' ? 'EDIT TEAM' :
                 view === 'join' ? 'JOIN TEAM' : 
                 view === 'scan' ? 'SCAN QR CODE' : 
                 view === 'requests' ? 'JOIN REQUESTS' : 
                 'YOUR TEAM'}
              </h2>
            </div>
          </div>

          {/* Right Header Action */}
          {view === 'main' && mySquad && (
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Requests badge */}
              {mySquad.leader_id === user?.id && requests.length > 0 && (
                <button
                  type="button"
                  onClick={() => setView('requests')}
                  className="px-2.5 py-1 rounded-full bg-[#F35F03]/15 border border-[#F35F03]/30 text-[#F35F03] text-[10px] font-black uppercase tracking-wider flex items-center gap-1 animate-pulse cursor-pointer"
                >
                  <UserCheck className="w-3 h-3" />
                  <span>{requests.length} Req</span>
                </button>
              )}

              {/* Edit Team Settings (Leader Only) */}
              {(mySquad.leader_id === user?.id || mySquad.leader_uid === user?.uid) && (
                <button
                  type="button"
                  onClick={handleOpenEditSquad}
                  className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                  title="Team Settings"
                >
                  <Settings className="w-4 h-4 text-zinc-400 hover:text-white" />
                </button>
              )}

              {/* Invite button */}
              {squadMembers.length < (mySquad?.max_players || 4) && (
                <button
                  type="button"
                  onClick={openInviteView}
                  className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                  title="Invite Friends"
                >
                  <UserPlus className="w-4 h-4 text-[#F35F03]" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 custom-scrollbar space-y-5 bg-black">
          {loading ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center select-none">
              <div className="w-10 h-10 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest animate-pulse">Loading Team...</p>
            </div>
          ) : (
            <>
              {/* ─── MAIN VIEW ─── */}
              {view === 'main' && (
                <>
                  {!mySquad ? (
                    <div className="space-y-6 animate-in fade-in duration-200">
                      {/* Incoming Team Invitations (if any) */}
                      {incomingInvites.length > 0 && (
                        <div className="bg-zinc-950 border border-[#F35F03]/40 rounded-2xl p-4 shadow-[0_0_20px_rgba(243,95,3,0.15)] space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
                              <UserPlus className="w-4 h-4 text-[#F35F03]" />
                              <span>Team Invitations ({incomingInvites.length})</span>
                            </h4>
                            <span className="w-2 h-2 rounded-full bg-[#F35F03] animate-pulse" />
                          </div>

                          <div className="space-y-2">
                            {incomingInvites.map((inv) => (
                              <div key={inv.id} className="bg-zinc-900/90 border border-white/10 p-3 rounded-xl flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-10 h-10 rounded-xl bg-zinc-950 border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                                    {inv.squad_logo ? (
                                      <img src={inv.squad_logo} alt={inv.squad_name} className="w-full h-full object-cover" />
                                    ) : (
                                      <SquadIcon className="w-5 h-5 text-[#F35F03]" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-white font-bold text-xs sm:text-sm truncate">{inv.squad_name}</p>
                                    <p className="text-zinc-500 text-[10px] uppercase font-bold truncate">From: {inv.inviter_ign}</p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => acceptIncomingInvite(inv)}
                                    className="px-3 py-1.5 bg-[#F35F03] hover:bg-[#ff6e1a] text-white text-xs font-black uppercase rounded-lg transition-all active:scale-95 shadow-sm cursor-pointer"
                                  >
                                    Join
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => declineIncomingInvite(inv)}
                                    className="px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white text-xs font-bold uppercase rounded-lg transition-all cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* No Team State */}
                      <div className="flex flex-col items-center justify-center py-8 px-4 text-center select-none space-y-6">
                        <div className="w-20 h-20 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center shadow-[0_0_25px_rgba(243,95,3,0.15)] relative">
                          <div className="absolute inset-0 bg-[#F35F03]/10 rounded-full blur-xl pointer-events-none" />
                          <SquadIcon className="w-10 h-10 text-[#F35F03] relative z-10" />
                        </div>
                        
                        <div className="space-y-1.5 max-w-xs">
                          <h3 className="text-xl font-black text-white uppercase tracking-wider">No Team Found</h3>
                          <p className="text-xs text-zinc-500 leading-relaxed">
                            Assemble your competitive team or join forces with friends to compete together in tournaments.
                          </p>
                        </div>

                        <div className="w-full space-y-3 pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSquadName("");
                              setLogoUrl("");
                              setMaxPlayers(4);
                              setView('create');
                            }}
                            className="w-full py-4 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-[0_0_20px_rgba(243,95,3,0.35)] transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Plus className="w-4 h-4 stroke-[3]" />
                            <span>Create New Team</span>
                          </button>

                          <div className="flex items-center gap-3 py-1">
                            <div className="flex-1 h-px bg-white/10" />
                            <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">OR</span>
                            <div className="flex-1 h-px bg-white/10" />
                          </div>

                          <button
                            type="button"
                            onClick={() => setView('join')}
                            className="w-full py-3.5 bg-zinc-900 hover:bg-zinc-850 border border-white/10 hover:border-white/20 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
                          >
                            <Search className="w-4 h-4 text-zinc-400" />
                            <span>Join Team with Code</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Squad Identity Hero Card */}
                      <div className="bg-zinc-950/80 border border-white/10 rounded-2xl p-5 relative overflow-hidden shadow-xl transition-all duration-300">
                        {/* Subtle ambient blur */}
                        <div className="absolute top-0 right-0 w-32 h-32 bg-[#F35F03]/10 rounded-full blur-3xl pointer-events-none" />

                        {/* QR Toggle Button */}
                        <button 
                          type="button"
                          onClick={() => setShowInvite(!showInvite)}
                          className={`absolute top-4 right-4 w-9 h-9 rounded-xl border flex items-center justify-center transition-all cursor-pointer z-10 ${
                            showInvite 
                              ? 'bg-[#F35F03] text-white border-[#F35F03] shadow-[0_0_12px_rgba(243,95,3,0.4)]' 
                              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border-white/10'
                          }`}
                          title={showInvite ? "Close QR" : "Show QR Code"}
                        >
                          {showInvite ? <X className="w-4 h-4" /> : <QrCode className="w-4 h-4" />}
                        </button>

                        {!showInvite ? (
                          <div className="flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-200">
                            {/* Logo */}
                            <div className="w-20 h-20 rounded-2xl bg-zinc-900 border border-white/15 overflow-hidden flex items-center justify-center shadow-[0_0_20px_rgba(243,95,3,0.15)] ring-2 ring-white/5 mb-3">
                              {mySquad.logo_url ? (
                                <img src={mySquad.logo_url} alt="Logo" className="w-full h-full object-cover" />
                              ) : (
                                <SquadIcon className="w-10 h-10 text-[#F35F03]" />
                              )}
                            </div>

                            <h2 className="text-xl sm:text-2xl font-black text-white uppercase tracking-wider">
                              {mySquad.name}
                            </h2>

                            {/* Squad Code Pill & Stats */}
                            <div className="flex flex-wrap items-center justify-center gap-2 mt-3 pt-3 border-t border-white/5 w-full">
                              <button
                                type="button"
                                onClick={() => copyToClipboard(mySquad.join_code)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 hover:border-[#F35F03]/40 text-xs font-mono font-black text-white transition-all active:scale-95 cursor-pointer group"
                                title="Copy Team Code"
                              >
                                <span className="text-zinc-500 text-[10px] font-sans uppercase font-bold">Code:</span>
                                <span className="tracking-widest group-hover:text-[#F35F03] transition-colors">{mySquad.join_code}</span>
                                <Copy className="w-3 h-3 text-zinc-400 group-hover:text-[#F35F03] ml-0.5" />
                              </button>

                              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900/90 border border-white/10 text-xs font-bold text-zinc-300">
                                <Users className="w-3.5 h-3.5 text-[#F35F03]" />
                                <span>{squadMembers.length}/{mySquad?.max_players || 4} Members</span>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-200 py-1">
                            <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest mb-3">
                              Scan to Join Team
                            </span>
                            <div className="bg-white p-3.5 rounded-2xl shadow-2xl mb-4 ring-4 ring-white/10">
                              <QRCodeSVG value={mySquad.join_code} size={140} />
                            </div>
                            <div className="flex items-center gap-3 bg-zinc-900 border border-white/10 px-4 py-2 rounded-xl">
                              <span className="text-[11px] font-bold text-zinc-400 uppercase">Code:</span>
                              <span className="text-white font-mono font-black tracking-[0.25em] text-lg">{mySquad.join_code}</span>
                              <button 
                                type="button" 
                                onClick={() => copyToClipboard(mySquad.join_code)} 
                                className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-[#F35F03] transition-colors cursor-pointer"
                                title="Copy Code"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Leader Requests Notification Banner */}
                      {(mySquad.leader_id === user?.id || mySquad.leader_uid === user?.uid) && requests.length > 0 && squadMembers.length < (mySquad?.max_players || 4) && (
                        <div 
                          onClick={() => setView('requests')}
                          className="bg-zinc-900/90 border border-[#F35F03]/40 hover:border-[#F35F03] p-4 rounded-2xl flex items-center justify-between cursor-pointer transition-all shadow-[0_0_15px_rgba(243,95,3,0.15)] group active:scale-[0.99]"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-[#F35F03]/15 rounded-xl flex items-center justify-center text-[#F35F03] border border-[#F35F03]/30">
                              <UserCheck className="w-5 h-5" />
                            </div>
                            <div>
                              <h4 className="text-white font-black uppercase tracking-wider text-xs sm:text-sm">
                                Team Join Requests
                              </h4>
                              <p className="text-[#F35F03] text-[10px] font-bold uppercase tracking-wider">
                                {requests.length} Pending Approval
                              </p>
                            </div>
                          </div>
                          <ChevronLeft className="w-5 h-5 text-zinc-400 group-hover:text-white rotate-180 transition-colors" />
                        </div>
                      )}

                      {/* Roster Section */}
                      <div className="bg-zinc-950/80 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
                        <div className="flex justify-between items-center pb-3 border-b border-white/5">
                          <h4 className="text-[11px] font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2">
                            <Users className="w-3.5 h-3.5 text-[#F35F03]" />
                            <span>Team Roster</span>
                          </h4>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-black text-zinc-300 bg-zinc-900 border border-white/10 px-2.5 py-1 rounded-lg">
                              {squadMembers.length}/{mySquad?.max_players || 4}
                            </span>
                            {squadMembers.length < (mySquad?.max_players || 4) && (
                              <button 
                                type="button"
                                onClick={openInviteView}
                                className="w-7 h-7 bg-zinc-900 hover:bg-[#F35F03] border border-white/10 hover:border-[#F35F03] text-zinc-300 hover:text-white rounded-lg flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                                title="Invite Teammate"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Members Rows */}
                        <div className="space-y-2.5">
                          {squadMembers.map((m, idx) => {
                            const isCurrentUserLeader = mySquad.leader_uid === user?.uid || mySquad.leader_id === user?.id;
                            const isMemberLeader = mySquad.leader_uid === m.uid || mySquad.leader_id === m.id;
                            
                            return (
                              <div key={idx} className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-900/50 hover:bg-zinc-900/80 border border-white/5 transition-colors">
                                {/* Avatar (Clickable to open profile) */}
                                <div 
                                  onClick={() => setViewProfileId(m.id || m.uid)}
                                  className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border p-0.5 overflow-hidden cursor-pointer ${
                                    isMemberLeader ? 'bg-[#F35F03]/10 border-[#F35F03]/40' : 'bg-zinc-950 border-white/10'
                                  }`}
                                  title="View Player Profile"
                                >
                                  <img 
                                    src={m.avatar_url || 'https://api.dicebear.com/7.x/avataaars/svg?seed=' + (m.uid || m.id)} 
                                    alt={m.ign}
                                    className="w-full h-full rounded-[8px] object-cover" 
                                  />
                                  {isMemberLeader && (
                                    <div className="absolute -top-1 -right-1 w-4 h-4 bg-yellow-500 rounded-full flex items-center justify-center border-2 border-black shadow-md z-10">
                                      <Crown className="w-2.5 h-2.5 text-black" />
                                    </div>
                                  )}
                                </div>

                                {/* Info */}
                                <div className="flex-1 overflow-hidden flex flex-col justify-center min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p 
                                      onClick={() => setViewProfileId(m.id || m.uid)}
                                      className="text-white font-bold text-xs sm:text-sm truncate cursor-pointer hover:text-[#F35F03] transition-colors"
                                    >
                                      {m.ign || m.displayName || 'Player'}
                                    </p>
                                    {isMemberLeader && (
                                      <span className="text-[9px] bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30 px-1.5 py-0.5 rounded font-black uppercase tracking-wider shrink-0">
                                        Leader
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 text-[10px] mt-0.5">
                                    <span className="text-zinc-500 font-bold uppercase tracking-wider truncate">
                                      UID: {m.game_id || m.uid || m.id}
                                    </span>
                                    <span className="text-zinc-700">•</span>
                                    
                                    {editingRoleId === m.id ? (
                                      <div className="flex items-center gap-1">
                                        <input 
                                          autoFocus
                                          type="text" 
                                          value={editingRoleValue} 
                                          onChange={(e) => setEditingRoleValue(e.target.value)}
                                          onKeyDown={(e) => e.key === 'Enter' && saveMemberRole(m.id)}
                                          className="bg-black border border-white/20 text-white px-2 py-0.5 rounded uppercase font-bold text-[10px] w-24 tracking-wider focus:outline-none focus:border-[#F35F03]"
                                          placeholder="ROLE"
                                          maxLength={12}
                                        />
                                        <button 
                                          type="button"
                                          onClick={() => saveMemberRole(m.id)} 
                                          className="p-1 rounded hover:bg-emerald-500/20 text-emerald-400 transition-colors cursor-pointer"
                                          title="Save"
                                        >
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                        </button>
                                        <button 
                                          type="button"
                                          onClick={() => setEditingRoleId(null)} 
                                          className="p-1 rounded hover:bg-red-500/20 text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                                          title="Cancel"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="flex items-center gap-1 group/role">
                                        <span className={`font-black uppercase tracking-wider ${m.squad_role ? 'text-zinc-300' : 'text-zinc-600'}`}>
                                          {m.squad_role || 'NO ROLE'}
                                        </span>
                                        {isCurrentUserLeader && (
                                          <button 
                                            type="button"
                                            onClick={() => {
                                              setEditingRoleId(m.id);
                                              setEditingRoleValue(m.squad_role || "");
                                            }}
                                            className="opacity-0 group-hover/role:opacity-100 transition-opacity text-zinc-500 hover:text-white cursor-pointer"
                                            title="Edit Role"
                                          >
                                            <Edit2 className="w-2.5 h-2.5" />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Kick Button (for leader) */}
                                {isCurrentUserLeader && !isMemberLeader && (
                                  <button 
                                    type="button"
                                    onClick={() => kickMember(m)}
                                    className="w-8 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/25 border border-red-500/20 text-red-400 flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
                                    title="Kick Player"
                                  >
                                    <UserMinus className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Leave / Dissolve Button */}
                      <button
                        type="button"
                        onClick={handleLeaveClick}
                        disabled={leaveTimer !== null && leaveTimer > 0}
                        className={`w-full py-3.5 font-black text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          leaveTimer === 0 
                            ? 'bg-red-600 text-white shadow-[0_0_20px_rgba(220,38,38,0.4)]' 
                            : 'bg-zinc-900/80 hover:bg-red-500/10 border border-white/10 hover:border-red-500/30 text-zinc-400 hover:text-red-400'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        {leaveTimer !== null && leaveTimer > 0 
                          ? `Confirm in ${leaveTimer}s` 
                          : leaveTimer === 0 
                            ? 'Confirm Leave!' 
                            : ((mySquad.leader_id === user.id || mySquad.leader_uid === user.uid) && squadMembers.length === 1 ? 'Dissolve Team' : 'Leave Team')}
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* ─── CREATE TEAM VIEW ─── */}
              {view === 'create' && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300 py-1">
                  {/* Team Logo */}
                  <div className="space-y-2">
                    <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest pl-1 block">
                      Team Logo (Optional)
                    </label>
                    <div className="flex justify-center pt-1 pb-2">
                      <input
                        type="file"
                        id="team-logo"
                        accept="image/*"
                        className="hidden"
                        onChange={handleLogoUpload}
                        disabled={uploadingLogo}
                      />

                      <div className="relative">
                        <label
                          htmlFor="team-logo"
                          className="relative w-24 h-24 rounded-2xl bg-zinc-900 border-2 border-dashed border-white/20 hover:border-[#F35F03] overflow-hidden flex items-center justify-center cursor-pointer transition-all active:scale-95 group shadow-md"
                        >
                          {uploadingLogo ? (
                            <div className="flex flex-col items-center justify-center gap-1">
                              <Loader2 className="w-6 h-6 text-[#F35F03] animate-spin" />
                              <span className="text-[9px] font-bold text-zinc-400 uppercase">Uploading</span>
                            </div>
                          ) : logoUrl ? (
                            <>
                              <img src={logoUrl} alt="Logo" className="w-full h-full object-cover" />
                              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <Upload className="w-5 h-5 text-white" />
                              </div>
                            </>
                          ) : (
                            <ImageIcon className="w-8 h-8 text-zinc-600 group-hover:text-[#F35F03] transition-colors" />
                          )}
                        </label>

                        {!uploadingLogo && !logoUrl && (
                          <label
                            htmlFor="team-logo"
                            className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-[#F35F03] hover:bg-[#ff6e1a] text-white flex items-center justify-center border-2 border-black cursor-pointer transition-transform active:scale-90"
                            title="Upload Logo"
                          >
                            <Plus className="w-4 h-4 stroke-[3]" />
                          </label>
                        )}

                        {logoUrl && !uploadingLogo && (
                          <button
                            type="button"
                            onClick={() => setLogoUrl("")}
                            className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-zinc-800 hover:bg-red-600 border border-white/20 text-white flex items-center justify-center transition-all cursor-pointer shadow-md"
                            title="Remove logo"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Team Name */}
                  <div className="space-y-2">
                    <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest pl-1">
                      Team Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Team Alpha"
                      value={squadName}
                      onChange={(e) => setSquadName(e.target.value)}
                      className="w-full bg-zinc-900 border border-white/10 text-white px-4 py-3.5 rounded-xl focus:border-[#F35F03] outline-none font-bold text-base transition-colors placeholder:text-zinc-600"
                    />
                  </div>

                  {/* Max Players Interactive Slider */}
                  <div className="bg-zinc-950/80 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-[#F35F03]" />
                        <span>Max Players</span>
                      </label>
                      <div className="px-3 py-1 rounded-xl bg-zinc-900 border border-white/10 flex items-center gap-1.5 shadow-inner">
                        <span className="text-base font-black text-[#F35F03] font-mono leading-none">{maxPlayers}</span>
                        <span className="text-[10px] font-black text-zinc-400 uppercase tracking-wider">Players</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setMaxPlayers(prev => Math.max(2, prev - 1))}
                        disabled={maxPlayers <= 2}
                        className="w-9 h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white transition-all active:scale-95 cursor-pointer shrink-0 font-black text-base"
                        title="Decrease"
                      >
                        -
                      </button>

                      <div className="flex-1 relative py-2 px-1">
                        <SliderPrimitive.Root
                          value={[maxPlayers]}
                          min={2}
                          max={15}
                          step={1}
                          onValueChange={(val) => setMaxPlayers(val[0])}
                          className="relative flex w-full touch-none select-none items-center cursor-pointer"
                        >
                          <SliderPrimitive.Track className="relative h-2.5 w-full grow overflow-hidden rounded-full bg-zinc-900 border border-white/10">
                            <SliderPrimitive.Range className="absolute h-full bg-gradient-to-r from-[#F35F03] to-[#ff8c42]" />
                          </SliderPrimitive.Track>
                          <SliderPrimitive.Thumb className="block w-6 h-6 rounded-full border-2 border-white bg-[#F35F03] shadow-[0_0_14px_rgba(243,95,3,0.8)] transition-transform active:scale-125 focus-visible:outline-none cursor-grab active:cursor-grabbing" />
                        </SliderPrimitive.Root>
                      </div>

                      <button
                        type="button"
                        onClick={() => setMaxPlayers(prev => Math.min(15, prev + 1))}
                        disabled={maxPlayers >= 15}
                        className="w-9 h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white transition-all active:scale-95 cursor-pointer shrink-0 font-black text-base"
                        title="Increase"
                      >
                        +
                      </button>
                    </div>

                    <div className="flex justify-between items-center text-[10px] font-bold text-zinc-500 uppercase px-1">
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 2 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(2)}>2 (Duo)</span>
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 4 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(4)}>4 (Squad)</span>
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 11 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(11)}>11 (Team)</span>
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 15 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(15)}>15 (Max)</span>
                    </div>
                  </div>

                  {/* Create Button */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={createSquad}
                      disabled={saving}
                      className="w-full py-4 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-[0_0_20px_rgba(243,95,3,0.35)] transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />} 
                      <span>{saving ? 'Creating Team...' : 'Create Team'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ─── EDIT TEAM VIEW ─── */}
              {view === 'edit_squad' && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300 py-1">
                  {/* Team Logo */}
                  <div className="space-y-2">
                    <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest pl-1 block">
                      Change Logo
                    </label>
                    <div className="flex justify-center pt-1 pb-2">
                      <input
                        type="file"
                        id="edit-team-logo"
                        accept="image/*"
                        className="hidden"
                        onChange={handleLogoUpload}
                        disabled={uploadingLogo}
                      />

                      <div className="relative">
                        <label
                          htmlFor="edit-team-logo"
                          className="relative w-24 h-24 rounded-2xl bg-zinc-900 border-2 border-dashed border-white/20 hover:border-[#F35F03] overflow-hidden flex items-center justify-center cursor-pointer transition-all active:scale-95 group shadow-md"
                        >
                          {uploadingLogo ? (
                            <div className="flex flex-col items-center justify-center gap-1">
                              <Loader2 className="w-6 h-6 text-[#F35F03] animate-spin" />
                              <span className="text-[9px] font-bold text-zinc-400 uppercase">Uploading</span>
                            </div>
                          ) : logoUrl ? (
                            <>
                              <img src={logoUrl} alt="Logo" className="w-full h-full object-cover" />
                              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <Upload className="w-5 h-5 text-white" />
                              </div>
                            </>
                          ) : (
                            <ImageIcon className="w-8 h-8 text-zinc-600 group-hover:text-[#F35F03] transition-colors" />
                          )}
                        </label>

                        {!uploadingLogo && !logoUrl && (
                          <label
                            htmlFor="edit-team-logo"
                            className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-[#F35F03] hover:bg-[#ff6e1a] text-white flex items-center justify-center border-2 border-black cursor-pointer transition-transform active:scale-90"
                            title="Upload Logo"
                          >
                            <Plus className="w-4 h-4 stroke-[3]" />
                          </label>
                        )}

                        {logoUrl && !uploadingLogo && (
                          <button
                            type="button"
                            onClick={() => setLogoUrl("")}
                            className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-zinc-800 hover:bg-red-600 border border-white/20 text-white flex items-center justify-center transition-all cursor-pointer shadow-md"
                            title="Remove logo"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Team Name */}
                  <div className="space-y-2">
                    <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest pl-1">
                      Team Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Team Alpha"
                      value={squadName}
                      onChange={(e) => setSquadName(e.target.value)}
                      className="w-full bg-zinc-900 border border-white/10 text-white px-4 py-3.5 rounded-xl focus:border-[#F35F03] outline-none font-bold text-base transition-colors placeholder:text-zinc-600"
                    />
                  </div>

                  {/* Max Players Interactive Slider */}
                  <div className="bg-zinc-950/80 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] sm:text-xs font-black text-zinc-400 uppercase tracking-widest flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-[#F35F03]" />
                        <span>Max Players</span>
                      </label>
                      <div className="px-3 py-1 rounded-xl bg-zinc-900 border border-white/10 flex items-center gap-1.5 shadow-inner">
                        <span className="text-base font-black text-[#F35F03] font-mono leading-none">{maxPlayers}</span>
                        <span className="text-[10px] font-black text-zinc-400 uppercase tracking-wider">Players</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setMaxPlayers(prev => Math.max(Math.max(2, squadMembers.length), prev - 1))}
                        disabled={maxPlayers <= Math.max(2, squadMembers.length)}
                        className="w-9 h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white transition-all active:scale-95 cursor-pointer shrink-0 font-black text-base"
                        title="Decrease"
                      >
                        -
                      </button>

                      <div className="flex-1 relative py-2 px-1">
                        <SliderPrimitive.Root
                          value={[maxPlayers]}
                          min={Math.max(2, squadMembers.length)}
                          max={15}
                          step={1}
                          onValueChange={(val) => setMaxPlayers(val[0])}
                          className="relative flex w-full touch-none select-none items-center cursor-pointer"
                        >
                          <SliderPrimitive.Track className="relative h-2.5 w-full grow overflow-hidden rounded-full bg-zinc-900 border border-white/10">
                            <SliderPrimitive.Range className="absolute h-full bg-gradient-to-r from-[#F35F03] to-[#ff8c42]" />
                          </SliderPrimitive.Track>
                          <SliderPrimitive.Thumb className="block w-6 h-6 rounded-full border-2 border-white bg-[#F35F03] shadow-[0_0_14px_rgba(243,95,3,0.8)] transition-transform active:scale-125 focus-visible:outline-none cursor-grab active:cursor-grabbing" />
                        </SliderPrimitive.Root>
                      </div>

                      <button
                        type="button"
                        onClick={() => setMaxPlayers(prev => Math.min(15, prev + 1))}
                        disabled={maxPlayers >= 15}
                        className="w-9 h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white transition-all active:scale-95 cursor-pointer shrink-0 font-black text-base"
                        title="Increase"
                      >
                        +
                      </button>
                    </div>

                    <div className="flex justify-between items-center text-[10px] font-bold text-zinc-500 uppercase px-1">
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 2 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(Math.max(2, squadMembers.length))}>Min ({Math.max(2, squadMembers.length)})</span>
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 4 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(4)}>4 (Squad)</span>
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 11 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(11)}>11 (Team)</span>
                      <span className={`transition-colors cursor-pointer ${maxPlayers === 15 ? 'text-[#F35F03] font-black' : 'hover:text-zinc-300'}`} onClick={() => setMaxPlayers(15)}>15 (Max)</span>
                    </div>
                  </div>

                  {/* Save Button */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleSaveSquadChanges}
                      disabled={saving}
                      className="w-full py-4 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-[0_0_20px_rgba(243,95,3,0.35)] transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />} 
                      <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ─── JOIN TEAM VIEW ─── */}
              {view === 'join' && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300 flex flex-col h-full py-4">
                  <div className="text-center py-4 select-none">
                    <div className="w-16 h-16 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mx-auto mb-3 shadow-[0_0_20px_rgba(243,95,3,0.15)]">
                      <QrCode className="w-8 h-8 text-[#F35F03]" />
                    </div>
                    <h3 className="text-white font-black text-lg tracking-wide uppercase">Have a Team Code?</h3>
                    <p className="text-zinc-500 text-xs mt-1 max-w-xs mx-auto">
                      Enter the 6-digit Team Code or scan the QR code to request to join your friends.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-black text-zinc-400 uppercase tracking-widest block text-center">
                      Team Code
                    </label>
                    <input
                      type="text"
                      placeholder="000000"
                      maxLength={6}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      className="w-full bg-zinc-900 border border-white/10 text-white px-4 py-4 rounded-xl focus:border-[#F35F03] outline-none font-mono font-black text-2xl tracking-[0.4em] text-center transition-colors placeholder:text-zinc-700"
                    />
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleScanClick}
                      className="w-14 h-14 bg-zinc-900 hover:bg-zinc-850 border border-white/10 hover:border-[#F35F03] text-zinc-300 hover:text-white rounded-xl transition-all flex items-center justify-center shrink-0 cursor-pointer"
                      title="Scan QR Code"
                    >
                      <ScanLine className="w-6 h-6 text-[#F35F03]" />
                    </button>
                    
                    <button
                      type="button"
                      onClick={() => joinSquad(joinCode)}
                      disabled={joining || joinCode.length < 6}
                      className="flex-1 py-4 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-[0_0_20px_rgba(243,95,3,0.35)] transition-all active:scale-95 flex items-center justify-center gap-2 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                    >
                      {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send Join Request'}
                    </button>
                  </div>
                </div>
              )}

              {/* ─── SCAN QR VIEW ─── */}
              {view === 'scan' && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300 flex flex-col h-full relative items-center justify-center py-8">
                  <style>
                    {`
                      @keyframes scanLine {
                        0% { top: 0%; }
                        50% { top: 100%; }
                        100% { top: 0%; }
                      }
                      .animate-scan-line {
                        animation: scanLine 2.5s ease-in-out infinite;
                      }
                    `}
                  </style>
                  
                  <div className="w-[280px] h-[280px] rounded-3xl overflow-hidden relative shadow-[0_0_50px_rgba(243,95,3,0.15)] ring-4 ring-[#F35F03]/30 ring-offset-4 ring-offset-black">
                    <CustomScanner
                      onScan={(result) => {
                        if (result && result.length > 0) {
                          const scanned = String(result[0].rawValue || '').trim().toUpperCase();
                          setJoinCode(scanned);
                          setView('join');
                          if (scanned.length === 6) {
                            joinSquad(scanned);
                          }
                        }
                      }}
                      onError={(error) => {
                        console.error("Scanner Error:", error);
                      }}
                    />
                    
                    <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-[#F35F03] rounded-tl-3xl z-10" />
                    <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-[#F35F03] rounded-tr-3xl z-10" />
                    <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-[#F35F03] rounded-bl-3xl z-10" />
                    <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-[#F35F03] rounded-br-3xl z-10" />

                    <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#F35F03] shadow-[0_0_15px_#F35F03] animate-scan-line z-20" />
                  </div>
                  
                  <div className="text-center mt-4">
                    <p className="text-white text-base font-black uppercase tracking-wider mb-1">Align QR Code</p>
                    <p className="text-zinc-500 text-xs font-medium tracking-wide">Position Team QR inside the frame</p>
                  </div>
                </div>
              )}

              {/* ─── REQUESTS VIEW ─── */}
              {view === 'requests' && (
                <div className="space-y-4 animate-in slide-in-from-right-4 duration-300">
                  {requests.length === 0 ? (
                    <div className="text-center py-12 bg-zinc-950 border border-white/10 rounded-2xl">
                      <UserCheck className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
                      <h3 className="text-white font-black text-base uppercase tracking-wider">No Pending Requests</h3>
                      <p className="text-zinc-500 text-xs mt-1">New join requests will appear here.</p>
                    </div>
                  ) : (
                    requests.map(req => (
                      <div key={req.id} className="bg-zinc-900/80 border border-white/10 p-4 rounded-2xl flex items-center justify-between gap-3 shadow-md">
                        <div className="min-w-0">
                          <p 
                            onClick={() => setViewProfileId(req.requester_uid)}
                            className="text-white font-bold text-sm truncate cursor-pointer hover:text-[#F35F03] transition-colors"
                          >
                            {req.requester_ign || 'Player'}
                          </p>
                          <p className="text-zinc-500 text-[10px] uppercase font-bold mt-0.5">UID: {req.requester_uid}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button 
                            type="button"
                            onClick={() => acceptRequest(req.id, req.requester_uid)} 
                            className="px-3.5 py-1.5 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase tracking-wider rounded-lg shadow-sm transition-all active:scale-95 cursor-pointer"
                          >
                            Accept
                          </button>
                          <button 
                            type="button"
                            onClick={() => rejectRequest(req.id, req.requester_uid)} 
                            className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white font-bold text-xs uppercase rounded-lg transition-all active:scale-95 cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* ─── INVITE FRIENDS SLIDE-OVER ─── */}
        <div 
          className={`absolute top-0 right-0 h-full bg-black border-l border-white/10 transition-transform duration-300 z-50 shadow-[-10px_0_40px_rgba(0,0,0,0.8)] flex flex-col ${showFriendSheet ? 'translate-x-0 w-full sm:w-[90%]' : 'translate-x-full w-full sm:w-[90%]'}`}
        >
          <div className="h-14 bg-black px-4 flex items-center justify-between border-b border-white/[0.08] shrink-0">
            <h3 className="text-white font-black uppercase tracking-wider flex items-center gap-2 text-sm">
              <UserPlus className="w-4 h-4 text-[#F35F03]" /> 
              <span>Invite Friends</span>
            </h3>
            <button 
              type="button"
              onClick={() => setShowFriendSheet(false)}
              className="w-8 h-8 flex items-center justify-center bg-zinc-900 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
            {friendsLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="w-8 h-8 text-[#F35F03] animate-spin" />
              </div>
            ) : friends.length === 0 ? (
              <div className="text-center py-12 bg-zinc-950 border border-white/10 rounded-2xl">
                <Users className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
                <h3 className="text-white font-black text-sm uppercase tracking-wider">No Friends Found</h3>
                <p className="text-zinc-500 text-xs mt-1">Add friends first to invite them.</p>
              </div>
            ) : (
              <div className="space-y-2 pb-6">
                {friends.map(friend => {
                  const isMember = squadMembers.some(m => m.uid === friend.uid || m.id === friend.id);
                  const isInvited = invitedFriends.includes(friend.id) || invitedFriends.includes(friend.uid);
                  
                  return (
                    <div key={friend.id} className="bg-zinc-900/60 border border-white/5 p-3 rounded-xl flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <img 
                          src={friend.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${friend.uid || friend.id}`} 
                          alt={friend.ign}
                          className="w-10 h-10 rounded-xl bg-zinc-950 object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-white font-bold text-xs sm:text-sm truncate">
                            {friend.ign || friend.displayName || 'Friend'}
                          </p>
                          <p className="text-zinc-500 text-[10px] uppercase font-bold mt-0.5 truncate">
                            UID: {friend.game_id || friend.uid || friend.id}
                          </p>
                        </div>
                      </div>
                      
                      {isMember ? (
                        <span className="text-zinc-500 text-[10px] font-bold uppercase bg-zinc-800 px-2 py-1 rounded-md shrink-0">
                          Joined
                        </span>
                      ) : isInvited ? (
                        <button 
                          type="button"
                          onClick={() => inviteFriend(friend)}
                          className="px-3 py-1.5 bg-zinc-900 border border-white/10 hover:border-[#F35F03]/40 text-zinc-400 hover:text-white font-bold text-xs uppercase rounded-lg flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                        >
                          <Send className="w-3 h-3 text-[#F35F03]" /> 
                          <span>Resend</span>
                        </button>
                      ) : (
                        <button 
                          type="button"
                          onClick={() => inviteFriend(friend)}
                          className="px-3 py-1.5 bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black text-xs uppercase rounded-lg flex items-center gap-1 transition-all active:scale-95 cursor-pointer shrink-0 shadow-sm"
                        >
                          <Send className="w-3 h-3" /> 
                          <span>Invite</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Player Profile Overlay Modal */}
        {viewProfileId && (
          <div className="absolute inset-0 z-[1200] bg-black overflow-y-auto animate-in slide-in-from-right-full duration-200">
            <PlayerProfile 
              inlineUid={viewProfileId} 
              isDrawer={true} 
              onClose={() => setViewProfileId(null)} 
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
