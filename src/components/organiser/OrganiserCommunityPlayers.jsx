import { supabase } from "@/lib/supabaseClient";
import React, { useState, useMemo, useEffect } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Search,
  Users,
  Trophy,
  Copy,
  Check,
  TrendingUp,
  DollarSign,
  ChevronLeft,
  ChevronRight,
  Swords,
  Calendar,
  Sparkles,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { User } from "@/entities/User";

const PAGE_SIZE = 100;

export default function OrganiserCommunityPlayers({
  currentUser,
  myTournaments = [],
  myRegistrations = [],
  refreshData,
}) {
  // Navigation / Selection State
  // selectedTournamentId: null = Tournament Selection screen | "all" = All tournaments | string = Specific tournament
  const [selectedTournamentId, setSelectedTournamentId] = useState(null);
  const [tournamentSearch, setTournamentSearch] = useState("");
  const [tournamentStatusFilter, setTournamentStatusFilter] = useState("all"); // 'all' | 'active' | 'completed'

  // Player Filter State (inside a tournament)
  const [searchTerm, setSearchTerm] = useState("");
  const [tierFilter, setTierFilter] = useState("all"); // 'all' | 'repeat' | 'firsttimer'
  const [modeFilter, setModeFilter] = useState("all"); // 'all' | 'solo' | 'duo' | 'squad'
  const [selectedPlayer, setSelectedPlayer] = useState(null); // For Match History Dialog
  const [copiedUid, setCopiedUid] = useState(null);
  const [avatarsMap, setAvatarsMap] = useState({});
  const [currentPage, setCurrentPage] = useState(1);

  // 1. Build a fast lookup map for tournaments
  const tournamentsMap = useMemo(() => {
    const map = new Map();
    (myTournaments || []).forEach((t) => {
      if (t?.id) {
        map.set(String(t.id), t);
      }
    });
    return map;
  }, [myTournaments]);

  // 2. Aggregate all registrations into unique player profiles across all events
  const { playersList, playerMapLookup } = useMemo(() => {
    const playerMap = new Map();

    (myRegistrations || []).forEach((reg) => {
      const tourney = tournamentsMap.get(String(reg.tournament_id)) || null;
      const entryFee = Number(tourney?.entry_fee ?? reg.entry_fee ?? reg.amount_paid ?? 0) || 0;
      const gameType = tourney?.game || "Battle Royale";
      const matchMode = (tourney?.mode || tourney?.format || tourney?.match_type || "Squad").trim();
      const regDate = reg.created_date || reg.created_at || tourney?.created_date || null;

      // Helper to process player identity
      const processPlayer = (ign, uid, userId, avatarUrl, realName, isLeader) => {
        const cleanIgn = (ign || "Player").trim();
        const cleanUid = String(uid || "").trim();
        const key = cleanUid || userId || cleanIgn.toLowerCase();

        if (!key) return;

        if (!playerMap.has(key)) {
          playerMap.set(key, {
            id: key,
            userId: userId || null,
            ign: cleanIgn,
            realName: realName || "",
            uid: cleanUid,
            avatarUrl: avatarUrl || "",
            tournaments: [],
            totalSpent: 0,
            modes: { Solo: 0, Duo: 0, Squad: 0, Other: 0 },
            games: {},
            firstSeen: regDate,
            lastSeen: regDate,
            winsCount: 0,
          });
        }

        const p = playerMap.get(key);

        if (cleanIgn && cleanIgn !== "Player") p.ign = cleanIgn;
        if (cleanUid && !p.uid) p.uid = cleanUid;
        if (avatarUrl && !p.avatarUrl) p.avatarUrl = avatarUrl;
        if (realName && !p.realName) p.realName = realName;

        // Prevent duplicate tournament entries for the same registration
        const alreadyAdded = p.tournaments.some(
          (tItem) => String(tItem.tournament?.id || tItem.reg?.id) === String(tourney?.id || reg.id)
        );

        if (!alreadyAdded) {
          let wonPrize = null;
          if (tourney?.winners) {
            const w = tourney.winners;
            const checkName = (name) =>
              name && (name.toLowerCase() === cleanIgn.toLowerCase() || (reg.team_name && name.toLowerCase() === reg.team_name.toLowerCase()));
            if (checkName(w.first)) wonPrize = "1st Place 🏆";
            else if (checkName(w.second)) wonPrize = "2nd Place 🥈";
            else if (checkName(w.third)) wonPrize = "3rd Place 🥉";
          }

          if (wonPrize) p.winsCount += 1;

          p.tournaments.push({
            tournament: tourney,
            reg,
            isLeader,
            entryFee,
            matchMode,
            gameType,
            date: regDate,
            wonPrize,
          });

          p.totalSpent += entryFee;

          const normMode = matchMode.toLowerCase();
          if (normMode.includes("solo")) p.modes.Solo += 1;
          else if (normMode.includes("duo")) p.modes.Duo += 1;
          else p.modes.Squad += 1;

          p.games[gameType] = (p.games[gameType] || 0) + 1;

          if (regDate) {
            if (!p.firstSeen || new Date(regDate) < new Date(p.firstSeen)) p.firstSeen = regDate;
            if (!p.lastSeen || new Date(regDate) > new Date(p.lastSeen)) p.lastSeen = regDate;
          }
        }
      };

      // Process Leader
      const leaderIgn = reg.team_leader_ign || reg.player_name || reg.leader_name || reg.team_name;
      const leaderUid = reg.team_leader_uid || reg.game_uid || reg.uid;
      const leaderUserId = reg.team_leader_id || reg.user_id;
      const leaderAvatar = reg.avatar_url || reg.team_logo_url;
      const leaderRealName = reg.player_name || reg.leader_name;

      processPlayer(leaderIgn, leaderUid, leaderUserId, leaderAvatar, leaderRealName, true);

      // Process Squad Members
      if (Array.isArray(reg.team_members)) {
        reg.team_members.forEach((m) => {
          processPlayer(m.ign, m.uid, m.userId || m.user_id || m.id, m.avatar_url, m.name, false);
        });
      }
    });

    // Compute Loyalty Tiers and metrics
    const result = Array.from(playerMap.values()).map((p) => {
      const matchCount = p.tournaments.length;

      let loyaltyTier = "firsttimer";
      let loyaltyLabel = "First-Timer";
      let loyaltyBadgeClass = "bg-slate-800 text-slate-400 border border-slate-700/70";

      if (matchCount >= 2) {
        loyaltyTier = "repeat";
        loyaltyLabel = "Repeat Player";
        loyaltyBadgeClass = "bg-amber-500/10 text-amber-400 border border-amber-500/25 font-bold";
      }

      const { Solo, Duo, Squad } = p.modes;
      let preferredMode = "Squad";
      if (Solo > Squad && Solo >= Duo) preferredMode = "Solo";
      else if (Duo > Squad && Duo > Solo) preferredMode = "Duo";

      return {
        ...p,
        matchCount,
        loyaltyTier,
        loyaltyLabel,
        loyaltyBadgeClass,
        preferredMode,
      };
    });

    // Map for O(1) key lookup
    const lookup = new Map();
    result.forEach((p) => {
      if (p.uid) lookup.set(p.uid.toLowerCase(), p);
      if (p.userId) lookup.set(String(p.userId).toLowerCase(), p);
      if (p.ign) lookup.set(p.ign.toLowerCase(), p);
    });

    return { playersList: result, playerMapLookup: lookup };
  }, [myRegistrations, tournamentsMap]);

  // 3. Group registrations by tournament_id for tournament-level metrics
  const tournamentStatsMap = useMemo(() => {
    const map = new Map();
    (myRegistrations || []).forEach((reg) => {
      const tId = String(reg.tournament_id || "");
      if (!tId) return;
      if (!map.has(tId)) {
        map.set(tId, {
          regCount: 0,
          playerKeys: new Set(),
          regs: [],
        });
      }
      const data = map.get(tId);
      data.regCount += 1;
      data.regs.push(reg);

      const leaderKey = String(reg.team_leader_uid || reg.game_uid || reg.team_leader_id || reg.user_id || reg.team_leader_ign || "").trim().toLowerCase();
      if (leaderKey) data.playerKeys.add(leaderKey);

      if (Array.isArray(reg.team_members)) {
        reg.team_members.forEach((m) => {
          const mKey = String(m.uid || m.userId || m.user_id || m.id || m.ign || "").trim().toLowerCase();
          if (mKey) data.playerKeys.add(mKey);
        });
      }
    });
    return map;
  }, [myRegistrations]);

  // 4. Build Enriched Tournaments List
  const enrichedTournaments = useMemo(() => {
    const allTMap = new Map();

    (myTournaments || []).forEach((t) => {
      if (t?.id) {
        allTMap.set(String(t.id), t);
      }
    });

    // Include any tournament_id from registrations not already in myTournaments
    tournamentStatsMap.forEach((stats, tId) => {
      if (!allTMap.has(tId)) {
        allTMap.set(tId, {
          id: tId,
          title: `Tournament #${tId}`,
          game: "Battle Royale",
          mode: "Squad",
          status: "Completed",
        });
      }
    });

    const list = Array.from(allTMap.values()).map((t) => {
      const tId = String(t.id);
      const stats = tournamentStatsMap.get(tId);
      const playerCount = stats ? stats.playerKeys.size : (Number(t.joined_teams || t.current_teams || 0) * (t.mode?.toLowerCase() === "solo" ? 1 : 4) || 0);
      const regCount = stats ? stats.regCount : Number(t.joined_teams || t.current_teams || 0);

      // Count repeat players in this tournament
      let repeatCount = 0;
      if (stats) {
        stats.playerKeys.forEach((key) => {
          const p = playerMapLookup.get(key);
          if (p && p.matchCount >= 2) {
            repeatCount += 1;
          }
        });
      }

      const entryFee = Number(t.entry_fee || 0);
      const totalFeesCollected = entryFee * (regCount || 0);

      return {
        ...t,
        playerCount,
        regCount,
        repeatCount,
        totalFeesCollected,
      };
    });

    // Sort: newest first
    return list.sort((a, b) => {
      const dateA = a.date || a.match_time || a.start_time || a.created_date ? new Date(a.date || a.match_time || a.start_time || a.created_date).getTime() : 0;
      const dateB = b.date || b.match_time || b.start_time || b.created_date ? new Date(b.date || b.match_time || b.start_time || b.created_date).getTime() : 0;
      return dateB - dateA || Number(b.id || 0) - Number(a.id || 0);
    });
  }, [myTournaments, tournamentStatsMap, playerMapLookup]);

  // 5. Filter Tournaments for the selection screen
  const filteredTournaments = useMemo(() => {
    return enrichedTournaments.filter((t) => {
      if (tournamentSearch.trim()) {
        const q = tournamentSearch.toLowerCase();
        const matchesTitle = (t.title || "").toLowerCase().includes(q);
        const matchesGame = (t.game || "").toLowerCase().includes(q);
        const matchesId = String(t.id).includes(q);
        if (!matchesTitle && !matchesGame && !matchesId) return false;
      }

      if (tournamentStatusFilter === "active") {
        return t.status === "Upcoming" || t.status === "Open" || t.status === "Ongoing";
      }
      if (tournamentStatusFilter === "completed") {
        return t.status === "Completed" || !t.status;
      }

      return true;
    });
  }, [enrichedTournaments, tournamentSearch, tournamentStatusFilter]);

  // 6. Selected Tournament object
  const currentTournament = useMemo(() => {
    if (!selectedTournamentId) return null;
    if (selectedTournamentId === "all") {
      return {
        id: "all",
        title: "All Tournaments (Combined Community)",
        game: "All Games",
        mode: "All Formats",
        status: "All",
        playerCount: playersList.length,
      };
    }
    return enrichedTournaments.find((t) => String(t.id) === String(selectedTournamentId)) || null;
  }, [selectedTournamentId, enrichedTournaments, playersList]);

  // 7. Players of the selected tournament
  const tournamentPlayers = useMemo(() => {
    if (!selectedTournamentId) return [];

    if (selectedTournamentId === "all") {
      return playersList;
    }

    return playersList.filter((p) =>
      p.tournaments.some((tItem) => String(tItem.tournament?.id || tItem.reg?.tournament_id) === String(selectedTournamentId))
    );
  }, [selectedTournamentId, playersList]);

  // 8. Stats for the selected tournament
  const selectedTournamentStats = useMemo(() => {
    const totalPlayers = tournamentPlayers.length;
    const repeatPlayers = tournamentPlayers.filter((p) => p.matchCount >= 2).length;
    const repeatRate = totalPlayers > 0 ? Math.round((repeatPlayers / totalPlayers) * 100) : 0;

    let totalFees = 0;
    if (selectedTournamentId === "all") {
      totalFees = playersList.reduce((sum, p) => sum + p.totalSpent, 0);
    } else {
      totalFees = tournamentPlayers.reduce((sum, p) => {
        const item = p.tournaments.find((t) => String(t.tournament?.id || t.reg?.tournament_id) === String(selectedTournamentId));
        return sum + (item?.entryFee || 0);
      }, 0);
    }

    return {
      totalPlayers,
      repeatPlayers,
      repeatRate,
      totalFees,
    };
  }, [tournamentPlayers, selectedTournamentId, playersList]);

  // 9. Filter players inside the selected tournament
  const filteredPlayers = useMemo(() => {
    return tournamentPlayers
      .filter((p) => {
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          const matchesIgn = p.ign.toLowerCase().includes(q);
          const matchesUid = p.uid.toLowerCase().includes(q);
          const matchesReal = p.realName.toLowerCase().includes(q);
          if (!matchesIgn && !matchesUid && !matchesReal) return false;
        }

        if (tierFilter !== "all" && p.loyaltyTier !== tierFilter) {
          return false;
        }

        if (modeFilter !== "all" && p.preferredMode.toLowerCase() !== modeFilter.toLowerCase()) {
          return false;
        }

        return true;
      })
      .sort((a, b) => b.matchCount - a.matchCount || b.totalSpent - a.totalSpent);
  }, [tournamentPlayers, searchTerm, tierFilter, modeFilter]);

  // Reset pagination on filter or tournament change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedTournamentId, searchTerm, tierFilter, modeFilter]);

  // Pagination: 100 players per page
  const totalPages = Math.ceil(filteredPlayers.length / PAGE_SIZE) || 1;
  const paginatedPlayers = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredPlayers.slice(start, start + PAGE_SIZE);
  }, [filteredPlayers, currentPage]);

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    const anchor = document.getElementById("community-player-list-anchor");
    if (anchor) {
      anchor.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Lazy-load avatars only for active 100 players
  useEffect(() => {
    const fetchAvatars = async () => {
      const needed = paginatedPlayers.filter((p) => p.userId && !p.avatarUrl && !avatarsMap[p.userId]);
      if (needed.length === 0) return;

      const newMap = {};
      await Promise.all(
        needed.slice(0, 25).map(async (p) => {
          try {
            const u = await User.get(p.userId);
            if (u?.avatar_url) newMap[p.userId] = u.avatar_url;
            else if (u?.profile_image) newMap[p.userId] = u.profile_image;
          } catch (e) {}
        })
      );

      if (Object.keys(newMap).length > 0) {
        setAvatarsMap((prev) => ({ ...prev, ...newMap }));
      }
    };

    fetchAvatars();
  }, [paginatedPlayers]);

  const handleCopyUid = (uid) => {
    if (!uid) return;
    navigator.clipboard.writeText(uid);
    setCopiedUid(uid);
    toast.success("Game UID copied to clipboard! 📋");
    setTimeout(() => setCopiedUid(null), 2000);
  };

  // ==========================================
  // VIEW 1: TOURNAMENT SELECTION SCREEN (Pahle tournament choose kare)
  // ==========================================
  if (!selectedTournamentId) {
    const activeCount = enrichedTournaments.filter((t) => t.status === "Upcoming" || t.status === "Open" || t.status === "Ongoing").length;
    const completedCount = enrichedTournaments.filter((t) => t.status === "Completed" || !t.status).length;

    return (
      <div className="flex-1 min-h-0 flex flex-col max-w-5xl w-full mx-auto pb-10 space-y-3.5">
        {/* Top Header & Search Bar */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2 tracking-tight">
                <span>Select Tournament</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  {enrichedTournaments.length} events
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Choose a tournament below to view its registered players & community stats.
              </p>
            </div>

            {/* Quick Option to view all combined players */}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSelectedTournamentId("all");
                setCurrentPage(1);
              }}
              className="h-8 px-3 bg-slate-900/90 hover:bg-slate-800 text-slate-200 hover:text-white text-xs font-bold rounded-xl border border-slate-800 hover:border-slate-700 flex items-center gap-1.5 shrink-0 transition-all shadow-sm"
              title="View all players across all tournaments"
            >
              <Users className="w-3.5 h-3.5 text-orange-400" />
              <span>All Players ({playersList.length})</span>
            </Button>
          </div>

          {/* Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search tournament by title, game, or ID..."
              value={tournamentSearch}
              onChange={(e) => setTournamentSearch(e.target.value)}
              className="pl-9 pr-8 bg-slate-900/90 border-slate-800/90 text-xs text-white rounded-xl h-10 focus:border-orange-500/60 focus:ring-1 focus:ring-orange-500/20"
            />
            {tournamentSearch && (
              <button
                onClick={() => setTournamentSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
              >
                ✕
              </button>
            )}
          </div>

          {/* Status Filter Pills - Professional Esports Theme */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setTournamentStatusFilter("all")}
              className={`h-7 px-3.5 text-xs rounded-xl font-bold transition-all ${
                tournamentStatusFilter === "all"
                  ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                  : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
              }`}
            >
              All ({enrichedTournaments.length})
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setTournamentStatusFilter(tournamentStatusFilter === "active" ? "all" : "active")}
              className={`h-7 px-3.5 text-xs rounded-xl font-bold transition-all ${
                tournamentStatusFilter === "active"
                  ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                  : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
              }`}
            >
              Active ({activeCount})
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setTournamentStatusFilter(tournamentStatusFilter === "completed" ? "all" : "completed")}
              className={`h-7 px-3.5 text-xs rounded-xl font-bold transition-all ${
                tournamentStatusFilter === "completed"
                  ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                  : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
              }`}
            >
              Completed ({completedCount})
            </Button>
          </div>
        </div>

        {/* Tournaments List */}
        {filteredTournaments.length === 0 ? (
          <div className="p-12 text-center bg-slate-900/40 border border-slate-800/80 rounded-2xl">
            <Trophy className="w-10 h-10 text-slate-600 mx-auto mb-3" />
            <h4 className="text-sm font-bold text-white">No tournaments found</h4>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              {tournamentSearch
                ? "No tournament matches your search term."
                : "Create a tournament to start managing registered players."}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredTournaments.map((t) => {
              const formattedDate = t.date || t.match_time || t.start_time || t.created_date
                ? new Date(t.date || t.match_time || t.start_time || t.created_date).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : "Match Event";

              const isCompleted = t.status === "Completed" || !t.status;
              const isActive = t.status === "Upcoming" || t.status === "Open" || t.status === "Ongoing";

              return (
                <div
                  key={t.id}
                  onClick={() => {
                    setSelectedTournamentId(String(t.id));
                    setCurrentPage(1);
                  }}
                  className="p-3.5 bg-slate-900/80 hover:bg-slate-800/60 border border-slate-800/90 hover:border-orange-500/40 rounded-2xl transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 group shadow-sm hover:shadow-md"
                >
                  {/* Left: Trophy Icon + Tournament Info */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center shrink-0 group-hover:scale-105 group-hover:bg-orange-500/15 group-hover:border-orange-500/40 transition-all">
                      <Trophy className="w-5 h-5 text-orange-400" />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-black text-white group-hover:text-orange-400 transition-colors truncate">
                          {t.title || t.name || `Tournament #${t.id}`}
                        </span>

                        {/* Status Badge */}
                        {isCompleted ? (
                          <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            Completed
                          </span>
                        ) : isActive ? (
                          <span className="bg-orange-500/10 text-orange-400 border border-orange-500/20 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            {t.status || "Upcoming"}
                          </span>
                        ) : (
                          <span className="bg-slate-800 text-slate-400 border border-slate-700/80 text-[10px] font-medium px-2 py-0.5 rounded-full">
                            {t.status || "Closed"}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1 flex-wrap">
                        <span className="text-slate-300 font-medium">
                          {t.game || "Battle Royale"} • {t.mode || t.format || "Squad"}
                        </span>
                        <span className="text-slate-600">•</span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-500" />
                          {formattedDate}
                        </span>
                        <span className="text-slate-600">•</span>
                        <span className="font-semibold text-white bg-slate-800/90 border border-slate-700/60 px-2 py-0.5 rounded-md">
                          ₹{t.entry_fee || 0} Fee
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Player Counts & Arrow */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-slate-800/60 shrink-0">
                    <div className="text-left sm:text-right px-3 py-1.5 rounded-xl bg-slate-950/60 border border-slate-800/80 group-hover:border-slate-700 transition-colors">
                      <div className="text-xs font-black text-white flex items-center gap-1.5 sm:justify-end">
                        <Users className="w-3.5 h-3.5 text-orange-400" />
                        <span>{t.playerCount} Players</span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                        {t.repeatCount > 0 ? (
                          <span className="text-amber-400 font-semibold">{t.repeatCount} Repeat Players</span>
                        ) : (
                          <span>First-time attendees</span>
                        )}
                      </div>
                    </div>

                    <div className="w-8 h-8 rounded-xl bg-slate-800/80 border border-slate-700/60 group-hover:bg-orange-500/10 group-hover:border-orange-500/30 group-hover:text-orange-400 flex items-center justify-center text-slate-400 transition-all">
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // VIEW 2: PLAYERS LIST FOR SELECTED TOURNAMENT
  // ==========================================
  const selectedTourneyDate = currentTournament?.date || currentTournament?.match_time || currentTournament?.start_time || currentTournament?.created_date
    ? new Date(currentTournament.date || currentTournament.match_time || currentTournament.start_time || currentTournament.created_date).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col max-w-5xl w-full mx-auto pb-10 space-y-3.5">
      {/* 1. TOP NAV & TOURNAMENT SWITCHER */}
      <div className="flex items-center justify-between gap-2 pb-1">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setSelectedTournamentId(null);
            setCurrentPage(1);
            setSearchTerm("");
          }}
          className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-slate-200 hover:text-white text-xs font-bold rounded-xl flex items-center gap-1.5 border border-slate-800 hover:border-slate-700 shadow-sm transition-all"
        >
          <ChevronLeft className="w-4 h-4 text-orange-400" />
          <span>Back to Tournaments</span>
        </Button>

        {/* Quick Tournament Switcher dropdown */}
        <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-xl px-2.5 h-8 text-xs text-slate-300 max-w-[280px]">
          <select
            value={selectedTournamentId}
            onChange={(e) => {
              setSelectedTournamentId(e.target.value);
              setCurrentPage(1);
              setSearchTerm("");
            }}
            className="bg-transparent border-none text-xs text-white focus:outline-none cursor-pointer truncate w-full"
          >
            <option value="all" className="bg-slate-900 text-white">
              All Tournaments ({playersList.length} Players)
            </option>
            {enrichedTournaments.map((t) => (
              <option key={t.id} value={String(t.id)} className="bg-slate-900 text-white">
                {t.title || `Tournament #${t.id}`} ({t.playerCount}p)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 2. TOURNAMENT INFO BANNER */}
      <div className="p-3.5 bg-slate-900/80 border border-slate-800/90 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-sm">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-black text-white truncate tracking-tight">
              {currentTournament?.title || `Tournament #${selectedTournamentId}`}
            </h3>
            {currentTournament?.game && (
              <Badge className="bg-slate-800 text-slate-300 border-slate-700 text-[10px] px-1.5 py-0.5">
                {currentTournament.game}
              </Badge>
            )}
            {currentTournament?.mode && (
              <Badge className="bg-slate-800 text-slate-400 border-slate-700/80 text-[10px] px-1.5 py-0.5">
                {currentTournament.mode}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1 flex-wrap">
            {selectedTourneyDate && (
              <span className="flex items-center gap-1">
                <Calendar className="w-3 h-3 text-slate-500" />
                {selectedTourneyDate}
              </span>
            )}
            {selectedTourneyDate && <span className="text-slate-600">•</span>}
            <span>Entry Fee: <strong className="text-white font-semibold">₹{currentTournament?.entry_fee || 0}</strong></span>
          </div>
        </div>
      </div>

      {/* 3. ULTRA-COMPACT 1-ROW STATS STRIP FOR THIS TOURNAMENT */}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-3 bg-slate-900/90 border border-slate-800/90 rounded-2xl p-2.5 sm:p-3 shrink-0 shadow-sm">
        {/* Total Players in this match */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 px-1 sm:px-2 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4 text-orange-400" />
          </div>
          <div className="min-w-0">
            <div className="text-[9px] sm:text-[10px] text-slate-400 font-bold uppercase tracking-wider truncate">
              Players
            </div>
            <div className="text-xs sm:text-sm md:text-base font-black text-white leading-tight truncate">
              {selectedTournamentStats.totalPlayers}
            </div>
          </div>
        </div>

        {/* Repeat Rate in this match */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 px-1 sm:px-2 min-w-0 border-x border-slate-800/80">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4 text-amber-400" />
          </div>
          <div className="min-w-0">
            <div className="text-[9px] sm:text-[10px] text-slate-400 font-bold uppercase tracking-wider truncate">
              Repeat Rate
            </div>
            <div className="text-xs sm:text-sm md:text-base font-black text-white leading-tight truncate">
              {selectedTournamentStats.repeatRate}%{" "}
              <span className="text-[9px] sm:text-[10px] text-amber-400/90 font-semibold">
                ({selectedTournamentStats.repeatPlayers})
              </span>
            </div>
          </div>
        </div>

        {/* Total Fees in this match */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 px-1 sm:px-2 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="text-[9px] sm:text-[10px] text-slate-400 font-bold uppercase tracking-wider truncate">
              Fees Pool
            </div>
            <div className="text-xs sm:text-sm md:text-base font-black text-emerald-400 leading-tight truncate">
              ₹{selectedTournamentStats.totalFees}
            </div>
          </div>
        </div>
      </div>

      {/* 4. SEARCH + FILTER PILLS */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search players by IGN, Game UID or Name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 pr-8 bg-slate-900/90 border-slate-800/90 text-xs text-white rounded-xl h-10 focus:border-orange-500/60 focus:ring-1 focus:ring-orange-500/20"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
            >
              ✕
            </button>
          )}
        </div>

        {/* Filter Pills - Professional Esports Theme */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setTierFilter("all")}
            className={`h-7 px-3 text-xs rounded-xl font-bold transition-all ${
              tierFilter === "all"
                ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
            }`}
          >
            All ({tournamentPlayers.length})
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={() => setTierFilter(tierFilter === "repeat" ? "all" : "repeat")}
            className={`h-7 px-3 text-xs rounded-xl font-bold transition-all ${
              tierFilter === "repeat"
                ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
            }`}
          >
            Repeat Players ({tournamentPlayers.filter((p) => p.loyaltyTier === "repeat").length})
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={() => setTierFilter(tierFilter === "firsttimer" ? "all" : "firsttimer")}
            className={`h-7 px-3 text-xs rounded-xl font-bold transition-all ${
              tierFilter === "firsttimer"
                ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
            }`}
          >
            First-Timers ({tournamentPlayers.filter((p) => p.loyaltyTier === "firsttimer").length})
          </Button>

          <div className="h-4 w-px bg-slate-800 mx-1 shrink-0" />

          {/* Mode Filters */}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setModeFilter(modeFilter === "squad" ? "all" : "squad")}
            className={`h-7 px-2.5 text-xs rounded-xl font-bold transition-all ${
              modeFilter === "squad"
                ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
            }`}
          >
            Squad
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={() => setModeFilter(modeFilter === "solo" ? "all" : "solo")}
            className={`h-7 px-2.5 text-xs rounded-xl font-bold transition-all ${
              modeFilter === "solo"
                ? "bg-orange-500 text-white shadow-sm shadow-orange-500/30 border border-orange-400/50"
                : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800/80"
            }`}
          >
            Solo
          </Button>
        </div>
      </div>

      {/* 5. PLAYERS LIST */}
      {filteredPlayers.length === 0 ? (
        <div className="p-12 text-center bg-slate-900/40 border border-slate-800/80 rounded-2xl">
          <Users className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <h4 className="text-sm font-bold text-white">No players found</h4>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            {searchTerm || tierFilter !== "all" || modeFilter !== "all"
              ? "Try clearing your search or filter pills."
              : "No players have registered for this tournament yet."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div id="community-player-list-anchor" className="space-y-2.5">
            {paginatedPlayers.map((player) => {
              const avatarSrc = player.avatarUrl || (player.userId ? avatarsMap[player.userId] : "");

              // Find registration in this specific tournament (if selected)
              const matchEntry = selectedTournamentId !== "all"
                ? player.tournaments.find((t) => String(t.tournament?.id || t.reg?.tournament_id) === String(selectedTournamentId))
                : null;

              const slotNum = matchEntry?.reg?.slot_number;
              const teamName = matchEntry?.reg?.team_name;

              return (
                <div
                  key={player.id}
                  className="p-3.5 bg-slate-900/80 hover:bg-slate-800/50 border border-slate-800/90 hover:border-slate-700 rounded-2xl transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 group shadow-sm"
                >
                  {/* Left: Avatar + Names + UID + Badge */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Avatar className="w-11 h-11 border border-slate-700/80 rounded-xl shrink-0">
                      <AvatarImage src={avatarSrc} alt={player.ign} />
                      <AvatarFallback className="bg-slate-800 text-xs font-bold text-white uppercase">
                        {player.ign.substring(0, 2)}
                      </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-black text-white truncate group-hover:text-orange-400 transition-colors">
                          {player.ign}
                        </span>

                        {/* Loyalty Badge */}
                        {player.matchCount >= 2 ? (
                          <span className="bg-amber-500/10 text-amber-400 border border-amber-500/25 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            Repeat Player
                          </span>
                        ) : (
                          <span className="bg-slate-800/90 text-slate-400 border border-slate-700/60 text-[10px] font-medium px-2 py-0.5 rounded-full">
                            First-Timer
                          </span>
                        )}

                        {slotNum && (
                          <span className="bg-slate-800/90 text-slate-300 border border-slate-700 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            Slot #{slotNum}
                          </span>
                        )}

                        {matchEntry?.wonPrize && (
                          <span className="bg-amber-500/10 text-amber-300 border border-amber-500/20 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            {matchEntry.wonPrize}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 text-[11px] text-slate-400 mt-1 flex-wrap">
                        {player.uid && (
                          <button
                            onClick={() => handleCopyUid(player.uid)}
                            className="flex items-center gap-1 font-mono text-slate-300 hover:text-white transition-colors bg-slate-950/60 border border-slate-800 px-1.5 py-0.5 rounded"
                            title="Click to copy UID"
                          >
                            <span>UID: {player.uid}</span>
                            {copiedUid === player.uid ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 opacity-60" />
                            )}
                          </button>
                        )}

                        {teamName && (
                          <span>Team: <strong className="text-slate-200 font-semibold">{teamName}</strong></span>
                        )}

                        {player.realName && player.realName !== player.ign && !teamName && (
                          <span>({player.realName})</span>
                        )}

                        <span className="text-slate-600">•</span>
                        <span className="text-slate-400">
                          Format: <span className="text-white font-medium">{player.preferredMode}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Metrics + Action Buttons */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800/60 shrink-0">
                    <div className="text-left sm:text-right mr-1">
                      <div className="text-xs font-black text-white">
                        {player.matchCount} {player.matchCount === 1 ? "Event" : "Events"}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Paid: <span className="text-emerald-400 font-bold">₹{player.totalSpent}</span>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedPlayer(player)}
                      className="h-8 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-bold rounded-xl flex items-center gap-1.5 border border-slate-700/80 shadow-sm transition-all"
                      title="View all matches played by this player"
                    >
                      <Trophy className="w-3.5 h-3.5 text-orange-400" />
                      <span>History</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 bg-slate-900/90 border border-slate-800/90 rounded-2xl shadow-sm">
              <div className="text-xs text-slate-400">
                Showing <span className="font-bold text-white">{(currentPage - 1) * PAGE_SIZE + 1}</span> -{" "}
                <span className="font-bold text-white">
                  {Math.min(currentPage * PAGE_SIZE, filteredPlayers.length)}
                </span>{" "}
                of <span className="font-bold text-white">{filteredPlayers.length}</span> players
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={currentPage === 1}
                  onClick={() => handlePageChange(currentPage - 1)}
                  className="h-8 px-3 bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 rounded-xl text-xs flex items-center gap-1 border border-slate-700/60 font-semibold"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </Button>

                <span className="text-xs font-semibold text-slate-300 px-2 font-mono">
                  Page {currentPage} of {totalPages}
                </span>

                <Button
                  variant="ghost"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => handlePageChange(currentPage + 1)}
                  className="h-8 px-3 bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 rounded-xl text-xs flex items-center gap-1 border border-slate-700/60 font-semibold"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. MATCH HISTORY DIALOG MODAL */}
      <Dialog open={Boolean(selectedPlayer)} onOpenChange={(open) => !open && setSelectedPlayer(null)}>
        <DialogContent className="max-w-md w-full bg-slate-950 border border-slate-800 text-white rounded-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden shadow-2xl">
          <DialogHeader className="p-4 border-b border-slate-800 bg-slate-900/60">
            <div className="flex items-center gap-3">
              <Avatar className="w-10 h-10 border border-slate-700 rounded-xl shrink-0">
                <AvatarImage src={selectedPlayer?.avatarUrl} alt={selectedPlayer?.ign} />
                <AvatarFallback className="bg-slate-800 text-xs font-bold text-white uppercase">
                  {selectedPlayer?.ign?.substring(0, 2)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <DialogTitle className="text-sm font-bold text-white flex items-center gap-2">
                  <span>{selectedPlayer?.ign}</span>
                  {selectedPlayer?.matchCount >= 2 ? (
                    <span className="bg-amber-500/10 text-amber-400 border border-amber-500/25 text-[10px] font-bold px-2 py-0.5 rounded-full">
                      Repeat Player
                    </span>
                  ) : (
                    <span className="bg-slate-800 text-slate-400 border border-slate-700 text-[10px] font-medium px-2 py-0.5 rounded-full">
                      First-Timer
                    </span>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-400 mt-0.5">
                  UID: {selectedPlayer?.uid || "N/A"} • Joined {selectedPlayer?.matchCount} of your events
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              Tournaments Played ({selectedPlayer?.tournaments?.length || 0})
            </h4>

            {selectedPlayer?.tournaments?.map((item, idx) => {
              const t = item.tournament;
              const r = item.reg;
              const tTitle = t?.title || t?.name || `Tournament #${item.reg?.tournament_id || idx + 1}`;
              const tDate = item.date
                ? new Date(item.date).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : "Past Match";

              return (
                <div
                  key={idx}
                  className="p-3 bg-slate-900 border border-slate-800/80 rounded-xl space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate">{tTitle}</span>
                    <Badge className="bg-slate-800 text-slate-300 border-slate-700 text-[10px] shrink-0">
                      {item.gameType}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="flex items-center gap-1">
                      <Swords className="w-3 h-3 text-slate-400" />
                      {item.matchMode}
                    </span>
                    <span className="text-white font-medium">₹{item.entryFee} Fee</span>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-800/60">
                    <span>{tDate}</span>
                    <div className="flex items-center gap-1.5">
                      {r?.slot_number && <span>Slot #{r.slot_number}</span>}
                      {item.wonPrize && (
                        <span className="text-amber-400 font-bold">{item.wonPrize}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="p-3 border-t border-slate-800 bg-slate-900/60 flex items-center justify-end">
            <Button
              size="sm"
              onClick={() => setSelectedPlayer(null)}
              className="bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-xl"
            >
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
