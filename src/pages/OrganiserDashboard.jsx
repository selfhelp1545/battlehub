import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { User } from "@/entities/User";
import { Tournament } from "@/entities/Tournament";
import { PastTournament } from "@/entities/PastTournament";
import { Registration } from "@/entities/Registration";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Trophy, Users, DollarSign, Key, Award, ShieldCheck, Crown, RefreshCw, PlusCircle, ArrowLeft,
  Sparkles, Zap, LayoutDashboard, ShieldAlert, Megaphone, Layers, Menu, X, ChevronRight, Star, Shield,
  CheckCircle2, Headphones, Settings, ExternalLink, Copy, Check
} from "lucide-react";
import { toast } from "react-hot-toast";
import { formatUserUid } from "@/lib/utils";

import OrganiserOverview from "@/components/organiser/OrganiserOverview";
import CreateTournament from "@/pages/CreateTournament";
import TournamentManagement from "@/components/admin/TournamentManagement";
import OrganiserTournaments from "@/components/organiser/OrganiserTournaments";
import OrganiserRoomCredentials from "@/components/organiser/OrganiserRoomCredentials";
import OrganiserRegistrations from "@/components/organiser/OrganiserRegistrations";
import OrganiserCompletedTournaments, { isTournamentCompleted } from "@/components/organiser/OrganiserCompletedTournaments";
import OrganiserAntiCheat from "@/components/organiser/OrganiserAntiCheat";
import OrganiserSupport from "@/components/organiser/OrganiserSupport";
import OrganiserBracketGenerator from "@/components/organiser/OrganiserBracketGenerator";
import OrganiserEarnings from "@/components/organiser/OrganiserEarnings";
import OrganiserPlayerSupport from "@/components/organiser/OrganiserPlayerSupport";
import OrganiserSettings from "@/components/organiser/OrganiserSettings";
import { SupportTicket } from "@/entities/SupportTicket";
import { verifyOrganiserPass, OFFICIAL_WEBSITE_PASS_URL } from "@/utils/organiserPassManager";
import { IS_STANDARD } from "@/config/appFlavor";
const OrganiserSubscriptionModal = React.lazy(() => import("@/components/organiser/OrganiserSubscriptionModal"));

const ORGANISER_NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { id: "overview", label: "Overview", icon: LayoutDashboard },
    ]
  },
  {
    label: "Operations",
    items: [
      { id: "tournaments", label: "Create Tournament", icon: PlusCircle },
      { id: "active-tournaments", label: "Active Tournaments", icon: Trophy, countKey: "activeTournaments" },
      { id: "registrations", label: "Registered Players", icon: Users, countKey: "registrations" },
      { id: "completed-tournaments", label: "Completed Tournaments", icon: CheckCircle2, countKey: "completedTournaments" },
      { id: "player-support", label: "Player Support", icon: Headphones, countKey: "playerSupport" },
    ]
  },
  {
    label: "Moderation",
    items: [
      { id: "anticheat", label: "Reports & Bans", icon: ShieldAlert },
      { id: "support", label: "Support & Feed", icon: Megaphone },
    ]
  },
  {
    label: "Finance",
    items: [
      { id: "earnings", label: "Revenue & Payouts", icon: DollarSign },
    ]
  },
  {
    label: "Settings",
    items: [
      { id: "org-settings", label: "Organiser Profile", icon: Settings },
    ]
  }
];

export default function OrganiserDashboard({ onClose }) {
  const navigate = useNavigate();
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const handleClose = () => {
    if (onClose) {
      onClose();
    } else if (window.history.state && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate('/profile');
    }
  };

  const [myTournaments, setMyTournaments] = useState([]);
  const [myRegistrations, setMyRegistrations] = useState([]);
  const [playerSupportCount, setPlayerSupportCount] = useState(0);
  const [copiedId, setCopiedId] = useState(false);
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);

  const handleCopyUid = () => {
    const uid = formatUserUid(currentUser);
    if (!uid) return;
    navigator.clipboard?.writeText(uid);
    setCopiedId(true);
    toast.success("BattleHub ID copied to clipboard!");
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleOpenWebsite = () => {
    const uid = formatUserUid(currentUser);
    const targetUrl = uid 
      ? `${OFFICIAL_WEBSITE_PASS_URL}?uid=${encodeURIComponent(uid)}`
      : OFFICIAL_WEBSITE_PASS_URL;
    window.open(targetUrl, "_blank", "noopener,noreferrer");
    toast.info("Opening official pass purchase portal on website...");
  };

  const loadData = async () => {
    try {
      setLoading(true);
      const user = await User.me();
      setCurrentUser(user);

      if (user) {
        // Fetch regular tournaments
        let allTournaments = await Tournament.list("-created_date", 500).catch(() => []);
        if (!allTournaments || allTournaments.length === 0) {
          allTournaments = await Tournament.list("-created_at", 500).catch(() => []);
        }
        if (!allTournaments || allTournaments.length === 0) {
          allTournaments = await Tournament.list(null, 500).catch(() => []);
        }

        // Fetch past tournament archives
        let allPast = await PastTournament.list("-date", 500).catch(() => []);

        const hostTournaments = (allTournaments || []).filter(
          (t) =>
            t.created_by === user.id ||
            t.organiser_id === user.id ||
            t.organizer_id === user.id ||
            t.hosted_by === user.id ||
            user.role === "admin"
        );

        const hostPast = (allPast || []).filter(
          (t) =>
            t.created_by === user.id ||
            t.organiser_id === user.id ||
            t.organizer_id === user.id ||
            t.hosted_by === user.id ||
            user.role === "admin"
        ).map(pt => ({
          ...pt,
          status: "Completed"
        }));

        const tourneyMap = new Map();
        hostTournaments.forEach(t => tourneyMap.set(String(t.id), t));
        hostPast.forEach(pt => {
          const matchKey = String(pt.tournament_id || pt.id);
          if (!tourneyMap.has(matchKey) && !tourneyMap.has(String(pt.id))) {
            tourneyMap.set(String(pt.id), pt);
          }
        });

        const mergedTournaments = Array.from(tourneyMap.values());
        setMyTournaments(mergedTournaments);

        // Fetch registrations for these tournaments (Active + Completed lifetime records)
        const tournamentIdSet = new Set(mergedTournaments.map((t) => String(t.id)));
        if (tournamentIdSet.size > 0) {
          let allRegs = await Registration.list("-created_date", 2000).catch(() => []);
          if (!allRegs || allRegs.length === 0) {
            allRegs = await Registration.list("-created_at", 2000).catch(() => []);
          }
          if (!allRegs || allRegs.length === 0) {
            allRegs = await Registration.list(null, 2000).catch(() => []);
          }

          // Check tombstoned/unregistered teams from localStorage
          const unregRaw = localStorage.getItem('bh_unregistered_teams');
          const unregList = unregRaw ? JSON.parse(unregRaw) : [];

          const filteredRegs = (allRegs || []).filter((r) => {
            if (!r || r.status === "Cancelled" || r.is_cancelled) return false;
            const rTId = String(r.tournament_id || "");
            if (!tournamentIdSet.has(rTId)) return false;

            const rId = String(r.id || r._id || r.registration_id || "");
            const rName = (r.team_name || "").trim().toLowerCase();
            const rIgn = (r.team_leader_ign || "").trim().toLowerCase();
            const rLId = String(r.team_leader_id || r.user_id || "");

            const isTombstoned = unregList.some((t) => {
              if (t.tournamentId && rTId && String(t.tournamentId) !== rTId) return false;
              if (t.regId && rId && t.regId === rId) return true;
              if (t.teamName && rName && t.teamName.toLowerCase() === rName) return true;
              if (t.leaderIgn && rIgn && t.leaderIgn.toLowerCase() === rIgn) return true;
              if (t.leaderId && rLId && t.leaderId === rLId) return true;
              return false;
            });
            return !isTombstoned;
          });

          setMyRegistrations(filteredRegs);
        } else {
          setMyRegistrations([]);
        }

        // Fetch open player support tickets for this organiser's tournaments
        try {
          const tickets = await SupportTicket.filter({ ticket_type: "organiser_support" }).catch(() => []);
          const openSupport = (tickets || []).filter(t => {
            const isMatch = t.organiser_id === user.id || tournamentIdSet.has(String(t.tournament_id)) || user.role === "admin";
            return isMatch && (t.status === "Open" || !t.status);
          });
          setPlayerSupportCount(openSupport.length);
        } catch (e) {
          console.error("Organiser ticket count error:", e);
        }
      }
    } catch (err) {
      console.error("OrganiserDashboard load error:", err);
      toast.error("Failed to load dashboard data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };
  }, []);

  const activeLabel = ORGANISER_NAV_GROUPS.flatMap(g => g.items).find(i => i.id === activeTab)?.label || "Dashboard";

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 text-orange-500 animate-spin" />
          <p className="text-xs text-slate-400 font-medium">Loading Organiser Panel...</p>
        </div>
      </div>
    );
  }

  // Banking-Level Strict Verification Check
  const passVerification = verifyOrganiserPass(currentUser);
  const isOrganiser = passVerification.isValid;

  if (!isOrganiser) {
    return (
      <div className="min-h-screen bg-slate-950 text-white p-6 flex flex-col items-center justify-center text-center space-y-6 relative">
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-5 right-5 w-10 h-10 bg-slate-900 border border-slate-800 hover:bg-slate-800 rounded-xl flex items-center justify-center text-slate-400 hover:text-white transition-all shadow-sm active:scale-95 cursor-pointer"
          title="Exit Organiser Mode"
        >
          <X className="w-5 h-5 text-white" />
        </button>
        <div className="p-4 bg-slate-950 rounded-2xl w-fit mx-auto border border-slate-800">
          <Crown className="w-10 h-10 text-orange-500" />
        </div>

        <div className="space-y-2">
          <Badge className={passVerification.isExpired ? "bg-red-500/10 text-red-400 border border-red-500/30 text-xs px-3 py-1 font-bold" : "bg-orange-500/10 text-orange-400 border border-orange-500/20 text-xs px-3 py-1 font-bold"}>
            {passVerification.isExpired ? "Organiser Pass Expired" : "Organiser Pass Required"}
          </Badge>
          <h1 className="text-2xl sm:text-3xl font-black text-white">
            Organiser Control Center
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
            {passVerification.isExpired 
              ? "Your Organiser Pass has expired. Renew your license on our official website to continue hosting esports tournaments."
              : "Host tournaments for Free Fire, BGMI & COD, collect entry fees, send Room Credentials, declare winners, and earn host revenues."}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-left max-w-2xl w-full">
          <div className="p-4 bg-slate-950/60 border border-slate-800/80 rounded-2xl">
            <Trophy className="w-5 h-5 text-orange-500 mb-2" />
            <h4 className="text-xs font-bold text-white">Host Events</h4>
            <p className="text-[11px] text-slate-400">Custom rules, map & prize pools</p>
          </div>
          <div className="p-4 bg-slate-950/60 border border-slate-800/80 rounded-2xl">
            <Key className="w-5 h-5 text-amber-500 mb-2" />
            <h4 className="text-xs font-bold text-white">Room Key Share</h4>
            <p className="text-[11px] text-slate-400">Distribute Room ID & Pass</p>
          </div>
          <div className="p-4 bg-slate-950/60 border border-slate-800/80 rounded-2xl">
            <DollarSign className="w-5 h-5 text-emerald-500 mb-2" />
            <h4 className="text-xs font-bold text-white">Earn Revenue</h4>
            <p className="text-[11px] text-slate-400">Direct host wallet payouts</p>
          </div>
        </div>

        {/* User BattleHub UID Box */}
        <div className="flex items-center justify-between p-3.5 bg-slate-900 rounded-2xl border border-slate-800 text-left max-w-md w-full">
          <div>
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Your BattleHub ID</span>
            <span className="text-xs sm:text-sm font-mono font-bold text-white">{formatUserUid(currentUser)}</span>
          </div>
          <button
            type="button"
            onClick={handleCopyUid}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-orange-400 border border-orange-500/20 transition-all active:scale-95 cursor-pointer"
          >
            {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId ? "Copied" : "Copy ID"}</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
          {IS_STANDARD ? (
            <Button
              onClick={() => setIsSubscriptionModalOpen(true)}
              className="font-black bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white px-8 py-3.5 text-sm rounded-2xl shadow-lg shadow-orange-600/30 flex items-center gap-2 cursor-pointer"
            >
              Get Organiser Pass
            </Button>
          ) : (
            <Button
              onClick={handleOpenWebsite}
              className="font-black bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white px-8 py-3.5 text-sm rounded-2xl shadow-lg shadow-orange-600/30 flex items-center gap-2 cursor-pointer"
            >
              Buy Pass on Website <ExternalLink className="w-4 h-4" />
            </Button>
          )}

          <Button
            variant="outline"
            onClick={loadData}
            className="border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 font-bold px-5 py-3 text-sm rounded-2xl cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 mr-2" /> Check Status
          </Button>
        </div>
        {IS_STANDARD && (
          <React.Suspense fallback={null}>
            <OrganiserSubscriptionModal
              isOpen={isSubscriptionModalOpen}
              onClose={() => setIsSubscriptionModalOpen(false)}
              currentUser={currentUser}
              onSuccess={loadData}
            />
          </React.Suspense>
        )}
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-slate-950 text-white font-sans flex relative"
    >
      {/* Sidebar Backdrop */}
      {sidebarOpen && (
        <div 
          className="fixed inset-x-0 bottom-0 bg-black/80 z-40 transition-opacity duration-300 backdrop-blur-sm"
          style={{ top: "env(safe-area-inset-top, 0px)" }}
          onClick={() => setSidebarOpen(false)} 
        />
      )}

      {/* Sidebar Navigation Drawer */}
      <aside 
        className={`
          fixed left-0 w-72 bg-slate-900 border-r border-slate-800 z-50 flex flex-col shadow-2xl
          transform transition-transform duration-300 ease-in-out shrink-0
          ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
        style={{
          top: "env(safe-area-inset-top, 0px)",
          height: "calc(100dvh - 4rem - env(safe-area-inset-top, 0px))"
        }}
      >
        {/* Sidebar Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-gradient-to-br from-orange-600 to-red-600 rounded-lg flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <p className="text-white font-bold text-sm leading-tight">Organiser Panel</p>
              <p className="text-orange-500 text-[10px] font-semibold tracking-wider uppercase">Control Center</p>
            </div>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Organiser Quick Stats Box */}
        <div className="px-3 py-3 border-b border-slate-800">
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5 text-center">
              <p className="text-[10px] text-slate-400 uppercase font-bold">Hosted</p>
              <p className="text-sm font-black text-orange-400">{myTournaments.length}</p>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5 text-center">
              <p className="text-[10px] text-slate-400 uppercase font-bold">Teams</p>
              <p className="text-sm font-black text-cyan-400">{myRegistrations.length}</p>
            </div>
          </div>
        </div>

        {/* Navigation Group Items */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {ORGANISER_NAV_GROUPS.map((group, idx) => (
            <div key={idx} className="space-y-1">
              <p className="px-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                {group.label}
              </p>
              {group.items.map((item) => {
                const IconComponent = item.icon;
                const isActive = activeTab === item.id;
                const activeTournamentsCount = myTournaments.filter(t => !isTournamentCompleted(t) && t.status !== "Cancelled").length;
                const completedTournamentsCount = myTournaments.filter(isTournamentCompleted).length;
                const countVal = item.countKey === "activeTournaments" ? activeTournamentsCount : item.countKey === "completedTournaments" ? completedTournamentsCount : item.countKey === "tournaments" ? myTournaments.length : item.countKey === "registrations" ? myRegistrations.length : item.countKey === "playerSupport" ? playerSupportCount : null;

                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`
                      w-full flex items-center justify-between px-3 py-2.5 rounded-xl font-semibold text-xs transition-all duration-200
                      ${isActive
                        ? 'bg-gradient-to-r from-orange-600 to-amber-600 text-white shadow-md shadow-orange-600/20 font-bold'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                      }
                    `}
                  >
                    <div className="flex items-center gap-2.5">
                      <IconComponent className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                      <span>{item.label}</span>
                    </div>
                    {countVal !== null && countVal > 0 && (
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-extrabold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-orange-400 border border-slate-700'
                      }`}>
                        {countVal}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Organiser Tier Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/80 space-y-2">
          <div className="flex items-center justify-between p-2.5 bg-slate-900 rounded-xl border border-slate-800">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-400" />
              <div>
                <p className="text-xs font-bold text-white leading-tight">
                  {passVerification.planName || "Organiser Pass"}
                </p>
                <p className="text-[10px] text-emerald-400 font-semibold">{passVerification.daysLeft} Days Validity Left</p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={handleOpenWebsite}
              className="text-[10px] bg-slate-800 hover:bg-slate-700 text-orange-400 border border-orange-500/30 px-2 py-1 h-auto rounded-lg flex items-center gap-1 cursor-pointer"
            >
              Renew <ExternalLink className="w-2.5 h-2.5" />
            </Button>
          </div>

          {/* Exit Organiser Dashboard Button */}
          <button
            type="button"
            onClick={handleClose}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 border border-red-500/20 text-xs font-bold transition-all active:scale-98 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Exit Organiser Dashboard</span>
          </button>
        </div>
      </aside>

      {/* Main Right Content Panel */}
      <div 
        className="flex-1 flex flex-col min-w-0 overflow-hidden"
        style={{
          height: "calc(100dvh - 4rem - env(safe-area-inset-top, 0px))"
        }}
      >
        {/* Top Header Bar (Pinned cleanly below main app header) */}
        <header className="sticky top-0 z-20 bg-slate-950/95 backdrop-blur-xl border-b border-slate-800 px-4 py-3 flex items-center justify-between shadow-md shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(prev => !prev)}
              className="w-9 h-9 bg-slate-900 border border-slate-800 hover:bg-slate-800 rounded-xl flex items-center justify-center text-slate-300 transition-all shadow-sm active:scale-95 shrink-0"
              title="Toggle Sidebar Menu"
            >
              <Menu className="w-4 h-4 text-white" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-sm sm:text-base font-black text-white tracking-tight truncate">
                {activeTab === "support" ? "Player Support Center" : activeLabel}
              </h1>
              {activeTab === "support" && playerSupportCount > 0 && (
                <span className="text-[10px] font-mono font-bold bg-orange-500/10 text-orange-400 border border-orange-500/20 px-2 py-0.5 rounded-full shrink-0">
                  {playerSupportCount} Open
                </span>
              )}
            </div>
          </div>

          {/* Right Action: Cut / Exit Button */}
          <button
            type="button"
            onClick={handleClose}
            className="flex items-center justify-center w-9 h-9 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 border border-red-500/20 transition-all active:scale-95 shadow-sm cursor-pointer shrink-0"
            title="Exit Organiser Mode"
            aria-label="Exit Organiser Mode"
          >
            <X className="w-4 h-4 text-red-400" />
          </button>
        </header>

        {/* Active Tab View Rendering */}
        <div className={`flex-1 min-h-0 ${
          activeTab === "registrations"
            ? "overflow-hidden flex flex-col p-2.5 sm:p-4"
            : "overflow-y-auto overscroll-contain p-4 sm:p-8 space-y-6 pb-24"
        }`}>
          {activeTab === "overview" && (
            <OrganiserOverview
              currentUser={currentUser}
              myTournaments={myTournaments}
              myRegistrations={myRegistrations}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenUpgrade={handleOpenWebsite}
            />
          )}

          {activeTab === "tournaments" && (
            <CreateTournament
              currentUser={currentUser}
              isEmbedded={true}
              onBack={() => setActiveTab("overview")}
              onCreated={() => {
                loadData();
                setActiveTab("active-tournaments");
              }}
            />
          )}

          {(activeTab === "active-tournaments" || activeTab === "room") && (
            <TournamentManagement
              tournaments={myTournaments.filter(t => t.status !== "Completed" && t.status !== "Cancelled")}
              onUpdate={loadData}
              hideSendPrize={true}
              isOrganiser={true}
            />
          )}

          {activeTab === "registrations" && (
            <OrganiserRegistrations
              currentUser={currentUser}
              myTournaments={myTournaments}
              myRegistrations={myRegistrations}
              refreshData={loadData}
            />
          )}

          {(activeTab === "completed-tournaments" || activeTab === "results") && (
            <OrganiserCompletedTournaments
              currentUser={currentUser}
              myTournaments={myTournaments}
              refreshData={loadData}
            />
          )}

          {(activeTab === "player-support" || activeTab === "bracket") && (
            <OrganiserPlayerSupport
              currentUser={currentUser}
              myTournaments={myTournaments}
              refreshData={loadData}
            />
          )}

          {activeTab === "anticheat" && (
            <OrganiserAntiCheat
              currentUser={currentUser}
              myTournaments={myTournaments}
            />
          )}

          {activeTab === "support" && (
            <OrganiserSupport
              currentUser={currentUser}
            />
          )}

          {activeTab === "earnings" && (
            <OrganiserEarnings
              currentUser={currentUser}
              myTournaments={myTournaments}
              myRegistrations={myRegistrations}
            />
          )}

          {activeTab === "org-settings" && (
            <OrganiserSettings
              currentUser={currentUser}
              refreshData={loadData}
            />
          )}
        </div>
      </div>
    </div>
  );
}
