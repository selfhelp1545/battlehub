import React, { useState, useEffect, useMemo, useRef } from "react";
import { Tournament } from "@/entities/Tournament";
import { PastTournament } from "@/entities/PastTournament";
import DOMPurify from "dompurify";
import { Registration } from "@/entities/Registration";
import { User } from "@/entities/User";
import { Match } from "@/entities/Match";
import { TournamentLeaderboard } from "@/entities/TournamentLeaderboard";
import { TeamProfile } from "@/entities/TeamProfile";
import { Report } from "@/entities/Report";
import { Link, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { 
  Calendar, Users, Trophy, Coins, MapPin, ArrowLeft, Clock, 
  DollarSign, ScrollText, Flag, Key, Edit, Save, AlertTriangle, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Check, Copy, MessageCircle, Image, X, User as UserIcon, ArrowRight, Download, Gamepad2, CheckCircle2, Ticket, Sparkles, ShieldCheck, ShieldAlert, Wifi, Award, Trash2, Headphones
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { generateTournamentPDF } from "../components/tournament/TournamentPDFReport";

import { Label } from "@/components/ui/label";
import { format } from "date-fns";
import { AnimatePresence } from "framer-motion";


import StepByStepRegistration, { MatchLiveCountdown } from "../components/tournament/StepByStepRegistration";
import RegistrationInvoiceDownload from "../components/tournament/RegistrationInvoiceDownload";
import MatchList from "../components/tournament/MatchList";
import RegistrationCloseTimer from "../components/RegistrationCloseTimer";
import TournamentChat from "../components/tournament/TournamentChat";
import TournamentChatFullscreen from "../components/tournament/TournamentChatFullscreen";
import InviteManager from "../components/tournament/InviteSystem";
import PlayerOrganiserSupportModal from "../components/tournament/PlayerOrganiserSupportModal";
import SquadsDrawer from "@/components/profile/v2/SquadsDrawer";
import LoopSlidingText from "@/components/shared/LoopSlidingText";
import VerifiedBadge from "@/components/ui/VerifiedBadge";
import BHCoinIcon from "@/components/ui/BHCoinIcon";
import { useRegisterBackHandler } from "@/lib/backNavigation";
import { db } from '@/lib/supabaseAdapter';
import { collection, query, where, onSnapshot } from '@/lib/supabaseAdapter';
import { cacheGet, cacheSet, cacheInvalidateCollection } from "@/lib/cache";
import { isTeamTombstoned } from "@/api/unregisterHelper";



function SlotSquadMemberItem({ member, isLeader, currentUser }) {
  const [avatarSrc, setAvatarSrc] = useState(
    member?.avatar_url || member?.avatar || member?.logo_url || member?.logo || member?.image || member?.photoURL || member?.dp || null
  );

  useEffect(() => {
    let isMounted = true;
    const initialDp = member?.avatar_url || member?.avatar || member?.logo_url || member?.logo || member?.image || member?.photoURL || member?.dp;
    if (initialDp) {
      setAvatarSrc(initialDp);
      return;
    }

    const resolveAvatar = async () => {
      const mUid = member?.uid || member?.game_id || member?.in_game_id;
      const mIgn = member?.ign || member?.name;

      if (currentUser) {
        const cUid = currentUser.id || currentUser.uid || currentUser.game_uid || currentUser.user_metadata?.game_uid;
        const cIgn = currentUser.name || currentUser.ign || currentUser.user_metadata?.ign;
        if ((mUid && mUid === cUid) || (mIgn && mIgn === cIgn)) {
          const userDp = currentUser.avatar_url || currentUser.user_metadata?.avatar_url || currentUser.photoURL;
          if (userDp && isMounted) {
            setAvatarSrc(userDp);
            return;
          }
        }
      }

      try {
        let uObj = null;
        if (mUid) {
          const byUid = await User.filter({ game_uid: mUid }).catch(() => []);
          if (byUid && byUid.length > 0) uObj = byUid[0];
          else {
            const byUid2 = await User.filter({ game_id: mUid }).catch(() => []);
            if (byUid2 && byUid2.length > 0) uObj = byUid2[0];
            else {
              const byUid3 = await User.filter({ uid: mUid }).catch(() => []);
              if (byUid3 && byUid3.length > 0) uObj = byUid3[0];
            }
          }
        }
        if (!uObj && mIgn) {
          const byIgn = await User.filter({ ign: mIgn }).catch(() => []);
          if (byIgn && byIgn.length > 0) uObj = byIgn[0];
        }

        if (uObj && isMounted) {
          const dp = uObj.avatar_url || uObj.avatar || uObj.dp || uObj.photoURL;
          if (dp) setAvatarSrc(dp);
        }
      } catch (e) {}
    };

    resolveAvatar();
    return () => { isMounted = false; };
  }, [member, currentUser]);

  const pName = member?.ign || member?.name || "Player";
  const memberUid = member?.uid || member?.game_id || member?.in_game_id;

  return (
    <div className="flex items-center justify-between text-xs bg-zinc-950/90 border border-white/[0.08] rounded-lg px-2.5 py-1.5 hover:border-white/15 transition-colors">
      <div className="flex items-center gap-2 min-w-0">
        {avatarSrc ? (
          <img
            src={avatarSrc}
            alt={pName}
            className="w-6 h-6 rounded-full object-cover border border-amber-500/40 shrink-0 shadow-sm"
            onError={() => setAvatarSrc(null)}
          />
        ) : (
          <div className="w-6 h-6 rounded-full bg-gradient-to-br from-amber-500/20 to-orange-500/20 border border-amber-500/40 flex items-center justify-center text-[10px] font-black text-amber-400 shrink-0 shadow-sm">
            {pName.charAt(0).toUpperCase()}
          </div>
        )}
        <span className="font-bold text-white truncate max-w-[130px] sm:max-w-[180px]">{pName}</span>
        {isLeader && (
          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
            Leader
          </span>
        )}
      </div>
      {memberUid && (
        <span className="text-zinc-400 font-mono text-[11px] shrink-0 ml-2">UID: {memberUid}</span>
      )}
    </div>
  );
}

export default function TournamentDetail({ 
  isPastTournament = false,
  tournamentId: propTournamentId = null,
  isDrawer = false,
  onClose = null
}) {
  const safeFormatDate = (dateStr) => {
    if (!dateStr) return "N/A";
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return "N/A";
      return format(d, "PPP p");
    } catch (e) {
      return "N/A";
    }
  };

  const navigate = useNavigate();
  const urlParams = new URLSearchParams(window.location.search);
  const tournamentId = propTournamentId || urlParams.get("id");
  const isPastPage = isPastTournament || urlParams.get("is_past") === "true";

  // ⚡ INSTANT 0ms HYDRATION FROM LOCAL/SESSION/MEM CACHE:
  const cachedTournament = useMemo(() => {
    try {
      const tIdStr = String(tournamentId || "");
      if (!tIdStr) return null;

      // 1. In-memory entities cache
      const mem = cacheGet(`get_tournaments_${tIdStr}`);
      if (mem) return mem;

      // 2. Navigation preview cache from card clicks
      const preview = sessionStorage.getItem(`t_preview_${tIdStr}`);
      if (preview) {
        const parsed = JSON.parse(preview);
        if (parsed && String(parsed.id) === tIdStr) return parsed;
      }

      // 3. Tournaments page cache
      const tListRaw = localStorage.getItem('battlehub_tournaments_cache_v2');
      if (tListRaw) {
        const tList = JSON.parse(tListRaw);
        if (Array.isArray(tList)) {
          const match = tList.find(t => String(t.id) === tIdStr);
          if (match) return match;
        }
      }

      // 4. Home page cache
      const homeRaw = localStorage.getItem('t_home_cache');
      if (homeRaw) {
        const hList = JSON.parse(homeRaw);
        if (Array.isArray(hList)) {
          const match = hList.find(t => String(t.id) === tIdStr);
          if (match) return match;
        }
      }
    } catch (e) {}
    return null;
  }, [tournamentId]);

  // Instant restoration of user registration from localStorage
  const cachedUserReg = useMemo(() => {
    try {
      const tIdStr = String(tournamentId || "");
      if (!tIdStr) return null;
      if (localStorage.getItem(`unregistered_${tIdStr}`)) return null;
      const unregRaw = localStorage.getItem('bh_unregistered_teams');
      const unregList = unregRaw ? JSON.parse(unregRaw) : [];
      const possibleKeys = Object.keys(localStorage).filter(k => k.startsWith(`user_reg_${tIdStr}_`));
      for (const key of possibleKeys) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && String(parsed.tournament_id) === tIdStr) {
            if (parsed.status === "Cancelled" || parsed.is_cancelled || isTeamTombstoned(parsed, unregList, tIdStr)) {
              try { localStorage.removeItem(key); } catch (e) {}
            } else {
              return parsed;
            }
          }
        }
      }
    } catch (e) {}
    return null;
  }, [tournamentId]);

  const [tournament, setTournament] = useState(cachedTournament);
  const [matches, setMatches] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!cachedTournament);
  const [showRegistrationModal, setShowRegistrationModal] = useState(false);
  const [isRegistered, setIsRegistered] = useState(Boolean(cachedUserReg));
  const [userRegistration, setUserRegistration] = useState(cachedUserReg);
  const [leaderboardEntries, setLeaderboardEntries] = useState([]);
  const [editingReg, setEditingReg] = useState(false);
  const [editIGN, setEditIGN] = useState(cachedUserReg?.team_members?.[0]?.ign || cachedUserReg?.team_leader_ign || "");
  const [editUID, setEditUID] = useState(cachedUserReg?.team_members?.[0]?.uid || "");
  const [savingEdit, setSavingEdit] = useState(false);
  const [roomUnlockTime, setRoomUnlockTime] = useState(null);
  const [prizeCollapsed, setPrizeCollapsed] = useState(false);
  const [showChatPopup, setShowChatPopup] = useState(false);
  const [hasUnreadChat, setHasUnreadChat] = useState(false);
  const initialPageLoadTimeRef = useRef(Date.now());
  const [showPrizeImageModal, setShowPrizeImageModal] = useState(false);
  const [copiedTournamentId, setCopiedTournamentId] = useState(false);
  const [qualifiedRegistrations, setQualifiedRegistrations] = useState([]);

  const isCompletedTournament = useMemo(() => {
    if (isPastPage) return true;
    if (!tournament) return false;
    const s = String(tournament.status || "").trim().toLowerCase();
    return s === "completed" || s === "ended" || s === "finished" || Boolean(tournament.winners?.length);
  }, [isPastPage, tournament]);

  const [showSupportModal, setShowSupportModal] = useState(false);

  // 48-Hour window from tournament completion for Organiser Support
  const completedTimestamp = 
    tournament?.completed_at 
    || tournament?.ended_at 
    || tournament?.end_time 
    || tournament?.end_date 
    || (String(tournament?.status || "").toLowerCase() === "completed" ? (tournament?.updated_at || tournament?.date_time) : null)
    || tournament?.date_time 
    || tournament?.date;

  const { isWithin48hSupport, supportHoursRemaining } = useMemo(() => {
    if (!completedTimestamp) return { isWithin48hSupport: true, supportHoursRemaining: 48 };
    const finishTime = new Date(completedTimestamp).getTime();
    if (isNaN(finishTime)) return { isWithin48hSupport: true, supportHoursRemaining: 48 };
    const now = Date.now();
    const twoDaysMs = 48 * 60 * 60 * 1000;
    if (finishTime >= now) {
      return { isWithin48hSupport: true, supportHoursRemaining: 48 };
    }
    const diff = finishTime + twoDaysMs - now;
    if (diff <= 0) return { isWithin48hSupport: false, supportHoursRemaining: 0 };
    return { isWithin48hSupport: true, supportHoursRemaining: Math.ceil(diff / (1000 * 60 * 60)) };
  }, [completedTimestamp]);

  const [activeTab, setActiveTab] = useState(() => {
    const urlTab = new URLSearchParams(window.location.search).get("tab");
    if (urlTab) return urlTab;
    return "details";
  });
  
  // Target tournament states for move system
  const [sfATournament, setSfATournament] = useState(null);
  const [sfBTournament, setSfBTournament] = useState(null);
  const [gfTournament, setGfTournament] = useState(null);
  const [movingTeam, setMovingTeam] = useState(null); // { entry, stage, group }
  
  // Report states
  const [showReportModal, setShowReportModal] = useState(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDescription, setReportDescription] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  // Multi-Group Teams Filter States
  const [teamSearchQuery, setTeamSearchQuery] = useState("");
  const [teamGroupFilter, setTeamGroupFilter] = useState("all");
  const [teamPage, setTeamPage] = useState(1);
  const [activeStageFilter, setActiveStageFilter] = useState(() => {
    try {
      const urlParamStage = new URLSearchParams(window.location.search).get("stage");
      if (urlParamStage) return urlParamStage;
      const tId = new URLSearchParams(window.location.search).get("id");
      const saved = tId ? localStorage.getItem(`active_stage_${tId}`) : null;
      if (saved) return saved;
    } catch (e) {}
    return "";
  });

  const handleStageChange = (newStageId) => {
    setActiveStageFilter(newStageId);
    try {
      const tId = tournamentId || "";
      if (tId) {
        localStorage.setItem(`active_stage_${tId}`, newStageId);
      }
      const url = new URL(window.location.href);
      url.searchParams.set("stage", newStageId);
      window.history.replaceState(window.history.state, "", url.toString());
    } catch (e) {}
  };

  // Normalized dynamic stages from tournament configuration
  const normalizedStages = useMemo(() => {
    if (Array.isArray(tournament?.stages) && tournament.stages.length > 0) {
      return tournament.stages.map((st, i) => {
        const name = typeof st === 'string' ? st : (st.name || st.id || `Stage ${i + 1}`);
        const rawId = typeof st === 'object' && st.id ? st.id : name;
        const cleanId = String(rawId).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') || `stage_${i}`;
        return {
          id: cleanId,
          indexId: `stage_${i}`,
          name: name,
          stageIndex: i,
          matches_count: (typeof st === 'object' && st.matches_count) ? Number(st.matches_count) : 1
        };
      });
    }
    return [
      { id: "qualifiers", indexId: "stage_0", name: "Qualifiers", stageIndex: 0, matches_count: 1 },
      { id: "semifinals", indexId: "stage_1", name: "Semifinals", stageIndex: 1, matches_count: 2 },
      { id: "grand_final", indexId: "stage_2", name: "Grand Final", stageIndex: 2, matches_count: 3 }
    ];
  }, [tournament?.stages]);

  const currentActiveStage = useMemo(() => {
    if (!normalizedStages || normalizedStages.length === 0) return null;
    const filterKey = (activeStageFilter || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    if (filterKey) {
      const found = normalizedStages.find(s => 
        s.id === filterKey || 
        s.indexId === filterKey || 
        s.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') === filterKey
      );
      if (found) return found;
    }
    return normalizedStages[0];
  }, [normalizedStages, activeStageFilter]);

  const currentActiveIdx = currentActiveStage ? currentActiveStage.stageIndex : 0;

  const getTeamStageIndex = (r) => {
    const rawStage = String(r?.stage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    if (!rawStage) return 0; // Initial stage for unpromoted teams

    const matchIdx = normalizedStages.findIndex(s => 
      s.id === rawStage || 
      s.indexId === rawStage || 
      s.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') === rawStage
    );
    if (matchIdx >= 0) return matchIdx;

    if (rawStage.includes("semi")) {
      const sIdx = normalizedStages.findIndex(s => s.id.includes("semi") || s.name.toLowerCase().includes("semi"));
      if (sIdx >= 0) return sIdx;
    }
    if (rawStage.includes("final") && !rawStage.includes("semi")) {
      const fIdx = normalizedStages.findIndex(s => s.id.includes("final") || s.name.toLowerCase().includes("final"));
      if (fIdx >= 0) return fIdx;
    }

    return 0;
  };

  // Strict Stage Teams Pool: Teams only appear in Stage 2+ if explicitly promoted/qualified
  const stageTeamsPool = useMemo(() => {
    if (!registrations || registrations.length === 0) return [];
    if (!currentActiveStage) return registrations;

    const currIdx = currentActiveStage.stageIndex;

    if (currIdx === 0) {
      // Stage 1 / Initial stage: Shows all initial registered teams
      return registrations;
    }

    // Subsequent stages (Stage 2, Stage 3, Stage 4, etc.): STRICT PROMOTION REQUIREMENT!
    return registrations.filter(r => {
      const teamStageIdx = getTeamStageIndex(r);
      if (teamStageIdx === currIdx) return true;

      const prevStages = Array.isArray(r.previous_stages) 
        ? r.previous_stages.map(p => String(p).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_')) 
        : [];
      const targetId = currentActiveStage.id;
      const targetIndexId = currentActiveStage.indexId;
      const targetName = currentActiveStage.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');

      if (prevStages.includes(targetId) || prevStages.includes(targetIndexId) || prevStages.includes(targetName)) {
        return true;
      }

      const isFinalStage = currentActiveStage.id === "grand_final" || targetName.includes("final");
      const isSemiStage = currentActiveStage.id === "semifinals" || targetName.includes("semi");

      if (isFinalStage && (r.is_finalist || String(r.stage || "").toLowerCase().includes("final"))) {
        return true;
      }
      if (isSemiStage && (r.is_semifinalist || String(r.stage || "").toLowerCase().includes("semi")) && !r.is_finalist) {
        return true;
      }

      return false;
    });
  }, [registrations, currentActiveStage, normalizedStages]);

  const filteredTeams = useMemo(() => {
    return stageTeamsPool.filter((reg, idx) => {
      const userChosenGroup = reg.group_number ?? reg.group ?? reg.group_name;
      const grp = userChosenGroup !== undefined && userChosenGroup !== null && userChosenGroup !== ""
        ? String(userChosenGroup).replace(/[^0-9]/g, '') || String(userChosenGroup)
        : String(Math.floor(idx / 12) + 1);

      const matchesGrp = teamGroupFilter === "all" || teamGroupFilter === grp;
      const q = teamSearchQuery.toLowerCase().trim();
      const matchesQ = !q ||
        (reg.team_name && reg.team_name.toLowerCase().includes(q)) ||
        (reg.team_leader_ign && reg.team_leader_ign.toLowerCase().includes(q)) ||
        (reg.team_members && reg.team_members.some(m => m.ign?.toLowerCase().includes(q) || m.uid?.toLowerCase().includes(q)));
      return matchesGrp && matchesQ;
    });
  }, [stageTeamsPool, teamGroupFilter, teamSearchQuery]);

  // Reset team pagination on search, group, or stage change
  useEffect(() => {
    setTeamPage(1);
  }, [teamSearchQuery, teamGroupFilter, currentActiveStage]);

  const TEAMS_PER_PAGE = 50;
  const totalTeamPages = Math.max(1, Math.ceil(filteredTeams.length / TEAMS_PER_PAGE));
  const teamStartIndex = (teamPage - 1) * TEAMS_PER_PAGE;
  const paginatedTeams = useMemo(() => {
    return filteredTeams.slice(teamStartIndex, teamStartIndex + TEAMS_PER_PAGE);
  }, [filteredTeams, teamStartIndex]);

  // Smart auto-select user's current stage and group on initial load
  const didAutoSelectRef = useRef(false);
  useEffect(() => {
    if (didAutoSelectRef.current || !userRegistration) return;
    const userRegIndex = registrations.findIndex(r => r.team_leader_id === user?.id || r.id === userRegistration?.id);
    const userRegObj = userRegistration || (userRegIndex >= 0 ? registrations[userRegIndex] : null);
    if (!userRegObj) return;

    // Resolve user's group number
    const userChosenGroup = userRegObj.group_number ?? userRegObj.group;
    const userGroupNum = userChosenGroup !== undefined && userChosenGroup !== null && String(userChosenGroup).trim() !== ""
      ? String(userChosenGroup).replace(/[^0-9]/g, '') || String(userChosenGroup)
      : (userRegIndex >= 0 ? String(Math.floor(userRegIndex / 12) + 1) : "");

    // Resolve user's stage
    const rawStage = String(userRegObj.stage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    const matchedStage = normalizedStages.find(s => 
      s.id === rawStage || 
      s.indexId === rawStage || 
      s.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') === rawStage
    );

    if (userGroupNum) {
      setTeamGroupFilter(userGroupNum);
    }
    if (matchedStage) {
      setActiveStageFilter(matchedStage.id);
    }

    didAutoSelectRef.current = true;
  }, [userRegistration, registrations, normalizedStages, user]);

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    // Auto-hide room credentials after 20 minutes
    if (tournament?.room_code && isRegistered) {
      if (!roomUnlockTime) {
        setRoomUnlockTime(new Date());
      }
      
      const checkInterval = setInterval(() => {
        if (roomUnlockTime) {
          const now = new Date();
          const diff = (now - new Date(roomUnlockTime)) / 1000 / 60; // minutes
          
          if (diff >= 20) {
            // Hide room credentials locally
            setTournament({...tournament, room_code: null, room_password: null});
            clearInterval(checkInterval);
          }
        }
      }, 10000); // Check every 10 seconds
      
      return () => clearInterval(checkInterval);
    }
  }, [tournament, isRegistered, roomUnlockTime]);

  // Real-time unread notification dot for tournament chat
  useEffect(() => {
    if (!tournament?.id) return;

    const tId = tournament.id;
    const colRef = collection(db, "tournament_chats");

    // Support matching both string and number ID representation
    const idVariants = Array.from(
      new Set([tId, String(tId), !isNaN(Number(tId)) ? Number(tId) : null].filter(v => v !== null && v !== undefined && v !== ''))
    );
    const q = query(colRef, where("tournament_id", "in", idVariants));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      if (showChatPopup) {
        try {
          localStorage.setItem(`chat_read_${tId}`, Date.now().toString());
        } catch (e) {}
        setHasUnreadChat(false);
        return;
      }

      let savedLastRead = 0;
      try {
        savedLastRead = parseInt(localStorage.getItem(`chat_read_${tId}`) || "0", 10);
      } catch (e) {}

      // If user has read before, use saved timestamp. If never visited, check messages within last 2 hours or since initial page load.
      const baselineTime = savedLastRead > 0
        ? savedLastRead
        : Math.max(initialPageLoadTimeRef.current - 2 * 60 * 60 * 1000, 0);

      let foundUnread = false;
      for (const doc of snapshot.docs) {
        const data = doc.data();
        if (data.is_deleted) continue;

        const isFromMe = (user?.id && (String(data.user_id) === String(user.id) || String(data.sender_id) === String(user.id))) ||
                         (user?.email && data.sender_email === user.email);

        if (!isFromMe) {
          const msgTime = new Date(data.created_at || data.created_date || 0).getTime();
          if (msgTime > baselineTime) {
            foundUnread = true;
            break;
          }
        }
      }

      setHasUnreadChat(foundUnread);
    }, (error) => {
      console.warn("Tournament chat listener error:", error);
    });

    const handleChatRead = (e) => {
      if (e?.detail?.chatId === tId || e?.detail?.chatId === String(tId)) {
        setHasUnreadChat(false);
      }
    };
    window.addEventListener("chatRead", handleChatRead);

    return () => {
      unsubscribe();
      window.removeEventListener("chatRead", handleChatRead);
    };
  }, [tournament?.id, user?.id, user?.email, showChatPopup]);

  // Real-time reactive update when any team is unregistered or registered across the app
  useEffect(() => {
    const handleUnregEvent = (e) => {
      const detail = e?.detail;
      const tIdStr = String(tournamentId || "");
      if (!detail) return;
      if (!detail.tournamentId || String(detail.tournamentId) === tIdStr) {
        setRegistrations(prev => {
          const unregRaw = localStorage.getItem('bh_unregistered_teams');
          const unregList = unregRaw ? JSON.parse(unregRaw) : [];
          const filtered = (prev || []).filter(r => !isTeamTombstoned(r, unregList, tIdStr));
          setTournament(tPrev => tPrev ? { ...tPrev, current_teams: filtered.length } : tPrev);
          return filtered;
        });
        loadData();
      }
    };

    const handleRegCreatedEvent = (e) => {
      const newReg = e?.detail;
      const tIdStr = String(tournamentId || "");
      if (!newReg) return;
      if (String(newReg.tournament_id) === tIdStr) {
        setIsRegistered(true);
        setUserRegistration(newReg);
        setRegistrations(prev => {
          const filtered = (prev || []).filter(r => r.id !== newReg.id);
          const updated = [newReg, ...filtered];
          setTournament(tPrev => tPrev ? { ...tPrev, current_teams: updated.length } : tPrev);
          return updated;
        });
        loadData();
      }
    };

    window.addEventListener('bh_team_unregistered', handleUnregEvent);
    window.addEventListener('registration-created', handleRegCreatedEvent);
    window.addEventListener('bh_registration_completed', handleRegCreatedEvent);
    return () => {
      window.removeEventListener('bh_team_unregistered', handleUnregEvent);
      window.removeEventListener('registration-created', handleRegCreatedEvent);
      window.removeEventListener('bh_registration_completed', handleRegCreatedEvent);
    };
  }, [tournamentId]);

  const loadData = async () => {
    try {
      const tIdStr = String(tournamentId || "");
      if (!tIdStr) {
        setLoading(false);
        return;
      }

      // Check localStorage for registration status restore
      const unregRaw = localStorage.getItem('bh_unregistered_teams');
      const unregList = unregRaw ? JSON.parse(unregRaw) : [];
      let isUnregisteredLocally = localStorage.getItem(`unregistered_${tIdStr}`);

      let localRegData = null;
      try {
        const possibleKeys = Object.keys(localStorage).filter(k => k.startsWith(`user_reg_${tIdStr}_`));
        for (const key of possibleKeys) {
          const rawLocal = localStorage.getItem(key);
          if (rawLocal) {
            const parsed = JSON.parse(rawLocal);
            if (parsed && String(parsed.tournament_id) === tIdStr) {
              if (parsed.status === "Cancelled" || parsed.status === "Withdrawn" || parsed.is_cancelled || isTeamTombstoned(parsed, unregList, tIdStr)) {
                try { localStorage.removeItem(key); } catch (e) {}
              } else {
                // Active registration found locally! Clear stale unregister flag
                try { localStorage.removeItem(`unregistered_${tIdStr}`); } catch (e) {}
                isUnregisteredLocally = null;
                localRegData = parsed;
                setIsRegistered(true);
                setUserRegistration(parsed);
                setEditIGN(parsed.team_members?.[0]?.ign || parsed.team_leader_ign || "");
                setEditUID(parsed.team_members?.[0]?.uid || "");
                break;
              }
            }
          }
        }
      } catch (e) {}

      if (!localRegData && !isUnregisteredLocally && cachedUserReg && cachedUserReg.status !== "Cancelled" && cachedUserReg.status !== "Withdrawn" && !cachedUserReg.is_cancelled && !isTeamTombstoned(cachedUserReg, unregList, tIdStr)) {
        localRegData = cachedUserReg;
      }

      // Concurrently kick off all queries
      const userPromise = User.me().catch(() => null);
      const tournamentPromise = Tournament.get(tournamentId).catch(() => null);
      const matchesPromise = Match.filter({ tournament_id: tournamentId }, "-match_number").catch(() => []);
      const registrationsPromise = Registration.filter({ tournament_id: tIdStr }, null, 10000).catch(() => []);
      const lbPromise = TournamentLeaderboard.filter({ tournament_id: tournamentId }, "rank").catch(() => []);

      // ⚡ FAST-PATH: As soon as tournament resolves, unblock UI immediately!
      tournamentPromise.then(freshTourn => {
        if (freshTourn) {
          setTournament(freshTourn);
          setLoading(false);
          cacheSet(`get_tournaments_${tIdStr}`, freshTourn);
        }
      }).catch(() => {});

      const [currentUser, singleTournamentObj] = await Promise.all([userPromise, tournamentPromise]);

      if (currentUser) setUser(currentUser);

      let currentTournament = singleTournamentObj;
      if (!currentTournament && !cachedTournament) {
        // Fallback filter only if get() returned null and no cached tournament
        const filterTournaments = await Tournament.filter({ id: tournamentId }).catch(() => []);
        currentTournament = filterTournaments?.[0] || null;
      }

      // Fallback to PastTournament entity if not in Tournament entity
      if (!currentTournament) {
        const pastObj = await PastTournament.get(tournamentId).catch(() => null);
        if (pastObj) {
          currentTournament = pastObj;
        } else {
          const pastFilter = await PastTournament.filter({ id: tournamentId }).catch(() => []);
          if (pastFilter && pastFilter.length > 0) {
            currentTournament = pastFilter[0];
          } else {
            const byTId = await PastTournament.filter({ tournament_id: tournamentId }).catch(() => []);
            if (byTId && byTId.length > 0) {
              currentTournament = byTId[0];
            }
          }
        }
      }

      if (currentTournament) {
        const isPastT = 
          isPastPage ||
          String(currentTournament.status || "").toLowerCase() === "completed" ||
          String(currentTournament.status || "").toLowerCase() === "ended" ||
          Boolean(currentTournament.winners?.length) ||
          Boolean(currentTournament.result_image_url);

        currentTournament = {
          ...currentTournament,
          banner_url: currentTournament.banner_url || currentTournament.result_image_url || currentTournament.image_url,
          status: isPastT ? "Completed" : (currentTournament.status || "Registration Closed"),
          mode: currentTournament.mode || "Squad",
          map: currentTournament.map || "Bermuda",
          date_time: currentTournament.date_time || currentTournament.date || currentTournament.start_time,
          start_time: currentTournament.start_time || currentTournament.date_time || currentTournament.date,
          end_time: currentTournament.end_time || currentTournament.date_time || currentTournament.date,
          prize_pool: currentTournament.prize_pool || 
            (currentTournament.winners?.reduce((sum, w) => sum + (Number(w.reward) || 0), 0) || 0) ||
            ((Number(currentTournament.reward_structure?.first) || 0) + (Number(currentTournament.reward_structure?.second) || 0) + (Number(currentTournament.reward_structure?.third) || 0)) ||
            0,
          rules: currentTournament.rules || currentTournament.full_details || currentTournament.description,
          description: currentTournament.description || currentTournament.full_details
        };
        setTournament(currentTournament);
        cacheSet(`get_tournaments_${tIdStr}`, currentTournament);
      }

      // UNBLOCK UI IMMEDIATELY! Do not make user wait on background registrations/matches
      setLoading(false);

      // ⚡ Process matches, leaderboard, and registrations in parallel
      const [allRegistrations, tournamentMatches, lbEntries] = await Promise.all([
        registrationsPromise,
        matchesPromise,
        lbPromise
      ]);

      if (tournamentMatches) setMatches(tournamentMatches);

      // Clean up duplicate leaderboard entries in the background (non-blocking)
      let cleanLbEntries = lbEntries || [];
      if (cleanLbEntries.length > 1) {
        const teamSeen = new Map();
        const toDeleteIds = [];

        const normalizeStageKey = (st) => {
          const s = String(st || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
          if (!s || s === "stage_0" || s === "qualifiers" || s.includes("qual")) return "stage_0";
          if (s.includes("semi")) return "stage_1";
          if (s.includes("final")) return "stage_final";
          return s;
        };

        cleanLbEntries.forEach(entry => {
          const uId = String(entry.user_id || entry.player_uid || "").trim();
          const tName = String(entry.team_name || entry.player_ign || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '');
          const stageKey = normalizeStageKey(entry.stage);
          const primaryKey = uId ? `${uId}_${stageKey}` : (tName ? `name_${tName}_${stageKey}` : null);
          if (!primaryKey) return;

          let matchedKey = null;
          if (teamSeen.has(primaryKey)) {
            matchedKey = primaryKey;
          } else if (tName) {
            for (const [k, v] of teamSeen.entries()) {
              const vName = String(v.team_name || v.player_ign || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '');
              const vStage = normalizeStageKey(v.stage);
              if (vStage === stageKey && vName === tName) {
                matchedKey = k;
                break;
              }
            }
          }

          if (!matchedKey) {
            teamSeen.set(primaryKey, entry);
          } else {
            const prev = teamSeen.get(matchedKey);
            const prevPts = Number(prev.points) || 0;
            const entryPts = Number(entry.points) || 0;
            const prevKills = Number(prev.kills) || 0;
            const entryKills = Number(entry.kills) || 0;
            const prevScore = prevPts * 100 + prevKills;
            const entryScore = entryPts * 100 + entryKills;

            const prevHasMatches = Array.isArray(prev.match_results) && prev.match_results.some(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);
            const entryHasMatches = Array.isArray(entry.match_results) && entry.match_results.some(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);

            if (entryScore > prevScore || (entryScore === prevScore && entryHasMatches && !prevHasMatches)) {
              toDeleteIds.push(prev.id);
              teamSeen.set(matchedKey, entry);
            } else {
              toDeleteIds.push(entry.id);
            }
          }
        });

        if (toDeleteIds.length > 0) {
          setTimeout(() => {
            toDeleteIds.forEach(delId => TournamentLeaderboard.delete(delId).catch(() => null));
          }, 300);
          cleanLbEntries = cleanLbEntries.filter(e => !toDeleteIds.includes(e.id));
        }
      }
      setLeaderboardEntries(cleanLbEntries);

      // Merge all registration sources (strictly active only and NOT tombstoned)
      let combinedRegs = [...(allRegistrations || []).filter(r => 
        r && r.status !== "Cancelled" && !r.is_cancelled && !isTeamTombstoned(r, unregList, tIdStr)
      )];

      // CRITICAL: NEVER resurrect localRegData into combinedRegs! 
      // If server/cache has 0 active registrations or the team was unregistered, never inject localRegData.

      // Also fetch user-specific registrations for THIS tournament if user is logged in
      if (currentUser?.id) {
        try {
          const userRegsById = await Registration.filter({ 
            team_leader_id: String(currentUser.id),
            tournament_id: tIdStr 
          }).catch(() => []);
          (userRegsById || []).filter(ur => 
            ur && ur.status !== "Cancelled" && ur.status !== "Withdrawn" && !ur.is_cancelled && !isTeamTombstoned(ur, unregList, tIdStr)
          ).forEach(ur => {
            if (String(ur.tournament_id) === tIdStr && !combinedRegs.some(r => r.id === ur.id)) {
              combinedRegs.push(ur);
            }
          });
        } catch (e) {}
      }

      // Strictly only keep registrations for this tournament and NOT tombstoned
      let validTournamentRegs = combinedRegs.filter(r => 
        String(r.tournament_id) === tIdStr && 
        r.status !== "Cancelled" && 
        !r.is_cancelled && 
        !isTeamTombstoned(r, unregList, tIdStr)
      );

      if (currentUser) {
        const cId = String(currentUser.id || "");
        const cUid = String(currentUser.uid || "");
        const cGameUid = String(currentUser.game_uid || "");
        const cGameId = String(currentUser.game_id || "");
        const cIgn = currentUser.ign ? currentUser.ign.toLowerCase() : "";

        // 1. First check if user has an active registration in Firestore / valid registrations
        const activeUserDoc = validTournamentRegs.find(r => {
          if (!r || r.status === "Cancelled" || r.status === "Withdrawn" || r.is_cancelled || isTeamTombstoned(r, unregList, tIdStr)) return false;
          const rTId = String(r.tournament_id || "");
          if (rTId && rTId !== tIdStr) return false;

          const lId = String(r.team_leader_id || r.user_id || "");
          const lUid = String(r.team_leader_uid || "");
          const lIgn = r.team_leader_ign ? r.team_leader_ign.toLowerCase() : "";

          if (lId && (lId === cId || lId === cUid)) return true;
          if (lUid && (lUid === cGameUid || lUid === cGameId || lUid === cUid || lUid === cId)) return true;
          if (lIgn && cIgn && lIgn === cIgn) return true;

          if (r.team_members && Array.isArray(r.team_members)) {
            return r.team_members.some(m => {
              const mUid = String(m.uid || m.game_id || "");
              const mIgn = m.ign ? m.ign.toLowerCase() : "";
              return (mUid && (mUid === cGameUid || mUid === cGameId || mUid === cUid || mUid === cId)) || (mIgn && cIgn && mIgn === cIgn);
            });
          }
          return false;
        });

        if (activeUserDoc) {
          // User is currently registered! Clear old unregister flags from localStorage
          try {
            localStorage.removeItem(`unregistered_${tIdStr}`);
            if (cId) localStorage.removeItem(`unregistered_${tIdStr}_${cId}`);
            if (cUid) localStorage.removeItem(`unregistered_${tIdStr}_${cUid}`);
            const raw = localStorage.getItem('bh_unregistered_teams');
            if (raw) {
              const list = JSON.parse(raw);
              const cleaned = list.filter(t => !(String(t.tournamentId) === tIdStr && (t.leaderId === cId || t.regId === activeUserDoc.id)));
              localStorage.setItem('bh_unregistered_teams', JSON.stringify(cleaned));
            }
          } catch (e) {}
        }

        const userReg = activeUserDoc || null;

        if (userReg) {
          setIsRegistered(true);
          setUserRegistration(userReg);
          setEditIGN(userReg.team_members?.[0]?.ign || userReg.team_leader_ign || "");
          setEditUID(userReg.team_members?.[0]?.uid || "");
          try {
            localStorage.setItem(`user_reg_${tIdStr}_${cId}`, JSON.stringify(userReg));
            if (cUid && cUid !== cId) localStorage.setItem(`user_reg_${tIdStr}_${cUid}`, JSON.stringify(userReg));
          } catch (e) {}
        } else {
          // User is unregistered or team was cancelled! Clear registration status & storage
          setIsRegistered(false);
          setUserRegistration(null);
          try {
            localStorage.removeItem(`user_reg_${tIdStr}_${cId}`);
            if (cUid) localStorage.removeItem(`user_reg_${tIdStr}_${cUid}`);
            localStorage.removeItem(`user_reg_${tIdStr}_last`);
            Object.keys(localStorage).forEach(k => {
              if (k.startsWith(`user_reg_${tIdStr}_`)) {
                localStorage.removeItem(k);
              }
            });
          } catch (e) {}
        }
      }

      if ((!validTournamentRegs || validTournamentRegs.length === 0) && currentTournament?.winners?.length > 0) {
        validTournamentRegs = currentTournament.winners.map((w, idx) => ({
          id: `winner_${w.uid || idx}`,
          tournament_id: tIdStr,
          team_name: w.player_name || `Winner #${w.rank || idx + 1}`,
          team_leader_ign: w.player_name || `Winner #${w.rank || idx + 1}`,
          team_leader_uid: w.uid || "-",
          team_members: [{ ign: w.player_name || `Winner #${w.rank || idx + 1}`, uid: w.uid || "-", isLeader: true }],
          stage: "grand_final",
          group_number: "1",
          status: "Winner"
        }));
      }

      setRegistrations(validTournamentRegs);

      // ⚡ SYNC tournament.current_teams strictly to the actual active registrations count!
      setTournament(prev => {
        if (!prev) return prev;
        const actualCount = validTournamentRegs.length || prev.current_teams || (prev.winners?.length || 0);
        const updated = { ...prev, current_teams: actualCount };
        cacheSet(`get_tournaments_${tIdStr}`, updated);
        return updated;
      });

      // Load existing target tournaments for move system (admin only) — non-blocking
      if (currentUser && currentUser.role === "admin") {
        setTimeout(async () => {
          try {
            const [sfAll, gfAll] = await Promise.all([
              Tournament.filter({ tournament_type: "Semifinal" }).catch(() => []),
              Tournament.filter({ tournament_type: "Grand Final" }).catch(() => [])
            ]);
            const openSf = sfAll.filter(t => t.status !== "Completed" && t.status !== "Cancelled");
            const openGf = gfAll.filter(t => t.status !== "Completed" && t.status !== "Cancelled");
            setSfATournament(openSf.find(t => t.semifinal_group === "A") || null);
            setSfBTournament(openSf.find(t => t.semifinal_group === "B") || null);
            setGfTournament(openGf?.[0] || null);
          } catch (e) { console.error("Admin move data load failed", e); }
        }, 100);
      }
    } catch (error) {
      console.error("Error loading tournament details:", error);
    } finally {
      setLoading(false);
    }
  };



  const getGroupScheduleIso = (grpNum) => {
    if (!grpNum) return null;
    const num = Number(grpNum);
    const gs = tournament?.group_schedules;
    let res = null;

    if (gs) {
      if (Array.isArray(gs)) {
        const found = gs.find(g => 
          (g && g.group_index === num - 1) || 
          (g && g.group_index === num) || 
          (g && g.group_name && g.group_name.toLowerCase() === `group ${num}`) ||
          (g && g.group_name && g.group_name.toLowerCase() === `group ${grpNum}`)
        );
        if (found) res = found.date_time || found.start_time || found.time || null;
        else if (gs[num - 1]) {
          const item = gs[num - 1];
          res = typeof item === 'object' ? (item.date_time || item.start_time || item.time || null) : item;
        }
      } else if (typeof gs === 'object') {
        const item = gs[grpNum] || gs[`group_${grpNum}`] || gs[String(grpNum)] || gs[num] || gs[num - 1];
        if (item) {
          res = typeof item === 'object' ? (item.date_time || item.start_time || item.time || null) : item;
        }
      }
    }

    const tournStart = tournament?.date_time || tournament?.start_time || tournament?.start_date;
    if (res && tournStart) {
      const schedMs = new Date(res).getTime();
      const startMs = new Date(tournStart).getTime();
      if (!isNaN(schedMs) && !isNaN(startMs) && schedMs < startMs) {
        const diffMs = startMs - schedMs;
        if (diffMs > 0 && diffMs <= 6 * 3600 * 1000) {
          return new Date(schedMs + 5.5 * 3600 * 1000).toISOString();
        }
        return tournStart;
      }
    }

    return res || tournStart || null;
  };

  const getEffectiveMatchTime = (regObj, grpNum) => {
    const rawSched = regObj?.group_match_time || getGroupScheduleIso(grpNum);
    const tournStart = tournament?.date_time || tournament?.start_time || tournament?.start_date;
    
    // Safety check: A match CANNOT happen before the tournament starts!
    // If rawSched is earlier than tournStart, it was affected by the UTC timezone offset bug
    if (rawSched && tournStart) {
      const schedMs = new Date(rawSched).getTime();
      const startMs = new Date(tournStart).getTime();
      if (!isNaN(schedMs) && !isNaN(startMs) && schedMs < startMs) {
        const diffMs = startMs - schedMs;
        if (diffMs > 0 && diffMs <= 6 * 3600 * 1000) {
          // Restore the 5.5 hour Indian Standard Time offset
          return new Date(schedMs + 5.5 * 3600 * 1000).toISOString();
        }
        return tournStart;
      }
    }

    return rawSched || tournStart || null;
  };

  const formatMatchTimeDisplay = (timeVal) => {
    if (!timeVal) return "To Be Announced (TBA)";
    const raw = typeof timeVal === 'object' ? (timeVal.date_time || timeVal.start_time || timeVal.time || "") : timeVal;
    if (!raw) return "To Be Announced (TBA)";
    try {
      const d = new Date(raw);
      if (isNaN(d.getTime())) return String(raw);
      return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) + " • " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
    } catch (e) {
      return "To Be Announced (TBA)";
    }
  };

  const handleRegistrationSuccess = async (createdReg) => {
    setShowRegistrationModal(false);
    
    // IMMEDIATELY set registration state — this is the source of truth
    if (createdReg) {
      const tIdStr = String(tournamentId || "");
      const cId = user ? String(user.id || "") : "";
      const cUid = user ? String(user.uid || "") : "";

      try {
        localStorage.removeItem(`unregistered_${tIdStr}`);
        if (cId) localStorage.removeItem(`unregistered_${tIdStr}_${cId}`);
        if (cUid) localStorage.removeItem(`unregistered_${tIdStr}_${cUid}`);
        const unregRaw = localStorage.getItem('bh_unregistered_teams');
        if (unregRaw) {
          const list = JSON.parse(unregRaw);
          const cleaned = list.filter(t => !(String(t.tournamentId) === tIdStr && (t.leaderId === cId || t.regId === createdReg.id)));
          localStorage.setItem('bh_unregistered_teams', JSON.stringify(cleaned));
        }
      } catch (e) {}

      setIsRegistered(true);
      setUserRegistration(createdReg);
      setRegistrations(prev => {
        const filtered = (prev || []).filter(r => r.id !== createdReg.id);
        const updated = [createdReg, ...filtered];
        setTournament(tPrev => tPrev ? { ...tPrev, current_teams: updated.length } : tPrev);
        return updated;
      });

      try {
        if (cId) localStorage.setItem(`user_reg_${tIdStr}_${cId}`, JSON.stringify(createdReg));
        if (cUid && cUid !== cId) localStorage.setItem(`user_reg_${tIdStr}_${cUid}`, JSON.stringify(createdReg));
        localStorage.setItem(`user_reg_${tIdStr}_last`, JSON.stringify(createdReg));
      } catch (e) {}
    }

    // Invalidate caches before reload
    try {
      cacheInvalidateCollection('registrations');
      cacheInvalidateCollection('tournament_leaderboards');
      cacheInvalidateCollection('tournaments');
    } catch (e) {}

    // Wait a bit for Firestore to index the new document, then refresh
    await new Promise(resolve => setTimeout(resolve, 1000));
    await loadData();
  };


  const saveRegistrationEdit = async () => {
    if (!userRegistration || !editIGN || !editUID) return;
    setSavingEdit(true);
    try {
      const updatedMembers = userRegistration.team_members ? [...userRegistration.team_members] : [{ ign: "", uid: "" }];
      if (updatedMembers.length > 0) {
        updatedMembers[0] = { ign: editIGN, uid: editUID };
      }
      await Registration.update(userRegistration.id, {
        team_leader_ign: editIGN,
        team_members: updatedMembers
      });
      setEditingReg(false);
      await loadData();
      alert("✅ Details updated!");
    } catch (e) {
      console.error("Error:", e);
      alert("Failed to update");
    }
    setSavingEdit(false);
  };

  const submitReport = async (reportedTeam) => {
    if (!reportReason || !user) return;
    
    // Check if user is registered in this tournament
    if (!isRegistered) {
      alert("❌ You must be registered in this tournament to report teams!");
      setShowReportModal(null);
      return;
    }
    
    setSubmittingReport(true);
    try {
      const repId = 'rep_' + Date.now() + Math.random().toString(36).substring(2, 7);
      const teamName = reportedTeam.team_name || reportedTeam.player_ign || reportedTeam.team_leader_ign || 'Unknown Team';
      const tourneyTitle = tournament?.title || 'Tournament';

      await Report.create({
        id: repId,
        type: "tournament",
        reporter_id: user.id,
        reporter_ign: user.ign || user.full_name || "Player",
        target_id: String(tournamentId || ''),
        reported_user_id: reportedTeam.user_id || reportedTeam.team_leader_id || null,
        reported_ign: reportedTeam.player_ign || reportedTeam.team_leader_ign || null,
        reason: reportReason,
        description: `[Team: ${teamName}] [Tournament: ${tourneyTitle}] ${reportDescription || ''}`.trim(),
        status: "Pending",
        created_date: new Date().toISOString(),
        created_at: new Date().toISOString()
      });
      alert("✅ Team Report submitted! Admin will review all team details.");
      setShowReportModal(null);
      setReportReason("");
      setReportDescription("");
    } catch (e) {
      console.error("Error:", e);
      alert("Failed to submit report");
    }
    setSubmittingReport(false);
  };

  const moveTeam = async (entry, stage, group) => {
    const targetTournament = stage === "semifinal" ? (group === "A" ? sfATournament : sfBTournament) : gfTournament;
    const playerName = entry.player_ign || entry.team_leader_ign;
    
    if (!targetTournament) {
      alert(`❌ Koi ${stage === "semifinal" ? "Semifinal" : "Grand Final"} tournament nahi mila! Pehle Admin Dashboard se banao.`);
      return;
    }
    if (!confirm(`"${playerName}" ko "${targetTournament.title}" mein move karo?`)) return;
    
    setMovingTeam(entry);
    try {
      const leaderId = entry.user_id || entry.team_leader_id;

      // Check duplicate
      const existingRegs = await Registration.filter({ tournament_id: targetTournament.id }).catch(() => []);
      if (existingRegs.find(r => r.team_leader_id === leaderId)) {
        alert(`✅ "${playerName}" already "${targetTournament.title}" mein hai!`);
        setMovingTeam(null);
        return;
      }

      // Get source registration
      const allSourceRegs = await Registration.filter({ tournament_id: tournamentId }).catch(() => []);
      const sourceReg = allSourceRegs.find(r => r.team_leader_id === leaderId);

      if (sourceReg) {
        await Registration.update(sourceReg.id, {
          is_qualified: true,
          status: "Qualified",
          updated_date: new Date().toISOString()
        }).catch(() => null);
      }

      const moveRegId = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
        : 'reg_' + Date.now() + Math.random().toString(36).slice(2, 7);

      await Registration.create({
        id: moveRegId,
        tournament_id: targetTournament.id,
        tournament_title: targetTournament.title,
        team_name: sourceReg?.team_name || playerName,
        team_leader_id: leaderId,
        user_id: leaderId,
        team_leader_ign: entry.player_ign || entry.team_leader_ign,
        team_leader_uid: entry.player_uid || sourceReg?.team_leader_uid || "",
        team_members: sourceReg?.team_members || [{ ign: playerName, uid: entry.player_uid || "", isLeader: true }],
        is_qualified: true,
        stage: stage === "semifinal" ? "Semifinal" : "Grand Final",
        group_number: group === "A" ? 1 : (group === "B" ? 2 : 1),
        total_points: 0,
        total_kills: 0,
        status: "Qualified",
        payment_status: "Paid",
        created_date: new Date().toISOString()
      });

      await Tournament.update(targetTournament.id, { current_teams: (targetTournament.current_teams || 0) + 1 }).catch(() => null);
      alert(`✅ "${playerName}" successfully "${targetTournament.title}" mein move ho gaya!`);
      await loadData();
    } catch (error) {
      console.error("Move error:", error);
      alert(`❌ Move fail hua: ${error.message || "Unknown error"}`);
    }
    setMovingTeam(null);
  };

  const isAdmin = user?.role === "admin";
  const isQualifierType = tournament?.tournament_type === "Qualifier";
  const isSemifinalType = tournament?.tournament_type === "Semifinal";
  const canMove = isAdmin && (isQualifierType || isSemifinalType);

  useRegisterBackHandler(
    Boolean(showPrizeImageModal && tournament?.prize_image_url),
    () => setShowPrizeImageModal(false)
  );

  const handleDetailBack = () => {
    if (onClose) {
      onClose();
    } else if (isPastPage || String(tournament?.status || "").toLowerCase() === "completed") {
      navigate(createPageUrl("PastTournaments"));
    } else if ((window.history.state?.idx ?? 0) > 0) {
      navigate(-1);
    } else {
      navigate(createPageUrl("Tournaments"));
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black text-white pb-16">
        <div
          className="sticky top-0 z-50 bg-black/95 backdrop-blur-lg border-b border-white/[0.08]"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="max-w-4xl mx-auto px-2 sm:px-4 h-14 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleDetailBack}
                className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
                aria-label="Go back"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="h-4 w-36 rounded bh-shimmer" />
            </div>
            <div className="h-6 w-16 rounded-full bh-shimmer shrink-0" />
          </div>
        </div>
        <div className="max-w-4xl mx-auto px-1.5 sm:px-4 pt-2.5 space-y-3">
          <div className="relative rounded-2xl overflow-hidden bg-zinc-950/90 border border-white/[0.08] h-64 sm:h-72 p-4 flex flex-col justify-end">
            <div className="space-y-2">
              <div className="h-7 w-3/4 rounded-lg bh-shimmer" />
              <div className="h-4 w-1/2 rounded-lg bh-shimmer" />
            </div>
          </div>
          <div className="h-11 w-full bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-1 grid grid-cols-4 gap-1">
            <div className="h-full rounded-xl bh-shimmer" />
            <div className="h-full rounded-xl bh-shimmer" />
            <div className="h-full rounded-xl bh-shimmer" />
            <div className="h-full rounded-xl bh-shimmer" />
          </div>
          <div className="h-44 bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-4 space-y-3">
            <div className="h-4 w-36 rounded bh-shimmer" />
            <div className="h-28 border border-white/[0.08] rounded-xl bh-shimmer" />
          </div>
        </div>
      </div>
    );
  }

  if (!tournament) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col">
        <div
          className="sticky top-0 z-50 bg-black/95 backdrop-blur-lg border-b border-white/[0.08]"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="max-w-4xl mx-auto px-2 sm:px-4 h-14 flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleDetailBack}
              className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
              aria-label="Go back"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h1 className="text-base font-black tracking-wider text-white uppercase">TOURNAMENT</h1>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center p-4">
          <Card className="p-10 text-center bg-zinc-950/90 border-white/[0.08] rounded-2xl">
            <h3 className="text-lg font-bold text-zinc-200">Tournament not found</h3>
          </Card>
        </div>
      </div>
    );
  }

  // Generate 6-Digit Tournament ID
  const get6DigitId = (id, dateStr) => {
    if (dateStr) {
      const timeMs = new Date(dateStr).getTime();
      if (!isNaN(timeMs)) return String(timeMs).slice(-6);
    }
    if (id) {
      const clean = String(id).replace(/\D/g, "");
      if (clean.length >= 6) return clean.slice(-6);
      if (clean.length > 0) return clean.padStart(6, "0");
    }
    return "896063";
  };

  const tournamentNumber = get6DigitId(tournament.id, tournament.created_date);
  const isSemifinalOrFinal = tournament.tournament_type === "Semifinal" || tournament.tournament_type === "Grand Final" || tournament.stage === "semifinal" || tournament.stage === "grand_final";

  return (
    <div className="min-h-screen bg-black text-white pb-20">
      {/* ── STANDARD TOP HEADER (Back Button Moved Into Header) ── */}
      <div
        className="sticky top-0 z-50 bg-black/95 backdrop-blur-lg border-b border-white/[0.08]"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="max-w-4xl mx-auto px-2 sm:px-4 h-14 flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleDetailBack}
            className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
            aria-label="Go back"
            title="Back"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-[#F35F03] shrink-0" />
            <LoopSlidingText
              text={tournament.title || "TOURNAMENT"}
              className="text-sm sm:text-base font-black tracking-wider text-white uppercase"
              containerClassName="flex-1 min-w-0"
            />
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-1.5 sm:px-4 pt-0 sm:pt-3 space-y-3">

        {/* ── SEAMLESS FULL-BLEED ESPORTS HERO BANNER (No Box) ── */}
        <div className="relative -mx-1.5 sm:mx-0 sm:rounded-2xl overflow-hidden bg-black group">
          
          {/* Banner Image Container */}
          <div className="relative h-48 sm:h-60 w-full overflow-hidden bg-black">
            {tournament.banner_url ? (
              <img 
                src={tournament.banner_url} 
                alt={tournament.title} 
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-out" 
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-orange-950/60 via-zinc-950 to-black flex items-center justify-center relative">
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-[#F35F03]/10 via-transparent to-transparent" />
                <Gamepad2 className="w-20 h-20 text-[#F35F03]/20 animate-pulse" />
              </div>
            )}
            
            {/* Seamless bottom fade directly into pure black background */}
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/35 to-black/45 pointer-events-none" />

            {/* Floating Top Row: Copyable ID Badge (Left) + Stage & Status Badges (Right) */}
            <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 z-10">
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  const idStr = String(tournamentNumber);
                  try {
                    if (navigator.clipboard?.writeText) {
                      await navigator.clipboard.writeText(idStr);
                    } else {
                      const el = document.createElement("textarea");
                      el.value = idStr;
                      document.body.appendChild(el);
                      el.select();
                      document.execCommand("copy");
                      document.body.removeChild(el);
                    }
                    setCopiedTournamentId(true);
                    toast.success(`Tournament ID #${idStr} copied!`);
                    setTimeout(() => setCopiedTournamentId(false), 1800);
                  } catch {
                    toast.error("Could not copy ID");
                  }
                }}
                className="flex items-center gap-1.5 text-[11px] bg-black/65 hover:bg-black/85 active:scale-95 backdrop-blur-md border border-white/15 hover:border-[#F35F03]/60 rounded-full px-2.5 py-1 shadow-lg transition-all cursor-pointer select-none group/id"
                title="Tap to copy Tournament ID"
                aria-label={`Copy Tournament ID ${tournamentNumber}`}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">ID:</span>
                <span className="font-mono font-bold text-white">#{tournamentNumber}</span>
                {copiedTournamentId ? (
                  <span className="flex items-center gap-0.5 text-[10px] font-bold text-emerald-400">
                    <Check className="w-3 h-3" />
                    <span>Copied</span>
                  </span>
                ) : (
                  <Copy className="w-3 h-3 text-zinc-400 group-hover/id:text-[#F35F03] transition-colors shrink-0" />
                )}
              </button>

              <div className="flex items-center justify-end gap-2">
              {isSemifinalOrFinal && (
                <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider shadow-md flex items-center gap-1 ${
                  tournament.tournament_type === "Grand Final" 
                    ? "bg-gradient-to-r from-amber-500 to-yellow-400 text-black" 
                    : "bg-gradient-to-r from-purple-600 to-indigo-600 text-white"
                }`}>
                  <Trophy className="w-3 h-3 shrink-0" />
                  <span>{tournament.tournament_type || "Semifinal"}</span>
                </span>
              )}
              
              <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full backdrop-blur-md border flex items-center gap-1.5 shadow-lg ${
                tournament.status === "Live" 
                  ? "bg-rose-500/20 text-rose-400 border-rose-500/40 shadow-rose-950/50" 
                  : String(tournament.status || "").toLowerCase().includes("open") 
                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-emerald-950/40" 
                  : String(tournament.status || "").toLowerCase() === "completed" || isPastPage
                  ? "bg-zinc-900/90 text-zinc-300 border-white/15"
                  : "bg-zinc-900/80 text-zinc-300 border-white/10"
              }`}>
                {String(tournament.status || "").toLowerCase().includes("open") && (
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                )}
                {tournament.status === "Live" && (
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                  </span>
                )}
                {String(tournament.status || "").toLowerCase() === "completed" || isPastPage ? "Completed" : String(tournament.status || "").toLowerCase().includes("open") ? "Open" : (tournament.status || "Closed")}
              </span>
              </div>
            </div>

            {/* Bottom Title & Organizer Overlay */}
            <div className="absolute bottom-3 left-2.5 right-2.5 sm:left-4 sm:right-4 z-10 flex items-end justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <h2 className="text-xl sm:text-3xl font-black text-white tracking-tight drop-shadow-md leading-tight">
                  {tournament.title}
                </h2>

                <div className="flex items-center gap-1.5 pt-0.5">
                  <p className="text-xs text-zinc-300 font-medium flex items-center gap-1">
                    by <span className="text-white font-bold">{tournament.organizer_name || "BattleHub Admin"}</span>
                    <VerifiedBadge className="w-4 h-4 shrink-0 ml-0.5 drop-shadow-sm" title="Verified Organiser" />
                  </p>
                </div>
              </div>

              {/* Right Side Bottom: Game Mode Badge */}
              <div className="shrink-0 mb-0.5">
                <span className="bg-black/80 border border-white/15 text-zinc-200 text-[10px] sm:text-xs font-bold uppercase px-2.5 py-1 rounded-xl backdrop-blur-md flex items-center gap-1.5 shadow-lg">
                  <Gamepad2 className="w-3.5 h-3.5 text-[#F35F03]" />
                  {tournament.mode || "DUO"} • FREE FIRE
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ── 4 STAT CARDS GRID (Standalone Clean Cards + Bottom Divider Line) ── */}
        <div className="pb-3.5 -mx-1.5 sm:-mx-4 px-1.5 sm:px-4 border-b border-white/[0.08]">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            
            {/* Card 1: Prize Pool */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">PRIZE POOL</span>
                <Trophy className="w-3.5 h-3.5 text-yellow-400" />
              </div>
              <p className="text-base font-black text-yellow-400 flex items-center gap-1.5">
                <BHCoinIcon className="w-4 h-4 shrink-0" />
                <span>{tournament.prize_pool?.toLocaleString() || 0}</span>
              </p>
            </div>

            {/* Card 2: Entry Fee */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">ENTRY FEE</span>
                <Ticket className="w-3.5 h-3.5 text-[#F35F03]" />
              </div>
              <div>
                <p className="text-base font-black text-[#F35F03] flex items-center gap-1">
                  {isSemifinalOrFinal ? (
                    "Points"
                  ) : tournament.entry_fee ? (
                    <>
                      <BHCoinIcon className="w-4 h-4 shrink-0" />
                      <span>{tournament.entry_fee}</span>
                    </>
                  ) : (
                    "FREE"
                  )}
                </p>
                <p className="text-[9px] text-zinc-500 font-medium">Per Squad</p>
              </div>
            </div>

            {/* Card 3: Teams & Slots Progress */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">SLOTS</span>
                <Users className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div>
                <p className="text-base font-black text-white">
                  {tournament.current_teams || registrations.length || 0} <span className="text-xs text-zinc-500 font-normal">/ {tournament.max_teams || 32}</span>
                </p>
                <div className="w-full h-1 bg-zinc-800 rounded-full overflow-hidden mt-1">
                  <div 
                    className="bg-[#F35F03] h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, ((tournament.current_teams || registrations.length || 0) / (tournament.max_teams || 32)) * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Card 4: Map & Mode */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">MAP & MODE</span>
                <MapPin className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div>
                <p className="text-base font-bold text-white truncate">
                  {tournament.map || "Bermuda"}
                </p>
                <p className="text-[9px] text-zinc-500 font-medium uppercase">{tournament.mode || "Squad"}</p>
              </div>
            </div>

          </div>
        </div>




        {/* ── SLEEK UNDERLINE TABS BAR (Matching Wallet & Play) ── */}
        <div>
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList
              className="sticky z-40 -mx-1.5 sm:-mx-4 px-1.5 sm:px-4 bg-black/95 backdrop-blur-lg border-b border-white/[0.08] rounded-none p-0 grid grid-cols-4 h-11 w-[calc(100%+0.75rem)] sm:w-[calc(100%+2rem)] mb-3 shadow-none"
              style={{ top: "calc(3.5rem + env(safe-area-inset-top, 0px))" }}
            >
              {[
                { id: "details", label: "Overview", icon: ScrollText },
                { id: "teams", label: `Teams (${registrations.length})`, icon: Users },
                { id: "standings", label: "Standings", icon: Trophy },
                { id: "rules", label: "Rules", icon: ScrollText },
              ].map((t) => {
                const IconComponent = t.icon;
                const isActive = activeTab === t.id;
                return (
                  <TabsTrigger
                    key={t.id}
                    value={t.id}
                    className={`relative h-full rounded-none bg-transparent data-[state=active]:bg-transparent data-[state=active]:text-[#F35F03] data-[state=active]:shadow-none px-1 text-[11px] sm:text-xs flex items-center justify-center gap-1 cursor-pointer select-none transition-colors ${
                      isActive ? "text-[#F35F03] font-black" : "text-zinc-400 hover:text-zinc-200 font-bold"
                    }`}
                  >
                    <IconComponent className={`w-3.5 h-3.5 shrink-0 ${isActive ? "text-[#F35F03]" : "text-zinc-500"}`} />
                    <span className="truncate">{t.label}</span>
                    {isActive && (
                      <span className="absolute bottom-0 inset-x-2 h-[2px] bg-[#F35F03] rounded-full shadow-[0_0_10px_rgba(243,95,3,0.8)]" />
                    )}
                  </TabsTrigger>
                );
              })}
            </TabsList>

          {/* ── DETAILS TAB (OVERVIEW) ── */}
          <TabsContent value="details" className="space-y-3 mt-0">
            {/* Info Card - Ultra Clean & Professional */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between mb-1">
                <p className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Tournament Info</p>
                {isCompletedTournament && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-900 text-emerald-400 border border-emerald-500/30">
                    Match Concluded
                  </span>
                )}
              </div>

              <div className="space-y-2 text-xs divide-y divide-white/[0.06]">
                <div className="flex items-center justify-between pt-1">
                  <span className="text-zinc-400 font-medium">Match Date & Time</span>
                  <span className="text-white font-semibold">{safeFormatDate(tournament.start_time || tournament.start_date || tournament.date_time)}</span>
                </div>

                {isCompletedTournament ? (
                  <>
                    <div className="flex items-center justify-between pt-2">
                      <span className="text-zinc-400 font-medium">Tournament Status</span>
                      <span className="font-bold text-emerald-400">Completed</span>
                    </div>
                    {tournament.end_time && (
                      <div className="flex items-center justify-between pt-2">
                        <span className="text-zinc-400 font-medium">Ended At</span>
                        <span className="text-white font-semibold">{safeFormatDate(tournament.end_time || tournament.end_date)}</span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between pt-2">
                      <span className="text-zinc-400 font-medium">End Date & Time</span>
                      <span className="text-white font-semibold">{safeFormatDate(tournament.end_time || tournament.end_date || tournament.tournament_end_time)}</span>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <span className="text-zinc-400 font-medium">Registration Closes</span>
                      <span className="text-white font-semibold">{safeFormatDate(tournament.registration_closes)}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Prize Distribution (Single Sleek Segmented Strip) */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-400" /> Prize Distribution
                </p>
                {tournament.prize_image_url && (
                  <button onClick={() => setShowPrizeImageModal(true)} className="flex items-center gap-1 text-[10px] font-bold text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-md">
                    <Image className="w-3 h-3" /> Chart
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between divide-x divide-white/[0.08] bg-zinc-950/90 border border-white/[0.08] rounded-lg py-2 px-1">
                {/* 1st Place */}
                <div className="flex-1 text-center px-1">
                  <span className="text-[10px] font-bold text-zinc-400 block">🥇 1st Place</span>
                  <span className="text-xs font-black text-amber-400 mt-0.5 flex items-center justify-center gap-1"><BHCoinIcon className="w-3.5 h-3.5 shrink-0" /><span>{
                      tournament.prize_distribution?.first ?? 
                      tournament.reward_structure?.first ??
                      tournament.prize_distribution?.['1st'] ?? 
                      tournament.prize_distribution?.pos_1 ?? 
                      (tournament.prize_pool ? Math.round(tournament.prize_pool * 0.5) : 0)}</span></span>
                </div>

                {/* 2nd Place */}
                <div className="flex-1 text-center px-1">
                  <span className="text-[10px] font-bold text-zinc-400 block">🥈 2nd Place</span>
                  <span className="text-xs font-black text-zinc-200 mt-0.5 flex items-center justify-center gap-1"><BHCoinIcon className="w-3.5 h-3.5 shrink-0" /><span>{
                      tournament.prize_distribution?.second ?? 
                      tournament.reward_structure?.second ??
                      tournament.prize_distribution?.['2nd'] ?? 
                      tournament.prize_distribution?.pos_2 ?? 
                      (tournament.prize_pool ? Math.round(tournament.prize_pool * 0.3) : 0)}</span></span>
                </div>

                {/* 3rd Place */}
                <div className="flex-1 text-center px-1">
                  <span className="text-[10px] font-bold text-zinc-400 block">🥉 3rd Place</span>
                  <span className="text-xs font-black text-zinc-300 mt-0.5 flex items-center justify-center gap-1"><BHCoinIcon className="w-3.5 h-3.5 shrink-0" /><span>{
                      tournament.prize_distribution?.third ?? 
                      tournament.reward_structure?.third ??
                      tournament.prize_distribution?.['3rd'] ?? 
                      tournament.prize_distribution?.pos_3 ?? 
                      (tournament.prize_pool ? Math.round(tournament.prize_pool * 0.2) : 0)}</span></span>
                </div>
              </div>
            </div>

            {/* Tournament Description / Summary / Full Details */}
            {(tournament.description || tournament.full_details) && (
              <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-3.5 space-y-2">
                <p className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Tournament Description</p>
                {tournament.description && (
                  <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-line">
                    {tournament.description}
                  </p>
                )}
                {tournament.full_details && (
                  <div 
                    className="text-xs text-zinc-300 leading-relaxed prose prose-invert max-w-none pt-1"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(tournament.full_details) }}
                  />
                )}
              </div>
            )}

            {/* Registration & Slot Ticket Card */}
            {!isSemifinalOrFinal && (
              <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Registration & Slot Ticket</p>
                  {isRegistered && (
                    <span className="text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 rounded-full">
                      ✓ Registered
                    </span>
                  )}
                </div>

                {isRegistered ? (
                  <div>
                    {(() => {
                      const userRegIndex = registrations.findIndex(r => r.team_leader_id === user?.id || r.id === userRegistration?.id);
                      const userRegObj = userRegistration || registrations[userRegIndex];
                      const userChosenSlot = userRegObj?.slot_number ?? userRegObj?.slot ?? userRegObj?.selected_slot ?? userRegObj?.slot_no;
                      const userChosenGroup = userRegObj?.group_number ?? userRegObj?.group;
                      const userSlotNum = userChosenSlot !== undefined && userChosenSlot !== null && String(userChosenSlot).trim() !== ""
                        ? String(userChosenSlot).replace(/[^0-9]/g, '') || String(userChosenSlot)
                        : (userRegIndex >= 0 ? String((userRegIndex % 12) + 1) : "1");
                      const userGroupNum = userChosenGroup !== undefined && userChosenGroup !== null && String(userChosenGroup).trim() !== ""
                        ? String(userChosenGroup).replace(/[^0-9]/g, '') || String(userChosenGroup)
                        : (userRegIndex >= 0 ? String(Math.floor(userRegIndex / 12) + 1) : "1");

                      return (
                        <div className="space-y-3">
                          {/* Group & Slot Box */}
                          <div className="bg-black/80 border border-white/[0.08] rounded-xl p-3 grid grid-cols-2 gap-2 text-center">
                            <div>
                              <p className="text-[10px] text-zinc-400 font-bold uppercase">Group</p>
                              <p className="text-xs font-bold text-white mt-0.5">Group {userGroupNum}</p>
                            </div>
                            <div className="border-l border-white/[0.08]">
                              <p className="text-[10px] text-zinc-400 font-bold uppercase">Slot Number</p>
                              <p className="text-xs font-black text-orange-400 mt-0.5">Slot {userSlotNum}</p>
                            </div>
                          </div>

                          {/* Single Combined Match Date & Time Box */}
                          <div className="bg-zinc-950/90 border border-white/[0.08] rounded-lg px-3 py-2 flex items-center justify-between text-xs">
                            <span className="text-zinc-400 font-bold uppercase text-[10px]">Match Date & Time:</span>
                            <span className="font-bold text-amber-400">
                              {formatMatchTimeDisplay(getEffectiveMatchTime(userRegObj, userGroupNum))}
                            </span>
                          </div>

                          {/* Official Squad Roster Table */}
                          <div className="space-y-1.5 pt-1">
                            <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">YOUR SQUAD</p>
                            
                            {userRegObj?.team_members && userRegObj.team_members.length > 0 ? (
                              userRegObj.team_members.map((m, idx) => (
                                <SlotSquadMemberItem
                                  key={m.uid || m.game_id || idx}
                                  member={m}
                                  isLeader={idx === 0 || m.isLeader || m.role === "Leader"}
                                  currentUser={user}
                                />
                              ))
                            ) : (
                              <SlotSquadMemberItem
                                member={{
                                  ign: userRegObj?.team_leader_ign || userRegObj?.player_name || user?.name || 'Player',
                                  uid: userRegObj?.team_leader_uid || userRegObj?.leader_uid || userRegObj?.uid || userRegObj?.game_id,
                                  avatar_url: userRegObj?.team_leader_avatar || userRegObj?.avatar_url || user?.avatar_url
                                }}
                                isLeader={true}
                                currentUser={user}
                              />
                            )}
                          </div>

                          {/* Live Match Countdown / Concluded Box */}
                          <div className="pt-2">
                            {isCompletedTournament ? (
                              <div className="bg-black/80 border border-white/[0.08] rounded-xl p-3 text-center space-y-2">
                                <div className="flex items-center justify-center gap-1.5 text-zinc-300 font-bold text-xs uppercase tracking-wider">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                  <span>Match Concluded</span>
                                </div>
                                <p className="text-[11px] text-zinc-400">
                                  This match has ended. Check the Standings tab for final scores and winners.
                                </p>
                                <Button
                                  onClick={() => setActiveTab("standings")}
                                  className="w-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-gray-950 font-black text-xs h-9 rounded-xl shadow-md cursor-pointer"
                                >
                                  View Standings & Results ➔
                                </Button>

                                {/* Organiser Support Channel (Active 48h Post Match) */}
                                {isWithin48hSupport ? (
                                  <div className="pt-2.5 border-t border-white/[0.08] mt-2 space-y-2 text-left">
                                    <div className="flex items-center justify-between text-[11px]">
                                      <span className="flex items-center gap-1.5 text-orange-400 font-bold">
                                        <Headphones className="w-3.5 h-3.5" /> Organiser Support
                                      </span>
                                      <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-500/30">
                                        {supportHoursRemaining}h remaining
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                                      Prize query, score discrepancy or questions? Message the organiser directly within 48h of match completion.
                                    </p>
                                    <Button
                                      onClick={() => setShowSupportModal(true)}
                                      className="w-full bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white font-bold text-xs h-9 rounded-xl shadow-md flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                      <Headphones className="w-3.5 h-3.5" />
                                      <span>Support Organiser</span>
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="pt-2 border-t border-white/[0.08] mt-2 text-[10px] text-zinc-500 text-center font-mono">
                                    Direct organiser support window (48h) has expired.
                                  </div>
                                )}
                              </div>
                            ) : (
                              <MatchLiveCountdown matchTimeStr={getEffectiveMatchTime(userRegObj, userGroupNum)} />
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                ) : (
                  <div>
                    {String(tournament.status || "").toLowerCase().includes("open") ? (
                      <Button onClick={() => setShowRegistrationModal(true)} className="w-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-gray-950 font-black text-xs h-11 rounded-xl shadow-lg cursor-pointer">
                        Register Now
                      </Button>
                    ) : (isPastPage || String(tournament.status || "").toLowerCase() === "completed" || String(tournament.status || "").toLowerCase() === "ended") ? (
                      <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-4 text-center space-y-2">
                        <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 mx-auto">
                          <Trophy className="w-5 h-5" />
                        </div>
                        <p className="text-sm font-black text-white uppercase tracking-wider">Tournament Concluded</p>
                        <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                          This tournament has ended. Check the <span className="text-orange-400 font-bold">Standings</span> tab to view the official winners, rankings, and match scores.
                        </p>
                      </div>
                    ) : (
                      <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-3 text-center">
                        <p className="text-xs font-bold text-zinc-400">Registration Closed</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          {/* ── TEAMS TAB (SINGLE TOURNAMENT MULTI-STAGE PROGRESSION SYSTEM) ── */}
          <TabsContent value="teams" className="space-y-3 mt-0">
            {/* Search & Group Filter Header */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                  {currentActiveStage.name} ({stageTeamsPool.length} Teams)
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-orange-400">
                    {stageTeamsPool.length > 0 ? Math.ceil(stageTeamsPool.length / 12) : 0} Groups
                  </span>
                </div>
              </div>

              {/* 3 Equal-Sized Filter Controls */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2 w-full">
                {/* Stage Select Dropdown */}
                <select
                  value={currentActiveStage?.id || activeStageFilter}
                  onChange={(e) => handleStageChange(e.target.value)}
                  className="w-full bg-black border border-white/[0.08] text-zinc-200 text-xs h-8 rounded-md px-2 focus:outline-none truncate cursor-pointer"
                >
                  {normalizedStages.map((st, i) => {
                    const isPast = i < currentActiveIdx;
                    return (
                      <option key={st.id} value={st.id}>
                        {isPast ? `✓ ${st.name}` : st.name}
                      </option>
                    );
                  })}
                </select>

                {/* Group Select Dropdown */}
                <select
                  value={teamGroupFilter}
                  onChange={(e) => setTeamGroupFilter(e.target.value)}
                  className="w-full bg-black border border-white/[0.08] text-zinc-200 text-xs h-8 rounded-md px-2 focus:outline-none truncate cursor-pointer"
                >
                  <option value="all">All Groups</option>
                  {Array.from({ length: Math.max(stageTeamsPool.length > 0 ? Math.ceil(stageTeamsPool.length / 12) : 0, parseInt(teamGroupFilter) || 1) }, (_, i) => (
                    <option key={i + 1} value={String(i + 1)}>
                      Group {i + 1}
                    </option>
                  ))}
                </select>

                {/* Search Team Input */}
                <Input
                  placeholder="Search..."
                  value={teamSearchQuery}
                  onChange={(e) => setTeamSearchQuery(e.target.value)}
                  className="w-full bg-black border border-white/[0.08] text-white text-xs h-8 px-2.5 rounded-md focus:outline-none"
                />
              </div>

              {/* Group Match Schedule Banner */}
              {teamGroupFilter !== "all" && (
                <div className="bg-black/80 border border-white/[0.08] rounded-lg p-2.5 flex items-center justify-between text-xs mt-1">
                  <span className="font-semibold text-zinc-300">Group {teamGroupFilter} Match Schedule:</span>
                  <span className="font-bold text-amber-400">
                    {formatMatchTimeDisplay(getGroupScheduleIso(teamGroupFilter))}
                  </span>
                </div>
              )}
            </div>

            {/* Teams List Filtered By Stage */}
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-3.5">
              <div className="space-y-2 max-h-[500px] overflow-y-auto">
                {filteredTeams.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <div className="w-10 h-10 mx-auto rounded-full bg-zinc-900/80 flex items-center justify-center text-zinc-500">
                      <Users className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-zinc-300">
                      {stageTeamsPool.length === 0 
                        ? `No teams in ${currentActiveStage.name} yet`
                        : "No teams found matching search/group filter"}
                    </p>
                    <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
                      {stageTeamsPool.length === 0
                        ? (currentActiveIdx === 0 
                            ? "No teams have registered for this tournament yet." 
                            : `Teams must be promoted from previous stages by the tournament admin to appear in ${currentActiveStage.name}.`)
                        : "Try clearing your search query or selecting 'All Groups'."}
                    </p>
                  </div>
                ) : (
                  paginatedTeams.map((reg, idx) => {
                    const originalIndex = registrations.findIndex(r => r.id === reg.id);
                    return (
                      <TeamCard
                        key={reg.id}
                        reg={reg}
                        index={originalIndex >= 0 ? originalIndex : (teamStartIndex + idx)}
                        isSolo={tournament.mode === "Solo"}
                        grandFinal={currentActiveStage.id === "grand_final" || currentActiveStage.name.toLowerCase().includes("final")}
                        showGroupBadge={teamGroupFilter === "all"}
                        currentStageIdx={currentActiveIdx}
                        totalStagesCount={normalizedStages.length}
                        teamStageIdx={getTeamStageIndex(reg)}
                      />
                    );
                  })
                )}
              </div>

              {/* Pagination Controls for Teams Tab */}
              {filteredTeams.length > 0 && (
                <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-2.5">
                  <div className="text-[11px] text-zinc-400 font-medium">
                    Showing <span className="font-bold text-white">{(teamStartIndex + 1).toLocaleString()}</span> to <span className="font-bold text-white">{Math.min(teamStartIndex + TEAMS_PER_PAGE, filteredTeams.length).toLocaleString()}</span> of <span className="font-bold text-amber-400">{filteredTeams.length.toLocaleString()}</span> teams
                  </div>
                  {totalTeamPages > 1 && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setTeamPage(p => Math.max(1, p - 1))}
                        disabled={teamPage === 1}
                        className="h-7.5 px-2.5 text-xs bg-black border-white/[0.08] hover:bg-zinc-900 text-zinc-300 disabled:opacity-40 disabled:hover:bg-black cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                        Previous
                      </Button>
                      <div className="px-2.5 py-1 rounded-md bg-black border border-white/[0.08] text-[11px] font-bold text-zinc-300">
                        Page <span className="text-amber-400">{teamPage}</span> of <span>{totalTeamPages}</span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setTeamPage(p => Math.min(totalTeamPages, p + 1))}
                        disabled={teamPage >= totalTeamPages}
                        className="h-7.5 px-2.5 text-xs bg-black border-white/[0.08] hover:bg-zinc-900 text-zinc-300 disabled:opacity-40 disabled:hover:bg-black cursor-pointer"
                      >
                        Next
                        <ChevronRight className="w-3.5 h-3.5 ml-1" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── STANDINGS TAB ── */}
          <TabsContent value="standings" className="space-y-3 mt-0">
            <LeaderboardTab
              registrations={registrations}
              leaderboardEntries={leaderboardEntries}
              tournament={tournament}
              matches={matches}
              user={user}
              isRegistered={isRegistered}
              userRegistration={userRegistration}
              canMove={canMove}
              isQualifierType={isQualifierType}
              isSemifinalType={isSemifinalType}
              isGrandFinalType={tournament?.tournament_type === "Grand Final" || tournament?.stage === "grand_final"}
              sfATournament={sfATournament}
              sfBTournament={sfBTournament}
              gfTournament={gfTournament}
              movingTeam={movingTeam}
              moveTeam={moveTeam}
              setShowReportModal={setShowReportModal}
              normalizedStages={normalizedStages}
            />
          </TabsContent>

          {/* ── RULES TAB ── */}
          <TabsContent value="rules" className="space-y-3 mt-0 pb-16">
            <div className="bg-zinc-950/90 border border-white/[0.08] rounded-xl p-4">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="text-sm font-black text-white uppercase tracking-wider mb-1">BATTLEHUB TOURNAMENT RULES & GUIDELINES</h3>
                </div>
                <Badge className="bg-zinc-900 text-zinc-300 border border-white/15 font-normal hover:bg-zinc-900">Official</Badge>
              </div>
              
              <p className="text-xs text-zinc-400 leading-relaxed mb-5 pb-4 border-b border-white/[0.06]">
                Official tournament rulebook, match protocols, and player code of conduct. Strict compliance is mandatory for all registered participants to ensure competitive integrity and fair play.
              </p>

              <div className="space-y-5">
                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">1. Registration & Eligibility</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Participants must register using accurate player details, including verified In-Game Name (IGN) and Player UID matching their Free Fire profile. Only one verified account per player is permitted. Providing false information, impersonation, or unauthorized substitutions will result in immediate disqualification.
                  </p>
                </div>
                
                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">2. Check-In & Slot Allocation</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    All squad members must be online and ready in the tournament lobby at least 10-15 minutes prior to the scheduled match start time. Teams must strictly occupy their assigned Group and Slot number. Occupying another team's designated slot will lead to immediate removal from the custom room.
                  </p>
                </div>

                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">3. Room ID & Password Security</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Room credentials will be shared exclusively with registered team leaders via the BattleHub app before match start. Sharing room credentials publicly or with unauthorized outsiders leads to immediate team disqualification and forfeiture of entry fees.
                  </p>
                </div>

                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">4. Scoring & Tie-Breakers</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Total score is calculated as: Placement Points + Total Verified Kills according to official BattleHub tournament standards. In case of a tie in points, rankings are decided by: (1) Total Booyahs (Match Wins), (2) Total Kill Points, (3) Highest placement in the final match.
                  </p>
                </div>

                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">5. Zero Tolerance Anti-Cheat Policy</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    The use of unauthorized third-party software, modified game clients (APKs), script injectors, macros, or emulator use is strictly forbidden unless explicitly designated as an Emulator Tournament. Teaming up with opposing squads, match-fixing, or stream-sniping results in permanent account ban and forfeiture of all prizes.
                  </p>
                </div>

                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">6. Network & Disconnections</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Participants are solely responsible for their personal device performance, system stability, and internet connectivity. Individual player crashes or high ping will not stop or restart a match. A remake will only be ordered if the official game server crashes or a platform-wide issue affects more than 50% of the lobby before the first safe zone shrink.
                  </p>
                </div>

                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">7. Sportsmanship & Conduct</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    All players must maintain a high standard of sportsmanship and respect toward competitors, tournament organizers, and staff. Toxic language, harassment, hate speech, or abuse in tournament chat will result in immediate disqualification.
                  </p>
                </div>

                <div>
                  <h4 className="text-[13px] font-bold text-zinc-200 mb-1.5">8. Prize Distribution & Verification</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Match scores, kills, and gameplay logs undergo admin verification before prize disbursement. Prize rewards are credited directly to the winning team leader's verified wallet post-tournament completion.
                  </p>
                </div>
              </div>
            </div>
          </TabsContent>

        </Tabs>
      </div>



      {/* ── FLOATING LIVE CHAT BUBBLE ── */}
      {!isCompletedTournament && (
        <button
          onClick={() => {
            setHasUnreadChat(false);
            if (tournament?.id) {
              try {
                localStorage.setItem(`chat_read_${tournament.id}`, Date.now().toString());
              } catch (e) {}
            }
            setShowChatPopup(true);
          }}
          className={`fixed bottom-5 right-4 z-40 flex items-center gap-2 bg-zinc-950 border ${
            hasUnreadChat && !showChatPopup ? "border-red-500/70 shadow-[0_0_15px_rgba(239,68,68,0.35)]" : "border-white/15 hover:border-orange-500"
          } text-white font-bold text-xs px-3.5 py-2.5 rounded-full shadow-lg transition-all active:scale-95 cursor-pointer select-none`}
        >
          <div className="relative flex items-center justify-center">
            <MessageCircle className={`w-4 h-4 ${hasUnreadChat && !showChatPopup ? "text-red-400" : "text-orange-400"}`} />
            {hasUnreadChat && !showChatPopup && (
              <span className="absolute -top-1.5 -right-1.5 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500 border border-gray-900 shadow-[0_0_8px_rgba(239,68,68,0.9)]"></span>
              </span>
            )}
          </div>
          <span>Chat</span>
          {hasUnreadChat && !showChatPopup && (
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse ml-0.5" />
          )}
        </button>
      )}

      {/* ── FLOATING ORGANISER SUPPORT BUTTON (COMPLETED TOURNAMENT, PARTICIPANT ONLY, 48H WINDOW) ── */}
      {isCompletedTournament && isRegistered && (
        <button
          onClick={() => setShowSupportModal(true)}
          className={`fixed bottom-5 right-4 z-40 flex items-center gap-2 ${
            isWithin48hSupport 
              ? "bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 shadow-orange-600/30 border-orange-400/40" 
              : "bg-zinc-950 border-white/[0.08] text-zinc-400 opacity-80"
          } text-white font-bold text-xs px-3.5 py-2.5 rounded-full shadow-lg transition-all active:scale-95 cursor-pointer select-none border`}
        >
          <Headphones className="w-4 h-4 text-white" />
          <span>Support Organiser</span>
          {isWithin48hSupport ? (
            <span className="text-[10px] bg-black/40 font-mono px-1.5 py-0.5 rounded-full text-amber-200 ml-0.5 font-bold">
              {supportHoursRemaining}h
            </span>
          ) : (
            <span className="text-[10px] bg-red-950/80 text-red-300 font-mono px-1.5 py-0.5 rounded-full ml-0.5 font-bold">
              Expired
            </span>
          )}
        </button>
      )}

      {/* ── MODALS ── */}
      <AnimatePresence>
        {showChatPopup && (
          <TournamentChatFullscreen
            tournament={tournament}
            user={user}
            isRegistered={isRegistered}
            onClose={() => {
              if (tournament?.id) {
                try {
                  localStorage.setItem(`chat_read_${tournament.id}`, Date.now().toString());
                } catch (e) {}
              }
              setHasUnreadChat(false);
              setShowChatPopup(false);
            }}
          />
        )}
      </AnimatePresence>

      {/* ── PLAYER TO ORGANISER SUPPORT MODAL (48H DIRECT CHANNEL) ── */}
      <PlayerOrganiserSupportModal
        isOpen={showSupportModal}
        onClose={() => setShowSupportModal(false)}
        tournament={tournament}
        currentUser={user}
        userRegistration={userRegistration}
      />

      {showRegistrationModal && (
        <StepByStepRegistration
          tournament={tournament}
          user={user}
          onClose={() => setShowRegistrationModal(false)}
          onSuccess={handleRegistrationSuccess}
        />
      )}

      {/* Prize Image Modal */}
      {showPrizeImageModal && tournament.prize_image_url && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-50 p-4" onClick={() => setShowPrizeImageModal(false)}>
          <div className="relative max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setShowPrizeImageModal(false)}
              className="absolute -top-10 right-0 text-white bg-zinc-900 rounded-full p-1"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="bg-zinc-950 border border-yellow-500/40 rounded-2xl overflow-hidden">
              <div className="bg-gradient-to-r from-yellow-600/30 to-orange-700/30 px-5 py-3 border-b border-yellow-500/30">
                <h3 className="text-yellow-400 font-bold text-lg flex items-center gap-2">
                  🏆 {tournament.title} — Prize Distribution
                </h3>
              </div>
              <div className="p-4">
                <img src={tournament.prize_image_url} alt="Prize Distribution" className="w-full rounded-xl" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Invite Manager - Real-time invite popups */}
      {user && tournament && (
        <InviteManager tournament={tournament} currentUser={user} />
      )}

      {/* Global Squads Drawer */}
      <SquadsDrawer />


      {/* Report Modal */}
      {showReportModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4" onClick={() => setShowReportModal(null)}>
          <Card className="bg-zinc-950 border-white/15 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-red-400 text-base font-bold">
                <AlertTriangle className="w-5 h-5" />
                Report Team
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-3 bg-zinc-900/90 rounded-lg border border-white/15 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-amber-400 font-bold uppercase tracking-wide">Team Name</span>
                  <span className="text-[10px] text-zinc-400">ID: {showReportModal.id?.slice(0,8) || '-'}</span>
                </div>
                <p className="text-white font-bold text-sm">{showReportModal.team_name || showReportModal.player_ign || showReportModal.team_leader_ign}</p>
                <p className="text-xs text-zinc-300">Leader: <span className="font-semibold text-cyan-400">{showReportModal.player_ign || showReportModal.team_leader_ign}</span> (UID: {showReportModal.player_uid || showReportModal.team_members?.[0]?.uid || '-'})</p>
                {showReportModal.team_members && showReportModal.team_members.length > 0 && (
                  <p className="text-[11px] text-zinc-400 pt-1 border-t border-white/15/50 mt-1">
                    Squad: {showReportModal.team_members.map(m => m.ign || m.name || m.uid).filter(Boolean).join(", ")}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-300">Reason *</Label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full bg-zinc-900 border border-white/15 rounded p-2 text-white text-xs"
                >
                  <option value="">Select reason...</option>
                  <option value="Hacking/Cheating">🎮 Hacking / Cheating</option>
                  <option value="Match Fixing">🤝 Match Fixing</option>
                  <option value="Abusive Behavior">💬 Abusive Behavior</option>
                  <option value="Multi-Accounting">👥 Multi-Accounting</option>
                  <option value="Fake Details">📜 Fake IGN / UID Mismatch</option>
                  <option value="Other">❓ Other</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-300">Description (Optional)</Label>
                <Textarea
                  value={reportDescription}
                  onChange={(e) => setReportDescription(e.target.value)}
                  placeholder="Describe details for admin review..."
                  className="bg-zinc-900 border-white/15 text-white text-xs"
                  rows={3}
                />
              </div>

              <div className="flex gap-2">
                <Button
                  onClick={() => setShowReportModal(null)}
                  variant="outline"
                  className="flex-1 border-gray-600 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  onClick={() => submitReport(showReportModal)}
                  disabled={!reportReason || submittingReport}
                  className="flex-1 bg-red-600 hover:bg-red-700 text-xs font-bold"
                >
                  {submittingReport ? "Submitting..." : "Submit Team Report"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}


      </div>
    </div>
  );
}

// ─── Standings & Match Results Deduplication Helpers ─────────────────────────
const normalizeCanonicalStage = (rawStage, stagesList = []) => {
  const s = String(rawStage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
  if (!s || s === "stage_0" || s === "qualifiers" || s.includes("qual")) {
    return stagesList[0]?.id || "stage_0";
  }
  const matched = stagesList.find(st => 
    st.id === s || st.indexId === s || String(st.name || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') === s
  );
  if (matched) return matched.id;
  if (s.includes("semi")) {
    const semi = stagesList.find(st => st.id?.includes("semi") || String(st.name || "").toLowerCase().includes("semi"));
    if (semi) return semi.id;
    return "semifinals";
  }
  if (s.includes("final") && !s.includes("semi")) {
    const finalSt = stagesList.find(st => st.id?.includes("final") || String(st.name || "").toLowerCase().includes("final"));
    if (finalSt) return finalSt.id;
    return "grand_final";
  }
  return s;
};

const deduplicateMatchResults = (rawMatches) => {
  if (!Array.isArray(rawMatches) || rawMatches.length === 0) return [];
  const map = new Map();

  rawMatches.forEach(mr => {
    if (!mr) return;
    const mNum = String(mr.match_number || "").trim();
    if (!mNum) return;

    if (!map.has(mNum)) {
      map.set(mNum, mr);
    } else {
      const prev = map.get(mNum);
      const prevScore = (Number(prev.points) || 0) + (Number(prev.kills) || 0) + (Number(prev.placement) > 0 ? 10 : 0);
      const currScore = (Number(mr.points) || 0) + (Number(mr.kills) || 0) + (Number(mr.placement) > 0 ? 10 : 0);
      if (currScore > prevScore) {
        map.set(mNum, mr);
      }
    }
  });

  let list = Array.from(map.values());
  const hasReal = list.some(m => (Number(m.kills) || 0) > 0 || (Number(m.points) || 0) > 0 || (Number(m.placement) > 0));
  if (hasReal) {
    list = list.filter(m => (Number(m.kills) || 0) > 0 || (Number(m.points) || 0) > 0 || (Number(m.placement) > 0));
  }

  return list.sort((a, b) => 
    String(a.match_number || "").localeCompare(String(b.match_number || ""), undefined, { numeric: true })
  );
};


function LeaderboardTab({ registrations = [], leaderboardEntries = [], tournament, matches = [], user, isRegistered, userRegistration, canMove, isQualifierType, isSemifinalType, isGrandFinalType, sfATournament, sfBTournament, gfTournament, movingTeam, moveTeam, setShowReportModal, normalizedStages = [] }) {
  const [expandedId, setExpandedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("all");
  const [selectedStage, setSelectedStage] = useState("all");
  const [standingsPage, setStandingsPage] = useState(1);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  useEffect(() => {
    setStandingsPage(1);
  }, [searchQuery, selectedGroup, selectedStage]);

  // Normalized dynamic stages from tournament configuration
  const stages = useMemo(() => {
    if (Array.isArray(normalizedStages) && normalizedStages.length > 0) return normalizedStages;
    if (Array.isArray(tournament?.stages) && tournament.stages.length > 0) {
      return tournament.stages.map((st, i) => {
        const name = typeof st === 'string' ? st : (st.name || st.id || `Stage ${i + 1}`);
        const rawId = typeof st === 'object' && st.id ? st.id : name;
        const cleanId = String(rawId).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') || `stage_${i}`;
        return {
          id: cleanId,
          indexId: `stage_${i}`,
          name: name,
          stageIndex: i,
          matches_count: (typeof st === 'object' && st.matches_count) ? Number(st.matches_count) : 1
        };
      });
    }
    return [
      { id: "qualifiers", indexId: "stage_0", name: "Qualifiers", stageIndex: 0, matches_count: 1 },
      { id: "semifinals", indexId: "stage_1", name: "Semifinals", stageIndex: 1, matches_count: 2 },
      { id: "grand_final", indexId: "stage_2", name: "Grand Final", stageIndex: 2, matches_count: 3 }
    ];
  }, [normalizedStages, tournament?.stages]);

  const stagesList = useMemo(() => [
    { id: "all", name: "All Stages" },
    ...stages
  ], [stages]);

  const isAllStages = selectedStage === "all";
  const targetStageObj = useMemo(() => {
    if (isAllStages) return null;
    const filterKey = String(selectedStage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    return stages.find(s => 
      s.id === filterKey || 
      s.indexId === filterKey || 
      s.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') === filterKey
    ) || stages[0];
  }, [selectedStage, isAllStages, stages]);

  const targetStageIdx = targetStageObj ? targetStageObj.stageIndex : 0;

  // Smart auto-select user's current stage and group in Standings on initial load
  const didAutoSelectStandingsRef = useRef(false);
  useEffect(() => {
    if (didAutoSelectStandingsRef.current) return;
    const regList = registrations || [];
    const userRegIndex = regList.findIndex(r => r.team_leader_id === user?.id || r.id === userRegistration?.id);
    const userRegObj = userRegistration || (userRegIndex >= 0 ? regList[userRegIndex] : null);
    if (!userRegObj) return;

    // Resolve user's group number
    const userChosenGroup = userRegObj.group_number ?? userRegObj.group;
    const userGroupNum = userChosenGroup !== undefined && userChosenGroup !== null && String(userChosenGroup).trim() !== ""
      ? String(userChosenGroup).replace(/[^0-9]/g, '') || String(userChosenGroup)
      : (userRegIndex >= 0 ? String(Math.floor(userRegIndex / 12) + 1) : "");

    // Resolve user's stage
    const rawStage = String(userRegObj.stage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    const matchedStage = stages.find(s => 
      s.id === rawStage || 
      s.indexId === rawStage || 
      s.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') === rawStage
    );

    if (userGroupNum) {
      setSelectedGroup(userGroupNum);
    }
    if (matchedStage) {
      setSelectedStage(matchedStage.id);
    }

    didAutoSelectStandingsRef.current = true;
  }, [userRegistration, registrations, stages, user]);

  // Determine which teams are part of this stage (same strict criteria as Teams tab)
  const getTeamStageIndex = (r) => {
    const rawStage = String(r.stage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    if (!rawStage) return 0; // Default to first stage

    const matchIdx = stages.findIndex(s => 
      s.id === rawStage || 
      s.indexId === rawStage || 
      s.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_') === rawStage
    );
    if (matchIdx >= 0) return matchIdx;

    if (rawStage.includes("semi")) {
      const sIdx = stages.findIndex(s => s.id.includes("semi") || s.name.toLowerCase().includes("semi"));
      if (sIdx >= 0) return sIdx;
    }
    if (rawStage.includes("final") && !rawStage.includes("semi")) {
      const fIdx = stages.findIndex(s => s.id.includes("final") || s.name.toLowerCase().includes("final"));
      if (fIdx >= 0) return fIdx;
    }
    return 0;
  };

  const eligibleRegistrations = useMemo(() => {
    const list = registrations || [];
    if (isAllStages || targetStageIdx === 0) {
      return list;
    }

    return list.filter(r => {
      const teamStageIdx = getTeamStageIndex(r);
      if (teamStageIdx === targetStageIdx) return true;

      const prevStages = Array.isArray(r.previous_stages) 
        ? r.previous_stages.map(p => String(p).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_')) 
        : [];
      const targetId = targetStageObj.id;
      const targetIndexId = targetStageObj.indexId;
      const targetName = targetStageObj.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');

      if (prevStages.includes(targetId) || prevStages.includes(targetIndexId) || prevStages.includes(targetName)) {
        return true;
      }

      const isFinalStage = targetStageObj.id === "grand_final" || targetName.includes("final");
      const isSemiStage = targetStageObj.id === "semifinals" || targetName.includes("semi");

      if (isFinalStage && (r.is_finalist || String(r.stage || "").toLowerCase().includes("final"))) {
        return true;
      }
      if (isSemiStage && (r.is_semifinalist || String(r.stage || "").toLowerCase().includes("semi")) && !r.is_finalist) {
        return true;
      }

      return false;
    });
  }, [registrations, isAllStages, targetStageIdx, targetStageObj, stages]);

  // Compute standings rows strictly isolated per stage
  const stageRows = useMemo(() => {
    if (!eligibleRegistrations || eligibleRegistrations.length === 0) return [];

    return eligibleRegistrations.map((reg, idx) => {
      const teamLeaderId = reg.team_leader_id || reg.user_id || reg.id;
      const teamName = reg.team_name || reg.team_leader_ign;
      const teamMembers = reg.team_members || [];
      const teamStageIdx = getTeamStageIndex(reg);
      const isLastStage = !isAllStages && (targetStageIdx >= (stages.length - 1) || targetStageObj?.id === "grand_final" || (targetStageObj?.name || "").toLowerCase().includes("final"));
      const isQualifiedToNextStage = !isAllStages && !isLastStage && teamStageIdx > targetStageIdx;

      if (isAllStages) {
        // Across ALL stages: aggregate published entries for this team
        const teamPublished = (leaderboardEntries || []).filter(e => 
          e.is_published === true && 
          (
            e.user_id === teamLeaderId || 
            e.id === reg.id || 
            (e.team_name && reg.team_name && String(e.team_name).toLowerCase().trim() === String(reg.team_name).toLowerCase().trim())
          )
        );

        if (teamPublished.length > 0) {
          // Deduplicate teamPublished by canonical stage key so duplicate saves for the same stage are not summed!
          const stageEntryMap = new Map();
          teamPublished.forEach(pe => {
            const cStageKey = normalizeCanonicalStage(pe.stage, stages);
            if (!stageEntryMap.has(cStageKey)) {
              stageEntryMap.set(cStageKey, pe);
            } else {
              const existingPe = stageEntryMap.get(cStageKey);
              const exScore = (Number(existingPe.points) || 0) + (Number(existingPe.kills) || 0);
              const curScore = (Number(pe.points) || 0) + (Number(pe.kills) || 0);
              const curHasMatches = Array.isArray(pe.match_results) && pe.match_results.some(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);
              const exHasMatches = Array.isArray(existingPe.match_results) && existingPe.match_results.some(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);
              if (curScore > exScore || (curScore === exScore && curHasMatches && !exHasMatches)) {
                stageEntryMap.set(cStageKey, pe);
              }
            }
          });

          const uniqueStageEntries = Array.from(stageEntryMap.values());

          let totalPts = 0;
          let totalKills = 0;
          let wins = 0;
          const matchMap = new Map();

          uniqueStageEntries.forEach(pe => {
            totalPts += (pe.points || 0);
            totalKills += (pe.kills || 0);
            wins += (pe.wins || 0);
            if (Array.isArray(pe.match_results)) {
              pe.match_results.forEach(mr => {
                if (!mr) return;
                const mNum = String(mr.match_number || "").trim();
                if (!mNum) return;

                // When multiple stages are present, distinguish them: e.g. "Grand Final - M1"
                const stageObj = stages.find(s => s.id === normalizeCanonicalStage(pe.stage, stages));
                const stageName = stageObj?.name || "";
                const displayMatchNum = uniqueStageEntries.length > 1 && stageName 
                  ? `${stageName} - ${mNum}`
                  : mNum;

                const dedupeKey = uniqueStageEntries.length > 1 ? `${normalizeCanonicalStage(pe.stage, stages)}_${mNum}` : mNum;
                const mrObj = { ...mr, match_number: displayMatchNum };

                if (!matchMap.has(dedupeKey)) {
                  matchMap.set(dedupeKey, mrObj);
                } else {
                  const prevMr = matchMap.get(dedupeKey);
                  const prevScore = (prevMr.points || 0) + (prevMr.kills || 0) + (prevMr.placement > 0 ? 10 : 0);
                  const currScore = (mr.points || 0) + (mr.kills || 0) + (mr.placement > 0 ? 10 : 0);
                  if (currScore > prevScore) {
                    matchMap.set(dedupeKey, mrObj);
                  }
                }
              });
            }
          });

          // Filter out dummy matches (0 kills, 0 pts, no placement) IF played matches exist
          let allMatchResults = Array.from(matchMap.values());
          const hasRealMatches = allMatchResults.some(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);
          if (hasRealMatches) {
            allMatchResults = allMatchResults.filter(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);
          }

          allMatchResults.sort((a, b) => 
            String(a.match_number || "").localeCompare(String(b.match_number || ""), undefined, { numeric: true })
          );

          return {
            id: reg.id,
            user_id: teamLeaderId,
            team_name: teamName,
            player_ign: reg.team_leader_ign,
            player_uid: reg.team_members?.[0]?.uid || reg.team_leader_uid || '-',
            kills: totalKills,
            points: totalPts,
            placement: uniqueStageEntries[0]?.placement || 0,
            wins,
            team_members: teamMembers,
            team_logo_url: reg.team_logo_url,
            is_qualified: false,
            stage: reg.stage,
            group_number: reg.group_number || reg.group,
            match_results: allMatchResults
          };
        }
      } else {
        // Specific stage: strictly only match scores belonging to THIS target stage!
        const targetId = targetStageObj.id;
        const targetIndexId = targetStageObj.indexId;
        const targetName = targetStageObj.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');

        const stageEntries = (leaderboardEntries || []).filter(e => {
          if (!e.is_published) return false;
          const matchTeam = e.user_id === teamLeaderId || e.id === reg.id || 
            (e.team_name && reg.team_name && String(e.team_name).toLowerCase().trim() === String(reg.team_name).toLowerCase().trim());
          if (!matchTeam) return false;

          const eStage = String(e.stage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
          const matchesThisStage = 
            eStage === targetId || 
            eStage === targetIndexId || 
            eStage === targetName ||
            (targetStageIdx === 0 && (!e.stage || eStage === "stage_0" || eStage.includes("qual"))) ||
            String(e.unique_id || "").endsWith(`_${targetId}`) ||
            String(e.unique_id || "").endsWith(`_${targetIndexId}`);

          return matchesThisStage;
        });

        const stageEntry = stageEntries.length > 0
          ? stageEntries.reduce((best, curr) => {
              const bestScore = (Number(best.points) || 0) + (Number(best.kills) || 0);
              const currScore = (Number(curr.points) || 0) + (Number(curr.kills) || 0);
              const currHasMatches = Array.isArray(curr.match_results) && curr.match_results.some(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);
              const bestHasMatches = Array.isArray(best.match_results) && best.match_results.some(m => (m.kills || 0) > 0 || (m.points || 0) > 0 || (m.placement || 0) > 0);
              return (currScore > bestScore || (currScore === bestScore && currHasMatches && !bestHasMatches)) ? curr : best;
            }, stageEntries[0])
          : null;

        if (stageEntry) {
          const cleanMatches = deduplicateMatchResults(stageEntry.match_results);

          return {
            id: reg.id,
            user_id: teamLeaderId,
            team_name: teamName,
            player_ign: reg.team_leader_ign,
            player_uid: reg.team_members?.[0]?.uid || reg.team_leader_uid || '-',
            kills: stageEntry.kills || 0,
            points: stageEntry.points || 0,
            placement: stageEntry.placement || 0,
            wins: stageEntry.wins || 0,
            manual_rank: stageEntry.manual_rank,
            team_members: teamMembers,
            team_logo_url: reg.team_logo_url || stageEntry.team_logo_url,
            is_qualified: isQualifiedToNextStage,
            stage: reg.stage,
            group_number: stageEntry.group_number || reg.group_number || reg.group,
            match_results: cleanMatches
          };
        }

        // Check fallback in reg.stage_scores strictly for THIS stage
        const targetKey = targetStageObj.indexId;
        const stScore = reg.stage_scores?.[targetKey] || reg.stage_scores?.[targetId] || reg.stage_scores?.[targetName];
        if (stScore) {
          return {
            id: reg.id,
            user_id: teamLeaderId,
            team_name: teamName,
            player_ign: reg.team_leader_ign,
            player_uid: reg.team_members?.[0]?.uid || reg.team_leader_uid || '-',
            kills: stScore.kills || 0,
            points: stScore.points || 0,
            placement: stScore.placement || 0,
            wins: stScore.wins || 0,
            team_members: teamMembers,
            team_logo_url: reg.team_logo_url,
            is_qualified: isQualifiedToNextStage,
            stage: reg.stage,
            group_number: reg.group_number || reg.group,
            match_results: deduplicateMatchResults(stScore.match_results)
          };
        }
      }

      // Default: Team is in this stage, but has not played / been scored in this stage yet!
      return {
        id: reg.id,
        user_id: teamLeaderId,
        team_name: teamName,
        player_ign: reg.team_leader_ign,
        player_uid: reg.team_members?.[0]?.uid || reg.team_leader_uid || '-',
        kills: 0,
        points: 0,
        placement: 0,
        wins: 0,
        team_members: teamMembers,
        team_logo_url: reg.team_logo_url,
        is_qualified: isQualifiedToNextStage,
        stage: reg.stage,
        group_number: reg.group_number || reg.group,
        match_results: []
      };
    });
  }, [eligibleRegistrations, isAllStages, targetStageObj, targetStageIdx, leaderboardEntries, stages]);

  const getRegForEntry = (entry) => (registrations || []).find(r => r.team_leader_id === entry.user_id || r.id === entry.id || (entry.team_name && r.team_name === entry.team_name));

  const publishedForStage = useMemo(() => {
    return (leaderboardEntries || []).filter(e => {
      if (!e.is_published) return false;
      if (isAllStages) return true;
      const eStage = String(e.stage || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
      return (
        eStage === targetStageObj?.id ||
        eStage === targetStageObj?.indexId ||
        eStage === targetStageObj?.name?.toLowerCase()?.trim()?.replace(/[^a-z0-9]+/g, '_') ||
        (targetStageIdx === 0 && (!e.stage || eStage === "stage_0" || eStage.includes("qual")))
      );
    });
  }, [leaderboardEntries, isAllStages, targetStageObj, targetStageIdx]);

  const adminMsg = publishedForStage[0]?.admin_message || (leaderboardEntries?.find(e => e.is_published)?.admin_message || "");
  const isFinalized = publishedForStage[0]?.is_finalized;

  // Search & Group Filter
  const filteredRows = useMemo(() => {
    return stageRows.filter((r, idx) => {
      const regObj = getRegForEntry(r);
      const grpRaw = r.group_number ?? regObj?.group_number ?? regObj?.group ?? "";
      const grp = grpRaw !== undefined && grpRaw !== null && String(grpRaw) !== ""
        ? String(grpRaw).replace(/[^0-9]/g, '') || String(grpRaw)
        : String(Math.floor(idx / 12) + 1);

      const matchesGrp = selectedGroup === "all" || selectedGroup === grp;
      const q = searchQuery.toLowerCase().trim();
      const tName = (r.team_name || r.player_ign || "").toLowerCase();
      const leaderIgn = (r.player_ign || "").toLowerCase();
      const uid = (r.player_uid || "").toLowerCase();
      const matchesQ = !q || tName.includes(q) || leaderIgn.includes(q) || uid.includes(q);

      return matchesGrp && matchesQ;
    });
  }, [stageRows, selectedGroup, searchQuery]);

  // Official eSports Tie-Breaker Rule Sorting:
  const getBooyahCount = (row) => {
    if (!row?.match_results || !Array.isArray(row.match_results)) return row?.wins || 0;
    return row.match_results.filter(m => m && m.placement === 1).length || row?.wins || 0;
  };
  
  const getLastMatchPlacement = (row) => {
    if (!row?.match_results || !Array.isArray(row.match_results)) return 999;
    const validMatches = row.match_results.filter(m => m);
    if (validMatches.length === 0) return 999;
    const matches = [...validMatches].sort((a,b) => String(b?.match_number||"").localeCompare(String(a?.match_number||"")));
    return matches[0]?.placement || 999;
  };

  const deduplicatedRows = [];
  const seenTeamIds = new Set();
  filteredRows.forEach(row => {
    if (!seenTeamIds.has(row.id)) {
      seenTeamIds.add(row.id);
      deduplicatedRows.push(row);
    }
  });

  const sortedFilteredRows = [...deduplicatedRows].sort((a, b) => {
    if (a.manual_rank != null && b.manual_rank != null) return a.manual_rank - b.manual_rank;
    if (a.manual_rank != null) return -1;
    if (b.manual_rank != null) return 1;

    const ptsA = a.points || 0;
    const ptsB = b.points || 0;
    if (ptsB !== ptsA) return ptsB - ptsA;

    const booA = getBooyahCount(a);
    const booB = getBooyahCount(b);
    if (booB !== booA) return booB - booA;

    const killA = a.kills || 0;
    const killB = b.kills || 0;
    if (killB !== killA) return killB - killA;

    const lastA = getLastMatchPlacement(a);
    const lastB = getLastMatchPlacement(b);
    return lastA - lastB;
  });

  const STANDINGS_PER_PAGE = 50;
  const totalStandingsPages = Math.max(1, Math.ceil(sortedFilteredRows.length / STANDINGS_PER_PAGE));
  const standingsStartIndex = (standingsPage - 1) * STANDINGS_PER_PAGE;
  const paginatedStandingsRows = useMemo(() => {
    return sortedFilteredRows.slice(standingsStartIndex, standingsStartIndex + STANDINGS_PER_PAGE);
  }, [sortedFilteredRows, standingsStartIndex]);

  const downloadOfficialStandings = async () => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    const toastId = toast.loading("⚡ Initializing Esports Booklet Generator...");
    try {
      await generateTournamentPDF({
        tournament,
        leaderboardRows: sortedFilteredRows,
        registrations,
        matches,
        selectedStage,
        selectedGroup,
        onProgress: ({ page, totalPages, percentage, estimatedMb, remainingSec, title }) => {
          toast.loading(
            `📄 PDF Booklet Progress: ${percentage}%\nPage ${page}/${totalPages}: ${title}\n💾 Size: ~${estimatedMb} MB • ⏱️ ~${remainingSec}s left`,
            { id: toastId }
          );
        }
      });
      toast.success("✅ Booklet generated successfully!", { id: toastId });
    } catch (e) {
      toast.error("❌ Failed to generate PDF: " + e.message, { id: toastId });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const downloadJourney = () => {
    let txt = `═══════════════════════════════════════\n`;
    txt += `   🏆 BATTLEHUB OFFICIAL TOURNAMENT STANDINGS\n`;
    txt += `═══════════════════════════════════════\n\n`;
    sortedFilteredRows.forEach((entry, idx) => {
      const rankNum = idx + 1;
      const name = entry.team_name || entry.player_ign || "Unknown";
      txt += `#${rankNum} ${name}  |  Total: ${entry.points || 0} pts  |  Kills: ${entry.kills || 0}\n`;
      
      const matchResults = deduplicateMatchResults(entry.match_results);
      matchResults.forEach(mr => {
        txt += `  ${mr.match_number || 'M?'}: Place #${mr.placement || '-'}  Kills ${mr.kills || 0}  Pts ${mr.points || 0}`;
        if (mr.placement === 1) txt += `  🏆 BOOYAH`;
        txt += `\n`;
      });
      txt += `\n`;
    });
    txt += `═══════════════════════════════════════\n`;
    const blob = new Blob([txt], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `Tournament_Standings.txt`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  };

  const hasWinners = Boolean(tournament?.winners && tournament.winners.length > 0);
  const hasMediaProof = Boolean(tournament?.result_image_url || tournament?.result_pdf_url || tournament?.youtube_link);
  const [resultProofModal, setResultProofModal] = useState(null);

  if ((!registrations || registrations.length === 0) && !hasWinners && !hasMediaProof) {
    return (
      <Card className="bg-zinc-950/80 border-white/[0.08] rounded-2xl">
        <CardContent className="py-14 text-center">
          <Trophy className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <p className="text-zinc-400 font-bold text-sm">No standings data available yet</p>
          <p className="text-zinc-500 text-xs mt-1">Teams will appear here once registered or matches begin.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {/* Official Winners Podium / Showcase */}
      {hasWinners && (
        <Card className="bg-zinc-950/80 border-white/[0.08] rounded-2xl overflow-hidden shadow-xl">
          <div className="bg-gradient-to-r from-amber-500/10 via-yellow-500/10 to-orange-500/10 border-b border-white/[0.08] p-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-yellow-400" />
              <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wider">
                Official Tournament Winners
              </h3>
            </div>
            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-yellow-500/20 text-yellow-400 border border-yellow-500/30">
              🏆 Final Results
            </span>
          </div>

          <CardContent className="p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {tournament.winners.map((winner, idx) => {
                const rank = Number(winner.rank) || (idx + 1);
                const is1st = rank === 1;
                const is2nd = rank === 2;
                const is3rd = rank === 3;

                const cardBorder = is1st
                  ? "border-yellow-500/50 bg-gradient-to-br from-yellow-500/15 via-gray-900/90 to-gray-950"
                  : is2nd
                  ? "border-gray-400/40 bg-gradient-to-br from-gray-400/15 via-gray-900/90 to-gray-950"
                  : is3rd
                  ? "border-orange-500/40 bg-gradient-to-br from-orange-500/15 via-gray-900/90 to-gray-950"
                  : "border-white/[0.08] bg-zinc-950/80";

                const medalText = is1st ? "🥇 1st Place" : is2nd ? "🥈 2nd Place" : is3rd ? "🥉 3rd Place" : `#${rank}`;
                const medalColor = is1st ? "text-yellow-400" : is2nd ? "text-zinc-300" : is3rd ? "text-orange-400" : "text-zinc-400";

                return (
                  <div key={winner.uid || idx} className={`p-3 rounded-xl border ${cardBorder} flex flex-col justify-between shadow-md space-y-2`}>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <span className={`text-[10px] font-black uppercase tracking-wider block ${medalColor}`}>
                          {medalText}
                        </span>
                        <h4 className="text-xs sm:text-sm font-black text-white truncate mt-0.5">
                          {winner.player_name || `Winner #${rank}`}
                        </h4>
                        {winner.uid && (
                          <p className="text-[10px] text-zinc-400 font-mono truncate">
                            UID: {winner.uid}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-white/[0.08]">
                      <span className="text-zinc-400 text-[10px]">
                        Kills: <strong className="text-cyan-400">{winner.kills ?? 0}</strong>
                      </span>
                      <span className="text-yellow-400 font-black text-xs">
                        🪙 {winner.reward ? Number(winner.reward).toLocaleString() : 0}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Media Action Strip: Replay, Proof, PDF */}
            {hasMediaProof && (
              <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-white/[0.06]">
                {tournament.youtube_link && (
                  <a
                    href={tournament.youtube_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/15 border border-red-500/30 text-red-400 hover:bg-red-600 hover:text-white text-xs font-bold transition-all shadow-sm"
                  >
                    <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                    </svg>
                    Watch Replay
                  </a>
                )}

                {tournament.result_pdf_url && (
                  <a
                    href={tournament.result_pdf_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    download
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/15 border border-cyan-500/30 text-cyan-400 hover:bg-cyan-600 hover:text-white text-xs font-bold transition-all shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Result PDF
                  </a>
                )}

                {tournament.result_image_url && (
                  <button
                    onClick={() => setResultProofModal(tournament.result_image_url)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600/15 border border-orange-500/30 text-orange-400 hover:bg-orange-600 hover:text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
                  >
                    <Image className="w-3.5 h-3.5" />
                    View Result Proof
                  </button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Main Standings Table Card */}
      {(sortedFilteredRows.length > 0 || !hasWinners) && (
      <Card className="bg-zinc-950/80 border-white/[0.08] rounded-2xl overflow-hidden shadow-xl">
        {/* Header Bar */}
        <div className="bg-black/90 border-b border-white/[0.08] p-3 flex flex-col gap-3">
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400" />
              <h3 className="text-xs font-black text-zinc-200 uppercase tracking-wider">Official Standings</h3>
              <Badge className="bg-zinc-900/80 text-zinc-300 border border-white/15 text-[10px] font-bold">
                {sortedFilteredRows.length} {sortedFilteredRows.length === 1 ? 'Team' : 'Teams'}
              </Badge>

              {isFinalized && (
                <Badge className="bg-zinc-900/80 text-cyan-400 border border-cyan-500/30 text-[10px] font-bold">
                  ✓ Finalized
                </Badge>
              )}
            </div>

            <Button
              onClick={downloadOfficialStandings}
              disabled={isDownloadingPdf}
              variant="outline"
              size="sm"
              className="h-7.5 px-3 text-[11px] font-bold bg-zinc-950 border-white/15 hover:bg-zinc-900 text-zinc-200 hover:text-white shrink-0 flex items-center gap-1.5"
            >
              {isDownloadingPdf ? (
                <div className="w-3.5 h-3.5 border-2 border-gray-400 border-t-white rounded-full animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              PDF
            </Button>
          </div>

          {/* 3 Equal-Sized Filter Controls */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 w-full">
            {/* Stage Select Dropdown */}
            <select
              value={selectedStage}
              onChange={(e) => setSelectedStage(e.target.value)}
              className="w-full bg-black border border-white/[0.08] text-zinc-200 text-xs h-8 rounded-md px-2 focus:outline-none truncate cursor-pointer"
            >
              <option value="all">All Stages</option>
              {stages.map((st, i) => {
                const isPast = !isAllStages && i < targetStageIdx;
                return (
                  <option key={st.id} value={st.id}>
                    {isPast ? `✓ ${st.name}` : st.name}
                  </option>
                );
              })}
            </select>

            {/* Group Select Dropdown */}
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="w-full bg-black border border-white/[0.08] text-zinc-200 text-xs h-8 rounded-md px-2 focus:outline-none truncate cursor-pointer"
            >
              <option value="all">All Groups</option>
              {Array.from({ length: Math.max(Math.ceil((eligibleRegistrations.length || registrations.length) / 12) || 1, parseInt(selectedGroup) || 1) }, (_, i) => (
                <option key={i + 1} value={String(i + 1)}>
                  Group {i + 1}
                </option>
              ))}
            </select>

            {/* Search Team Input */}
            <Input
              placeholder="Search..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-black border border-white/[0.08] text-white text-xs h-8 px-2.5 rounded-md focus:outline-none"
            />
          </div>
        </div>

        {/* Admin Announcement Banner */}
        {adminMsg && (
          <div className="bg-cyan-500/10 border-b border-cyan-500/20 px-3.5 py-2 flex items-center gap-2 text-xs text-cyan-300">
            <span>📢</span>
            <p className="font-semibold truncate">{adminMsg}</p>
          </div>
        )}

        {/* Main Table or Clean Empty State */}
        {sortedFilteredRows.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <div className="w-10 h-10 mx-auto rounded-full bg-zinc-900/80 flex items-center justify-center text-zinc-500">
              <Trophy className="w-5 h-5 text-zinc-400" />
            </div>
            <p className="text-xs font-bold text-zinc-300">
              {eligibleRegistrations.length === 0 
                ? `No teams in ${targetStageObj?.name || 'this stage'} yet`
                : "No teams found matching search/group filter"}
            </p>
            <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
              {eligibleRegistrations.length === 0
                ? `Teams must be promoted from previous stages by the tournament admin to appear in ${targetStageObj?.name || 'this stage'} standings.`
                : "Try clearing your search query or selecting 'All Groups'."}
            </p>
          </div>
        ) : (
          <div className="w-full max-h-[480px] overflow-y-auto scrollbar-thin scrollbar-thumb-gray-700">
            <table className="w-full text-xs table-fixed">
              <thead className="sticky top-0 bg-black z-10 shadow-sm">
                <tr className="border-b border-white/[0.08] text-zinc-400 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 px-1.5 text-center w-12">RANK</th>
                  <th className="py-2.5 px-2 text-left">Team Name</th>
                  <th className="py-2.5 px-1 text-center w-12">Kills</th>
                  <th className="py-2.5 px-1 text-center w-14">Pts</th>
                  <th className="w-6 py-2.5 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {paginatedStandingsRows.map((entry, index) => {
                  const reg = getRegForEntry(entry) || {};
                  const isExpanded = expandedId === entry.id;
                  const actualRankIndex = standingsStartIndex + index;
                  return (
                    <StandingsRow
                      key={entry.id || `row-${actualRankIndex}`}
                      entry={entry}
                      reg={reg}
                      index={actualRankIndex}
                      isExpanded={isExpanded}
                      onToggle={() => setExpandedId(isExpanded ? null : entry.id)}
                      user={user}
                      isRegistered={isRegistered}
                      setShowReportModal={setShowReportModal}
                      targetStageIdx={targetStageIdx}
                      isAllStages={isAllStages}
                      stages={stages}
                      getTeamStageIndex={getTeamStageIndex}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Standings Pagination Footer */}
        {sortedFilteredRows.length > 0 && (
          <div className="bg-black/90 border-t border-white/[0.08] p-2.5 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="text-[11px] text-zinc-400 font-medium">
              Showing <span className="font-bold text-white">{(standingsStartIndex + 1).toLocaleString()}</span> to <span className="font-bold text-white">{Math.min(standingsStartIndex + STANDINGS_PER_PAGE, sortedFilteredRows.length).toLocaleString()}</span> of <span className="font-bold text-amber-400">{sortedFilteredRows.length.toLocaleString()}</span> teams
            </div>
            {totalStandingsPages > 1 && (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStandingsPage(p => Math.max(1, p - 1))}
                  disabled={standingsPage === 1}
                  className="h-7 px-2.5 text-xs bg-zinc-950 border-white/[0.08] hover:bg-zinc-900 text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                  Previous
                </Button>
                <div className="px-2 py-0.5 rounded bg-zinc-950 border border-white/[0.08] text-[11px] font-bold text-zinc-300">
                  Page <span className="text-amber-400">{standingsPage}</span> of <span>{totalStandingsPages}</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStandingsPage(p => Math.min(totalStandingsPages, p + 1))}
                  disabled={standingsPage >= totalStandingsPages}
                  className="h-7 px-2.5 text-xs bg-zinc-950 border-white/[0.08] hover:bg-zinc-900 text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
      )}

      {/* Result Proof Full Screen Modal */}
      {resultProofModal && (
        <div
          className="fixed inset-0 bg-black/95 z-50 flex items-center justify-center p-4 backdrop-blur-md"
          onClick={() => setResultProofModal(null)}
        >
          <button
            onClick={() => setResultProofModal(null)}
            className="absolute top-4 right-4 p-2 bg-gray-800 rounded-full hover:bg-gray-700 text-white cursor-pointer shadow-lg"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={resultProofModal}
            alt="Tournament Result Proof"
            className="max-w-full max-h-[88vh] object-contain rounded-xl shadow-2xl border border-gray-800"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}

function StandingsRow({
  entry,
  reg = {},
  index,
  isExpanded,
  onToggle,
  user,
  isRegistered,
  setShowReportModal,
  targetStageIdx = 0,
  isAllStages = false,
  stages = [],
  getTeamStageIndex
}) {
  const initialLogo = entry.team_logo_url || entry.team_logo || entry.logo_url || entry.logo ||
    reg.team_logo_url || reg.team_logo || reg.logo_url || reg.logo || null;

  const [teamLogo, setTeamLogo] = useState(initialLogo);
  const [memberAvatars, setMemberAvatars] = useState({});

  const rawMembers = (Array.isArray(entry.team_members) && entry.team_members.length > 0)
    ? entry.team_members
    : ((Array.isArray(reg.team_members) && reg.team_members.length > 0)
      ? reg.team_members
      : (entry.player_ign || reg.team_leader_ign
        ? [{ ign: entry.player_ign || reg.team_leader_ign, uid: entry.player_uid || reg.team_leader_uid || '-', isLeader: true }]
        : []));

  const matchResults = useMemo(() => {
    const raw = Array.isArray(entry.match_results) ? entry.match_results : (Array.isArray(reg.match_results) ? reg.match_results : []);
    return deduplicateMatchResults(raw);
  }, [entry.match_results, reg.match_results]);

  const members = useMemo(() => {
    const validMatches = matchResults.filter(Boolean);

    return rawMembers.map((m, idx) => {
      const baseM = typeof m === 'string'
        ? { ign: m, uid: '-', isLeader: idx === 0, kills: 0 }
        : (!m
          ? { ign: `Player ${idx + 1}`, uid: '-', isLeader: idx === 0, kills: 0 }
          : {
              ign: m.ign || m.name || m.player_ign || `Player ${idx + 1}`,
              uid: m.uid || m.game_id || m.in_game_id || '-',
              isLeader: Boolean(m.isLeader || idx === 0),
              kills: Number(m.kills) || 0,
              avatar_url: m.avatar_url || m.avatar || m.logo_url || m.logo || m.image || m.photoURL || m.dp
            }
        );

      // Compute total kills across all matches in matchResults
      if (validMatches.length > 0) {
        let matchKillsSum = 0;
        let matchedInAny = false;

        validMatches.forEach(mr => {
          const pListRaw = mr.player_kills || mr.memberKills || mr.member_kills || [];
          let pList = Array.isArray(pListRaw) ? pListRaw : [];
          if (pList.length === 0 && (mr.kills || 0) > 0) {
            const totK = mr.kills || 0;
            pList = rawMembers.map((_, rIdx) => {
              let pK = 0;
              if (rIdx === 0) pK = Math.ceil(totK * 0.4);
              else if (rIdx === 1) pK = Math.floor(totK * 0.3);
              else if (rIdx === 2) pK = Math.floor(totK * 0.2);
              else pK = Math.max(0, totK - Math.ceil(totK * 0.4) - Math.floor(totK * 0.3) - Math.floor(totK * 0.2));
              return { kills: pK };
            });
          }
          if (pList.length > 0) {
            const found = pList.find((p, pIdx) => {
              if (!p) return false;
              if (p.uid && baseM.uid && baseM.uid !== '-' && String(p.uid).trim() === String(baseM.uid).trim()) return true;
              if (p.ign && baseM.ign && String(p.ign).trim().toLowerCase() === String(baseM.ign).trim().toLowerCase()) return true;
              return pIdx === idx;
            });
            if (found) {
              matchedInAny = true;
              matchKillsSum += (parseInt(found.kills) || 0);
            }
          }
        });

        if (matchedInAny) {
          baseM.kills = matchKillsSum;
        }
      }

      return baseM;
    });
  }, [rawMembers, matchResults]);

  const rankNum = index + 1;
  const displayName = entry.team_name || reg.team_name || entry.player_ign || reg.team_leader_ign || "Unknown Team";

  const isLastStage = !isAllStages && (
    targetStageIdx >= (stages.length - 1) || 
    stages[targetStageIdx]?.id === "grand_final" || 
    (stages[targetStageIdx]?.name || "").toLowerCase().includes("final")
  );
  const teamStageIdx = getTeamStageIndex ? getTeamStageIndex(reg) : 0;
  // A team is ONLY qualified in a specific stage if it has strictly progressed BEYOND this stage into the next stage!
  const isQualified = Boolean(!isAllStages && !isLastStage && teamStageIdx > targetStageIdx);

  // Background lookup for team logo / captain avatar if not present
  useEffect(() => {
    if (teamLogo) return;
    let isMounted = true;
    const fetchTeamLogo = async () => {
      try {
        const leaderId = reg.team_leader_id || reg.user_id || entry.user_id;
        const leaderIgn = reg.team_leader_ign || entry.player_ign;
        let uObj = null;
        if (leaderId) {
          const byId = await User.filter({ id: leaderId }).catch(() => []);
          if (byId && byId.length > 0) uObj = byId[0];
          if (!uObj) {
            const byTp = await TeamProfile.filter({ team_leader_id: leaderId }).catch(() => []);
            if (byTp && byTp.length > 0 && (byTp[0].logo_url || byTp[0].team_logo_url)) {
              if (isMounted) setTeamLogo(byTp[0].logo_url || byTp[0].team_logo_url);
              return;
            }
          }
        }
        if (!uObj && leaderIgn) {
          const byIgn = await User.filter({ ign: leaderIgn }).catch(() => []);
          if (byIgn && byIgn.length > 0) uObj = byIgn[0];
        }
        if (uObj) {
          const dp = uObj.avatar_url || uObj.avatar || uObj.dp || uObj.photoURL;
          if (dp && isMounted) {
            setTeamLogo(dp);
          }
        }
      } catch (e) {}
    };
    fetchTeamLogo();
    return () => { isMounted = false; };
  }, [teamLogo, reg.team_leader_id, reg.user_id, entry.user_id, reg.team_leader_ign, entry.player_ign]);

  // Fetch player avatars when row is expanded
  useEffect(() => {
    if (!isExpanded || members.length === 0) return;
    let isMounted = true;
    const fetchMemberAvatars = async () => {
      const avatarMap = {};
      await Promise.all(members.map(async (m) => {
        const mUid = m.uid !== '-' ? m.uid : null;
        const key = mUid || m.ign;
        const existingDp = m.avatar_url;
        if (existingDp) {
          avatarMap[key] = existingDp;
          return;
        }
        try {
          let uObj = null;
          if (mUid) {
            const byUid = await User.filter({ game_uid: mUid }).catch(() => []);
            if (byUid && byUid.length > 0) uObj = byUid[0];
            else {
              const byUid2 = await User.filter({ game_id: mUid }).catch(() => []);
              if (byUid2 && byUid2.length > 0) uObj = byUid2[0];
              else {
                const byUid3 = await User.filter({ uid: mUid }).catch(() => []);
                if (byUid3 && byUid3.length > 0) uObj = byUid3[0];
              }
            }
          }
          if (!uObj && m.ign && !m.ign.startsWith('Player ')) {
            const byIgn = await User.filter({ ign: m.ign }).catch(() => []);
            if (byIgn && byIgn.length > 0) uObj = byIgn[0];
          }
          if (uObj) {
            const dp = uObj.avatar_url || uObj.avatar || uObj.dp || uObj.photoURL;
            if (dp) avatarMap[key] = dp;
          }
        } catch (e) {}
      }));
      if (isMounted && Object.keys(avatarMap).length > 0) {
        setMemberAvatars(prev => ({ ...prev, ...avatarMap }));
      }
    };
    fetchMemberAvatars();
    return () => { isMounted = false; };
  }, [isExpanded, members]);

  return (
    <React.Fragment>
      <tr
        onClick={onToggle}
        className={`cursor-pointer transition-colors hover:bg-zinc-900/40 select-none ${
          rankNum === 1 ? 'bg-amber-500/5' :
          rankNum === 2 ? 'bg-gray-400/5' :
          rankNum === 3 ? 'bg-amber-700/5' : ''
        }`}
      >
        <td className="py-2.5 px-1.5 font-black text-center w-12">
          <div className="flex items-center justify-center">
            {rankNum === 1 ? (
              <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-1 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[11px] font-black shadow-[0_0_8px_rgba(245,158,11,0.2)]">
                #1
              </span>
            ) : rankNum === 2 ? (
              <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-1 rounded bg-gray-400/15 text-zinc-300 border border-gray-400/30 text-[11px] font-black">
                #2
              </span>
            ) : rankNum === 3 ? (
              <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-1 rounded bg-amber-700/15 text-amber-500 border border-amber-600/30 text-[11px] font-black">
                #3
              </span>
            ) : (
              <span className="text-zinc-400 font-bold text-[11px]">
                #{rankNum}
              </span>
            )}
          </div>
        </td>

        <td className="py-2.5 px-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="relative w-7 h-7 min-w-[28px] max-w-[28px] min-h-[28px] max-h-[28px] rounded-md bg-zinc-900 border border-white/15 flex items-center justify-center font-bold text-amber-400 text-[10px] shrink-0 overflow-hidden shadow-sm">
              <span className="select-none">{displayName.charAt(0).toUpperCase()}</span>
              {teamLogo && (
                <img
                  src={teamLogo}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover rounded-md"
                  onError={(e) => { e.target.style.display = 'none'; }}
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-white text-[11px] truncate leading-tight">{displayName}</p>
              {isQualified && (
                <span className="text-[9px] font-bold text-emerald-400 leading-none">
                  ✓ Qualified
                </span>
              )}
            </div>
          </div>
        </td>

        <td className="py-2.5 px-1 text-center">
          <span className="font-bold text-red-400 text-[11px]">{entry.kills || 0}</span>
        </td>

        <td className="py-2.5 px-1 text-center">
          <span className="font-black text-cyan-400 text-[11px]">
            {entry.points || 0}
          </span>
        </td>

        <td className="py-2.5 px-1 text-center text-zinc-400">
          {isExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-amber-400 mx-auto transition-transform" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-500 hover:text-zinc-300 mx-auto transition-transform" />
          )}
        </td>
      </tr>

      {/* Expanded Team Breakdown Drawer */}
      {isExpanded && (
        <tr className="bg-black/95 border-b border-white/[0.08]">
          <td colSpan={5} className="p-2 space-y-2">
            {/* Player Roster Grid */}
            {members.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <p className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Team Roster Kills Breakdown</p>
                  {user && isRegistered && entry.user_id !== user.id && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setShowReportModal(entry); }}
                      title="Report Team"
                      className="text-red-400 hover:text-red-300 hover:bg-red-500/20 p-0.5 rounded transition-colors flex items-center gap-1 text-[9px] font-medium"
                    >
                      <AlertTriangle className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {members.map((m, idx) => {
                    const mUid = m.uid !== '-' ? m.uid : null;
                    const key = mUid || m.ign;
                    const avatarSrc = m.avatar_url || memberAvatars[key];

                    return (
                      <div key={idx} className="flex items-center justify-between px-2 py-1 bg-zinc-950/90 border border-white/[0.08] rounded-md text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <div className="relative w-5 h-5 rounded-full bg-zinc-900 border border-amber-500/30 flex items-center justify-center text-[9px] font-bold text-amber-400 shrink-0 shadow-sm overflow-hidden">
                            <span className="select-none">{m.ign?.charAt(0).toUpperCase() || (idx + 1)}</span>
                            {avatarSrc && (
                              <img
                                src={avatarSrc}
                                alt={m.ign}
                                className="absolute inset-0 w-full h-full object-cover rounded-full"
                                onError={(e) => { e.target.style.display = 'none'; }}
                              />
                            )}
                          </div>
                          <span className="font-semibold text-zinc-200 truncate">{m.ign}</span>
                          {m.isLeader && <span className="text-[8px] font-black text-amber-400 bg-amber-500/20 border border-amber-500/30 px-1 rounded shrink-0">IGL</span>}
                        </div>
                        <span className="text-red-400 font-bold text-[10px] shrink-0 ml-1.5">{m.kills || 0} {m.kills === 1 ? 'Kill' : 'Kills'}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Match Results Breakdown Grid - Hidden in "All Stages", shown only when specific stage is selected */}
            {!isAllStages && matchResults.length > 0 && (
              <div>
                <p className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Match-by-Match Breakdown</p>
                <div className="max-h-[315px] overflow-y-auto pr-1 overscroll-contain scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent">
                  <div className="grid grid-cols-2 gap-1.5">
                    {matchResults.map((mr, mi) => {
                        const pKillsRaw = mr.player_kills || mr.memberKills || mr.member_kills || [];
                        const pKillsList = Array.isArray(pKillsRaw) && pKillsRaw.length > 0 ? pKillsRaw : members.map((m, idx) => {
                          const totK = mr.kills || 0;
                          let pK = 0;
                          if (idx === 0) pK = Math.ceil(totK * 0.4);
                          else if (idx === 1) pK = Math.floor(totK * 0.3);
                          else if (idx === 2) pK = Math.floor(totK * 0.2);
                          else pK = Math.max(0, totK - Math.ceil(totK * 0.4) - Math.floor(totK * 0.3) - Math.floor(totK * 0.2));
                          return { ign: m.ign, kills: pK };
                        });

                        return (
                          <div key={mi} className="bg-zinc-950/90 border border-white/[0.08] p-1.5 rounded-md text-[10px] space-y-1">
                            <div className="flex items-center justify-between border-b border-white/[0.08] pb-0.5">
                              <span className="font-bold text-zinc-200 text-[10px]">{mr.match_number}</span>
                              {mr.placement === 1 && <span className="text-amber-400 text-[9px] font-bold">🏆 Booyah</span>}
                            </div>
                            <div className="flex justify-between text-[10px] text-zinc-400">
                              <span>Place: <strong className="text-white">#{mr.placement || '-'}</strong></span>
                              <span>Kills: <strong className="text-red-400">{mr.kills || 0}</strong></span>
                            </div>

                            {/* Per Player Kills in Match */}
                            {pKillsList && pKillsList.length > 0 && (
                              <div className="pt-1 border-t border-white/[0.06] space-y-0.5 bg-black/70 p-1 rounded">
                                {pKillsList.map((pk, pki) => {
                                  if (!pk) return null;
                                  return (
                                    <div key={pki} className="flex items-center justify-between text-[9px]">
                                      <span className="text-zinc-300 truncate max-w-[85px] font-medium">{pk.ign || `P${pki+1}`}</span>
                                      <span className="font-bold text-red-400">{pk.kills || 0} {pk.kills === 1 ? 'Kill' : 'Kills'}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            <div className="text-right text-[10px] font-black text-cyan-400">
                              {mr.points || 0} Pts
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            )}

            {isAllStages && stages.length > 1 && (
              <div className="bg-zinc-950/40 border border-white/[0.06] rounded-lg px-2.5 py-2 text-[10px] text-zinc-400">
                Select a specific stage above to view Match-by-Match breakdown
              </div>
            )}
          </td>
        </tr>
      )}
    </React.Fragment>
  );
}

function InfoCard({ icon: Icon, label, value, color }) {
  return (
    <div className={`p-4 rounded-lg bg-gradient-to-br ${
      color === 'purple' ? 'from-purple-900/30 to-purple-800/10 border border-purple-500/20' : 'from-cyan-900/30 to-cyan-800/10 border border-cyan-500/20'
    }`}>
      <Icon className={`w-5 h-5 mb-2 ${color === 'purple' ? 'text-purple-400' : 'text-cyan-400'}`} />
      <div className="text-xl font-bold text-white">{value}</div>
      <div className="text-xs text-zinc-400">{label}</div>
    </div>
  );
}

function DetailRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-3">
      <Icon className="w-5 h-5 text-purple-400" />
      <div className="flex-1">
        <p className="text-sm text-zinc-400">{label}</p>
        <p className="font-semibold text-white">{value}</p>
      </div>
    </div>
  );
}

function MoveCell({ reg, isQualifierType, isSemifinalType, sfATournament, sfBTournament, gfTournament, movingTeam, moveTeam }) {
  const isMoving = movingTeam && (movingTeam.id === reg.id || movingTeam.user_id === reg.team_leader_id);
  
  return (
    <td className="py-3 px-2 text-center">
      <div className="flex gap-1 justify-center">
        {isQualifierType && (
          <>
            {sfATournament ? (
              <Button size="sm" disabled={!!movingTeam} onClick={() => moveTeam(reg, "semifinal", "A")} className="bg-purple-600 hover:bg-purple-700 text-xs h-7 px-2">
                {isMoving && movingTeam?.group === "A" ? "..." : "SF-A"}
              </Button>
            ) : (
              <span className="text-gray-600 text-xs px-1" title="No Semifinal A tournament exists">SF-A</span>
            )}
            {sfBTournament ? (
              <Button size="sm" disabled={!!movingTeam} onClick={() => moveTeam(reg, "semifinal", "B")} className="bg-purple-500 hover:bg-purple-600 text-xs h-7 px-2">
                {isMoving && movingTeam?.group === "B" ? "..." : "SF-B"}
              </Button>
            ) : (
              <span className="text-gray-600 text-xs px-1" title="No Semifinal B tournament exists">SF-B</span>
            )}
          </>
        )}
        {(isQualifierType || isSemifinalType) && (
          gfTournament ? (
            <Button size="sm" disabled={!!movingTeam} onClick={() => moveTeam(reg, "grand_final")} className="bg-red-600 hover:bg-red-700 text-xs h-7 px-2">
              {isMoving && movingTeam?.stage === "grand_final" ? "..." : "GF"}
            </Button>
          ) : (
            <span className="text-gray-600 text-xs px-1" title="No Grand Final tournament exists">GF</span>
          )
        )}
      </div>
    </td>
  );
}

function TeamCard({ 
  reg, 
  index, 
  isSolo, 
  showPoints, 
  grandFinal, 
  showGroupBadge = true,
  currentStageIdx = 0,
  totalStagesCount = 1,
  teamStageIdx = 0
}) {
  const [expanded, setExpanded] = useState(false);
  const [memberAvatars, setMemberAvatars] = useState({});

  const isLastStage = grandFinal || currentStageIdx >= (totalStagesCount - 1);
  const isQualified = !isLastStage && teamStageIdx > currentStageIdx;
  const hasMembers = !isSolo && reg.team_members && reg.team_members.length > 0;
  const userChosenSlot = reg.slot_number ?? reg.slot ?? reg.selected_slot ?? reg.slot_no ?? reg.group_slot;
  const userChosenGroup = reg.group_number ?? reg.group ?? reg.group_name;
  // Unique slot per team: use stored slot or globally unique index+1
  const slotNum = userChosenSlot !== undefined && userChosenSlot !== null && userChosenSlot !== "" 
    ? String(userChosenSlot).replace(/[^0-9]/g, '') || userChosenSlot 
    : ((index || 0) + 1);
  const groupNum = userChosenGroup !== undefined && userChosenGroup !== null && userChosenGroup !== ""
    ? String(userChosenGroup).replace(/[^0-9]/g, '') || userChosenGroup
    : (Math.floor((index || 0) / 12) + 1);

  React.useEffect(() => {
    if (!expanded || !hasMembers) return;
    let isMounted = true;

    const fetchMemberAvatars = async () => {
      const avatarMap = {};
      await Promise.all(reg.team_members.map(async (m) => {
        const mUid = m.uid || m.game_id || m.in_game_id;
        const key = mUid || m.ign;
        const existingDp = m.avatar_url || m.avatar || m.logo_url || m.logo || m.image || m.photoURL || m.dp;
        if (existingDp) {
          avatarMap[key] = existingDp;
          return;
        }

        try {
          let uObj = null;
          if (mUid) {
            const byUid = await User.filter({ game_uid: mUid }).catch(() => []);
            if (byUid && byUid.length > 0) uObj = byUid[0];
            else {
              const byUid2 = await User.filter({ game_id: mUid }).catch(() => []);
              if (byUid2 && byUid2.length > 0) uObj = byUid2[0];
              else {
                const byUid3 = await User.filter({ uid: mUid }).catch(() => []);
                if (byUid3 && byUid3.length > 0) uObj = byUid3[0];
              }
            }
          }
          if (!uObj && m.ign) {
            const byIgn = await User.filter({ ign: m.ign }).catch(() => []);
            if (byIgn && byIgn.length > 0) uObj = byIgn[0];
          }

          if (uObj) {
            const dp = uObj.avatar_url || uObj.avatar || uObj.dp || uObj.photoURL;
            if (dp) avatarMap[key] = dp;
          }
        } catch (e) {}
      }));

      if (isMounted && Object.keys(avatarMap).length > 0) {
        setMemberAvatars(prev => ({ ...prev, ...avatarMap }));
      }
    };

    fetchMemberAvatars();
    return () => { isMounted = false; };
  }, [expanded, hasMembers, reg.team_members]);

  return (
    <div className="bg-zinc-950/90 rounded-lg overflow-hidden border border-white/[0.08] transition-all">
      {/* Compact Main Row */}
      <div
        className={`flex items-center gap-2.5 px-3 py-2 ${hasMembers ? 'cursor-pointer hover:bg-zinc-900/50 transition-colors' : ''}`}
        onClick={() => hasMembers && setExpanded(!expanded)}
      >
        {/* Compact Logo / Rank Badge */}
        {reg.team_logo_url ? (
          <img 
            src={reg.team_logo_url} 
            alt="logo" 
            className="w-7 h-7 rounded-md object-cover border border-white/15 flex-shrink-0" 
            onError={e => e.target.style.display='none'} 
          />
        ) : (
          <div className={`w-7 h-7 rounded-md flex items-center justify-center text-white font-bold text-xs flex-shrink-0 ${
            grandFinal && index === 0 ? 'bg-amber-500 text-gray-950 font-black' :
            grandFinal && index === 1 ? 'bg-gray-400 text-gray-950 font-black' :
            grandFinal && index === 2 ? 'bg-amber-700 text-white font-black' :
            'bg-zinc-900 border border-white/15 text-orange-400 font-bold'
          }`}>
            {index + 1}
          </div>
        )}

        {/* Team Name */}
        <div className="flex-1 min-w-0 flex items-center gap-2">
          <p className="font-bold text-white text-xs truncate">
            {isSolo ? (reg.team_members?.[0]?.ign || reg.team_leader_ign) : reg.team_name}
          </p>
          {isQualified && <span className="text-emerald-400 text-[11px] font-bold">✓</span>}
        </div>

        {/* Group & Slot Badge + Controls */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {showGroupBadge ? (
            <span className="text-[10px] font-semibold text-orange-400 bg-orange-500/10 border border-orange-500/20 px-2 py-0.5 rounded-md">
              G{groupNum} • #{slotNum}
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-2 py-0.5 rounded-md">
              Slot #{slotNum}
            </span>
          )}

          {isSolo && reg.team_members?.[0]?.uid && (
            <span className="text-[10px] text-zinc-400 font-mono hidden sm:inline">UID: {reg.team_members[0].uid}</span>
          )}

          {showPoints && (
            <Badge className="bg-cyan-500/20 text-cyan-400 text-[10px] border border-cyan-500/30 px-1.5 py-0.2">
              {reg.total_points || 0} pts
            </Badge>
          )}

          {hasMembers && (
            expanded ? <ChevronUp className="w-3.5 h-3.5 text-zinc-400" /> : <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
          )}
        </div>
      </div>
      
      {/* Compact Expanded Roster Drawer */}
      {expanded && hasMembers && (
        <div className="border-t border-white/[0.06] bg-black/70 p-2 space-y-1">
          {reg.team_members.map((member, idx) => {
            const mUid = member.uid || member.game_id || member.in_game_id;
            const pName = member.ign || member.name || `Player ${idx + 1}`;
            const key = mUid || pName;
            const avatarSrc = member.avatar_url || member.avatar || member.logo_url || member.logo || member.image || memberAvatars[key];

            return (
              <div key={idx} className="flex items-center justify-between py-1.5 px-2.5 bg-zinc-950/80 border border-white/[0.08] rounded-lg text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={pName}
                      className="w-6 h-6 rounded-full object-cover border border-amber-500/40 shrink-0 shadow-sm"
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-gradient-to-br from-amber-500/20 to-orange-500/20 border border-amber-500/40 flex items-center justify-center text-[10px] font-black text-amber-400 shrink-0 shadow-sm">
                      {pName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <span className="font-semibold text-zinc-200 truncate">{pName}</span>
                </div>
                {mUid && (
                  <span className="text-zinc-400 font-mono text-[11px] shrink-0 ml-2">UID: {mUid}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}



