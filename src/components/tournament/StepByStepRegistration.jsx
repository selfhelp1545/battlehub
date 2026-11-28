import React, { useState, useEffect } from "react";
import { Registration } from "@/entities/Registration";
import { Tournament } from "@/entities/Tournament";
import { Diamond } from "@/entities/Diamond";
import { User } from "@/entities/User";
import { BanRecord } from "@/entities/BanRecord";
import { Referral } from "@/entities/Referral";
import { TeamProfile } from "@/entities/TeamProfile";
import { TournamentLeaderboard } from "@/entities/TournamentLeaderboard";
import { Squad } from "@/api/entities";
import { SendEmail } from "@/api/integrations";
import { auth } from '@/api/firebaseClient';
import { UploadFile } from "@/integrations/Core";
import { WalletEngine } from "@/lib/walletEngine";
import { isTeamTombstoned } from "@/api/unregisterHelper";
import { cacheInvalidateCollection } from "@/lib/cache";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import RegistrationSuccessModal from "./RegistrationSuccessModal";
import RegistrationInvoiceDownload from "./RegistrationInvoiceDownload";
import SlotPicker from "./SlotPicker";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import emailjs from '@emailjs/browser';
import { Users, Plus, X, AlertTriangle, Coins, ArrowRight, ArrowLeft, CheckCircle, Crown, Trophy, ShieldCheck, KeyRound, Clock, Ticket } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import BHCoinIcon from "@/components/ui/BHCoinIcon";

export function MatchLiveCountdown({ matchTimeStr, isCompleted = false }) {
  const [timeLeft, setTimeLeft] = useState({ hours: 0, minutes: 0, seconds: 0, isLive: false, isEnded: false });

  useEffect(() => {
    let parsedIso = matchTimeStr;
    if (parsedIso && typeof parsedIso === 'object') {
      parsedIso = parsedIso.date_time || parsedIso.match_time || parsedIso.start_time || null;
    }
    const d = parsedIso ? new Date(parsedIso) : null;
    const targetDate = (d && !isNaN(d.getTime())) ? d : new Date(Date.now() + 90 * 60 * 1000);

    const updateTimer = () => {
      const now = new Date();
      const diffMs = targetDate - now;

      if (diffMs < -60 * 60 * 1000) {
        // If match started more than 60 minutes ago, it has concluded (not Live Now)
        setTimeLeft({ hours: 0, minutes: 0, seconds: 0, isLive: false, isEnded: true });
      } else if (diffMs <= 0) {
        setTimeLeft({ hours: 0, minutes: 0, seconds: 0, isLive: true, isEnded: false });
      } else {
        const hours = Math.floor(diffMs / (1000 * 60 * 60));
        const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);
        setTimeLeft({ hours, minutes, seconds, isLive: false, isEnded: false });
      }
    };

    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [matchTimeStr]);

  if (isCompleted || timeLeft.isEnded) {
    return (
      <div className="bg-gray-900/80 border border-gray-800 rounded-xl p-3 text-center space-y-1">
        <div className="flex items-center justify-center gap-1.5 text-gray-300 font-bold text-xs uppercase tracking-wider">
          <CheckCircle className="w-4 h-4 text-emerald-400" />
          <span>Match Concluded</span>
        </div>
        <p className="text-[11px] text-gray-400">
          This match has concluded. Results are available in the Standings tab.
        </p>
      </div>
    );
  }

  if (timeLeft.isLive) {
    return (
      <div className="bg-gradient-to-r from-red-950/80 via-amber-950/60 to-red-950/80 border border-red-500/50 rounded-xl p-3 text-center shadow-lg animate-pulse">
        <div className="flex items-center justify-center gap-2 text-red-400 font-black text-xs uppercase tracking-wider mb-1">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping"></span>
          🚨 MATCH IS LIVE NOW!
        </div>
        <p className="text-[11px] text-gray-200 font-semibold">
          Room ID & Password unlocked! Enter game immediately.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-br from-gray-900 via-amber-950/20 to-gray-900 border border-amber-500/40 rounded-xl p-3 text-center shadow-md space-y-2">
      <div className="flex items-center justify-center gap-1.5 text-amber-400 font-extrabold text-[11px] uppercase tracking-wider">
        <Clock className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: '4s' }} />
        <span>MATCH STARTS IN</span>
      </div>

      {/* Digital Countdown Timer Box */}
      <div className="flex items-center justify-center gap-2 py-1">
        <div className="bg-gray-950/90 border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-center min-w-[50px]">
          <span className="text-amber-400 font-black text-lg font-mono leading-none block">
            {String(timeLeft.hours).padStart(2, '0')}
          </span>
          <span className="text-[8px] text-gray-400 font-bold uppercase block mt-0.5">HOURS</span>
        </div>
        <span className="text-amber-400 font-black text-base">:</span>
        <div className="bg-gray-950/90 border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-center min-w-[50px]">
          <span className="text-amber-400 font-black text-lg font-mono leading-none block">
            {String(timeLeft.minutes).padStart(2, '0')}
          </span>
          <span className="text-[8px] text-gray-400 font-bold uppercase block mt-0.5">MINS</span>
        </div>
        <span className="text-amber-400 font-black text-base">:</span>
        <div className="bg-gray-950/90 border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-center min-w-[50px]">
          <span className="text-amber-400 font-black text-lg font-mono leading-none block">
            {String(timeLeft.seconds).padStart(2, '0')}
          </span>
          <span className="text-[8px] text-gray-400 font-bold uppercase block mt-0.5">SECS</span>
        </div>
      </div>

      <p className="text-[10px] text-gray-300 font-medium">
        📢 Room ID & Password will be shared <span className="text-amber-400 font-bold">10 minutes</span> before match starts!
      </p>
    </div>
  );
}

const playPaymentSuccessSound = () => {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }

    const now = audioCtx.currentTime;

    // Harmonic Note 1: E5 (659.25 Hz)
    const osc1 = audioCtx.createOscillator();
    const gain1 = audioCtx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.3, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc1.connect(gain1);
    gain1.connect(audioCtx.destination);
    osc1.start(now);
    osc1.stop(now + 0.4);

    // Harmonic Note 2: G#5 (830.61 Hz)
    const osc2 = audioCtx.createOscillator();
    const gain2 = audioCtx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(830.61, now + 0.08);
    gain2.gain.setValueAtTime(0.35, now + 0.08);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc2.connect(gain2);
    gain2.connect(audioCtx.destination);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.5);

    // Harmonic Note 3: B5 (987.77 Hz - Bright High Chime)
    const osc3 = audioCtx.createOscillator();
    const gain3 = audioCtx.createGain();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(987.77, now + 0.16);
    gain3.gain.setValueAtTime(0.4, now + 0.16);
    gain3.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
    osc3.connect(gain3);
    gain3.connect(audioCtx.destination);
    osc3.start(now + 0.16);
    osc3.stop(now + 0.85);
  } catch (err) {
    console.log("Audio play blocked", err);
  }
};

export default function StepByStepRegistration({ tournament, user, onClose, onSuccess }) {
  const [step, setStep] = useState(1);
  const [teamName, setTeamName] = useState("");
  const [teamLogoUrl, setTeamLogoUrl] = useState("");
  const [teamMembers, setTeamMembers] = useState([]);
  const [currentMember, setCurrentMember] = useState({ ign: "", uid: "" });
  const [teamHeadIndex] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [policyDrawer, setPolicyDrawer] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const maxSlots = React.useMemo(() => {
    const s = Number(tournament?.max_slots) || Number(tournament?.slots_per_lobby);
    if (!isNaN(s) && s > 0) return s;
    const g = String(tournament?.game || '').toLowerCase();
    if (g.includes('bgmi') || g.includes('pubg')) return 16;
    if (g.includes('clash') || g.includes('lone wolf') || g.includes('valorant') || g.includes('cs')) return 2;
    return 12;
  }, [tournament?.max_slots, tournament?.slots_per_lobby, tournament?.game]);

  const isNumericGame = !String(tournament?.game || '').match(/valorant|cs|pc/i);
  const isValidUid = (val) => {
    if (!val || String(val).trim().length < 3) return false;
    if (isNumericGame) return /^\d{5,15}$/.test(String(val).trim());
    return /^[\w#.-]{3,24}$/.test(String(val).trim());
  };
  const [submitting, setSubmitting] = useState(false);
  const [coinBalance, setCoinBalance] = useState(0);
  const [diamondBalance, setDiamondBalance] = useState(0);
  const [error, setError] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [animatingSuccess, setAnimatingSuccess] = useState(true);
  const [successData, setSuccessData] = useState(null);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("BH Coin");
  const [savedSquads, setSavedSquads] = useState([]);
  const [showSavedSquads, setShowSavedSquads] = useState(false);
  const [bookedSlots, setBookedSlots] = useState([]);
  const [logoUploading, setLogoUploading] = useState(false);
  const [createdRegistration, setCreatedRegistration] = useState(null);
  const maxTournamentTeams = Math.max(1, Number(tournament?.max_teams) || 32);
  const [isSlotsFull, setIsSlotsFull] = useState(false);

  useEffect(() => {
    if (showSuccessModal) {
      setAnimatingSuccess(true);
      playPaymentSuccessSound();
      const timer = setTimeout(() => {
        setAnimatingSuccess(false);
        setShowSuccessModal(false);
        if (onSuccess) onSuccess(createdRegistration || successData?.reg);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [showSuccessModal, createdRegistration, successData, onSuccess]);


  const modeLower = (tournament.mode || "").toLowerCase();
  const maxMembers = modeLower.includes("solo") || modeLower.includes("1v1") ? 1 : modeLower.includes("duo") || modeLower.includes("2v2") ? 2 : modeLower.includes("5v5") ? 5 : 4;
  const requiredCoins = tournament.entry_fee || 0;
  const isSolo = modeLower.includes("solo");


  const hasSquadFromUser = !isSolo && Boolean(user?.squad_id || user?.squad_name || user?.team_name);
  const [squadLoading, setSquadLoading] = useState(!isSolo && Boolean(user?.squad_id || user?.squad_name));

  React.useEffect(() => {
    loadCoinBalance();
    loadUserPhone();

    const loadSquadFromDB = async () => {
      if (isSolo) {
        if (user.ign && (user.game_uid || user.game_id || user.uid)) {
          setTeamMembers([{ ign: user.ign, uid: user.game_uid || user.game_id || user.uid, isLeader: true, avatar_url: user.avatar_url || user.avatar || user.dp || user.photoURL }]);
        }
        setSquadLoading(false);
        return;
      }

      let allSquads = [];

      if (user?.squad_id) {
        try {
          // Parallel single-trip fetch for Squad & Members
          const [sq, sqUsers] = await Promise.all([
            Squad.get(user.squad_id).catch(() => null),
            User.filter({ squad_id: user.squad_id }).catch(() => [])
          ]);

          if (sq) {
            const mappedMembers = [];
            const leaderUid = sq.leader_uid || sq.leader_id;
            const leader = sqUsers.find(u => u.id === leaderUid || u.uid === leaderUid) || 
              (user.id === leaderUid || user.uid === leaderUid ? user : sqUsers[0]);
            
            if (leader) {
              mappedMembers.push({
                ign: leader.ign || leader.full_name || user.ign,
                uid: leader.game_id || leader.game_uid || leader.uid || "",
                isLeader: true,
                avatar_url: leader.avatar_url || leader.avatar || leader.dp || leader.photoURL
              });
            }

            sqUsers.forEach(u => {
              const uUid = u.game_id || u.game_uid || u.uid || "";
              const leaderUidVal = leader ? (leader.game_id || leader.game_uid || leader.uid || "") : "";
              if (u.id !== leader?.id && uUid !== leaderUidVal && mappedMembers.length < maxMembers) {
                mappedMembers.push({
                  ign: u.ign || u.full_name || "Member",
                  uid: uUid,
                  isLeader: false,
                  avatar_url: u.avatar_url || u.avatar || u.dp || u.photoURL
                });
              }
            });

            if (mappedMembers.length === 0 && user.ign) {
              mappedMembers.push({
                ign: user.ign,
                uid: user.game_uid || user.game_id || user.uid || "",
                isLeader: true,
                avatar_url: user.avatar_url || user.avatar || user.dp || user.photoURL
              });
            }

            const officialSquad = {
              squad_name: sq.name,
              logo_url: sq.logo_url,
              members: mappedMembers
            };
            allSquads.push(officialSquad);

            setTeamName(sq.name || "");
            if (sq.logo_url) setTeamLogoUrl(sq.logo_url);
            setTeamMembers(mappedMembers);
          }
        } catch (err) {
          console.error("Failed to load official squad from DB", err);
        }
      } else {
        if (user.ign && (user.game_uid || user.game_id || user.uid)) {
          setTeamMembers([{ ign: user.ign, uid: user.game_uid || user.game_id || user.uid, isLeader: true, avatar_url: user.avatar_url || user.avatar || user.dp || user.photoURL }]);
        }
      }

      setSavedSquads(allSquads);
      setSquadLoading(false);
    };

    loadSquadFromDB();

    Registration.filter({ tournament_id: tournament.id }).then(regs => {
      const allRegs = regs || [];
      const taken = allRegs
        .map(r => {
          if (r.slot_number != null) {
            const num = Number(r.slot_number);
            return !isNaN(num) && num > 0 ? num : null;
          }
          if (r.time_slot) {
            const parsed = parseInt(String(r.time_slot).replace(/\D/g, ''), 10);
            return !isNaN(parsed) && parsed > 0 ? parsed : null;
          }
          return null;
        })
        .filter(Boolean);
      setBookedSlots(taken);
      if (allRegs.length >= maxTournamentTeams) {
        setIsSlotsFull(true);
        setError(`🚫 Registration is Full: All ${maxTournamentTeams} team slots have already been filled.`);
      }
    }).catch(() => {});
  }, [tournament.id, maxTournamentTeams]);

  // Fetch avatar URLs for squad members missing profile pics
  React.useEffect(() => {
    if (!teamMembers || teamMembers.length === 0) return;
    const missing = teamMembers.filter(m => !m.avatar_url && !m.avatar && !m.dp && !m.photoURL && !m.image);
    if (missing.length === 0) return;

    let isMounted = true;
    const fetchAvatars = async () => {
      try {
        const updated = await Promise.all(teamMembers.map(async (m) => {
          if (m.avatar_url || m.avatar || m.dp || m.photoURL || m.image) return m;

          if (user && (m.uid === (user.game_uid || user.game_id || user.uid) || m.ign === user.ign || m.isLeader)) {
            const userDp = user.avatar_url || user.avatar || user.dp || user.photoURL;
            if (userDp) return { ...m, avatar_url: userDp };
          }

          let foundUser = null;
          if (m.uid) {
            const byUid = await User.filter({ game_uid: m.uid }).catch(() => []);
            if (byUid && byUid.length > 0) foundUser = byUid[0];
            else {
              const byUid2 = await User.filter({ game_id: m.uid }).catch(() => []);
              if (byUid2 && byUid2.length > 0) foundUser = byUid2[0];
            }
          }
          if (!foundUser && m.ign) {
            const byIgn = await User.filter({ ign: m.ign }).catch(() => []);
            if (byIgn && byIgn.length > 0) foundUser = byIgn[0];
          }

          if (foundUser) {
            const dp = foundUser.avatar_url || foundUser.avatar || foundUser.dp || foundUser.photoURL;
            if (dp) return { ...m, avatar_url: dp };
          }
          return m;
        }));

        if (isMounted) {
          const changed = updated.some((m, idx) => m.avatar_url !== teamMembers[idx]?.avatar_url);
          if (changed) {
            setTeamMembers(updated);
          }
        }
      } catch (e) {}
    };

    fetchAvatars();
    return () => { isMounted = false; };
  }, [teamMembers.map(m => m.uid || m.ign).join(",")]);


  const loadSavedSquad = (squad) => {
    const members = squad.members.slice(0, maxMembers);
    setTeamMembers(members);
    setTeamName(squad.squad_name);
    setTeamLogoUrl(squad.logo_url || "");
    setShowSavedSquads(false);
  };

  const saveSquad = async () => {
    const newSquad = { squad_name: teamName, members: teamMembers, logo_url: teamLogoUrl || "" };
    const existing = (user.saved_squads || []).filter(s => s.squad_name !== teamName);
    await User.updateMe({ saved_squads: [...existing, newSquad] });
    alert("✅ Squad saved!");
  };

  const loadUserPhone = async () => {
    if (user.phone || user.mobile_number) {
      setPhoneNumber(user.phone || user.mobile_number);
    }
  };

  const loadCoinBalance = async () => {
    const accounts = await Diamond.filter({ user_id: user.id });
    if (accounts.length > 0) {
      setCoinBalance(accounts[0].bh_coin_balance || 0);
      setDiamondBalance(accounts[0].diamond_balance || 0);
    }
  };

  const validateUID = (uid) => {
    return uid && /^\d+$/.test(uid);
  };

  const nextStep = async () => {
    if (isSlotsFull) {
      setError(`🚫 Tournament is full! All ${maxTournamentTeams} team slots have been booked. Registration cannot proceed.`);
      return;
    }
    setError("");

    // Step 1 validation (IGN for Solo, Team Name for Duo/Squad)
    if (step === 1 && isSolo) {
      if (!currentMember.ign || currentMember.ign.length < 3) {
        setError("In-Game Name must be at least 3 characters");
        return;
      }
      setStep(2);
    } else if (step === 1 && !isSolo) {
      if (!teamName || teamName.length < 3) {
        setError("Team Name must be at least 3 characters");
        return;
      }
      if (!teamLogoUrl) {
        setError("Team Logo is required. Please upload a logo image.");
        return;
      }
      setStep(2);
    }

    // Step 2 validation (UID for Solo)
    else if (step === 2 && isSolo) {
      if (!currentMember.uid || !/^\\d{5,12}$/.test(String(currentMember.uid))) {
        setError("Please enter a valid numeric UID");
        return;
      }
      
      // Check if UID already registered
      const allRegs = await Registration.list();
      const tournamentRegs = allRegs.filter(r => r.tournament_id === tournament.id);
      const uidUsed = tournamentRegs.some(reg => 
        reg.team_members?.some(tm => tm.uid === currentMember.uid)
      );
      
      if (uidUsed) {
        setError("This UID is already registered in this tournament");
        return;
      }
      
      setTeamMembers([{ ...currentMember, isLeader: true }]);
      setStep(3); // Phone step
    }
  };

  const addTeamMember = async () => {
    setError("");
    
    if (!currentMember.ign || currentMember.ign.length < 3) {
      setError("In-Game Name must be at least 3 characters");
      return;
    }
    
    if (!currentMember.uid || !/^\\d{5,12}$/.test(String(currentMember.uid))) {
      setError("Please enter a valid numeric UID");
      return;
    }
    
    // Check duplicate UID in current team
    if (teamMembers.some(m => m.uid === currentMember.uid)) {
      setError("This UID is already added to your team");
      return;
    }
    
    // Check if UID already registered in tournament
    const allRegs = await Registration.list();
    const tournamentRegs = allRegs.filter(r => r.tournament_id === tournament.id);
    const uidUsed = tournamentRegs.some(reg => 
      reg.team_members?.some(tm => tm.uid === currentMember.uid)
    );
    
    if (uidUsed) {
      setError("This UID is already registered in this tournament");
      return;
    }
    
    setTeamMembers([...teamMembers, currentMember]);
    setCurrentMember({ ign: "", uid: "" });
    
    // Move to next step if all members added
    if (teamMembers.length + 1 >= maxMembers) {
      setStep(3);
    }
  };

  const handleFinalSubmit = async () => {
    const isFree = requiredCoins === 0;
    const canPayWithBH = isFree || coinBalance >= requiredCoins;
    
    if (!isFree && !canPayWithBH) {
      setError(`Insufficient balance! Need ${requiredCoins} BH Coins`);
      return;
    }

    const effectivePhone = phoneNumber || user.phone || user.mobile_number || "N/A";
    const effectiveSlot = selectedSlot || "Auto-Assigned";
    const effectivePaymentMethod = isFree ? "Free" : (paymentMethod || "BH Coin");

    if (!isFree && !paymentMethod) {
      setError("Please select payment method");
      return;
    }
    if (!isSolo && teamMembers.length < maxMembers) {
      setError(`Registration error: Exactly ${maxMembers} members are required for ${tournament.mode || "Squad"} mode (${teamMembers.length}/${maxMembers} added).`);
      return;
    }


    setSubmitting(true);

    // 1. Invalidate stale registrations cache so we fetch fresh data from Firestore
    try {
      cacheInvalidateCollection('registrations');
      const tIdStr = String(tournament?.id || "");
      localStorage.removeItem(`bh_c_filter_registrations_tournament_id:${tIdStr}__2000`);
    } catch (e) {}

    // 2. Strict real-time capacity check against tournament max_teams
    const allTournRegs = await Registration.filter({ tournament_id: tournament.id }).catch(() => []);
    
    // Filter strictly active registrations (ignore Cancelled, Withdrawn, Disqualified, or Tombstoned)
    const activeTournRegs = (allTournRegs || []).filter(r => 
      r && 
      r.status !== 'Cancelled' && 
      r.status !== 'Withdrawn' && 
      r.status !== 'Disqualified' && 
      !r.is_cancelled &&
      !isTeamTombstoned(r)
    );

    const maxAllowedTeams = Math.max(1, Number(tournament?.max_teams) || 32);
    if (activeTournRegs.length >= maxAllowedTeams) {
      setError(`🚫 Registration is full! All ${maxAllowedTeams} team slots have already been filled. No more registrations can be accepted.`);
      setIsSlotsFull(true);
      setSubmitting(false);
      return;
    }

    // 3. Check if user already has an ACTIVE registration
    const userAlreadyActive = activeTournRegs.some(r => 
      (r.team_leader_id && (r.team_leader_id === user.id || (user.uid && r.team_leader_id === user.uid))) ||
      (r.user_id && (r.user_id === user.id || (user.uid && r.user_id === user.uid)))
    );

    if (userAlreadyActive) {
      setError("You have already registered for this tournament!");
      setSubmitting(false);
      return;
    }

    // 4. Clean up any stale Cancelled/Withdrawn registration documents in Firestore for this user
    try {
      const staleUserRegs = (allTournRegs || []).filter(r => 
        r && (r.team_leader_id === user.id || (user.uid && r.team_leader_id === user.uid)) &&
        (r.status === 'Cancelled' || r.status === 'Withdrawn' || r.is_cancelled)
      );
      for (const stale of staleUserRegs) {
        if (stale.id) {
          await Registration.delete(stale.id).catch(() => {});
        }
      }
    } catch (e) {}

    const rawMembers = isSolo ? teamMembers : teamMembers.map((m, i) => ({
      ...m,
      isLeader: i === teamHeadIndex
    }));

    const finalMembers = await Promise.all(rawMembers.map(async (m) => {
      if (m.avatar_url || m.avatar || m.dp || m.photoURL) return m;
      if (user && (m.uid === (user.game_uid || user.game_id || user.uid) || m.ign === user.ign || m.isLeader)) {
        const uDp = user.avatar_url || user.avatar || user.dp || user.photoURL;
        if (uDp) return { ...m, avatar_url: uDp };
      }
      try {
        const mUid = m.uid || m.game_id;
        let foundU = null;
        if (mUid) {
          const byUid = await User.filter({ game_uid: mUid }).catch(() => []);
          if (byUid && byUid.length > 0) foundU = byUid[0];
          else {
            const byUid2 = await User.filter({ game_id: mUid }).catch(() => []);
            if (byUid2 && byUid2.length > 0) foundU = byUid2[0];
          }
        }
        if (!foundU && m.ign) {
          const byIgn = await User.filter({ ign: m.ign }).catch(() => []);
          if (byIgn && byIgn.length > 0) foundU = byIgn[0];
        }
        if (foundU) {
          const dp = foundU.avatar_url || foundU.avatar || foundU.dp || foundU.photoURL;
          if (dp) return { ...m, avatar_url: dp };
        }
      } catch (e) {}
      return m;
    }));

    const leaderMember = finalMembers.find(m => m.isLeader) || finalMembers[0] || { ign: user.ign || user.full_name, uid: user.game_uid || "" };

    let createdRegObj = null;
    try {
      const numericSlot = selectedSlot ? parseInt(String(selectedSlot).replace(/\D/g, ''), 10) : null;
      const numericGroup = (typeof selectedGroup !== 'undefined' && selectedGroup !== null)
        ? parseInt(String(selectedGroup).replace(/\D/g, ''), 10)
        : null;

      const regId = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
        : 'reg_' + Date.now() + Math.random().toString(36).slice(2, 7);

      // 🛡️ High-Concurrency Atomic Tournament Join with Row-Level Lock
      const { supabase } = await import('@/lib/supabaseClient');
      const { data: atomicRes, error: atomicErr } = await supabase.rpc('register_tournament_atomic', {
        p_tournament_id: tournament.id,
        p_user_id: user.id || user.uid,
        p_team_name: isSolo ? (user.ign || user.full_name) : teamName,
        p_leader_ign: leaderMember.ign || user.ign || user.full_name || "Player",
        p_leader_uid: leaderMember.uid || user.game_uid || "",
        p_leader_phone: effectivePhone || "",
        p_team_members: finalMembers,
        p_slot_number: (numericSlot && !isNaN(numericSlot)) ? numericSlot : null,
        p_entry_fee: isFree ? 0 : Number(requiredCoins || 0),
        p_payment_method: effectivePaymentMethod
      });

      if (atomicErr) {
        console.error("Atomic registration RPC error:", atomicErr);
        throw new Error(atomicErr.message || "Registration failed. Please try again.");
      }

      if (!atomicRes || !atomicRes.success) {
        const errMsg = atomicRes?.message || atomicRes?.error || "Registration rejected";
        if (atomicRes?.error === 'SLOTS_FULL') {
          setIsSlotsFull(true);
        }
        setError(errMsg);
        setSubmitting(false);
        return;
      }

      createdRegObj = {
        id: atomicRes.registration_id,
        tournament_id: tournament.id,
        tournament_title: tournament.title,
        team_name: isSolo ? (user.ign || user.full_name) : teamName,
        team_leader_id: user.id,
        user_id: user.id,
        team_leader_ign: user.ign || user.full_name,
        team_leader_uid: leaderMember.uid || "",
        team_members: finalMembers,
        slot_number: atomicRes.slot_number || ((numericSlot && !isNaN(numericSlot)) ? numericSlot : null),
        group_number: (numericGroup && !isNaN(numericGroup)) ? numericGroup : null,
        payment_status: "Paid",
        status: "Registered",
        total_kills: 0,
        total_points: 0,
        placement_points: 0,
        wins: 0,
        is_qualified: false,
        created_date: new Date().toISOString()
      };

      setCreatedRegistration(createdRegObj);
      if (typeof atomicRes.new_balance === 'number') {
        setCoinBalance(atomicRes.new_balance);
        window.dispatchEvent(new CustomEvent('wallet_balance_updated', { detail: { new_balance: atomicRes.new_balance } }));
      }
      // Instantly persist to localStorage & clean any previous unregister/tombstone flags
      try {
        const tIdStr = String(tournament.id || "");
        const cId = user ? String(user.id || "") : "";
        const cUid = user ? String(user.uid || "") : "";

        localStorage.removeItem(`unregistered_${tIdStr}`);
        if (cId) localStorage.removeItem(`unregistered_${tIdStr}_${cId}`);
        if (cUid) localStorage.removeItem(`unregistered_${tIdStr}_${cUid}`);

        const unregRaw = localStorage.getItem('bh_unregistered_teams');
        if (unregRaw) {
          const list = JSON.parse(unregRaw);
          const filtered = list.filter(t => !(String(t.tournamentId) === tIdStr && (t.leaderId === cId || t.regId === createdRegObj.id)));
          localStorage.setItem('bh_unregistered_teams', JSON.stringify(filtered));
        }

        if (cId) localStorage.setItem(`user_reg_${tIdStr}_${cId}`, JSON.stringify(createdRegObj));
        if (cUid && cUid !== cId) localStorage.setItem(`user_reg_${tIdStr}_${cUid}`, JSON.stringify(createdRegObj));
        localStorage.setItem(`user_reg_${tIdStr}_last`, JSON.stringify(createdRegObj));
      } catch (e) {}

      // Invalidate relevant caches immediately so UI loads fresh registrations
      try {
        cacheInvalidateCollection('registrations');
        cacheInvalidateCollection('tournament_leaderboards');
        cacheInvalidateCollection('tournaments');
      } catch (e) {}

      // Immediately create TournamentLeaderboard entry so team is in standings on refresh
      try {
        const uniqueId = `BH${String(user.id || "").replace(/-/g, "").slice(-8).toUpperCase()}`;
        const membersWithKills = (finalMembers || []).map(m => ({ ...m, kills: 0 }));
        await TournamentLeaderboard.create({
          tournament_id: tournament.id,
          tournament_title: tournament.title,
          user_id: user.id,
          unique_id: uniqueId,
          team_name: isSolo ? (user.ign || user.full_name) : teamName,
          player_ign: leaderMember.ign || user.ign || user.full_name,
          player_uid: leaderMember.uid || "",
          team_members: membersWithKills,
          team_logo_url: teamLogoUrl || "",
          kills: 0, wins: 0, points: 0, rank: 0, placement: 0,
          registration_time: new Date().toISOString(),
          stage: tournament.current_stage || (tournament.stages?.[0]?.name || tournament.stages?.[0] || "Qualifiers"),
          is_finalized: false,
          is_published: false
        }).catch(() => {});
      } catch (e) {
        console.error("Leaderboard entry creation sync failed:", e);
      }

      // Notify parent component and all views reactively via event (do NOT unmount modal yet so user can see receipt)
      try {
        window.dispatchEvent(new CustomEvent('registration-created', { detail: createdRegObj }));
        window.dispatchEvent(new CustomEvent('bh_registration_completed', { detail: createdRegObj }));
        window.dispatchEvent(new CustomEvent('tournament_updated', { detail: { tournament_id: tournament.id } }));
      } catch (e) {}
      
      try {
        await User.addXP(user.id, 50);
      } catch (e) {
        console.error("Failed to add registration XP:", e);
      }
    } catch (error) {
      console.error("Registration error:", error);
      setError(`Registration failed: ${error.message || error}`);
      setSubmitting(false);
      return;
    }

    // Registration succeeded — everything below is best-effort and must NOT block success.
    try {
      // Fetch fresh count to avoid stale data
      const freshRegs = await Registration.filter({ tournament_id: tournament.id }).catch(() => []);
      await Tournament.update(tournament.id, {
        current_teams: freshRegs.length
      });
    } catch (e) { console.error("Tournament count update failed", e); }

    try {
      await User.updateMyUserData({
        total_matches: (user.total_matches || 0) + 1
      });
    } catch (e) { console.error("User update failed", e); }

    try {
      // Handle referral rewards
      const pendingReferrals = await Referral.filter({
        referred_user_id: user.id,
        status: "Pending"
      });

      if (pendingReferrals.length > 0) {
        const referral = pendingReferrals[0];

        await Referral.update(referral.id, {
          status: "Completed",
          tournament_played: tournament.id
        });
      }
    } catch (e) { console.error("Referral reward failed", e); }

    // 🔒 Entry fee already deducted atomically inside register_tournament_atomic
    window.dispatchEvent(new CustomEvent('wallet_balance_updated', {}));

    try {
      // Upsert TeamProfile so team history is tracked
      const membersWithKills = finalMembers.map(m => ({ ign: m.ign, uid: m.uid, isLeader: !!m.isLeader, kills: 0 }));
      const existing = await TeamProfile.filter({ team_leader_id: user.id });
      if (existing.length > 0) {
        await TeamProfile.update(existing[0].id, {
          team_name: isSolo ? (user.ign || user.full_name) : teamName,
          team_logo_url: teamLogoUrl || existing[0].team_logo_url,
          members: membersWithKills,
          tournaments_played: (existing[0].tournaments_played || 0) + 1
        });
      } else {
        await TeamProfile.create({
          team_name: isSolo ? (user.ign || user.full_name) : teamName,
          team_leader_id: user.id,
          team_leader_ign: user.ign || user.full_name,
          team_logo_url: teamLogoUrl || "",
          members: membersWithKills,
          tournaments_played: 1,
          total_kills: 0, total_points: 0, wins: 0
        });
      }

      // Permanently save to User profile saved_squads
      if (!isSolo) {
        const newSquad = { squad_name: teamName, members: finalMembers, logo_url: teamLogoUrl || "" };
        const existingSquads = user.saved_squads || [];
        if (!existingSquads.some(s => s.squad_name === teamName)) {
          await User.updateMyUserData({
            saved_squads: [...existingSquads, newSquad]
          }).catch(() => {});
        }
      }
    } catch (e) { console.error("TeamProfile & Squad save failed", e); }

    // Auto-generate initials logo if no logo provided (for squad/duo)
    let finalLogoUrl = teamLogoUrl;
    if (!isSolo && !teamLogoUrl) {
      try {
        const initials = teamName.trim().split(/\s+/).map(w => w[0]).join("").toUpperCase().slice(0, 2);
        const canvas = document.createElement("canvas");
        canvas.width = 100; canvas.height = 100;
        const ctx = canvas.getContext("2d");
        const grad = ctx.createLinearGradient(0, 0, 100, 100);
        grad.addColorStop(0, "#7c3aed");
        grad.addColorStop(1, "#0891b2");
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(50, 50, 50, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 36px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials, 50, 50);
        finalLogoUrl = canvas.toDataURL("image/png");
      } catch (e) { console.error("Logo gen failed", e); }
    }

    // 📧 FINAL REGISTRATION CONFIRMED — Resolve recipient email with maximum fallbacks
    let recipientEmail = (
      user?.email || 
      user?.user_email || 
      auth?.currentUser?.email || 
      auth?.currentUser?.providerData?.find(p => p?.email)?.email || 
      ""
    ).trim();
    if (!recipientEmail) {
      try {
        const me = await User.me().catch(() => null);
        if (me?.email) recipientEmail = me.email.trim();
      } catch (e) {}
    }
    if (!recipientEmail && auth?.currentUser?.email) {
      recipientEmail = auth.currentUser.email.trim();
    }
    if (!recipientEmail) {
      try {
        recipientEmail = (localStorage.getItem('user_email') || localStorage.getItem('email') || "").trim();
      } catch (e) {}
    }

    // Show success modal
    const invoiceId = `BHFF-${Date.now().toString().slice(-8)}`;
    const displayTeamName = isSolo ? (user.ign || user.full_name) : teamName;
    setShowSuccessModal(true);
    setSuccessData({ teamName: displayTeamName, invoiceId, finalMembers, logoUrl: finalLogoUrl, payMethod: effectivePaymentMethod, recipientEmail, reg: createdRegObj });
    setSubmitting(false);
    console.log(`[StepByStepRegistration] 📧 Final registration reached! Target email: "${recipientEmail}"`);

    if (recipientEmail) {
      try {
        const tournIdStr = String(tournament?.id || "0000");
        const userIdStr = String(user?.id || user?.uid || auth?.currentUser?.uid || "0000");
        const invoiceNo = `BHFF-${(tournIdStr.slice(-4) || "0000").toUpperCase()}-${(userIdStr.slice(-4) || "0000").toUpperCase()}`;
        const bhIdFormatted = `BH${userIdStr.replace(/-/g, "").slice(-8).toUpperCase() || "WARRIOR"}`;
        const matchDateFormatted = tournament.date_time 
          ? new Date(tournament.date_time).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) + " IST" 
          : "To Be Announced";
        const playerName = user.ign || user.full_name || "Player";
        const playerAvatar = user.avatar_url || user.dp || user.photoURL || "";
        const teamLogo = finalLogoUrl || teamLogoUrl || "";
        const isQualification = /semi|final|grand/i.test(tournament.title || "");
        const statusTitle = isQualification ? "QUALIFICATION CONFIRMED" : "REGISTRATION CONFIRMED";
        const statusEmoji = isQualification ? "🌟" : "✅";
        const greetLine = isQualification 
          ? `Congratulations! Your team has officially qualified for <strong style="color:#f97316;">${tournament.title}</strong>.`
          : `Your registration for <strong style="color:#f97316;">${tournament.title}</strong> has been confirmed successfully.`;

        // Slot & Group calculation
        const slotDisplay = selectedSlot 
          ? (String(selectedSlot).toLowerCase().startsWith("slot") ? selectedSlot : `Slot #${selectedSlot}`) 
          : (createdRegObj?.slot_number ? `Slot #${createdRegObj.slot_number}` : (allTournRegs.length > 0 ? `Slot #${allTournRegs.length}` : "Slot #1"));
        const groupDisplay = createdRegObj?.group_number || tournament.group || tournament.current_stage || "Group 1";

        // Payment / Receipt calculations
        const feeAmount = tournament.entry_fee 
          ? `${tournament.entry_fee} ${effectivePaymentMethod === "Coins" || effectivePaymentMethod === "BH Coin" ? "BH Coins" : effectivePaymentMethod}` 
          : "Free Entry (₹0)";
        const paymentMethodFormatted = effectivePaymentMethod === "Coins" || effectivePaymentMethod === "BH Coin" 
          ? "BattleHub Wallet (Coins)" 
          : (effectivePaymentMethod || "Free Access");
        const transactionTime = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) + " IST";
        const tournamentUrl = `https://battlehub.site/TournamentDetail?id=${tournament.id}`;
        const newLogoUrl = "https://battlehub.site/logo.png";


        // Build clean squad roster HTML - use initial letter only (images break in email clients)
        const squadHtml = (finalMembers || []).map((m, idx) => {
          const isCapt = !!m.isLeader || idx === 0;
          const roleBadge = isCapt 
            ? `<span style="color:#fff;font-size:11px;font-weight:600;padding:2px 8px;border-radius:12px;background:#21262d;">Captain</span>` 
            : `<span style="color:#6e7681;font-size:11px;">Player</span>`;
          const initial = (m.ign || "P").charAt(0).toUpperCase();
          return `<tr><td style="padding:8px 0;border-bottom:1px solid #161b22;"><table cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td style="width:42px;vertical-align:middle;"><div style="width:34px;height:34px;border-radius:50%;background:#21262d;color:#fff;font-size:14px;font-weight:700;line-height:34px;text-align:center;">${initial}</div></td><td style="vertical-align:middle;padding-left:10px;"><div style="color:#fff;font-size:13px;font-weight:600;">${m.ign || "Player"}</div><div style="color:#6e7681;font-size:12px;margin-top:2px;">UID: <span style="color:#8b949e;font-family:monospace;">${m.uid || "N/A"}</span></div></td><td style="vertical-align:middle;text-align:right;">${roleBadge}</td></tr></table></td></tr>`;
        }).join("");


        const emailSubject = `Registration Confirmed: ${tournament.title} [${slotDisplay}] | BATTLEHUB`;
        const emailHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Registration Confirmed</title></head><body style="margin:0;padding:0;background-color:#0d1117;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#c9d1d9;"><div style="display:none;font-size:1px;color:#0d1117;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">Registration Confirmed: ${tournament.title} | ${slotDisplay} | ${matchDateFormatted}</div><table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#0d1117;"><tr><td align="center" style="padding:32px 16px;"><table cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:520px;"><tr><td align="center" style="padding:0 0 24px 0;"><table cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle;padding-right:10px;"><img src="${newLogoUrl}" alt="BattleHub" width="40" height="40" style="width:40px;height:40px;border-radius:8px;display:block;border:0;"></td><td style="vertical-align:middle;"><div style="color:#fff;font-size:22px;font-weight:800;letter-spacing:1px;line-height:1;">BATTLE<span style="color:#f97316;">HUB</span></div></td></tr></table><div style="color:#8b949e;font-size:11px;font-weight:600;letter-spacing:1px;text-transform:uppercase;margin-top:10px;">Registration Confirmed</div></td></tr><tr><td style="padding:0 0 16px 0;border-top:1px solid #21262d;padding-top:20px;"><h1 style="margin:0 0 8px 0;color:#fff;font-size:20px;font-weight:700;line-height:1.3;">You're in, ${playerName}!</h1><p style="margin:0;color:#8b949e;font-size:13px;line-height:1.6;">Your team has been confirmed for <strong style="color:#fff;">${tournament.title}</strong>. Please find your match details below.</p></td></tr><tr><td style="padding:16px 0;border-top:1px solid #21262d;"><div style="color:#8b949e;font-size:11px;font-weight:600;letter-spacing:1px;text-transform:uppercase;margin-bottom:12px;">Match Details</div><table cellpadding="0" cellspacing="0" border="0" width="100%" style="font-size:13px;"><tr><td style="padding:5px 0;color:#6e7681;width:110px;vertical-align:top;">Tournament</td><td style="padding:5px 0;color:#fff;font-weight:600;vertical-align:top;">${tournament.title}</td></tr><tr><td style="padding:5px 0;color:#6e7681;vertical-align:top;">Schedule</td><td style="padding:5px 0;color:#fff;font-weight:600;vertical-align:top;">${matchDateFormatted}</td></tr><tr><td style="padding:5px 0;color:#6e7681;vertical-align:top;">Slot</td><td style="padding:5px 0;color:#fff;font-weight:700;vertical-align:top;">${slotDisplay}</td></tr><tr><td style="padding:5px 0;color:#6e7681;vertical-align:top;">Stage</td><td style="padding:5px 0;color:#c9d1d9;vertical-align:top;">${groupDisplay}</td></tr><tr><td style="padding:5px 0;color:#6e7681;vertical-align:top;">Format</td><td style="padding:5px 0;color:#c9d1d9;vertical-align:top;">Free Fire (${tournament.mode || "Squad"}) &bull; ${tournament.map || "Bermuda"}</td></tr></table></td></tr><tr><td style="padding:16px 0;border-top:1px solid #21262d;"><table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom:8px;"><tr><td><span style="color:#8b949e;font-size:11px;font-weight:600;letter-spacing:1px;text-transform:uppercase;">Squad Roster</span></td><td style="text-align:right;"><span style="color:#fff;font-size:13px;font-weight:600;">${displayTeamName}</span></td></tr></table><table cellpadding="0" cellspacing="0" border="0" width="100%">${squadHtml}</table></td></tr><tr><td style="padding:16px 0;border-top:1px solid #21262d;"><div style="color:#8b949e;font-size:11px;font-weight:600;letter-spacing:1px;text-transform:uppercase;margin-bottom:12px;">Payment Receipt</div><table cellpadding="0" cellspacing="0" border="0" width="100%" style="font-size:13px;"><tr><td style="padding:5px 0;color:#6e7681;width:110px;">Receipt ID</td><td style="padding:5px 0;color:#8b949e;font-family:monospace;font-size:12px;">#${invoiceNo}</td></tr><tr><td style="padding:5px 0;color:#6e7681;">Amount</td><td style="padding:5px 0;color:#fff;font-weight:600;">${feeAmount}</td></tr><tr><td style="padding:5px 0;color:#6e7681;">Method</td><td style="padding:5px 0;color:#8b949e;">${paymentMethodFormatted}</td></tr><tr><td style="padding:5px 0;color:#6e7681;">Status</td><td style="padding:5px 0;color:#fff;font-weight:600;">Paid</td></tr></table></td></tr><tr><td style="padding:16px 0;border-top:1px solid #21262d;"><div style="color:#8b949e;font-size:11px;font-weight:600;letter-spacing:1px;text-transform:uppercase;margin-bottom:12px;">Match Rules</div><div style="font-size:13px;color:#8b949e;line-height:1.7;"><p style="margin:0 0 8px 0;"><strong style="color:#fff;">1. Room Access:</strong> Room ID and Password will unlock in the BattleHub App 10 minutes prior to match time.</p><p style="margin:0 0 8px 0;"><strong style="color:#fff;">2. Slot Rules:</strong> Sit strictly in your assigned <strong style="color:#fff;">${slotDisplay}</strong> in the custom room.</p><p style="margin:0;"><strong style="color:#fff;">3. Verification:</strong> Your IGN and UID must match your registered details.</p></div></td></tr><tr><td align="center" style="padding:20px 0 10px 0;border-top:1px solid #21262d;"><p style="margin:0 0 8px 0;color:#6e7681;font-size:12px;">Need help? Contact <a href="mailto:contact@battlehub.site" style="color:#8b949e;text-decoration:underline;">contact@battlehub.site</a></p><p style="margin:0 0 8px 0;font-size:11px;color:#6e7681;"><a href="https://battlehub.site/privacy-policy" style="color:#6e7681;text-decoration:none;">Privacy</a> &bull; <a href="https://battlehub.site/terms" style="color:#6e7681;text-decoration:none;">Terms</a> &bull; <a href="https://battlehub.site/fair-play-policy" style="color:#6e7681;text-decoration:none;">Fair Play</a> &bull; <a href="https://battlehub.site/refund-policy" style="color:#6e7681;text-decoration:none;">Refund</a></p><p style="margin:0;color:#484f58;font-size:11px;">&copy; ${new Date().getFullYear()} BattleHub Esports &bull; <a href="https://battlehub.site" style="color:#484f58;text-decoration:none;">battlehub.site</a></p></td></tr></table></td></tr></table></body></html>`;

        console.log(`[StepByStepRegistration] 🚀 Sending final Amazon SES confirmation email to: ${recipientEmail}`);
        SendEmail({ 
          to: recipientEmail, 
          subject: emailSubject, 
          html: emailHtml 
        }).then((res) => {
          console.log(`[StepByStepRegistration] ✅ Final confirmation email successfully dispatched to ${recipientEmail}`, res);
        }).catch((emailErr) => {
          console.warn("[StepByStepRegistration] Failed to send final confirmation email:", emailErr);
        });
      } catch (emailErr) {
        console.warn("[StepByStepRegistration] Email preparation error:", emailErr);
      }
    } else {
      console.warn("[StepByStepRegistration] No recipient email found for user:", user?.id);
    }
  };

  const displayTotalSteps = 2;
  const displayStep = step === 7 ? 2 : 1;

  return (
    <>
    <Dialog open={!showSuccessModal} onOpenChange={onClose}>
      <DialogContent className="bg-gray-950 border border-gray-800 text-gray-100 max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl p-4 sm:p-5 shadow-2xl">
        <DialogHeader className="pb-2 border-b border-gray-800/80 pt-3">
          <DialogTitle className="text-xl font-bold text-white tracking-wide text-center pt-2 px-8">
            {tournament.title}
          </DialogTitle>
          <div className="flex items-center justify-between mt-3">
            <Badge className="bg-orange-500/10 text-orange-400 border border-orange-500/30 text-xs font-bold px-2.5 py-1 rounded-md">
              Step {displayStep} of {displayTotalSteps}
            </Badge>
            <div className="flex items-center gap-3 text-xs font-bold">
              <div className="flex items-center gap-1.5 text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-md">
                <BHCoinIcon className="w-4 h-4" />
                <span>{coinBalance} BH</span>
              </div>
            </div>
          </div>
        </DialogHeader>

        {error && (
          <Alert className="bg-red-500/10 border-red-500/20">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <AlertDescription className="text-red-400">{error}</AlertDescription>
          </Alert>
        )}

        <AnimatePresence mode="popLayout">
          {/* SOLO - Step 1: Enter IGN */}
          {isSolo && step === 1 && (
            <motion.div
              key="solo-step1"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.08 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900/50 border-orange-500/30">
                <CardContent className="p-6 space-y-4">
                  <Label className="text-lg text-cyan-400">Enter Your In-Game Name</Label>
                  <Input
                    value={currentMember.ign}
                    onChange={(e) => setCurrentMember({ ...currentMember, ign: e.target.value })}
                    placeholder="Your Game IGN"
                    className="bg-gray-800 border-gray-700 text-white text-lg"
                    autoFocus
                  />
                  <p className="text-xs text-gray-500">Minimum 3 characters required</p>
                  <Button onClick={nextStep} className="w-full bg-gradient-to-r from-cyan-500 to-orange-500 hover:opacity-90 text-white font-bold py-6">
                    Continue <ArrowRight className="ml-2 w-5 h-5" />
                  </Button>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* SOLO - Step 2: Enter UID */}
          {isSolo && step === 2 && (
            <motion.div
              key="solo-step2"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900/50 border-orange-500/30">
                <CardContent className="p-6 space-y-4">
                  <Label className="text-lg text-cyan-400">Enter Your Game UID</Label>
                  <Input
                    value={currentMember.uid}
                    onChange={(e) => setCurrentMember({ ...currentMember, uid: e.target.value })}
                    placeholder="Enter numeric UID"
                    type="number"
                    className="bg-gray-800 border-gray-700 text-white text-lg"
                    autoFocus
                  />
                  <p className="text-xs text-gray-500">Numeric UID only</p>
                  <div className="flex gap-3">
                    <Button onClick={() => setStep(1)} variant="outline" className="flex-1 border-gray-700">
                      <ArrowLeft className="mr-2 w-4 h-4" /> Back
                    </Button>
                    <Button onClick={nextStep} className="flex-1 bg-gradient-to-r from-cyan-500 to-orange-500 hover:opacity-90 text-white font-bold">
                      Continue <ArrowRight className="ml-2 w-5 h-5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* SOLO - Step 3: Phone Number */}
          {isSolo && step === 3 && (
            <motion.div
              key="solo-step3-phone"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900/50 border-orange-500/30">
                <CardContent className="p-6 space-y-4">
                  <Label className="text-lg text-cyan-400">Enter Your Mobile Number</Label>
                  <Input
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g., 919876543210"
                    type="tel"
                    maxLength={12}
                    className="bg-gray-800 border-gray-700 text-white text-lg"
                    autoFocus
                  />
                  <p className="text-xs text-gray-500">With country code (e.g., 91 for India)</p>
                  <div className="flex gap-3">
                    <Button onClick={() => setStep(2)} variant="outline" className="flex-1 border-gray-700">
                      <ArrowLeft className="mr-2 w-4 h-4" /> Back
                    </Button>
                    <Button 
                      onClick={() => {
                        if (!phoneNumber || phoneNumber.length < 10) {
                          setError("Enter valid phone number");
                          return;
                        }
                        setError("");
                        setStep(4);
                      }} 
                      className="flex-1 bg-gradient-to-r from-cyan-500 to-orange-500 hover:opacity-90 text-white font-bold"
                    >
                      Continue <ArrowRight className="ml-2 w-5 h-5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* SOLO - Step 4: Choose Time Slot */}
          {isSolo && step === 4 && (
            <SlotPicker key="solo-slot" selectedSlot={selectedSlot} setSelectedSlot={setSelectedSlot} maxSlots={maxSlots} bookedSlots={bookedSlots} setError={setError} onBack={() => setStep(3)} onNext={() => { if (!selectedSlot) { setError("Please select a time slot"); return; } setError(""); setStep(5); }} />
          )}

          {/* SOLO - Step 5: Payment Method (auto-skip if free) */}
          {isSolo && step === 5 && requiredCoins === 0 && (() => { setTimeout(() => { setPaymentMethod("Free"); setStep(6); }, 50); return null; })()}
          {isSolo && step === 5 && requiredCoins > 0 && (
            <motion.div
              key="solo-step5-payment"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900/50 border-orange-500/30">
                <CardContent className="p-6 space-y-4">
                  <Label className="text-lg text-cyan-400">Select Payment Method</Label>
                  <p className="text-sm text-gray-400">Entry Fee: {requiredCoins}</p>
                  
                  <div className="space-y-3">
                    <div
                      onClick={() => coinBalance >= requiredCoins && setPaymentMethod("BH Coin")}
                      className={`p-4 rounded-lg cursor-pointer transition-all border-2 ${
                        paymentMethod === "BH Coin"
                          ? 'bg-yellow-900/50 border-yellow-500'
                          : coinBalance >= requiredCoins
                            ? 'bg-gray-800/50 border-gray-700 hover:border-gray-600'
                            : 'bg-gray-800/30 border-gray-800 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-white font-semibold">BH Coin</p>
                          <p className="text-sm text-gray-400">Balance: {coinBalance}</p>
                        </div>
                        {coinBalance < requiredCoins && (
                          <Badge className="bg-red-500/20 text-red-400">Insufficient</Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <Button onClick={() => setStep(4)} variant="outline" className="flex-1 border-gray-700">
                      <ArrowLeft className="mr-2 w-4 h-4" /> Back
                    </Button>
                    <Button 
                      onClick={() => {
                        if (!paymentMethod) {
                          setError("Select payment method");
                          return;
                        }
                        setError("");
                        setStep(6);
                      }}
                      disabled={!paymentMethod}
                      className="flex-1 bg-gradient-to-r from-cyan-500 to-orange-500 hover:opacity-90 text-white font-bold"
                    >
                      Continue <ArrowRight className="ml-2 w-5 h-5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* SOLO - Step 6: Confirmation */}
          {isSolo && step === 6 && (
            <motion.div
              key="solo-step6"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900/50 border-green-500/30">
                <CardContent className="p-6 space-y-4">
                  <h3 className="text-lg font-bold text-green-400 flex items-center gap-2">
                    <CheckCircle className="w-5 h-5" />
                    Confirm Your Details
                  </h3>
                  <div className="space-y-3 bg-gray-800/50 p-4 rounded-lg">
                    <div>
                      <p className="text-xs text-gray-500">In-Game Name</p>
                      <p className="text-white font-semibold">{teamMembers[0]?.ign}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Game UID</p>
                      <p className="text-cyan-400 font-mono">{teamMembers[0]?.uid}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Phone Number</p>
                      <p className="text-white font-mono">{phoneNumber}</p>
                    </div>
                    <div className="pt-2 border-t border-gray-700">
                      <p className="text-xs text-gray-500">Entry Fee</p>
                      <p className="text-yellow-400 font-bold text-xl">{requiredCoins} BH🪙</p>
                    </div>
                  </div>
                  
                  <div className="flex gap-3 pt-2">
                    <Button onClick={() => setStep(1)} variant="outline" className="flex-1 border-gray-700">
                      <ArrowLeft className="mr-2 w-4 h-4" /> Back
                    </Button>
                    <Button 
                      onClick={handleFinalSubmit} 
                      disabled={submitting}
                      className="flex-1 bg-gradient-to-r from-green-500 to-emerald-500 hover:opacity-90 text-white font-bold"
                    >
                      {submitting ? "Registering..." : "Confirm & Register"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* DUO/SQUAD - Step 1: Official Squad Holographic Entry Pass */}
          {!isSolo && step === 1 && (savedSquads.length > 0 || hasSquadFromUser || squadLoading) && (
            <motion.div
              key="team-step1-readonly"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.08 }}
              className="space-y-4"
            >
              {/* Holographic Entry Pass Card */}
              <div className="relative rounded-2xl bg-gradient-to-b from-gray-900 via-gray-900 to-gray-950 border border-amber-500/40 p-4 shadow-2xl overflow-hidden">
                {/* Background Accent Glow */}
                <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute bottom-0 left-0 w-32 h-32 bg-orange-500/10 rounded-full blur-3xl pointer-events-none" />

                {squadLoading && teamMembers.length === 0 ? (
                  /* Sleek Pulsing Skeleton Loader for Team Data */
                  <div className="space-y-4 animate-pulse">
                    {/* Team Info Banner Skeleton */}
                    <div className="flex items-center gap-3.5 bg-zinc-950/90 p-3.5 rounded-xl border border-white/[0.08]">
                      <div className="w-14 h-14 rounded-xl bg-zinc-900 border border-white/[0.08] shrink-0" />
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="h-5 w-40 bg-zinc-900 rounded-md" />
                        <div className="flex items-center gap-2">
                          <div className="h-4 w-20 bg-zinc-900/70 rounded-md" />
                          <div className="h-4 w-24 bg-zinc-900/70 rounded-md" />
                        </div>
                      </div>
                    </div>

                    {/* Squad Roster Grid Skeleton */}
                    <div className="space-y-2 pt-1">
                      <div className="h-3 w-32 bg-zinc-900/70 rounded" />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {[1, 2, 3, 4].map((i) => (
                          <div key={i} className="h-10 bg-zinc-950/90 border border-white/[0.08] rounded-xl flex items-center justify-between p-2">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-lg bg-zinc-900" />
                              <div className="h-3.5 w-24 bg-zinc-900 rounded" />
                            </div>
                            <div className="h-3 w-16 bg-zinc-900/70 rounded" />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Primary Button Skeleton */}
                    <div className="h-12 w-full bg-amber-500/20 border border-amber-500/40 rounded-xl" />
                  </div>
                ) : (
                  <>
                    {/* Team Info Banner */}
                    <div className="flex items-center gap-3.5 bg-gray-950/90 p-3.5 rounded-xl border border-gray-800 shadow-inner">
                      {teamLogoUrl ? (
                        <img src={teamLogoUrl} alt="Team Logo" className="w-14 h-14 rounded-xl object-cover border-2 border-amber-500/50 flex-shrink-0 shadow-md" onError={(e) => e.target.style.display='none'} />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 border-2 border-amber-400 flex items-center justify-center font-black text-gray-950 text-xl flex-shrink-0 shadow-md">
                          {(teamName || user?.squad_name || user?.team_name || "T").charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-white font-black text-base truncate tracking-wide">{teamName || user?.squad_name || user?.team_name || "Official Squad"}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[10px] font-bold text-gray-300 bg-gray-800 px-2 py-0.5 rounded-md border border-gray-700">
                            {tournament.mode || "Squad"} Mode
                          </span>
                          <span className="text-[10px] font-bold text-orange-400 bg-orange-500/10 px-2 py-0.5 rounded-md border border-orange-500/20">
                            {teamMembers.length} Members
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Squad Roster Grid */}
                    <div className="mt-3.5 space-y-2">
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-1">ACTIVE TEAM MEMBERS</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {teamMembers.map((m, idx) => {
                          const avatarSrc = m.avatar_url || m.avatar || m.dp || m.photoURL || m.photo || m.image || m.logo_url || 
                            ((m.isLeader || idx === 0 || m.uid === (user?.game_uid || user?.game_id || user?.uid) || m.ign === user?.ign) ? (user?.avatar_url || user?.avatar || user?.dp || user?.photoURL) : null);

                          return (
                            <div key={idx} className="flex items-center justify-between p-2 bg-gray-950/70 border border-gray-800/80 rounded-xl text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                {avatarSrc ? (
                                  <img 
                                    src={avatarSrc} 
                                    alt={m.ign} 
                                    className="w-6 h-6 rounded-lg object-cover border border-amber-500/40 shrink-0 shadow-sm" 
                                    onError={(e) => { e.target.style.display = 'none'; }} 
                                  />
                                ) : (
                                  <div className="w-6 h-6 rounded-lg bg-gray-800 border border-gray-700 flex items-center justify-center text-[10px] font-bold text-amber-400 shrink-0">
                                    {m.ign?.charAt(0).toUpperCase() || (idx + 1)}
                                  </div>
                                )}
                                <span className="font-bold text-gray-200 truncate">{m.ign}</span>
                                {(m.isLeader || idx === 0) && (
                                  <span className="text-[9px] font-extrabold text-amber-400 bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.2 rounded-md shrink-0 flex items-center gap-0.5">
                                    👑 IGL
                                  </span>
                                )}
                              </div>
                              <span className="text-gray-400 font-mono text-[10px] shrink-0 ml-1">UID: {m.uid}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>


                    {/* Incomplete Roster Warning Banner */}
                    {!isSolo && teamMembers.length < maxMembers && (
                      <div className="mt-3 p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center justify-between text-xs text-amber-400">
                        <span className="font-bold flex items-center gap-1.5">
                          ⚠️ Team Incomplete ({teamMembers.length}/{maxMembers} Players)
                        </span>
                        <span className="text-[10px] text-gray-300 font-medium bg-gray-900 px-2 py-0.5 rounded border border-gray-700">
                          Need {maxMembers - teamMembers.length} More
                        </span>
                      </div>
                    )}

                    {/* Primary Action Button */}
                    <div className="mt-4">
                      <Button 
                        onClick={() => {
                          if (!isSolo && teamMembers.length < maxMembers) {
                            onClose();
                            window.dispatchEvent(new CustomEvent('openSquadsDrawer'));
                            return;
                          }
                          setError("");
                          setPaymentMethod(requiredCoins === 0 ? "Free" : "BH Coin");
                          setStep(7);
                        }} 
                        className="w-full bg-gradient-to-r from-amber-500 via-orange-500 to-amber-500 hover:opacity-95 text-gray-950 font-black py-5 text-sm rounded-xl shadow-xl shadow-orange-500/20 tracking-wider uppercase transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                      >
                        {!isSolo && teamMembers.length < maxMembers 
                          ? `Add ${maxMembers - teamMembers.length} More Player(s) in My Teams ➔` 
                          : "Proceed to Registration ➔"
                        }
                      </Button>
                    </div>
                  </>
                )}

              </div>
            </motion.div>
          )}

          {/* DUO/SQUAD - Step 1: Redirect to Profile if NO Saved Squad Exists */}
          {!isSolo && step === 1 && !squadLoading && savedSquads.length === 0 && !hasSquadFromUser && (
            <motion.div
              key="team-step1-nosquad"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.15 }}
              className="space-y-4"
            >
              <Card className="bg-gradient-to-b from-gray-900 via-gray-900/95 to-gray-950 border-2 border-amber-500/40 rounded-2xl overflow-hidden shadow-2xl shadow-amber-950/20 relative">
                {/* Background Ambient Glows */}
                <div className="absolute -top-12 -right-12 w-40 h-40 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute -bottom-12 -left-12 w-40 h-40 bg-orange-500/10 rounded-full blur-3xl pointer-events-none" />

                {/* Header Banner */}
                <div className="bg-gray-950/80 px-4 py-3 border-b border-amber-500/20 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <span className="text-amber-400 font-black text-xs uppercase tracking-widest">SQUAD REQUIRED</span>
                  </div>
                  <Badge className="bg-amber-500/10 text-amber-400 border border-amber-500/30 text-[10px] font-bold">
                    Action Needed
                  </Badge>
                </div>

                <CardContent className="p-6 space-y-5 text-center relative z-10">
                  {/* Esports Squad Badge */}
                  <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                    <div className="absolute inset-0 bg-gradient-to-br from-amber-500/20 to-orange-600/20 rounded-2xl rotate-6 animate-pulse" />
                    <div className="relative w-full h-full rounded-2xl bg-gray-900 border-2 border-amber-500/50 flex items-center justify-center text-amber-400 shadow-xl">
                      <Users className="w-10 h-10 text-amber-400 drop-shadow-md" />
                    </div>
                  </div>

                  {/* Professional English Content */}
                  <div className="space-y-2">
                    <h3 className="text-white font-black text-lg tracking-tight">Create Your Official Squad</h3>
                    <p className="text-xs text-gray-300 leading-relaxed max-w-sm mx-auto font-medium">
                      To participate in squad tournaments, you must first set up an official team roster. Head over to <strong className="text-amber-400">Hub ➔ Your Team</strong> to register your team, then return here for instant 1-click entry.
                    </p>

                  </div>

                  {/* Action Buttons */}
                  <div className="pt-2 space-y-2.5">
                    <Button
                      onClick={() => {
                        onClose();
                        window.dispatchEvent(new CustomEvent('openSquadsDrawer'));
                      }}
                      className="w-full bg-gradient-to-r from-amber-500 via-orange-500 to-amber-500 hover:brightness-110 text-gray-950 font-black py-5 text-sm rounded-xl shadow-lg shadow-orange-500/25 tracking-wide uppercase transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                    >
                      Create Official Squad <ArrowRight className="w-4 h-4" />
                    </Button>


                    <Button
                      onClick={onClose}
                      variant="outline"
                      className="w-full border-gray-800 bg-gray-950/60 hover:bg-gray-900 text-gray-400 hover:text-gray-200 text-xs h-10 rounded-xl"
                    >
                      Cancel & Return
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}


          {/* DUO/SQUAD - Step 2: Add Members - registering user is auto team head (member 1) */}
          {!isSolo && step === 2 && (
            <motion.div
              key="team-step2"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900/50 border-orange-500/30">
                <CardContent className="p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <Label className="text-lg text-cyan-400">Add Team Members</Label>
                    <Badge className="bg-purple-500/20 text-purple-400">
                      {teamMembers.length}/{maxMembers} Added
                    </Badge>
                  </div>

                  {/* Already added members */}
                  {teamMembers.length > 0 && (
                    <div className="space-y-2">
                      {teamMembers.map((m, i) => (
                        <div key={i} className="flex items-center justify-between p-3 bg-gray-800/70 rounded-lg border border-green-500/30">
                          <div>
                            <p className="text-white font-semibold">{m.ign}</p>
                            <p className="text-xs text-cyan-400">UID: {m.uid}</p>
                          </div>
                          <CheckCircle className="w-5 h-5 text-green-400" />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add new member */}
                  {teamMembers.length < maxMembers && (
                    <>
                      <div className="space-y-3 p-4 bg-blue-900/20 border border-orange-500/30 rounded-lg">
                        <Label className="text-white">Member {teamMembers.length + 1}</Label>
                        <Input
                          value={currentMember.ign}
                          onChange={(e) => setCurrentMember({ ...currentMember, ign: e.target.value })}
                          placeholder="In-Game Name"
                          className="bg-gray-800 border-gray-700 text-white"
                        />
                        <Input
                          value={currentMember.uid}
                          onChange={(e) => setCurrentMember({ ...currentMember, uid: e.target.value })}
                          placeholder="Game UID (numeric)"
                          type="number"
                          className="bg-gray-800 border-gray-700 text-white"
                        />
                        <Button onClick={addTeamMember} className="w-full bg-orange-600 hover:bg-blue-700">
                          <Plus className="w-4 h-4 mr-2" />
                          Add Member
                        </Button>
                      </div>
                    </>
                  )}

                  <div className="flex gap-3">
                    <Button onClick={() => setStep(1)} variant="outline" className="flex-1 border-gray-700">
                      <ArrowLeft className="mr-2 w-4 h-4" /> Back
                    </Button>
                    {teamMembers.length >= maxMembers && (
                      <Button onClick={() => setStep(3)} className="flex-1 bg-gradient-to-r from-cyan-500 to-orange-500 hover:opacity-90">
                        Continue <ArrowRight className="ml-2 w-5 h-5" />
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* DUO/SQUAD - Step 3: Phone Number */}
          {!isSolo && step === 3 && (
            <motion.div
              key="team-step3-phone"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900/50 border-orange-500/30">
                <CardContent className="p-6 space-y-4">
                  <Label className="text-lg text-cyan-400">Enter Team Leader's Mobile Number</Label>
                  <Input
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g., 919876543210"
                    type="tel"
                    maxLength={12}
                    className="bg-gray-800 border-gray-700 text-white text-lg"
                    autoFocus
                  />
                  <p className="text-xs text-gray-500">With country code for WhatsApp notifications</p>
                  <div className="flex gap-3">
                    <Button onClick={() => setStep(2)} variant="outline" className="flex-1 border-gray-700">
                      <ArrowLeft className="mr-2 w-4 h-4" /> Back
                    </Button>
                    <Button 
                      onClick={() => {
                        if (!phoneNumber || phoneNumber.length < 10) {
                          setError("Enter valid phone number");
                          return;
                        }
                        setError("");
                        setStep(4);
                      }}
                      className="flex-1 bg-gradient-to-r from-cyan-500 to-orange-500 hover:opacity-90 text-white font-bold"
                    >
                      Continue <ArrowRight className="ml-2 w-5 h-5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* DUO/SQUAD - Step 4: Choose Time Slot */}
          {!isSolo && step === 4 && (
            <SlotPicker key="team-slot" selectedSlot={selectedSlot} setSelectedSlot={setSelectedSlot} maxSlots={maxSlots} bookedSlots={bookedSlots} setError={setError} onBack={() => setStep(3)} onNext={() => { if (!selectedSlot) { setError("Please select a time slot"); return; } setError(""); setStep(5); }} />
          )}

          {/* DUO/SQUAD - Step 5: Team Head */}
          {!isSolo && step === 5 && (
            <motion.div
              key="team-step5-autoskip"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
              onAnimationComplete={() => setStep(6)}
            >
              <Card className="bg-gray-900/50 border-yellow-500/30">
                <CardContent className="p-6 text-center">
                  <Crown className="w-10 h-10 text-yellow-400 mx-auto mb-3" />
                  <p className="text-yellow-400 font-bold">You are the Team Head!</p>
                  <p className="text-gray-400 text-sm">The player registering is automatically the Team Head. Proceeding...</p>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* Step 6: Payment Method (BH Coin Only) */}
          {step === 6 && requiredCoins > 0 && (
            <motion.div
              key="step6-payment"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
              className="space-y-4"
            >
              <Card className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden p-4 space-y-4 shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                  <div>
                    <h4 className="text-white font-bold text-base">Select Payment Method</h4>
                    <p className="text-xs text-gray-400">Entry Fee: <span className="text-amber-400 font-bold">{requiredCoins} BH Coins</span></p>
                  </div>
                  <Badge className="bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-bold px-2.5 py-1">
                    {requiredCoins} BH Coins
                  </Badge>
                </div>

                {/* BH Coin Payment Card */}
                <div
                  onClick={() => coinBalance >= requiredCoins && setPaymentMethod("BH Coin")}
                  className={`p-3.5 rounded-xl cursor-pointer transition-all border-2 flex items-center justify-between ${
                    paymentMethod === "BH Coin"
                      ? 'bg-amber-500/10 border-amber-500/80 shadow-md shadow-amber-500/5'
                      : coinBalance >= requiredCoins
                        ? 'bg-gray-950 border-gray-800 hover:border-gray-700'
                        : 'bg-gray-950/40 border-gray-900 opacity-50 cursor-not-allowed'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0">
                      <BHCoinIcon className="w-7 h-7" />
                    </div>
                    <div>
                      <p className="text-white font-bold text-sm flex items-center gap-2">
                        BH Coin Wallet
                        <span className="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.2 rounded font-semibold">Active</span>
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">Available Balance: <strong className="text-amber-400">{coinBalance} BH Coins</strong></p>
                    </div>
                  </div>
                  
                  {coinBalance < requiredCoins ? (
                    <Badge className="bg-red-500/20 text-red-400 border border-red-500/30 text-[10px]">
                      Insufficient
                    </Badge>
                  ) : (
                    <div className="w-5 h-5 rounded-full bg-amber-500 border border-amber-400 flex items-center justify-center text-gray-950 font-black text-xs shrink-0">
                      ✓
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex gap-2.5 pt-1">
                  <Button onClick={() => setStep(1)} variant="outline" className="flex-1 border-gray-700 text-gray-300 text-xs h-10">
                    <ArrowLeft className="mr-1.5 w-3.5 h-3.5" /> Back
                  </Button>
                  <Button 
                    onClick={() => {
                      if (coinBalance < requiredCoins) {
                        setError("Insufficient BH Coin balance");
                        return;
                      }
                      setPaymentMethod("BH Coin");
                      setError("");
                      setStep(7);
                    }}
                    disabled={coinBalance < requiredCoins}
                    className="flex-1 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-500 hover:opacity-90 text-gray-950 font-black text-xs h-10 uppercase tracking-wider shadow-lg shadow-orange-500/20"
                  >
                    Continue ➔
                  </Button>
                </div>
              </Card>
            </motion.div>
          )}

          {/* DUO/SQUAD - Step 7: Final Review */}
          {/* DUO/SQUAD - Step 7: Final Review & Coin Payment */}
          {!isSolo && step === 7 && (
            <motion.div
              key="team-step7"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.08 }}
              className="space-y-3"
            >
              <Card className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden shadow-xl">
                <CardContent className="p-4 space-y-3.5">
                  <h3 className="text-base font-bold text-emerald-400 flex items-center justify-between border-b border-gray-800/80 pb-2">
                    <span className="flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-emerald-400" />
                      {requiredCoins > 0 ? "Payment & Registration Summary" : "Confirm Team Registration"}
                    </span>
                    <Badge className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] uppercase font-bold">
                      Step 2 of 2
                    </Badge>
                  </h3>
                  
                  {/* Team & Roster Summary */}
                  <div className="space-y-2.5 bg-gray-950/80 p-3 rounded-xl border border-gray-800/90 text-xs">
                    <div className="flex items-center gap-3">
                      {teamLogoUrl ? (
                        <img src={teamLogoUrl} alt="Logo" className="w-10 h-10 rounded-lg object-cover border border-amber-500/40 flex-shrink-0" onError={e => e.target.style.display='none'} />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center font-bold text-amber-400 text-sm flex-shrink-0">
                          {teamName.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] text-gray-400 font-medium">Squad Name</p>
                        <p className="text-white font-bold text-sm truncate">{teamName}</p>
                      </div>
                    </div>

                    <div className="border-t border-gray-800/80 pt-2 space-y-1">
                      <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Verified Squad Roster</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {teamMembers.map((m, i) => (
                          <div key={i} className="flex items-center justify-between py-1 px-2 bg-gray-900/60 rounded-md border border-gray-800/60 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-white truncate">{m.ign}</span>
                              {i === teamHeadIndex && (
                                <span className="text-[9px] text-amber-400 font-bold bg-amber-500/20 px-1 py-0.2 rounded shrink-0">
                                  👑 IGL
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-gray-400 font-mono shrink-0">UID: {m.uid}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Agreement Confirmation Checkbox */}
                  <div className="flex items-center gap-2.5 p-3 rounded-xl bg-gray-950/90 border border-gray-800/90 cursor-pointer" onClick={() => setConfirmed(!confirmed)}>
                    <input
                      type="checkbox"
                      id="agree-rules-check"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                      className="w-4 h-4 rounded border-gray-600 bg-gray-800 text-amber-500 focus:ring-0 cursor-pointer shrink-0 accent-amber-500"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <label htmlFor="agree-rules-check" className="text-gray-300 text-[11px] leading-snug cursor-pointer select-none">
                      I agree to the{' '}
                      <span className="text-amber-400 font-semibold underline underline-offset-2" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPolicyDrawer('rules'); }}>Tournament Rules</span>
                      {' '}&{' '}
                      <span className="text-amber-400 font-semibold underline underline-offset-2" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPolicyDrawer('refund'); }}>Refund Policy</span>
                    </label>
                  </div>

                  {/* Full-Screen Policy Drawer */}
                  <AnimatePresence>
                    {policyDrawer && (
                      <motion.div
                        key="policy-drawer"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.1 }}
                        className="fixed inset-0 bg-gray-950 z-[300] flex flex-col h-full w-full overflow-hidden"
                      >
                        {/* Full-Screen Header with Tabs */}
                        <div className="px-5 py-3.5 border-b border-gray-800 bg-gray-900/95 shrink-0 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setPolicyDrawer('rules')}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                policyDrawer === 'rules'
                                  ? 'bg-white text-gray-900 shadow-sm'
                                  : 'text-gray-400 hover:text-white bg-gray-800/60'
                              }`}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Tournament Rules
                            </button>
                            <button
                              onClick={() => setPolicyDrawer('refund')}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                policyDrawer === 'refund'
                                  ? 'bg-white text-gray-900 shadow-sm'
                                  : 'text-gray-400 hover:text-white bg-gray-800/60'
                              }`}
                            >
                              <Ticket className="w-3.5 h-3.5" />
                              Refund Policy
                            </button>
                          </div>
                          <button 
                            onClick={() => setPolicyDrawer(null)} 
                            className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 p-1.5 rounded-full transition-all"
                          >
                            <X className="w-4.5 h-4.5" />
                          </button>
                        </div>

                        {/* Full-Screen Content */}
                        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 text-xs text-gray-300 leading-relaxed max-w-2xl mx-auto w-full">
                          {policyDrawer === 'rules' ? (
                            <div className="space-y-4">
                              {/* Header */}
                              <div className="border-b border-gray-800 pb-3">
                                <h3 className="text-xs sm:text-sm font-bold text-white uppercase tracking-wide mb-1">
                                  BattleHub Tournament Rules & Guidelines
                                </h3>
                                <p className="text-[11px] text-gray-400 leading-relaxed">
                                  Standard esports competition rules, scoring protocol, and player guidelines. All participants must adhere strictly to maintain fair play and competitive integrity.
                                </p>
                              </div>

                              {/* Numbered Sections */}
                              <div className="space-y-3.5">
                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">1. Registration & Eligibility</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Participants must register using accurate player details, including verified In-Game Name (IGN) and Player UID matching their Free Fire profile. Only one verified account per player is permitted. Providing false information or unauthorized substitutions will result in immediate disqualification.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">2. Check-In & Slot Allocation</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    All squad members must be online and ready in the tournament lobby at least 10–15 minutes prior to match start time. Teams must strictly join their designated group and assigned slot number. Taking another squad&apos;s allocated slot or late arrival will result in room expulsion without delay.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">3. Room ID & Password Security</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Match Room ID and Password will be released inside the app 15 minutes before scheduled match time. Room credentials are confidential and intended exclusively for registered participants. Sharing room credentials publicly or with unauthorized outsiders leads to immediate team disqualification and forfeiture of entry fees.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">4. Scoring & Tie-Breakers</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Total score is calculated as: Placement Points + Total Verified Kills. Points table strictly adheres to official BattleHub tournament standards. In case of a tie in points, rankings are decided by: (1) Total Placement Points, (2) Total Kill Points, (3) Highest placement in the final match.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">5. Zero Tolerance Anti-Cheat Policy</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    The use of aim-bots, wall-hacks, config files, modded APKs, third-party script injectors, or macro triggers is strictly forbidden. Emulators (PC/BlueStacks) are banned unless explicitly designated as an Emulator Tournament. Teaming up with opposing squads, match-fixing, or stream-sniping results in permanent account ban and forfeiture of all prizes.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">6. Network & Disconnections</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Participants are solely responsible for their personal device performance, battery, and internet connectivity. Individual player crashes or high ping will not stop or restart a match. A remake will only be ordered if the official game server crashes or a platform-wide issue affects more than 50% of the lobby before the first circle shrinks.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">7. Sportsmanship & Conduct</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    All players must maintain a high standard of sportsmanship and respect toward competitors, tournament organizers, and staff. Toxic language, harassment, hate speech, or abuse in tournament chat will result in immediate disqualification.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">8. Prize Distribution & Verification</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Match scores, kills, and gameplay logs undergo admin verification before prize disbursement. Prizes/coins are credited directly to the winning team leader&apos;s verified wallet within 24 to 48 hours post-tournament review.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">9. Disputes & Administrative Authority</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Any disputes or score objections must be submitted via the Help &amp; Support section within 2 hours of match completion with unedited screen recording or screenshot evidence. The decisions of the BattleHub Head Tournament Administrator are final, conclusive, and binding.
                                  </p>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-4">
                              {/* Header */}
                              <div className="border-b border-gray-800 pb-3">
                                <h3 className="text-xs sm:text-sm font-bold text-white uppercase tracking-wide mb-1">
                                  BattleHub Refund & Cancellation Policy
                                </h3>
                                <p className="text-[11px] text-gray-400 leading-relaxed">
                                  Clear, transparent guidelines regarding tournament fees, cancellations, and wallet transactions.
                                </p>
                              </div>

                              {/* Numbered Sections */}
                              <div className="space-y-3.5">
                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">1. Non-Refundability of Entry Fees</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Once registration is confirmed and slot reserved, entry coins/fees are non-refundable, as tournament slots are strictly limited and committed. No refunds will be granted for missed check-in times, late arrivals, team no-shows, or voluntary withdrawal after registration. Disqualification resulting from rule violations or cheating forfeits all entry fees.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">2. Tournament Cancellation by Management</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    If a tournament is cancelled by BattleHub or the tournament organizer prior to match commencement, 100% of the entry fee will be automatically credited back to your BattleHub wallet instantly.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">3. Rescheduling & Postponement Policy</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    If a tournament is postponed due to official game updates or server maintenance, your team slot will automatically carry over to the rescheduled date. If your team cannot participate on the rescheduled date, you may request a full refund by contacting support before the new check-in window opens.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">4. Server Crashes & Technical Disruptions</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    If a verified official game-server crash or platform outage prevents the fair completion of a tournament, administrators will either schedule a fresh rematch or issue a 100% refund of entry fees. Individual client-side disconnects or high ping do not qualify for refunds.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">5. Payment Deductions & Failed Transactions</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    If coins are deducted from your balance but a slot was not allocated due to network latency, the amount is automatically reconciled and restored to your wallet within 15–30 minutes. In case of duplicate transaction deductions, verified duplicate amounts will be reversed to your wallet immediately upon review.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">6. Disqualification & Fraud Forfeiture</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    Any player or squad found guilty of cheating, hacking, unauthorized third-party tools, account sharing, or match manipulation forfeits both entry fees and prize eligibility with zero entitlement to refund.
                                  </p>
                                </div>

                                <div className="space-y-0.5">
                                  <h4 className="font-bold text-white text-xs">7. Support & Inquiries</h4>
                                  <p className="text-gray-400 leading-relaxed text-[11.5px]">
                                    For payment reconciliation, transaction disputes, or policy queries, contact us 24/7 through the in-app Help &amp; Support center or by emailing <span className="text-white font-mono">contact@battlehub.site</span>. Please provide your Tournament Title, Team Name, and Transaction ID for prompt assistance.
                                  </p>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Full-Screen Footer */}
                        <div className="p-4 border-t border-gray-800 bg-gray-900/90 shrink-0 max-w-2xl mx-auto w-full">
                          <Button 
                            onClick={() => setPolicyDrawer(null)} 
                            className="w-full bg-gray-800 hover:bg-gray-700 text-white font-bold text-xs h-11 rounded-xl uppercase tracking-wider shadow-md"
                          >
                            Close & Return to Registration
                          </Button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Action Buttons */}
                  <div className="flex gap-3 pt-2 mt-1">
                    <Button 
                      onClick={() => setStep(1)} 
                      variant="outline" 
                      className="flex-1 bg-gray-800 hover:bg-gray-700 border-gray-700 text-white font-bold text-xs h-11 rounded-xl transition-all shadow-md"
                    >
                      <ArrowLeft className="mr-1.5 w-4 h-4 text-gray-300" /> Back
                    </Button>
                    <Button 
                      onClick={handleFinalSubmit} 
                      disabled={!confirmed || submitting || (requiredCoins > 0 && coinBalance < requiredCoins)}
                      className={`flex-1 font-black text-xs h-11 rounded-xl uppercase tracking-wider transition-all shadow-lg ${
                        confirmed && (!requiredCoins || coinBalance >= requiredCoins)
                          ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-amber-500 hover:opacity-95 text-gray-950 shadow-orange-500/25'
                          : 'bg-amber-500/30 text-amber-200/60 border border-amber-500/30 cursor-not-allowed'
                      }`}
                    >
                      {submitting ? "Processing..." : requiredCoins > 0 ? `Pay ${requiredCoins} BH🪙 & Confirm` : "Confirm & Register"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        {coinBalance < requiredCoins && (
          <Alert className="bg-orange-600/10 border-orange-600/20">
            <AlertTriangle className="w-4 h-4 text-orange-500" />
            <AlertDescription className="text-orange-500">
              Insufficient balance! Need {requiredCoins} BH Coins
              <Link to={createPageUrl("Wallet")} className="underline ml-1">Add coins</Link>
            </AlertDescription>
          </Alert>
        )}
      </DialogContent>
    </Dialog>

    {showSuccessModal && (
      <div className="fixed inset-0 bg-black/95 flex items-center justify-center z-[200] p-4 overflow-y-auto">
        <AnimatePresence mode="wait">
          {animatingSuccess && (
            /* Phase 1: Original Paytm / PhonePe Style Animated Green Tick with Sound */
            <motion.div
              key="paytm-animation"
              initial={{ scale: 0.75, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ type: "spring", stiffness: 350, damping: 22 }}
              className="flex flex-col items-center justify-center text-center p-8 space-y-4"
            >
              {/* Outer Glowing Green Circle with Ripple */}
              <div className="relative flex items-center justify-center">
                <div className="absolute w-32 h-32 bg-emerald-500/25 rounded-full animate-ping" />
                <motion.div 
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 400, damping: 18, delay: 0.05 }}
                  className="w-24 h-24 bg-gradient-to-tr from-emerald-600 to-green-500 rounded-full flex items-center justify-center shadow-2xl shadow-emerald-500/50 z-10 border-4 border-emerald-300/40"
                >
                  <svg className="w-14 h-14 text-white stroke-current" fill="none" viewBox="0 0 24 24">
                    <motion.path 
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.45, ease: "easeOut", delay: 0.15 }}
                      strokeLinecap="round" 
                      strokeLinejoin="round" 
                      strokeWidth={3.5} 
                      d="M5 13l4 4L19 7" 
                    />
                  </svg>
                </motion.div>
              </div>
              
              <div className="space-y-1 pt-2">
                <h2 className="text-2xl font-black text-white tracking-wide">Payment Successful!</h2>
                <p className="text-emerald-400 font-semibold text-sm">Registration Confirmed 🎉</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    )}
    </>
  );
}
