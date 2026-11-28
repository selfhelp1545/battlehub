import React, { useState, useEffect, useRef } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
import { createPortal } from "react-dom";
import { 
  Shield, 
  Users, 
  Settings, 
  UserPlus, 
  X, 
  Save, 
  ArrowRight, 
  Check, 
  Upload, 
  Loader2, 
  Copy, 
  Trash2, 
  Image as ImageIcon, 
  Video,
  Search, 
  RefreshCw, 
  FileText,
  ChevronLeft,
  ChevronRight,
  Camera,
  Crown,
  UserMinus,
  Ban,
  MoreVertical,
  Link as LinkIcon,
  MessageSquare,
  Phone,
  Info
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { UserGroup, User } from "@/api/entities";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/lib/supabaseClient";
import { db } from '@/lib/supabaseAdapter';
import { doc, updateDoc, arrayUnion, addDoc, collection, serverTimestamp, getDocs, query, where } from '@/lib/supabaseAdapter';
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { UploadFile } from "@/integrations/Core";
import InviteParticipantsDrawer from "./InviteParticipantsDrawer";
import GroupParticipantsDrawer from "./GroupParticipantsDrawer";
import GroupPendingRequestsDrawer from "./GroupPendingRequestsDrawer";
import GroupMediaDrawer from "./GroupMediaDrawer";
import PlayerProfile from "@/pages/PlayerProfile";
import { useCall } from "@/lib/CallContext";
import { useSearchParams, useNavigate } from "react-router-dom";
import { isUserOnline } from "@/lib/utils";

// Premium flat palette matching BattleHub 3.0 & MessagesDrawer
const AVATAR_COLORS = [
  'bg-[#f57c00]', // Warm Orange
  'bg-[#e91e63]', // Magenta / Pink
  'bg-[#0288d1]', // Sky Blue
  'bg-[#7b1fa2]', // Purple
  'bg-[#00897b]', // Teal
  'bg-[#e65100]', // Burnt Orange
  'bg-[#3949ab]', // Indigo
  'bg-[#d81b60]', // Rose Pink
  'bg-[#ef6c00]', // Deep Orange
  'bg-[#c2185b]', // Deep Magenta
];

const getAvatarBg = (name = '') => {
  if (!name) return 'bg-[#f57c00]';
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

export default function GroupSettingsDrawer({ group, isOpen, onClose, onGroupUpdated, onLeaveGroup, onDeleteGroup }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [isAdmin, setIsAdmin] = useState(false);
  const [members, setMembers] = useState([]);
  const [pendingUsers, setPendingUsers] = useState([]);
  const [isEditing, setIsEditing] = useState(false);
  const [is3DotMenuOpen, setIs3DotMenuOpen] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [isMemberSearchOpen, setIsMemberSearchOpen] = useState(false);
  const topMemberSearchInputRef = useRef(null);
  const inlineMemberSearchInputRef = useRef(null);
  const memberFocusTimeoutRef = useRef(null);

  const handleCloseMemberSearch = () => {
    if (memberFocusTimeoutRef.current) clearTimeout(memberFocusTimeoutRef.current);
    topMemberSearchInputRef.current?.blur();
    inlineMemberSearchInputRef.current?.blur();
    setIsMemberSearchOpen(false);
    setTimeout(() => {
      setMemberSearchQuery("");
    }, 280);
  };

  const handleOpenMemberSearch = () => {
    if (memberFocusTimeoutRef.current) clearTimeout(memberFocusTimeoutRef.current);
    setIsMemberSearchOpen(true);
    memberFocusTimeoutRef.current = setTimeout(() => {
      if (scrollProgressRef.current > 0.5) {
        topMemberSearchInputRef.current?.focus({ preventScroll: true });
      } else {
        inlineMemberSearchInputRef.current?.focus({ preventScroll: true });
      }
    }, 285);
  };

  const toggleMemberSearch = () => {
    if (isMemberSearchOpen) {
      handleCloseMemberSearch();
    } else {
      handleOpenMemberSearch();
    }
  };

  const [scrollProgress, setScrollProgress] = useState(0);
  const scrollProgressRef = useRef(0);
  const outerScrollRef = useRef(null);
  const animationFrameRef = useRef(null);
  const touchStartYRef = useRef(null);
  const touchStartProgressRef = useRef(0);

  // Smoothly animates progress to target (0 or 1) using easeOutCubic curve
  const animateProgressTo = (target) => {
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    
    const startTime = performance.now();
    const startProgress = scrollProgressRef.current;
    const distance = target - startProgress;
    if (Math.abs(distance) < 0.005) {
      scrollProgressRef.current = target;
      setScrollProgress(target);
      return;
    }
    
    const duration = 250; // 250ms smooth ease
    const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
    
    const step = (now) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const val = startProgress + distance * easeOutCubic(t);
      
      scrollProgressRef.current = val;
      setScrollProgress(val);
      
      if (t < 1) {
        animationFrameRef.current = requestAnimationFrame(step);
      } else {
        scrollProgressRef.current = target;
        setScrollProgress(target);
      }
    };
    
    animationFrameRef.current = requestAnimationFrame(step);
  };

  // Helper to expand back to normal hero state
  const resetToHeroState = () => {
    if (outerScrollRef.current) {
      outerScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    animateProgressTo(0);
  };

  // Touch gesture handlers for mobile
  const handleTouchStart = (e) => {
    const containerTop = outerScrollRef.current?.scrollTop || 0;
    if (containerTop <= 5) {
      touchStartYRef.current = e.touches[0].clientY;
      touchStartProgressRef.current = scrollProgressRef.current;
    } else {
      touchStartYRef.current = null;
    }
  };

  const handleTouchMove = (e) => {
    if (touchStartYRef.current === null) return;
    const currentY = e.touches[0].clientY;
    const deltaY = touchStartYRef.current - currentY; // Positive = swiping UP, Negative = swiping DOWN
    const currentP = scrollProgressRef.current;

    // Transitioning between expanded (0) and collapsed (1)
    if ((deltaY > 0 && currentP < 1) || (deltaY < 0 && currentP > 0)) {
      // 90px finger drag moves 0 -> 1 smoothly
      const target = touchStartProgressRef.current + deltaY / 90;
      const clamped = Math.min(1, Math.max(0, target)); // Clamped firmly at 1.0! STOPS AT FINAL POSITION!
      scrollProgressRef.current = clamped;
      setScrollProgress(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (touchStartYRef.current === null) return;
    touchStartYRef.current = null;
    const current = scrollProgressRef.current;
    // Settle cleanly into either 1 (final collapsed) or 0 (initial expanded)
    if (current > 0.4 && current < 1) {
      animateProgressTo(1);
    } else if (current <= 0.4 && current > 0) {
      animateProgressTo(0);
    }
  };

  // Mouse wheel handler for PC
  const handleWheel = (e) => {
    const containerTop = outerScrollRef.current?.scrollTop || 0;
    const isDown = e.deltaY > 0;
    const isUp = e.deltaY < 0;
    const current = scrollProgressRef.current;

    // On PC: mouse wheel smoothly transitions between 0 and 1
    if (containerTop <= 5) {
      if (isDown && current < 1) {
        animateProgressTo(1);
      } else if (isUp && current > 0) {
        animateProgressTo(0);
      }
    }
  };

  // Outer container scroll handler: locks progress at 1 if user scrolled down into options
  const handleOuterScroll = (e) => {
    const top = e.currentTarget.scrollTop;
    if (top > 10 && scrollProgressRef.current < 1) {
      scrollProgressRef.current = 1;
      setScrollProgress(1);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setIsEditing(false);
      setIsMemberSearchOpen(false);
      setMemberSearchQuery("");
      setIsMemberDrawerOpen(false);
      setSelectedMember(null);
      setSelectedProfile(null);
      scrollProgressRef.current = 0;
      setScrollProgress(0);
      touchStartYRef.current = null;
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
      if (memberFocusTimeoutRef.current) clearTimeout(memberFocusTimeoutRef.current);
    }
  }, [isOpen]);

  const [selectedMember, setSelectedMember] = useState(null);
  const [isMemberDrawerOpen, setIsMemberDrawerOpen] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState(null);

  const handleOpenMemberDrawer = (member) => {
    setSelectedMember(member);
    requestAnimationFrame(() => {
      setIsMemberDrawerOpen(true);
    });
  };

  const handleCloseMemberDrawer = () => {
    setIsMemberDrawerOpen(false);
    setTimeout(() => {
      setSelectedMember(null);
    }, 280);
  };

  let initiateCall = null;
  try {
    const callCtx = useCall();
    initiateCall = callCtx?.initiateCall;
  } catch (e) {
    // call context outside provider safe fallback
  }

  const handleMessageMember = (member) => {
    if (!member?.id || !user?.id) return;
    const currentUserId = user.id;
    const friendId = member.id;
    const chatId = `direct_${[currentUserId, friendId].sort().join('_')}`;
    handleCloseMemberDrawer();
    onClose();
    navigate(`/profile?openDrawer=message&chatId=${chatId}`);
  };

  const handleVoiceCall = (member) => {
    if (initiateCall) {
      initiateCall({ ...member, isGroup: false }, 'webrtc', false);
      handleCloseMemberDrawer();
    } else {
      toast.error("Call service unavailable");
    }
  };

  const handleVideoCall = (member) => {
    if (initiateCall) {
      initiateCall({ ...member, isGroup: false }, 'webrtc', true);
      handleCloseMemberDrawer();
    } else {
      toast.error("Call service unavailable");
    }
  };

  const handleInfoMember = (member) => {
    setSelectedProfile(member);
    handleCloseMemberDrawer();
  };
  const [recentMedia, setRecentMedia] = useState([]);
  const [mediaCount, setMediaCount] = useState(0);

  const [searchParams, setSearchParams] = useSearchParams();
  const isInviteOpen = searchParams.get('drawer') === 'invite';
  const isParticipantsOpen = searchParams.get('drawer') === 'participants';
  const isPendingRequestsOpen = searchParams.get('drawer') === 'requests';
  const isQrOpen = searchParams.get('drawer') === 'qr';

  const setIsInviteOpen = (isOpen) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (isOpen) next.set('drawer', 'invite');
      else next.delete('drawer');
      return next;
    }, { replace: true });
  };

  const setIsParticipantsOpen = (isOpen) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (isOpen) next.set('drawer', 'participants');
      else next.delete('drawer');
      return next;
    }, { replace: true });
  };

  const setIsPendingRequestsOpen = (isOpen) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (isOpen) next.set('drawer', 'requests');
      else next.delete('drawer');
      return next;
    }, { replace: true });
  };

  const setIsQrOpen = (isOpen) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (isOpen) next.set('drawer', 'qr');
      else next.delete('drawer');
      return next;
    }, { replace: true });
  };
  
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [deleteCountdown, setDeleteCountdown] = useState(3);
  
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editBanner, setEditBanner] = useState("");
  const [editDp, setEditDp] = useState("");
  const [editEditInfo, setEditEditInfo] = useState("all");
  const [editSendMessages, setEditSendMessages] = useState("all");
  const [editApproveNew, setEditApproveNew] = useState(false);
  const [editAddMembers, setEditAddMembers] = useState("all");
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingDp, setUploadingDp] = useState(false);
  
  const [localMediaOpen, setLocalMediaOpen] = useState(false);
  const isMediaDrawerOpen = localMediaOpen || searchParams.get('drawer') === 'media';
  
  const setIsMediaDrawerOpen = (isOpen) => {
    setLocalMediaOpen(isOpen);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (isOpen) next.set('drawer', 'media');
      else next.delete('drawer');
      return next;
    }, { replace: true });
  };

  const isMuteModalOpen = searchParams.get('drawer') === 'mute';
  const setIsMuteModalOpen = (isOpen) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (isOpen) next.set('drawer', 'mute');
      else next.delete('drawer');
      return next;
    }, { replace: true });
  };
  
  const [muteDuration, setMuteDuration] = useState("");
  
  const isReportModalOpen = searchParams.get('drawer') === 'report';
  const setIsReportModalOpen = (isOpen) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (isOpen) next.set('drawer', 'report');
      else next.delete('drawer');
      return next;
    }, { replace: true });
  };
  const [reportReasonText, setReportReasonText] = useState("");
  const [reportProofFile, setReportProofFile] = useState(null);
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const reportFileInputRef = useRef(null);
  
  const isMuted = user?.muted_chats?.[group?.id] > Date.now();

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    try {
      const { file_url } = await UploadFile({ file });
      setEditBanner(file_url);
      toast.success("Banner updated!");
    } catch (err) {
      toast.error("Upload failed. Please try again.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleDpUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDp(true);
    try {
      const { file_url } = await UploadFile({ file });
      setEditDp(file_url);
      // Auto-save DP if not in manual edit mode
      await UserGroup.update(group.id, { dp: file_url });
      if (onGroupUpdated) onGroupUpdated();
      toast.success("Group icon updated!");
    } catch (err) {
      toast.error("Upload failed. Please try again.");
    } finally {
      setUploadingDp(false);
    }
  };

  useEffect(() => {
    if (group && user) {
      const adminList = Array.isArray(group.admins) ? group.admins : [group.admin_id].filter(Boolean);
      const isUserAdmin = adminList.includes(user?.id) || 
                          adminList.includes(user?.auth_id) || 
                          group.admin_id === user?.id || 
                          group.admin_id === user?.auth_id;
      setIsAdmin(!!isUserAdmin);
      setEditName(group.name);
      setEditDesc(group.description || "");
      setEditBanner(group.banner || "");
      setEditDp(group.dp || "");
      setEditEditInfo(group.settings_edit_info || "all");
      setEditSendMessages(group.settings_send_messages || "all");
      setEditApproveNew(group.settings_approve_new || false);
      setEditAddMembers(group.settings_add_members || "all");
      
      const loadUsers = async () => {
        try {
          // 0. Fetch fresh group directly from Supabase
          let targetGroup = group;
          if (group?.id) {
            const { data: fresh } = await supabase
              .from('user_groups')
              .select('*')
              .eq('id', group.id)
              .maybeSingle();
            if (fresh) targetGroup = fresh;
          }

          // 1. Batch load members from Supabase & deduplicate strictly by user
          const rawMemberIds = (targetGroup.members || []).filter(Boolean);
          const loadedMembers = [];
          if (rawMemberIds.length > 0) {
            const cleanM = Array.from(new Set(rawMemberIds.map(id => String(id).replace(/[(),]/g, '').trim()))).filter(Boolean);
            const [mById, mByAuthId] = await Promise.all([
              supabase.from('users').select('id, auth_id, ign, full_name, avatar_url, role, bio, activity_status').in('id', cleanM).then(r => r.data || []).catch(() => []),
              supabase.from('users').select('id, auth_id, ign, full_name, avatar_url, role, bio, activity_status').in('auth_id', cleanM).then(r => r.data || []).catch(() => [])
            ]);

            const userMap = new Map();
            const registerUser = (u) => {
              if (!u) return;
              const primaryKey = u.id || u.auth_id;
              if (primaryKey && !userMap.has(primaryKey)) {
                userMap.set(primaryKey, u);
              }
              if (u.id) userMap.set(u.id, u);
              if (u.auth_id) userMap.set(u.auth_id, u);
            };

            for (const u of [...(mById || []), ...(mByAuthId || [])]) {
              registerUser(u);
            }

            // Fallback for any genuine unindexed user IDs
            for (const uid of cleanM) {
              if (!userMap.has(uid)) {
                const u = await User.get(uid).catch(() => null);
                if (u && (u.id || u.auth_id)) {
                  registerUser(u);
                }
              }
            }

            const distinctUsers = Array.from(new Set(Array.from(userMap.values())));
            loadedMembers.push(...distinctUsers);
          }
          setMembers(loadedMembers);
          
          // 2. Load pending members (Only for admins)
          let loadedPending = [];
          const rawPending = (targetGroup.pending_members || []).filter(Boolean);
          if (isUserAdmin && rawPending.length > 0) {
            const cleanP = Array.from(new Set(rawPending.map(id => String(id).replace(/[(),]/g, '').trim()))).filter(Boolean);
            const [byId, byAuthId] = await Promise.all([
              supabase.from('users').select('id, auth_id, ign, full_name, avatar_url, role').in('id', cleanP).then(r => r.data || []).catch(() => []),
              supabase.from('users').select('id, auth_id, ign, full_name, avatar_url, role').in('auth_id', cleanP).then(r => r.data || []).catch(() => [])
            ]);

            const pendingMap = new Map();
            const registerPending = (u) => {
              if (!u) return;
              const primaryKey = u.id || u.auth_id;
              if (primaryKey && !pendingMap.has(primaryKey)) {
                pendingMap.set(primaryKey, u);
              }
              if (u.id) pendingMap.set(u.id, u);
              if (u.auth_id) pendingMap.set(u.auth_id, u);
            };

            for (const u of [...(byId || []), ...(byAuthId || [])]) {
              registerPending(u);
            }

            for (const pid of cleanP) {
              if (!pendingMap.has(pid)) {
                const u = await User.get(pid).catch(() => null);
                if (u && (u.id || u.auth_id)) {
                  registerPending(u);
                } else {
                  pendingMap.set(pid, { id: pid, ign: pid, username: pid });
                }
              }
            }
            loadedPending = Array.from(new Set(Array.from(pendingMap.values())));
          }
          setPendingUsers(loadedPending);
        } catch (e) {
          console.error("Error loading group users:", e);
        }
      };
      loadUsers();

      let gChannel = null;
      if (group?.id) {
        gChannel = supabase.channel(`group-settings-realtime-${group.id}-${Math.random()}`)
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'user_groups', filter: `id=eq.${group.id}` }, () => {
            loadUsers();
          })
          .subscribe();
      }

      // Load Recent Media thumbnails for the preview strip (Supabase single source of truth)
      const fetchRecentMedia = async () => {
        try {
          if (!group?.id) return;
          const { data: messages, error } = await supabase
            .from('group_chat_messages')
            .select('*')
            .eq('group_id', group.id)
            .order('created_at', { ascending: false });

          if (error) {
            console.error("Failed to load group messages for preview", error);
            return;
          }

          const mediaList = [];
          const currentUserId = user?.id || user?.auth_id;
          (messages || []).forEach(data => {
            if (data.is_deleted) return;
            if (data.cleared_by && Array.isArray(data.cleared_by) && currentUserId && data.cleared_by.includes(currentUserId)) return;
            
            const msgType = (data.message_type || 'text').toLowerCase();
            const rawMsg = typeof data.message === 'string' ? data.message : '';
            const isImage = msgType === 'image' || ((!msgType || msgType === 'text') && /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(rawMsg));
            const isVideo = msgType === 'video' || ((!msgType || msgType === 'text') && /\.(mp4|webm|mov|m4v)($|\?|::)/i.test(rawMsg));
            const isDoc = msgType === 'document' || msgType === 'file' || msgType === 'pdf' || ((!msgType || msgType === 'text') && /\.(pdf|docx?|xlsx?|txt|zip)($|\?|::)/i.test(rawMsg));

            if (isImage || isVideo || isDoc) {
              const url = (data.media_url || rawMsg).split('::')[0];
              if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
                mediaList.push({
                  url,
                  type: isVideo ? 'video' : isDoc ? 'document' : 'image',
                  time: data.created_at || data.created_date
                });
              }
            } else if (data.attachments && Array.isArray(data.attachments)) {
              data.attachments.forEach(att => {
                const attType = (att.type || '').toLowerCase();
                if (attType.startsWith('image') || attType.startsWith('video') || /\.(jpe?g|png|webp|gif|mp4|webm)($|\?)/i.test(att.url || '')) {
                  mediaList.push({
                    url: att.url,
                    type: attType.startsWith('video') ? 'video' : 'image',
                    time: data.created_at
                  });
                }
              });
            }
          });

          setRecentMedia(mediaList.slice(0, 4));
          setMediaCount(mediaList.length);
        } catch (err) {
          console.error("Failed to load recent media preview", err);
        }
      };
      fetchRecentMedia();
    }
  }, [group, user]);

  const handleOpenEditing = () => {
    setEditName(group?.name || "");
    setEditDesc(group?.description || "");
    setEditBanner(group?.banner || "");
    setEditDp(group?.dp || "");
    setEditEditInfo(group?.settings_edit_info || "all");
    setEditSendMessages(group?.settings_send_messages || "all");
    setEditApproveNew(group?.settings_approve_new || false);
    setEditAddMembers(group?.settings_add_members || "all");
    setIsEditing(true);
  };

  const handleCancelEditing = () => {
    setIsEditing(false);
    setEditName(group?.name || "");
    setEditDesc(group?.description || "");
    setEditBanner(group?.banner || "");
    setEditDp(group?.dp || "");
    setEditEditInfo(group?.settings_edit_info || "all");
    setEditSendMessages(group?.settings_send_messages || "all");
    setEditApproveNew(group?.settings_approve_new || false);
    setEditAddMembers(group?.settings_add_members || "all");
  };

  const handleSaveSettings = async () => {
    if (!editName.trim()) {
      toast.error("Group name cannot be empty");
      return;
    }
    try {
      await UserGroup.update(group.id, {
        name: editName.trim(),
        description: editDesc,
        banner: editBanner,
        dp: editDp,
        settings_edit_info: editEditInfo,
        settings_send_messages: editSendMessages,
        settings_approve_new: editApproveNew,
        settings_add_members: editAddMembers
      });
      setIsEditing(false);
      if (onGroupUpdated) onGroupUpdated();
      toast.success("Group settings updated!");
    } catch(e) {
      console.error(e);
      toast.error("Failed to update settings");
    }
  };

  const handleToggleAdmin = async (member, isCurrentlyAdmin) => {
    const currentAdmins = group.admins || [group.admin_id];
    if (isCurrentlyAdmin) {
      if (group.admin_id === member.id) {
        toast.error("The group creator cannot be removed as admin.");
        return;
      }
      if (window.confirm(`Remove ${member.ign || member.username || member.name || "User"} as admin?`)) {
        const updated = currentAdmins.filter(id => id !== member.id);
        await UserGroup.update(group.id, { admins: updated });
        if (onGroupUpdated) onGroupUpdated();
        toast.success("Admin status removed.");
      }
    } else {
      if (window.confirm(`Make ${member.ign || member.username || member.name || "User"} an admin?`)) {
        await UserGroup.update(group.id, { admins: [...currentAdmins, member.id] });
        if (onGroupUpdated) onGroupUpdated();
        toast.success("User is now an admin.");
      }
    }
  };

  const handleRemoveMember = async (member) => {
    const memberId = member.id || member;
    const memberName = member.ign || member.username || member.name || "User";
    if (window.confirm(`Remove ${memberName} from the group?`)) {
      try {
        const newMembers = group.members.filter(m => m !== memberId);
        const newAdmins = (group.admins || []).filter(m => m !== memberId);
        await UserGroup.update(group.id, { members: newMembers, admins: newAdmins });
        setMembers(prev => prev.filter(m => m.id !== memberId));
        if (onGroupUpdated) onGroupUpdated();
        toast.success("User removed from group.");
      } catch(e) {
        console.error(e);
        toast.error("Failed to remove member");
      }
    }
  };

  const handleBlockUser = async (member) => {
    const isBlocked = user?.blocked_users?.includes(member.id);
    const memberName = member.ign || member.username || member.name || "User";
    if (isBlocked) {
      if (window.confirm(`Are you sure you want to unblock ${memberName}?`)) {
        const newBlockedList = (user?.blocked_users || []).filter(id => id !== member.id);
        await User.update(user.id, { blocked_users: newBlockedList });
        if (user) user.blocked_users = newBlockedList;
        setMembers(prev => [...prev]);
        toast.success("User unblocked.");
      }
    } else {
      if (window.confirm(`Are you sure you want to block ${memberName}?`)) {
        const blockedList = user?.blocked_users || [];
        await User.update(user.id, { blocked_users: [...blockedList, member.id] });
        if (user) user.blocked_users = [...blockedList, member.id];
        setMembers(prev => [...prev]);
        toast.success("User blocked. They will no longer be able to message you.");
      }
    }
  };
  
  const handleMute = async () => {
    if (!muteDuration) return;
    try {
      let durationMs = 0;
      if (muteDuration === "8h") durationMs = 8 * 60 * 60 * 1000;
      else if (muteDuration === "1w") durationMs = 7 * 24 * 60 * 60 * 1000;
      else if (muteDuration === "always") durationMs = 100 * 365 * 24 * 60 * 60 * 1000;
      
      const userRef = doc(db, 'users', user.id);
      await updateDoc(userRef, {
        [`muted_chats.${group.id}`]: Date.now() + durationMs
      });
      
      toast.success("Group notifications muted");
      setIsMuteModalOpen(false);
    } catch(e) {
      console.error(e);
      toast.error("Failed to mute group");
    }
  };
  
  const handleUnmute = async () => {
    try {
      const userRef = doc(db, 'users', user.id);
      await updateDoc(userRef, {
        [`muted_chats.${group.id}`]: 0
      });
      toast.success("Group unmuted");
    } catch(e) {
      console.error(e);
      toast.error("Failed to unmute group");
    }
  };

  const handleClearChat = async () => {
    if (!confirm("Are you sure you want to clear chat history for this group? This will only clear it for you.")) return;
    try {
      const userRef = doc(db, 'users', user.id);
      await updateDoc(userRef, {
        [`cleared_group_chats.${group.id}`]: Date.now()
      });
      toast.success("Chat cleared successfully!");
    } catch (e) {
      console.error(e);
      toast.error("Failed to clear chat");
    }
  };

  const handleReportGroup = async () => {
    if (!reportReasonText.trim()) {
      toast.error("Please describe why you are reporting this group.");
      return;
    }
    if (!reportProofFile) {
      toast.error("Please attach an image as proof.");
      return;
    }
    
    setIsSubmittingReport(true);
    try {
      let evidenceUrl = null;
      if (reportProofFile) {
        const { file_url } = await UploadFile({ file: reportProofFile });
        evidenceUrl = file_url;
      }
      
      await addDoc(collection(db, "reports"), {
        type: "group",
        group_id: group.id,
        reported_ign: `Group: ${group.name}`,
        reporter_id: user.id,
        reporter_ign: user.ign || user.full_name || "Unknown",
        reason: "Group Abuse/Spam",
        description: reportReasonText.trim(),
        evidence_urls: evidenceUrl ? [evidenceUrl] : [],
        status: "Pending",
        created_date: new Date().toISOString(),
        created_at: serverTimestamp()
      });
      toast.success("Group reported for review. Thank you.");
      setIsReportModalOpen(false);
      setReportReasonText("");
      setReportProofFile(null);
    } catch(e) {
      toast.error("Failed to report group");
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const handleResetQr = async () => {
    if (!confirm("Are you sure you want to reset the invite link? The old link/QR will no longer work.")) return;
    try {
      const newCode = Math.floor(100000000 + Math.random() * 900000000).toString();
      await UserGroup.update(group.id, { invite_code: newCode });
      if (onGroupUpdated) onGroupUpdated();
      toast.success("Invite link has been reset!");
    } catch(e) {
      toast.error("Failed to reset link");
    }
  };
  
  useEffect(() => {
    let timer;
    if (isDeleteConfirmOpen && deleteCountdown > 0) {
      timer = setTimeout(() => setDeleteCountdown(deleteCountdown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [isDeleteConfirmOpen, deleteCountdown]);

  const isMenuEvent = (e) => {
    const origTarget = e?.detail?.originalEvent?.target || e?.target;
    if (!origTarget || typeof origTarget.closest !== 'function') return false;
    return !!(
      origTarget.closest('[data-radix-dropdown-menu-content]') ||
      origTarget.closest('[data-radix-menu-content]') ||
      origTarget.closest('[role="menu"]') ||
      origTarget.closest('[role="menuitem"]') ||
      origTarget.closest('[data-radix-popper-content-wrapper]') ||
      origTarget.closest('[data-radix-portal]')
    );
  };

  const handleExitGroup = () => {
    const admins = group.admins || [group.admin_id];
    if (isAdmin && admins.length === 1 && group.members.length > 1) {
      alert("You are the only admin. Please make someone else an admin before exiting.");
      return;
    }
    if (onLeaveGroup) onLeaveGroup();
  };

  const renderTextWithLinks = (text) => {
    if (!text) return null;
    const urlRegex = /((?:https?:\/\/|www\.)?[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/[^\s]*)?)/g;
    return text.split(urlRegex).map((part, i) => {
      if (part.match(urlRegex)) {
        let href = part;
        if (!href.startsWith('http://') && !href.startsWith('https://')) {
          href = 'https://' + href;
        }
        return (
          <a
            key={i}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#F35F03] hover:underline break-all font-medium"
            onClick={(e) => e.stopPropagation()}
          >
            {part}
          </a>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  if (!group) return null;

  const canAddMembers = isAdmin || group?.settings_add_members !== 'admins';
  const canEditGroup = isAdmin || group?.settings_edit_info !== 'admins';
  const totalMembersCount = (members && members.length > 0) ? members.length : (Array.isArray(group?.members) ? new Set(group.members).size : 0);
  const isCurrentUserMember = Boolean(group?.members?.some(id => id === user?.id || id === user?.auth_id));
  const activeMembersOnline = (members || []).filter(m => {
    if (!m) return false;
    const isMe = m.id === user?.id || m.id === user?.auth_id || m.auth_id === user?.id || m.auth_id === user?.auth_id;
    if (isMe) return true;
    return isUserOnline(m) || m.activity_status === 'Online' || m.activity_status === 'In Match';
  }).length;
  const onlineMembersCount = isCurrentUserMember ? Math.max(1, activeMembersOnline) : activeMembersOnline;
  const isAnyModalOpen = isQrOpen || isMuteModalOpen || isDeleteConfirmOpen || isReportModalOpen || !!selectedMember || !!selectedProfile;
  const isAnyNestedDrawerOpen = searchParams.get('drawer') !== null || isDeleteConfirmOpen || isAnyModalOpen || isEditing;

  // Filtered inline members based on search (With "You" pinned at the very top)
  const currentUserId = user?.id || user?.auth_id;
  const filteredMembers = members
    .filter(m => {
      if (!memberSearchQuery.trim()) return true;
      const q = memberSearchQuery.toLowerCase();
      const isMe = m.id === user?.id || m.id === user?.auth_id || m.auth_id === user?.id || m.auth_id === user?.auth_id;
      if (isMe && "you".includes(q)) return true;
      return (
        (m.ign && m.ign.toLowerCase().includes(q)) ||
        (m.username && m.username.toLowerCase().includes(q)) ||
        (m.name && m.name.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      const isAMe = a.id === user?.id || a.id === user?.auth_id || a.auth_id === user?.id || a.auth_id === user?.auth_id;
      const isBMe = b.id === user?.id || b.id === user?.auth_id || b.auth_id === user?.id || b.auth_id === user?.auth_id;
      if (isAMe) return -1;
      if (isBMe) return 1;
      return 0;
    });

  return (
    <>
      <Sheet open={isOpen} onOpenChange={(val) => {
        if (!val && !isAnyNestedDrawerOpen && !is3DotMenuOpen) {
          if (isEditing) {
            handleCancelEditing();
          } else {
            onClose();
          }
        }
      }} >
        <SheetContent 
          ref={outerScrollRef}
          side="right" 
          hideClose
          overlayClassName="z-[600] bg-black/60 backdrop-blur-sm"
          className={`fixed inset-y-0 right-0 z-[600] w-full sm:max-w-md bg-black border-l border-white/10 p-0 shadow-2xl pointer-events-auto overscroll-y-contain flex flex-col h-full ${
            isEditing ? 'overflow-hidden' : 'overflow-y-auto pb-12 no-scrollbar'
          }`}
          onTouchStart={isEditing ? undefined : handleTouchStart}
          onTouchMove={isEditing ? undefined : handleTouchMove}
          onTouchEnd={isEditing ? undefined : handleTouchEnd}
          onWheel={isEditing ? undefined : handleWheel}
          onScroll={isEditing ? undefined : handleOuterScroll}
          onInteractOutside={(e) => {
            e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            e.preventDefault();
          }}
          onFocusOutside={(e) => {
            e.preventDefault();
          }}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{isEditing ? "Group Settings" : "Group Info"}</SheetTitle>
          </SheetHeader>

          {isEditing ? (
            /* ================== DEDICATED GROUP SETTINGS EDIT PAGE ================== */
            <div className="flex flex-col h-full bg-black text-white">
              {/* Edit Page Sticky Top Bar */}
              <div className="sticky top-0 z-30 h-14 px-3 sm:px-4 bg-black/95 backdrop-blur-md border-b border-white/10 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <button 
                    type="button"
                    onClick={handleCancelEditing} 
                    className="w-9 h-9 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                    title="Back to Group Info"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <h1 className="font-bold text-base text-white">Group Settings</h1>
                </div>

                {/* Save Button */}
                <button 
                  type="button"
                  onClick={handleSaveSettings}
                  className="bg-[#F35F03] hover:bg-[#d95302] text-white text-xs font-bold px-3.5 py-1.5 rounded-full shadow-md shadow-[#F35F03]/20 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>

              {/* Edit Page Scrollable Form */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-20">
                {/* 1. Group Icon / DP */}
                <div className="flex flex-col items-center justify-center py-2">
                  <div className="relative mb-2">
                    <div className="w-24 h-24 rounded-full ring-2 ring-white/15 shadow-2xl overflow-hidden bg-zinc-900 flex items-center justify-center">
                      <Avatar className="w-full h-full border-0 ring-0 shadow-none">
                        <AvatarImage src={editDp || group.dp} className="object-cover w-full h-full" />
                        <AvatarFallback className={`${getAvatarBg(editName || group.name)} text-white font-black text-3xl border-0 select-none`}>
                          {(editName || group.name) ? (editName || group.name).substring(0, 2).toUpperCase() : 'GP'}
                        </AvatarFallback>
                      </Avatar>
                    </div>
                    <label 
                      className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#F35F03] hover:bg-[#d95302] text-white flex items-center justify-center cursor-pointer shadow-lg ring-2 ring-black active:scale-90 z-20 transition-all"
                      title="Change Group Icon"
                    >
                      {uploadingDp ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <Camera className="w-4 h-4 text-white" />}
                      <input type="file" accept="image/*" className="hidden" onChange={handleDpUpload} />
                    </label>
                  </div>
                  <span className="text-[11px] text-zinc-400">Tap camera to change group icon</span>
                </div>

                {/* 2. Group Name */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">Group Name</label>
                  <input 
                    className="w-full bg-zinc-900/80 border border-white/15 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/30 rounded-xl px-3.5 py-2.5 text-white text-sm outline-none transition-all placeholder:text-zinc-600" 
                    value={editName} 
                    onChange={e => setEditName(e.target.value)} 
                    placeholder="Enter group name..."
                  />
                </div>

                {/* 3. Description */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">Description</label>
                  <textarea 
                    className="w-full bg-zinc-900/80 border border-white/15 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/30 rounded-xl px-3.5 py-2.5 text-white text-sm outline-none transition-all placeholder:text-zinc-600 resize-none" 
                    value={editDesc} 
                    onChange={e => setEditDesc(e.target.value)} 
                    rows={3}
                    placeholder="What's this group about?"
                  />
                </div>

                {/* 4. Banner Image (Optional) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">Group Banner (Optional)</label>
                  <div className="flex gap-3 items-center">
                    <div className="flex-1 h-14 bg-zinc-900 border border-white/10 rounded-xl overflow-hidden flex items-center justify-center relative">
                      {editBanner ? (
                        <img src={editBanner} className="w-full h-full object-cover" alt="Banner preview" />
                      ) : (
                        <span className="text-xs text-zinc-500">No banner uploaded</span>
                      )}
                    </div>
                    <label className="cursor-pointer shrink-0 bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-200 hover:text-white px-3 py-2.5 rounded-xl transition-all flex items-center gap-2 text-xs font-medium">
                      {uploadingBanner ? <Loader2 className="w-4 h-4 animate-spin text-[#F35F03]" /> : <Upload className="w-4 h-4" />}
                      <span>Upload</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleFileUpload} />
                    </label>
                  </div>
                </div>

                <div className="h-px bg-white/10 w-full my-3" />

                {/* 5. Group Permissions */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#F35F03]" />
                    <span>Group Permissions</span>
                  </h3>

                  <div className="bg-zinc-950 border border-white/10 rounded-2xl p-3.5 space-y-3.5 divide-y divide-white/5">
                    <div className="flex justify-between items-center text-sm pt-0.5">
                      <div>
                        <span className="text-zinc-200 font-medium block">Edit Group Info</span>
                        <span className="text-[11px] text-zinc-500">Who can change name, icon & description</span>
                      </div>
                      <select 
                        className="bg-zinc-900 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#F35F03]" 
                        value={editEditInfo} 
                        onChange={e => setEditEditInfo(e.target.value)}
                      >
                        <option value="all">All Members</option>
                        <option value="admins">Admins Only</option>
                      </select>
                    </div>

                    <div className="flex justify-between items-center text-sm pt-3">
                      <div>
                        <span className="text-zinc-200 font-medium block">Send Messages</span>
                        <span className="text-[11px] text-zinc-500">Who can send messages in this group</span>
                      </div>
                      <select 
                        className="bg-zinc-900 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#F35F03]" 
                        value={editSendMessages} 
                        onChange={e => setEditSendMessages(e.target.value)}
                      >
                        <option value="all">All Members</option>
                        <option value="admins">Admins Only</option>
                      </select>
                    </div>

                    <div className="flex justify-between items-center text-sm pt-3">
                      <div>
                        <span className="text-zinc-200 font-medium block">Require Admin Approval</span>
                        <span className="text-[11px] text-zinc-500">New members must be approved by admin</span>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-3">
                        <input type="checkbox" checked={editApproveNew} onChange={e => setEditApproveNew(e.target.checked)} className="sr-only peer" />
                        <div className="w-10 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#F35F03]"></div>
                      </label>
                    </div>

                    <div className="flex justify-between items-center text-sm pt-3">
                      <div>
                        <span className="text-zinc-200 font-medium block">Add New Members</span>
                        <span className="text-[11px] text-zinc-500">Who can invite or add participants</span>
                      </div>
                      <select 
                        className="bg-zinc-900 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#F35F03]" 
                        value={editAddMembers} 
                        onChange={e => setEditAddMembers(e.target.value)}
                      >
                        <option value="all">All Members</option>
                        <option value="admins">Admins Only</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* 6. Action Buttons */}
                <div className="flex gap-3 pt-3">
                  <button 
                    type="button"
                    onClick={handleCancelEditing}
                    className="flex-1 py-2.5 rounded-xl border border-white/15 text-zinc-300 hover:text-white hover:bg-zinc-900 font-semibold text-xs transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button 
                    type="button"
                    onClick={handleSaveSettings}
                    className="flex-1 py-2.5 rounded-xl bg-[#F35F03] hover:bg-[#d95302] text-white font-bold text-xs shadow-lg shadow-[#F35F03]/25 flex items-center justify-center gap-1.5 transition-all active:scale-98 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Changes</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* ================== NORMAL GROUP INFO VIEW ================== */
            <>
              {/* Fixed WhatsApp Morphing Top Bar */}
              <div className="sticky top-0 z-30 h-14 px-3 sm:px-4 bg-black/95 backdrop-blur-md border-b border-white/10 flex items-center justify-between shrink-0">
                {/* Left: Back Button + Small Group Icon + Morphing Title */}
                <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-2">
                  <button 
                    type="button"
                    onClick={onClose} 
                    className="w-9 h-9 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 shrink-0 z-20"
                    title="Back"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>

                  {/* Small Group Icon: Slides in and scales smoothly from the hero position */}
                  <div 
                    onClick={() => {
                      if (scrollProgress > 0.4) resetToHeroState();
                    }}
                    className="relative shrink-0 cursor-pointer overflow-hidden rounded-full will-change-transform"
                    style={{
                      width: `${Math.min(36, Math.max(0, scrollProgress * 36))}px`,
                      height: '36px',
                      opacity: Math.min(1, Math.max(0, (scrollProgress - 0.1) / 0.9)),
                      transform: `scale(${0.6 + 0.4 * scrollProgress}) translate3d(${(1 - scrollProgress) * 16}px, ${(1 - scrollProgress) * 12}px, 0)`,
                      pointerEvents: scrollProgress > 0.4 ? 'auto' : 'none',
                    }}
                    title={scrollProgress > 0.4 ? "Scroll to top" : undefined}
                  >
                    <Avatar className="w-9 h-9 border border-white/15 ring-1 ring-white/10 shadow-md overflow-hidden shrink-0">
                      <AvatarImage src={editDp || group.dp} className="object-cover w-full h-full" />
                      <AvatarFallback className={`${getAvatarBg(group.name)} text-white font-black text-xs select-none`}>
                        {group.name ? group.name.substring(0, 2).toUpperCase() : 'GP'}
                      </AvatarFallback>
                    </Avatar>
                  </div>

                  {/* Title Area: Crossfades between "Group Info" and Group Name + Members */}
                  <div 
                    onClick={() => {
                      if (scrollProgress > 0.4) resetToHeroState();
                    }}
                    className={`relative min-w-0 flex-1 h-9 flex items-center ${scrollProgress > 0.4 ? 'cursor-pointer' : ''}`}
                  >
                    {/* "Group Info" (Visible when not scrolled, fades out as user scrolls) */}
                    <h1 
                      className="font-bold text-base tracking-wide text-white absolute left-0 truncate will-change-transform select-none"
                      style={{
                        opacity: Math.max(0, 1 - scrollProgress * 2.2),
                        transform: `translate3d(0, ${-scrollProgress * 12}px, 0)`,
                        pointerEvents: scrollProgress < 0.4 ? 'auto' : 'none',
                      }}
                    >
                      Group Info
                    </h1>

                    {/* Group Name + Members subtitle (Fades in as user scrolls) */}
                    <div 
                      className="absolute left-0 max-w-full flex flex-col justify-center min-w-0 will-change-transform"
                      style={{
                        opacity: Math.max(0, (scrollProgress - 0.35) / 0.65),
                        transform: `translate3d(0, ${(1 - scrollProgress) * 12}px, 0)`,
                        pointerEvents: scrollProgress > 0.5 ? 'auto' : 'none',
                      }}
                    >
                      <h2 className="font-bold text-sm tracking-tight text-white truncate max-w-[140px] sm:max-w-[200px] leading-tight">
                        {group.name}
                      </h2>
                      <span className="text-[10px] text-zinc-400 font-medium leading-none mt-0.5">
                        {totalMembersCount} {totalMembersCount === 1 ? 'member' : 'members'} · <span className="text-[#F35F03]">{onlineMembersCount} online</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Top Bar Sliding Search Input (when search is opened in scrolled state) */}
                <div 
                  className="absolute inset-y-2.5 left-14 right-24 flex items-center bg-[#0e0e11] hover:bg-[#141418] focus-within:bg-[#141418] border border-white/15 focus-within:border-[#F35F03] rounded-full overflow-hidden shadow-lg z-30 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                  style={{
                    clipPath: (isMemberSearchOpen && scrollProgress > 0.4) ? 'inset(0 0 0 0% round 9999px)' : 'inset(0 0 0 100% round 9999px)',
                    opacity: (isMemberSearchOpen && scrollProgress > 0.4) ? 1 : 0,
                    pointerEvents: (isMemberSearchOpen && scrollProgress > 0.4) ? 'auto' : 'none',
                  }}
                >
                  <Search className="w-3.5 h-3.5 text-[#F35F03] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
                  <input
                    ref={topMemberSearchInputRef}
                    type="text"
                    value={memberSearchQuery}
                    onChange={(e) => setMemberSearchQuery(e.target.value)}
                    placeholder="Search members..."
                    className="w-full h-full bg-transparent pl-9 pr-8 text-xs text-white placeholder:text-zinc-500 outline-none"
                  />
                  {memberSearchQuery && (
                    <button 
                      type="button"
                      onClick={() => {
                        setMemberSearchQuery('');
                        topMemberSearchInputRef.current?.focus({ preventScroll: true });
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title="Clear text"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>

                {/* Right: Search Button (when scrolled) + 3-Dot Overflow Menu */}
                <div className="flex items-center gap-2 shrink-0 z-20">
                  {/* Search button in top bar (slides & scales in smoothly as user scrolls) */}
                  <div 
                    className="overflow-hidden flex items-center justify-center shrink-0 will-change-transform"
                    style={{
                      width: `${Math.min(36, Math.max(0, (scrollProgress - 0.25) / 0.75 * 36))}px`,
                      height: '36px',
                      opacity: Math.max(0, (scrollProgress - 0.35) / 0.65),
                      transform: `scale(${0.5 + 0.5 * Math.min(1, Math.max(0, (scrollProgress - 0.25) / 0.75))})`,
                      pointerEvents: scrollProgress > 0.5 ? 'auto' : 'none',
                    }}
                  >
                    <button
                      type="button"
                      onClick={toggleMemberSearch}
                      className={`w-9 h-9 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 shrink-0 ${
                        isMemberSearchOpen
                          ? 'text-white border-white/20 bg-zinc-800'
                          : 'text-zinc-400 hover:text-white border-white/10 bg-zinc-900/80 hover:bg-zinc-800'
                      }`}
                      title={isMemberSearchOpen ? "Close search" : "Search members"}
                    >
                      <Search 
                        className={`w-4 h-4 absolute transition-all duration-200 ease-out ${
                          isMemberSearchOpen 
                            ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                            : 'opacity-100 rotate-0 scale-100'
                        }`} 
                      />
                      <X 
                        className={`w-4 h-4 absolute transition-all duration-200 ease-out ${
                          isMemberSearchOpen 
                            ? 'opacity-100 rotate-0 scale-100 text-white' 
                            : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                        }`} 
                      />
                    </button>
                  </div>

                  {/* WhatsApp Standard 3-Dot Overflow Menu */}
                  <DropdownMenu open={is3DotMenuOpen} onOpenChange={setIs3DotMenuOpen}>
                    <DropdownMenuTrigger asChild>
                      <button 
                        type="button"
                        className={`w-9 h-9 rounded-full border relative flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 shrink-0 ${
                          is3DotMenuOpen 
                            ? 'bg-zinc-800 text-white border-white/20 shadow-md' 
                            : 'bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border-white/10'
                        }`}
                        title={is3DotMenuOpen ? "Close menu" : "More options"}
                      >
                        <MoreVertical 
                          className={`w-4 h-4 absolute transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                            is3DotMenuOpen 
                              ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                              : 'opacity-100 rotate-0 scale-100'
                          }`} 
                        />
                        <X 
                          className={`w-4 h-4 absolute transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                            is3DotMenuOpen 
                              ? 'opacity-100 rotate-0 scale-100 text-white' 
                              : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                          }`} 
                        />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent 
                      align="end" 
                      sideOffset={8}
                      className="w-48 bg-zinc-950/95 backdrop-blur-xl border border-white/10 text-white rounded-2xl p-1.5 shadow-2xl z-[600] origin-top-right transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]" 
                      onCloseAutoFocus={(e) => e.preventDefault()}
                    >
                      {/* 1) Invite */}
                      <DropdownMenuItem 
                        className="text-zinc-200 hover:text-white focus:text-white data-[highlighted]:text-white hover:bg-zinc-800/90 focus:bg-zinc-800/90 data-[highlighted]:bg-zinc-800/90 cursor-pointer text-xs font-semibold py-2.5 px-3.5 rounded-xl transition-all select-none"
                        onClick={() => setIsQrOpen(true)}
                      >
                        Invite
                      </DropdownMenuItem>

                      {/* 2) Mute */}
                      <DropdownMenuItem 
                        className="text-zinc-200 hover:text-white focus:text-white data-[highlighted]:text-white hover:bg-zinc-800/90 focus:bg-zinc-800/90 data-[highlighted]:bg-zinc-800/90 cursor-pointer text-xs font-semibold py-2.5 px-3.5 rounded-xl transition-all select-none"
                        onClick={() => {
                          if (isMuted) handleUnmute();
                          else setIsMuteModalOpen(true);
                        }}
                      >
                        {isMuted ? "Unmute" : "Mute"}
                      </DropdownMenuItem>

                      {/* 3) Clear Chat */}
                      <DropdownMenuItem 
                        className="text-zinc-200 hover:text-white focus:text-white data-[highlighted]:text-white hover:bg-zinc-800/90 focus:bg-zinc-800/90 data-[highlighted]:bg-zinc-800/90 cursor-pointer text-xs font-semibold py-2.5 px-3.5 rounded-xl transition-all select-none"
                        onClick={handleClearChat}
                      >
                        Clear Chat
                      </DropdownMenuItem>

                      {/* 4) Report Group */}
                      <DropdownMenuItem 
                        className="text-zinc-200 hover:text-white focus:text-white data-[highlighted]:text-white hover:bg-zinc-800/90 focus:bg-zinc-800/90 data-[highlighted]:bg-zinc-800/90 cursor-pointer text-xs font-semibold py-2.5 px-3.5 rounded-xl transition-all select-none"
                        onClick={() => setIsReportModalOpen(true)}
                      >
                        Report Group
                      </DropdownMenuItem>

                      <DropdownMenuSeparator className="bg-white/10 my-1" />

                      {/* 5) Exit Group or Delete Group */}
                      {(!group?.isExited && (group?.isMember ?? true)) ? (
                        <DropdownMenuItem 
                          className="text-red-400 hover:text-red-300 focus:text-red-300 data-[highlighted]:text-red-300 hover:bg-red-500/20 focus:bg-red-500/20 data-[highlighted]:bg-red-500/20 cursor-pointer text-xs font-semibold py-2.5 px-3.5 rounded-xl transition-all select-none"
                          onClick={handleExitGroup}
                        >
                          Exit Group
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem 
                          className="text-red-500 hover:text-red-400 focus:text-red-400 data-[highlighted]:text-red-400 hover:bg-red-500/20 focus:bg-red-500/20 data-[highlighted]:bg-red-500/20 cursor-pointer text-xs font-bold py-2.5 px-3.5 rounded-xl transition-all select-none"
                          onClick={() => {
                            if (onDeleteGroup) onDeleteGroup();
                          }}
                        >
                          Delete Group
                        </DropdownMenuItem>
                      )}

                      {/* 6) Delete Group (Admin Only when still active member) */}
                      {isAdmin && !group?.isExited && (group?.isMember ?? true) && (
                        <DropdownMenuItem 
                          className="text-red-400 hover:text-red-300 focus:text-red-300 data-[highlighted]:text-red-300 hover:bg-red-500/20 focus:bg-red-500/20 data-[highlighted]:bg-red-500/20 cursor-pointer text-xs font-semibold py-2.5 px-3.5 rounded-xl transition-all select-none"
                          onClick={() => {
                            setDeleteCountdown(3);
                            setIsDeleteConfirmOpen(true);
                          }}
                        >
                          Delete Group
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
          
        {/* Scrollable Group Info Body - Seamless WhatsApp Level */}
        <div className="py-2 space-y-2">
            
            {/* 1. HERO IDENTITY SECTION */}
            <div 
              className="flex flex-col items-center px-4 text-center relative shrink-0 overflow-hidden will-change-transform"
              style={{
                maxHeight: `${Math.max(0, (1 - scrollProgress) * (group.banner && !isEditing ? 360 : 240))}px`,
                opacity: Math.max(0, 1 - scrollProgress * 1.3),
                transform: `translate3d(0, ${-scrollProgress * 20}px, 0)`,
                paddingTop: `${Math.max(0, (1 - scrollProgress) * 8)}px`,
                paddingBottom: `${Math.max(0, (1 - scrollProgress) * 4)}px`,
                pointerEvents: scrollProgress > 0.5 ? 'none' : 'auto',
              }}
            >
              {/* Optional Custom Banner (if group has one) */}
              {group.banner && !isEditing && (
                <div className="w-full h-28 -mt-2 mb-3 rounded-2xl overflow-hidden border border-white/10 relative">
                  <img src={group.banner} className="w-full h-full object-cover" alt="Group Banner" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent" />
                </div>
              )}

              {/* Large Group Avatar with Camera Badge */}
              <div className="relative mb-3 flex items-center justify-center">
                <div 
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-full ring-2 ring-white/15 shadow-2xl overflow-hidden bg-zinc-900 flex items-center justify-center will-change-transform"
                  style={{
                    transform: `translate3d(${-scrollProgress * 45}px, ${-scrollProgress * 28}px, 0) scale(${Math.max(0.45, 1 - scrollProgress * 0.55)})`,
                    opacity: Math.max(0, 1 - scrollProgress * 1.5),
                  }}
                >
                  <Avatar className="w-full h-full border-0 ring-0 shadow-none">
                    <AvatarImage src={isEditing ? editDp : group.dp} className="object-cover w-full h-full" />
                    <AvatarFallback className={`${getAvatarBg(group.name)} text-white font-black text-3xl sm:text-4xl border-0 select-none`}>
                      {group.name ? group.name.substring(0, 2).toUpperCase() : 'GP'}
                    </AvatarFallback>
                  </Avatar>
                </div>
                
                {/* Admin DP Change overlay camera badge */}
                {isAdmin && (
                  <label 
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#F35F03] hover:bg-[#d95302] text-white flex items-center justify-center cursor-pointer shadow-lg ring-2 ring-black active:scale-90 z-20 will-change-transform"
                    style={{
                      transform: `scale(${Math.max(0, 1 - scrollProgress * 2.5)})`,
                      opacity: Math.max(0, 1 - scrollProgress * 2.5),
                      pointerEvents: scrollProgress > 0.25 ? 'none' : 'auto',
                    }}
                    title="Change Group Icon"
                  >
                    {uploadingDp ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <Camera className="w-4 h-4 text-white" />}
                    <input type="file" accept="image/*" className="hidden" onChange={handleDpUpload} />
                  </label>
                )}
              </div>

              {/* Group Name (Tap to edit if permitted) */}
              <div className="flex items-center justify-center max-w-full px-4">
                {canEditGroup ? (
                  <button 
                    type="button" 
                    onClick={handleOpenEditing}
                    className="text-xl sm:text-2xl font-black text-white tracking-tight truncate text-center cursor-pointer hover:opacity-90 active:scale-[0.99] transition-all select-none"
                    title="Tap to edit group info"
                  >
                    {group.name}
                  </button>
                ) : (
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight truncate text-center select-none">
                    {group.name}
                  </h2>
                )}
              </div>

              {/* Subtitle / Metadata */}
              <p className="text-xs text-zinc-400 font-medium mt-1 select-none">
                {totalMembersCount} {totalMembersCount === 1 ? 'member' : 'members'} · <span className="text-[#F35F03] font-semibold">{onlineMembersCount} online</span>
              </p>
            </div>

            <div 
              className="h-px bg-white/5 w-full shrink-0"
              style={{
                opacity: Math.max(0, 1 - scrollProgress * 1.5),
                marginTop: `${Math.max(0, (1 - scrollProgress) * 8)}px`,
                marginBottom: `${Math.max(0, (1 - scrollProgress) * 8)}px`,
                height: `${Math.max(0, (1 - scrollProgress) * 1)}px`,
                overflow: 'hidden',
              }}
            />

            {/* 2. INLINE MEMBERS LIST (Top-Level Seamless) */}
            <div className="space-y-1 text-left">
              {/* Header with Sliding Search Bar expanding from right to left */}
              <div 
                className="relative flex items-center justify-between px-4 overflow-hidden will-change-transform"
                style={{
                  height: `${Math.max(0, (1 - scrollProgress) * 32)}px`,
                  opacity: Math.max(0, 1 - scrollProgress * 1.8),
                  transform: `translate3d(0, ${-scrollProgress * 8}px, 0)`,
                  pointerEvents: scrollProgress > 0.4 ? 'none' : 'auto',
                }}
              >
                {/* Section Title: Swept over & faded as search bar slides from right to left */}
                <div 
                  className="flex items-center gap-2 select-none"
                  style={{
                    opacity: isMemberSearchOpen ? 0 : 1,
                    transform: isMemberSearchOpen ? 'translateX(-8px)' : 'translateX(0px)',
                    transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
                    pointerEvents: isMemberSearchOpen ? 'none' : 'auto'
                  }}
                >
                  <Users className="w-4 h-4 text-[#F35F03]" />
                  <span className="text-xs font-bold text-zinc-400 uppercase tracking-wider">{totalMembersCount} Members</span>
                </div>

                {/* Sliding Search Bar: Expands from Search Button (Right) to the Left, sweeping over Members Title */}
                <div 
                  className="absolute inset-y-0 left-4 right-14 flex items-center bg-[#0e0e11] hover:bg-[#141418] focus-within:bg-[#141418] border border-white/15 focus-within:border-[#F35F03] rounded-full overflow-hidden shadow-lg z-20"
                  style={{
                    clipPath: isMemberSearchOpen ? 'inset(0 0 0 0% round 9999px)' : 'inset(0 0 0 100% round 9999px)',
                    opacity: isMemberSearchOpen ? 1 : 0,
                    pointerEvents: isMemberSearchOpen ? 'auto' : 'none',
                    transition: 'clip-path 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out',
                    willChange: 'clip-path, opacity'
                  }}
                >
                  <Search className="w-3.5 h-3.5 text-[#F35F03] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
                  <input
                    ref={inlineMemberSearchInputRef}
                    type="text"
                    value={memberSearchQuery}
                    onChange={(e) => setMemberSearchQuery(e.target.value)}
                    placeholder="Search members..."
                    className="w-full h-full bg-transparent pl-9 pr-8 text-xs text-white placeholder:text-zinc-500 outline-none"
                  />
                  {memberSearchQuery && (
                    <button 
                      type="button"
                      onClick={() => {
                        setMemberSearchQuery('');
                        inlineMemberSearchInputRef.current?.focus({ preventScroll: true });
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title="Clear text"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>

                {/* Morphing Search/Cut Button: Stays in place, expands bar from its position to left */}
                <button
                  type="button"
                  onClick={toggleMemberSearch}
                  className={`w-8 h-8 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 shrink-0 z-20 ${
                    isMemberSearchOpen
                      ? 'text-white border-white/20 bg-zinc-800'
                      : 'text-zinc-400 hover:text-white border-white/10 bg-zinc-900/90 hover:bg-zinc-800'
                  }`}
                  title={isMemberSearchOpen ? "Close search" : "Search members"}
                >
                  <Search 
                    className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                      isMemberSearchOpen 
                        ? 'opacity-0 rotate-90 scale-50 pointer-events-none' 
                        : 'opacity-100 rotate-0 scale-100'
                    }`} 
                  />
                  <X 
                    className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                      isMemberSearchOpen 
                        ? 'opacity-100 rotate-0 scale-100 text-white' 
                        : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
                    }`} 
                  />
                </button>
              </div>

              {/* Member Rows (Natural seamless flow, no inner cut-offs or scrollbars) */}
              <div className="space-y-0.5 w-full">
                {filteredMembers.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-3 text-center">No members found</p>
                ) : (
                  filteredMembers.map((member) => {
                    const groupAdmins = group.admins || (group.admin_id ? [group.admin_id] : []);
                    const isMemberAdmin = groupAdmins.some(aid => aid === member.id || aid === member.auth_id) || group.admin_id === member.id || group.admin_id === member.auth_id;
                    const isMe = member.id === user?.id || member.id === user?.auth_id || member.auth_id === user?.id || member.auth_id === user?.auth_id;
                    const isUserBlocked = user?.blocked_users?.includes(member.id);
                    const displayName = member.ign || member.username || member.name || member.id;

                    return (
                      <div 
                        key={member.id}
                        onClick={() => {
                          if (!isMe) {
                            handleOpenMemberDrawer(member);
                          }
                        }}
                        className={`w-full flex items-center justify-between py-2 px-4 transition-colors select-none ${
                          isMe ? "hover:bg-white/[0.02] cursor-default" : "hover:bg-zinc-900/60 active:bg-zinc-900 cursor-pointer"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <Avatar className="w-10 h-10 border-0 ring-0 shadow-none overflow-hidden">
                              <AvatarImage src={member.avatar_url || member.dp || member.avatar || member.photoURL} className="object-cover w-full h-full" />
                              <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-bold text-xs border-0 select-none`}>
                                {displayName.substring(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            {!isMe && member.activity_status === 'Online' && (
                              <div className="absolute top-0 right-0 w-2.5 h-2.5 bg-[#00e676] ring-2 ring-black rounded-full" />
                            )}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className={`text-sm font-bold truncate ${isUserBlocked ? "text-zinc-500 line-through" : "text-white"}`}>
                                {isMe ? "You" : displayName}
                              </span>
                              {isUserBlocked && (
                                <span className="text-[9px] text-red-400 font-bold uppercase tracking-wider bg-red-500/10 px-1 py-0.2 rounded border border-red-500/20">Blocked</span>
                              )}
                            </div>
                            <span className="text-[11px] text-zinc-400 truncate">
                              {member.name && member.username ? member.name : (member.bio || "BattleHub Player")}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isMemberAdmin && (
                            <span className="text-[10px] font-bold text-[#F35F03] tracking-wider uppercase select-none">
                              GROUP ADMIN
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 3. PENDING JOIN REQUESTS (Admin Only - Always Accessible) */}
            {isAdmin && (
              <>
                <div className="h-px bg-white/5 w-full my-2 shrink-0" />
                <button 
                  type="button"
                  className={`w-full flex items-center justify-between py-2.5 px-4 transition-colors text-left shrink-0 cursor-pointer rounded-2xl ${
                    pendingUsers.length > 0 
                      ? 'bg-amber-500/15 hover:bg-amber-500/20 border border-amber-500/30 shadow-md shadow-amber-500/10' 
                      : 'bg-zinc-900/60 hover:bg-zinc-850 border border-white/5'
                  }`}
                  onClick={() => setIsPendingRequestsOpen(true)}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      pendingUsers.length > 0 
                        ? 'bg-amber-500/20 border border-amber-500/30 text-amber-400' 
                        : 'bg-zinc-800 border border-white/10 text-zinc-400'
                    }`}>
                      <Users className="w-4 h-4" />
                    </div>
                    <div>
                      <span className={`text-sm font-semibold block ${pendingUsers.length > 0 ? 'text-amber-400 font-bold' : 'text-zinc-200'}`}>
                        Join Requests
                      </span>
                      <span className={`text-xs ${pendingUsers.length > 0 ? 'text-amber-300/90 font-medium' : 'text-zinc-500'}`}>
                        {pendingUsers.length} pending review
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {pendingUsers.length > 0 ? (
                      <span className="bg-amber-500 text-black font-black text-xs px-2.5 py-0.5 rounded-full animate-pulse shadow-sm">
                        {pendingUsers.length}
                      </span>
                    ) : (
                      <span className="text-zinc-500 text-xs bg-zinc-800/80 px-2 py-0.5 rounded-md font-medium">
                        0
                      </span>
                    )}
                    <ChevronRight className={`w-4 h-4 ${pendingUsers.length > 0 ? 'text-amber-400' : 'text-zinc-500'}`} />
                  </div>
                </button>
              </>
            )}

            <div className="h-px bg-white/5 w-full my-2 shrink-0" />

            {/* 4. MEDIA, LINKS & DOCS (Fixed & Independent) */}
            <div 
              onClick={() => {
                setIsMediaDrawerOpen(true);
              }}
              className="w-full py-2.5 px-4 hover:bg-zinc-900/60 active:bg-zinc-900 transition-colors cursor-pointer text-left shrink-0"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-bold text-white">Media, Links, and Docs</span>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                  <span>{mediaCount}</span>
                  <ChevronRight className="w-4 h-4 text-zinc-500" />
                </div>
              </div>

              {recentMedia.length > 0 ? (
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {recentMedia.map((m, idx) => (
                    <div key={idx} className="aspect-square rounded-xl bg-zinc-900 overflow-hidden relative border border-white/10">
                      {m.type === 'video' ? (
                        <div className="w-full h-full flex items-center justify-center bg-zinc-950 text-white/70">
                          <Video className="w-5 h-5" />
                        </div>
                      ) : (
                        <img src={m.url} className="w-full h-full object-cover" alt="Media preview" />
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 pl-10.5">No media shared yet</p>
              )}
            </div>

            {/* 5. GROUP SETTINGS (WhatsApp Style Row) */}
            {isAdmin && (
              <>
                <div className="h-px bg-white/5 w-full my-2 shrink-0" />
                <div 
                  onClick={handleOpenEditing}
                  className="w-full py-2.5 px-4 hover:bg-zinc-900/60 active:bg-zinc-900 transition-colors cursor-pointer text-left shrink-0"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300">
                        <Settings className="w-4 h-4 text-[#F35F03]" />
                      </div>
                      <div>
                        <span className="text-sm font-bold text-white block">Group Settings</span>
                        <span className="text-[11px] text-zinc-400">Edit info, permissions & approval</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </div>
                </div>
              </>
            )}

            <div className="h-px bg-white/5 w-full my-2" />

            {/* 6. GROUP DESCRIPTION (At The Very Bottom - Seamless) */}
            <div className="space-y-2 pt-1 pb-6 text-left px-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-zinc-400 uppercase tracking-wider">
                  <FileText className="w-4 h-4 text-[#F35F03]" />
                  <span>Description</span>
                </div>
                {isAdmin && (
                  <button 
                    type="button"
                    onClick={handleOpenEditing} 
                    className="text-[11px] font-semibold text-[#F35F03] hover:underline"
                  >
                    Edit
                  </button>
                )}
              </div>
              
              {group.description ? (
                <>
                  <div className={`text-sm text-zinc-300 whitespace-pre-wrap break-words leading-relaxed ${!isDescExpanded ? 'line-clamp-3' : ''}`}>
                    {renderTextWithLinks(group.description)}
                  </div>
                  {(group.description.split('\n').length > 3 || group.description.length > 120) && (
                    <button 
                      type="button"
                      onClick={() => setIsDescExpanded(!isDescExpanded)}
                      className="text-[#F35F03] hover:text-[#ff7824] text-xs font-semibold mt-1 focus:outline-none transition-colors"
                    >
                      {isDescExpanded ? "Read less" : "Read more"}
                    </button>
                  )}
                </>
              ) : (
                <p className="text-xs text-zinc-500 italic">No description added yet.</p>
              )}
            </div>

          </div>
          </>
        )}
        </SheetContent>
      </Sheet>

      {/* Mute Modal */}
      <Dialog open={isMuteModalOpen} onOpenChange={setIsMuteModalOpen}>
        <DialogContent className="bg-zinc-950 border border-white/15 text-white max-w-xs rounded-3xl p-6 z-[99999] shadow-2xl">
          <h2 className="text-lg font-bold mb-1">Mute Notifications</h2>
          <p className="text-xs text-zinc-400 mb-5">Other members will not see that you muted this chat.</p>
          
          <div className="space-y-2.5">
            {['8h', '1w', 'always'].map(val => (
              <label 
                key={val} 
                className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                  muteDuration === val 
                    ? 'bg-[#F35F03]/10 border-[#F35F03]/40 text-white' 
                    : 'border-white/10 hover:bg-zinc-900 text-zinc-300'
                }`}
              >
                <input 
                  type="radio" 
                  name="muteDuration" 
                  value={val} 
                  checked={muteDuration === val}
                  onChange={() => setMuteDuration(val)}
                  className="accent-[#F35F03]"
                />
                <span className="capitalize text-sm font-medium">
                  {val === '8h' ? '8 Hours' : val === '1w' ? '1 Week' : 'Always'}
                </span>
              </label>
            ))}
          </div>
          
          <div className="flex justify-end gap-2.5 mt-6">
            <Button 
              variant="ghost" 
              onClick={() => setIsMuteModalOpen(false)} 
              className="flex-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 rounded-xl"
            >
              Cancel
            </Button>
            <Button 
              onClick={handleMute} 
              className="flex-1 bg-[#F35F03] text-white hover:bg-[#d95302] font-bold rounded-xl shadow-lg shadow-[#F35F03]/20" 
              disabled={!muteDuration}
            >
              OK
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Group Confirmation Modal */}
      <Dialog open={isDeleteConfirmOpen} onOpenChange={setIsDeleteConfirmOpen}>
        <DialogContent className="bg-zinc-950 border border-red-500/30 text-white max-w-sm rounded-3xl p-6 flex flex-col items-center shadow-2xl z-[99999]">
          <div className="w-14 h-14 bg-red-500/10 text-red-500 border border-red-500/20 rounded-2xl flex items-center justify-center mb-4">
            <Trash2 className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold mb-2">Delete Group?</h2>
          <p className="text-xs text-zinc-400 text-center mb-6 leading-relaxed">
            Are you sure you want to delete <b className="text-white">{group.name}</b>? This action cannot be undone and all data will be permanently removed.
          </p>
          
          <div className="flex w-full gap-2.5">
            <Button 
              variant="outline" 
              className="flex-1 bg-zinc-900 border-white/10 text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-xl"
              onClick={() => setIsDeleteConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button 
              className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl shadow-lg shadow-red-600/30"
              disabled={deleteCountdown > 0}
              onClick={() => {
                setIsDeleteConfirmOpen(false);
                if (onDeleteGroup) onDeleteGroup();
              }}
            >
              {deleteCountdown > 0 ? `Delete (${deleteCountdown}s)` : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      
      {/* Report Group Modal */}
      <Dialog open={isReportModalOpen} onOpenChange={setIsReportModalOpen}>
        <DialogContent className="bg-zinc-950 border border-white/15 text-white w-[90vw] max-w-md rounded-3xl p-6 z-[99999] shadow-2xl">
          <h2 className="text-xl font-bold mb-1">Report Group</h2>
          <p className="text-xs text-zinc-400 mb-5">Please describe the issue and provide a screenshot proof so admins can review.</p>
          
          <div className="space-y-4 text-left">
            <div>
              <label className="text-xs font-medium text-zinc-300 mb-1.5 block">Description</label>
              <textarea 
                value={reportReasonText}
                onChange={e => setReportReasonText(e.target.value)}
                placeholder="Why are you reporting this group?"
                className="w-full bg-black/60 border border-white/15 rounded-xl p-3 text-sm text-white resize-none h-24 focus:outline-none focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/30 placeholder:text-zinc-600"
              />
            </div>
            
            <div>
              <label className="text-xs font-medium text-zinc-300 mb-1.5 block">Proof Image</label>
              <div 
                className={`w-full border-2 border-dashed ${reportProofFile ? 'border-[#F35F03]/60 bg-[#F35F03]/5' : 'border-white/15 hover:border-white/30'} rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer transition-colors`}
                onClick={() => reportFileInputRef.current?.click()}
              >
                {reportProofFile ? (
                  <div className="flex flex-col items-center text-center">
                    <Check className="w-8 h-8 text-[#F35F03] mb-2" />
                    <span className="text-xs text-[#F35F03] font-medium truncate max-w-[240px]">{reportProofFile.name}</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center">
                    <ImageIcon className="w-8 h-8 text-zinc-500 mb-2" />
                    <span className="text-xs text-zinc-400">Tap to attach proof image</span>
                  </div>
                )}
                <input 
                  type="file" 
                  accept="image/*"
                  ref={reportFileInputRef}
                  className="hidden"
                  onChange={e => {
                    if (e.target.files?.[0]) setReportProofFile(e.target.files[0]);
                  }}
                />
              </div>
            </div>
          </div>
          
          <div className="flex gap-2.5 mt-6">
            <Button 
              onClick={() => setIsReportModalOpen(false)}
              className="flex-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 rounded-xl"
            >
              Cancel
            </Button>
            <Button 
              onClick={handleReportGroup}
              disabled={isSubmittingReport || !reportReasonText.trim() || !reportProofFile}
              className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl disabled:opacity-50 shadow-lg shadow-red-600/20"
            >
              {isSubmittingReport ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : "Submit Report"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Group QR Modal */}
      <Dialog open={isQrOpen} onOpenChange={setIsQrOpen}>
        <DialogContent className="bg-zinc-950 border border-white/15 text-white max-w-sm w-full rounded-3xl p-7 flex flex-col items-center shadow-2xl z-[99999]">
          <h2 className="text-xl font-bold mb-1">Group QR Code</h2>
          <p className="text-xs text-zinc-400 text-center mb-6">Scan this code to join <b className="text-white">{group?.name}</b> instantly.</p>
          
          <div className="bg-white p-4 rounded-2xl shadow-xl mb-6">
            {group?.invite_code ? (
              <QRCodeSVG 
                value={`BATTLEHUB_GROUP:${group.invite_code}`} 
                size={200}
                level="H"
                includeMargin={false}
              />
            ) : (
              <div className="w-[200px] h-[200px] flex items-center justify-center text-zinc-400 text-xs">
                No code available
              </div>
            )}
          </div>
          
          <div className="flex items-center gap-2.5 w-full bg-zinc-900 border border-white/10 rounded-2xl p-2.5">
            <div className="flex-1 text-center font-mono text-base font-bold tracking-widest text-[#F35F03]">
              {group?.invite_code || "N/A"}
            </div>
            <Button 
              variant="ghost" 
              size="icon" 
              className="w-9 h-9 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-xl"
              onClick={() => {
                navigator.clipboard.writeText(group?.invite_code || "");
                toast.success("Invite code copied to clipboard!");
              }}
            >
              <Copy className="w-4 h-4" />
            </Button>
          </div>
          {/* From Friend List Button */}
          {canAddMembers && (
            <Button 
              type="button"
              className="w-full mt-3 h-11 bg-[#F35F03] hover:bg-[#d95302] text-white font-semibold rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-[#F35F03]/25 transition-all active:scale-95"
              onClick={() => {
                setIsQrOpen(false);
                setIsInviteOpen(true);
              }}
            >
              <Users className="w-4 h-4" />
              <span>From Friend List</span>
            </Button>
          )}
          {isAdmin && (
            <Button 
              variant="ghost" 
              className="w-full mt-2 text-red-400 hover:text-red-300 hover:bg-red-500/10 h-9 text-xs rounded-xl"
              onClick={handleResetQr}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-2" /> Reset Link
            </Button>
          )}
        </DialogContent>
      </Dialog>

      {/* Nested Drawers */}
      <InviteParticipantsDrawer 
        group={group} 
        isOpen={isInviteOpen} 
        onClose={() => setIsInviteOpen(false)} 
      />
      <GroupParticipantsDrawer
        group={group}
        isOpen={isParticipantsOpen}
        onClose={() => setIsParticipantsOpen(false)}
      />
      <GroupPendingRequestsDrawer
        group={group}
        isOpen={isPendingRequestsOpen}
        onClose={() => setIsPendingRequestsOpen(false)}
        onGroupUpdated={(updatedGroup) => {
          onGroupUpdated?.(updatedGroup);
          if (updatedGroup) {
            const pMembers = updatedGroup.pending_members || [];
            setPendingUsers(prev => prev.filter(u => pMembers.includes(u.id) || pMembers.includes(u.auth_id)));
            if (updatedGroup.members) {
              const currentMemberIds = new Set(members.map(m => m.id));
              const newlyAddedIds = updatedGroup.members.filter(id => !currentMemberIds.has(id));
              if (newlyAddedIds.length > 0) {
                Promise.all(newlyAddedIds.map(id => User.get(id).catch(() => null))).then(newUsers => {
                  const validNewUsers = newUsers.filter(Boolean);
                  if (validNewUsers.length > 0) {
                    setMembers(prev => [...prev, ...validNewUsers]);
                  }
                });
              }
            }
          }
        }}
      />
      <GroupMediaDrawer
        group={group}
        isOpen={isMediaDrawerOpen}
        onClose={() => setIsMediaDrawerOpen(false)}
      />

      {/* Member Profile Bottom Sheet (Ultra-Smooth 120 FPS GPU-Accelerated Hardware Slide) */}
      {typeof document !== 'undefined' && createPortal(
        <div
          className={`fixed inset-0 z-[600] flex flex-col justify-end transition-visibility ${
            selectedMember ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
          style={{ visibility: selectedMember ? 'visible' : 'hidden' }}
        >
          {/* Backdrop with Fade */}
          <div
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              handleCloseMemberDrawer();
            }}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[601] transition-opacity duration-260 ease-out will-change-[opacity]"
            style={{
              opacity: isMemberDrawerOpen ? 1 : 0,
              pointerEvents: isMemberDrawerOpen ? 'auto' : 'none',
            }}
          />

          {/* Drawer Card with Pure GPU Hardware-Accelerated Transform */}
          <div
            className="relative z-[602] w-full sm:max-w-md mx-auto bg-zinc-950 border-t border-white/10 rounded-t-3xl shadow-2xl overflow-hidden focus:outline-none"
            style={{
              transform: isMemberDrawerOpen ? 'translate3d(0, 0, 0)' : 'translate3d(0, 100%, 0)',
              transition: 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
              willChange: 'transform',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {selectedMember && (() => {
              const isMemberAdmin = (group.admins || [group.admin_id]).includes(selectedMember.id);
              const isMe = selectedMember.id === user?.id;
              const isUserBlocked = user?.blocked_users?.includes(selectedMember.id);
              const displayName = selectedMember.ign || selectedMember.username || selectedMember.name || selectedMember.id;
              const bioText = selectedMember.bio || (selectedMember.name && selectedMember.username ? selectedMember.name : "BattleHub Player");

              return (
                <div className="flex flex-col text-left">
                  {/* Pull Indicator Handle */}
                  <div 
                    className="py-2.5 flex justify-center cursor-pointer"
                    onClick={handleCloseMemberDrawer}
                  >
                    <div className="w-10 h-1 bg-zinc-600/80 rounded-full" />
                  </div>

                  {/* Member Profile Identity */}
                  <div className="flex items-center gap-3.5 px-5 pb-3 border-b border-white/5">
                    <div className="relative shrink-0">
                      <Avatar className="w-14 h-14 border-0 ring-2 ring-white/10 shadow-lg overflow-hidden">
                        <AvatarImage src={selectedMember.avatar_url || selectedMember.dp || selectedMember.avatar || selectedMember.photoURL} className="object-cover w-full h-full" />
                        <AvatarFallback className={`${getAvatarBg(displayName)} text-white font-black text-lg border-0 select-none`}>
                          {displayName.substring(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      {selectedMember.activity_status === 'Online' && (
                        <div className="absolute top-0 right-0 w-3 h-3 bg-[#00e676] ring-2 ring-black rounded-full" />
                      )}
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-black text-white truncate">{displayName}</h3>
                        {isMemberAdmin && (
                          <span className="text-[10px] font-bold text-[#F35F03] tracking-wider uppercase select-none">
                            GROUP ADMIN
                          </span>
                        )}
                        {isMe && (
                          <span className="bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">{bioText}</p>
                      {selectedMember.unique_id && (
                        <span className="text-[10px] text-zinc-500 font-mono mt-0.5">UID: {selectedMember.unique_id}</span>
                      )}
                    </div>
                  </div>

                  {/* 4 Quick Action Buttons (Message, Voice, Video, Info) */}
                  <div className="grid grid-cols-4 gap-2 px-5 py-3.5 border-b border-white/5 text-center">
                    {/* Message */}
                    <button
                      type="button"
                      onClick={() => handleMessageMember(selectedMember)}
                      className="flex flex-col items-center gap-1.5 group cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-full bg-zinc-900 group-hover:bg-[#F35F03]/15 border border-white/10 group-hover:border-[#F35F03]/40 flex items-center justify-center text-zinc-300 group-hover:text-[#F35F03] transition-all active:scale-95">
                        <MessageSquare className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-medium text-zinc-300 group-hover:text-white transition-colors">Message</span>
                    </button>

                    {/* Voice Call */}
                    <button
                      type="button"
                      onClick={() => handleVoiceCall(selectedMember)}
                      className="flex flex-col items-center gap-1.5 group cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-full bg-zinc-900 group-hover:bg-emerald-500/15 border border-white/10 group-hover:border-emerald-500/40 flex items-center justify-center text-zinc-300 group-hover:text-emerald-400 transition-all active:scale-95">
                        <Phone className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-medium text-zinc-300 group-hover:text-white transition-colors">Audio</span>
                    </button>

                    {/* Video Call */}
                    <button
                      type="button"
                      onClick={() => handleVideoCall(selectedMember)}
                      className="flex flex-col items-center gap-1.5 group cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-full bg-zinc-900 group-hover:bg-cyan-500/15 border border-white/10 group-hover:border-cyan-500/40 flex items-center justify-center text-zinc-300 group-hover:text-cyan-400 transition-all active:scale-95">
                        <Video className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-medium text-zinc-300 group-hover:text-white transition-colors">Video</span>
                    </button>

                    {/* Info */}
                    <button
                      type="button"
                      onClick={() => handleInfoMember(selectedMember)}
                      className="flex flex-col items-center gap-1.5 group cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-full bg-zinc-900 group-hover:bg-[#F35F03]/15 border border-white/10 group-hover:border-[#F35F03]/40 flex items-center justify-center text-zinc-300 group-hover:text-[#F35F03] transition-all active:scale-95">
                        <Info className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-medium text-zinc-300 group-hover:text-white transition-colors">Info</span>
                    </button>
                  </div>

                  {/* Additional Action Items (View Akash is removed!) */}
                  <div className="py-1 pb-3 divide-y divide-white/5">
                    {/* Admin Specific Actions */}
                    {isAdmin && !isMe && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const action = isMemberAdmin;
                            handleCloseMemberDrawer();
                            handleToggleAdmin(selectedMember, action);
                          }}
                          className="w-full flex items-center justify-between px-5 py-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-400">
                              <Crown className="w-4 h-4" />
                            </div>
                            <span className="text-sm font-medium text-zinc-200">
                              {isMemberAdmin ? "Dismiss as Admin" : "Make Group Admin"}
                            </span>
                          </div>
                        </button>

                        {(!isMemberAdmin || group.admin_id === user?.id) && (
                          <button
                            type="button"
                            onClick={() => {
                              const target = selectedMember;
                              handleCloseMemberDrawer();
                              handleRemoveMember(target);
                            }}
                            className="w-full flex items-center justify-between px-5 py-3 hover:bg-red-500/10 transition-colors text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-white/10 flex items-center justify-center text-red-400">
                                <UserMinus className="w-4 h-4" />
                              </div>
                              <span className="text-sm font-medium text-red-400">
                                Remove {displayName}
                              </span>
                            </div>
                          </button>
                        )}
                      </>
                    )}

                    {/* Block / Unblock User */}
                    {!isMe && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedMember;
                          handleCloseMemberDrawer();
                          handleBlockUser(target);
                        }}
                        className="w-full flex items-center justify-between px-5 py-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-400">
                            <Ban className="w-4 h-4" />
                          </div>
                          <span className="text-sm font-medium text-zinc-300">
                            {isUserBlocked ? `Unblock ${displayName}` : `Block ${displayName}`}
                          </span>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>,
        document.body
      )}

      {/* Full PlayerProfile Drawer */}
      <Sheet open={!!selectedProfile} onOpenChange={(val) => !val && setSelectedProfile(null)}>
        <SheetContent 
          side="right" 
          hideClose
          overlayClassName="z-[599] bg-black/60 backdrop-blur-sm"
          className="fixed inset-y-0 right-0 z-[600] w-full sm:max-w-md bg-black border-l border-white/10 p-0 overflow-y-auto"
        >
          {selectedProfile && (
            <PlayerProfile 
              inlineUid={selectedProfile.id} 
              isDrawer={true} 
              onClose={() => setSelectedProfile(null)} 
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
