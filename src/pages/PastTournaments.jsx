import React, { useState, useEffect } from "react";
import { Tournament } from "@/entities/Tournament";
import { PastTournament } from "@/entities/PastTournament";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Trophy, Search, Calendar, Users, ArrowRight, X, Flame } from "lucide-react";
import { format } from "date-fns";
import LoopSlidingText from "@/components/shared/LoopSlidingText";
import SmoothImage from "@/components/common/SmoothImage";
import VerifiedBadge from "@/components/ui/VerifiedBadge";

export const get6DigitId = (id, dateStr) => {
  if (dateStr) {
    const timeMs = new Date(dateStr).getTime();
    if (!isNaN(timeMs)) return String(timeMs).slice(-6);
  }
  if (id) {
    const clean = String(id).replace(/\D/g, "");
    if (clean.length >= 6) return clean.slice(-6);
    if (clean.length > 0) return clean.padStart(6, "0");
  }
  return "804876";
};

export const getAllMatchIds = (t) => {
  const ids = new Set();
  if (!t) return [];

  // 1. Primary 6-digit ID matching TournamentDetail.jsx exactly:
  const primaryId = get6DigitId(t.id, t.created_date || t.created_at);
  if (primaryId) ids.add(primaryId);

  // 2. All possible date timestamps:
  [t.created_date, t.created_at, t.date, t.date_time, t.start_time, t.end_time].forEach(d => {
    if (d) {
      const sid = get6DigitId(t.id, d);
      if (sid) ids.add(sid);
    }
  });

  // 3. Raw IDs & cleaned digits:
  [t.id, t.tournament_id].forEach(raw => {
    if (raw) {
      ids.add(String(raw));
      const clean = String(raw).replace(/\D/g, "");
      if (clean.length >= 6) ids.add(clean.slice(-6));
      if (clean.length > 0) ids.add(clean);
    }
  });

  return Array.from(ids);
};

const PastTournamentCard = ({ tournament }) => {
  const bannerImg = tournament.banner_url || tournament.result_image_url;
  const organizerName = tournament.organizer_name || tournament.created_by_name || "ADMIN";
  const displayId = get6DigitId(tournament.id, tournament.created_date || tournament.created_at || tournament.date);

  const prizePool = tournament.prize_pool || 
    (tournament.winners?.reduce((sum, w) => sum + (Number(w.reward) || 0), 0) || 0) ||
    ((Number(tournament.reward_structure?.first) || 0) + (Number(tournament.reward_structure?.second) || 0) + (Number(tournament.reward_structure?.third) || 0)) ||
    (tournament.winners?.[0]?.reward ? Number(tournament.winners[0].reward) : 0);

  const formatMatchDate = (dateVal) => {
    if (!dateVal) return "Completed";
    try {
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return "Completed";
      if (d.getHours() === 0 && d.getMinutes() === 0) {
        return format(d, "MMM d, yyyy");
      }
      return format(d, "MMM d, h:mm a");
    } catch {
      return "Completed";
    }
  };

  const handleCardClick = () => {
    try {
      sessionStorage.setItem(`t_preview_${tournament.id}`, JSON.stringify(tournament));
    } catch (e) {}
  };

  return (
    <div className="h-full">
      <Link
        to={createPageUrl(`TournamentDetail?id=${tournament.id}&is_past=true`)}
        onClick={handleCardClick}
        draggable={false}
        className="block h-full outline-none select-none"
      >
        <div className="h-full bg-gray-950 border border-gray-800/80 hover:border-orange-500/50 rounded-2xl overflow-hidden group flex flex-col shadow-lg shadow-black/40 transition-all duration-200 active:scale-[0.98]">
          {/* Banner Container */}
          <div className="h-24 sm:h-28 relative overflow-hidden bg-gray-900 flex-shrink-0">
            {bannerImg ? (
              <SmoothImage
                src={bannerImg}
                alt={tournament.title}
                width={480}
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none select-none"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-gray-900 to-gray-950">
                <Flame className="w-8 h-8 text-orange-500/30" />
              </div>
            )}

            {/* Dark overlay */}
            <div className="absolute inset-0 bg-gradient-to-t from-gray-950/80 via-transparent to-black/50 pointer-events-none" />

            {/* Top-Left: Organizer / Verified Badge */}
            <div className="absolute top-1.5 left-2 z-10 max-w-[65%]">
              <div className="flex items-center gap-1 drop-shadow-[0_1.5px_2px_rgba(0,0,0,0.95)]">
                <span className="text-[10px] sm:text-[11px] font-extrabold text-white tracking-wide truncate">
                  {organizerName}
                </span>
                <VerifiedBadge className="w-3.5 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" title="Verified Organiser" />
              </div>
            </div>

            {/* Top-Right: Completed Status Badge */}
            <div className="absolute top-1.5 right-1.5 z-10">
              <span className="bg-gray-900/90 backdrop-blur-sm text-gray-300 border border-gray-700/80 px-2 py-0.5 text-[9px] rounded-md font-semibold shadow-sm">
                Completed
              </span>
            </div>
          </div>

          {/* Info Body */}
          <div className="p-2.5 pb-3 flex flex-col flex-grow">
            {/* Title */}
            <div className="mb-1.5 overflow-hidden">
              <LoopSlidingText
                text={tournament.title}
                className="text-white font-bold text-xs sm:text-sm group-hover:text-orange-400 transition-colors uppercase"
                containerClassName="w-full"
              />
            </div>

            {/* Pills / Tags */}
            <div className="flex items-center gap-1 flex-wrap mb-2">
              <span className="bg-transparent text-white border border-gray-700/80 text-[9px] px-1.5 py-0.5 rounded font-mono font-bold">
                #{displayId}
              </span>
              <span className="bg-transparent text-gray-300 border border-gray-800 text-[9px] px-1.5 py-0.5 rounded font-medium">
                {tournament.mode || "Squad"}
              </span>
              <span className="bg-transparent text-gray-300 border border-gray-800 text-[9px] px-1.5 py-0.5 rounded font-medium">
                {tournament.map || "Bermuda"}
              </span>
            </div>

            {/* Date & Prize Pool */}
            <div className="flex flex-col gap-1.5 mt-auto">
              <div className="flex items-center justify-between text-[10px] text-gray-400">
                <div className="flex items-center gap-1 min-w-0">
                  <Calendar className="w-3 h-3 flex-shrink-0 text-gray-500" />
                  <span className="whitespace-nowrap overflow-hidden text-ellipsis">
                    {formatMatchDate(tournament.date || tournament.date_time)}
                  </span>
                </div>
                <div className="flex items-center gap-0.5 text-yellow-400 font-bold flex-shrink-0">
                  <Trophy className="w-3 h-3 text-yellow-400" />
                  <span>₹{prizePool ? Number(prizePool).toLocaleString() : "0"}</span>
                </div>
              </div>

              {/* Teams & Details CTA */}
              <div className="flex items-center justify-between text-[10px] text-gray-400 pt-0.5">
                <div className="flex items-center gap-1">
                  <Users className="w-3 h-3 text-gray-500" />
                  <span>{tournament.current_teams || tournament.winners?.length || 1}/{tournament.max_teams || 48}</span>
                </div>

                <span className="text-orange-400 font-bold text-[10px] flex items-center gap-0.5 group-hover:text-orange-300 transition-colors">
                  Details <ArrowRight className="w-2.5 h-2.5" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </Link>
    </div>
  );
};

let ramPastTournaments = null;

const isTournamentCompleted = (t) => {
  if (!t) return false;
  const s = String(t.status || "").trim().toLowerCase();
  if (s === "completed" || s === "ended" || s === "finished") return true;
  if (t.end_time) {
    const endMs = new Date(t.end_time).getTime();
    if (!isNaN(endMs) && endMs < Date.now() && s !== "live" && !s.includes("open")) {
      return true;
    }
  }
  return false;
};

const getInitialPastTournaments = () => {
  if (Array.isArray(ramPastTournaments) && ramPastTournaments.length > 0) return ramPastTournaments;
  try {
    const pastSaved = sessionStorage.getItem('bh_past_tourneys_cache_v1');
    if (pastSaved) {
      const parsed = JSON.parse(pastSaved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        ramPastTournaments = parsed;
        return parsed;
      }
    }
    const cachedTournsRaw = localStorage.getItem('battlehub_tournaments_cache_v2');
    if (cachedTournsRaw) {
      const parsed = JSON.parse(cachedTournsRaw);
      if (Array.isArray(parsed)) {
        const comp = parsed.filter(isTournamentCompleted);
        if (comp.length > 0) return comp;
      }
    }
  } catch {}
  return [];
};

export default function PastTournaments() {
  const initialList = getInitialPastTournaments();
  const [tournaments, setTournaments] = useState(initialList);
  const [filteredTournaments, setFilteredTournaments] = useState(initialList);
  const [loading, setLoading] = useState(() => initialList.length === 0);
  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState("all");

  useEffect(() => {
    loadTournaments();
  }, []);

  useEffect(() => {
    filterTournaments();
  }, [searchQuery, modeFilter, tournaments]);

  const loadTournaments = async () => {
    try {

      // Fetch both regular tournaments and past tournament archives in parallel
      const [regularList, pastList] = await Promise.all([
        Tournament.list("-created_date").catch(() => []),
        PastTournament.list("-date").catch(() => [])
      ]);

      const compRegular = (regularList || []).filter(isTournamentCompleted);
      const tournamentMap = new Map();

      // 1. Add all completed tournaments from main Tournament entity
      for (const t of compRegular) {
        const prizePool = t.prize_pool || 
          (t.winners?.reduce((sum, w) => sum + (Number(w.reward) || 0), 0) || 0) ||
          ((Number(t.reward_structure?.first) || 0) + (Number(t.reward_structure?.second) || 0) + (Number(t.reward_structure?.third) || 0)) ||
          0;

        tournamentMap.set(String(t.id), {
          ...t,
          id: t.id,
          tournament_id: t.tournament_id || t.id,
          created_date: t.created_date || t.created_at,
          created_at: t.created_at || t.created_date,
          title: t.title,
          status: "Completed",
          banner_url: t.banner_url || t.image_url || t.result_image_url,
          result_image_url: t.result_image_url || null,
          organizer_name: t.organizer_name || t.created_by_name || "ADMIN",
          mode: t.mode || "Squad",
          map: t.map || "Bermuda",
          date: t.date_time || t.start_time || t.date || t.created_date,
          date_time: t.date_time || t.start_time || t.date,
          prize_pool: prizePool,
          current_teams: t.current_teams || 0,
          max_teams: t.max_teams || 48,
          source: "tournament"
        });
      }

      // 2. Add / overlay past tournaments from PastTournament entity
      for (const pt of (pastList || [])) {
        const matchKey = String(pt.tournament_id || pt.id);
        const existing = tournamentMap.get(matchKey) || tournamentMap.get(String(pt.id));

        const prizePool = pt.prize_pool || 
          (pt.winners?.reduce((sum, w) => sum + (Number(w.reward) || 0), 0) || 0) ||
          ((Number(pt.reward_structure?.first) || 0) + (Number(pt.reward_structure?.second) || 0) + (Number(pt.reward_structure?.third) || 0)) ||
          existing?.prize_pool || 0;

        if (existing) {
          tournamentMap.set(matchKey, {
            ...existing,
            ...pt,
            id: existing.id || pt.id,
            tournament_id: existing.tournament_id || pt.tournament_id || pt.id,
            created_date: existing.created_date || pt.created_date || pt.created_at,
            created_at: existing.created_at || pt.created_at || pt.created_date,
            title: pt.title || existing.title,
            banner_url: pt.banner_url || existing.banner_url || pt.result_image_url,
            result_image_url: pt.result_image_url || existing.result_image_url,
            winners: pt.winners?.length ? pt.winners : existing.winners,
            reward_structure: pt.reward_structure || existing.reward_structure,
            prize_pool: prizePool,
            source: "merged"
          });
        } else {
          tournamentMap.set(String(pt.id), {
            ...pt,
            id: pt.id,
            tournament_id: pt.tournament_id || pt.id,
            created_date: pt.created_date || pt.created_at || pt.date,
            created_at: pt.created_at || pt.created_date,
            title: pt.title,
            status: "Completed",
            banner_url: pt.banner_url || pt.result_image_url,
            result_image_url: pt.result_image_url || null,
            organizer_name: pt.organizer_name || pt.created_by_name || "ADMIN",
            mode: pt.mode || "Squad",
            map: pt.map || "Bermuda",
            date: pt.date || pt.end_time || pt.created_date,
            date_time: pt.date_time || pt.date || pt.end_time,
            prize_pool: prizePool,
            current_teams: pt.current_teams || (pt.winners?.length || 1),
            max_teams: pt.max_teams || 48,
            source: "past_tournament"
          });
        }
      }

      const unifiedList = Array.from(tournamentMap.values()).sort((a, b) => {
        const timeA = new Date(a.date || a.date_time || a.created_date || 0).getTime();
        const timeB = new Date(b.date || b.date_time || b.created_date || 0).getTime();
        return timeB - timeA;
      });

      ramPastTournaments = unifiedList;
      try { sessionStorage.setItem('bh_past_tourneys_cache_v1', JSON.stringify(unifiedList)); } catch {}
      setTournaments(unifiedList);
      setFilteredTournaments(unifiedList);
    } catch (e) {
      console.warn("Failed to load completed/past tournaments:", e);
    } finally {
      setLoading(false);
    }
  };

  const filterTournaments = () => {
    let filtered = tournaments;

    if (searchQuery.trim()) {
      const rawQuery = searchQuery.trim().toLowerCase();
      const cleanQuery = rawQuery.replace(/^#/, "");

      filtered = filtered.filter(t => {
        // 1. Check all Match IDs (e.g. 804876, #804876, 6-digit ID, raw tournament ID)
        const matchIds = getAllMatchIds(t);
        const idMatches = matchIds.some(id => {
          const lowerId = String(id).toLowerCase();
          return lowerId.includes(cleanQuery) || 
                 lowerId.includes(rawQuery) || 
                 `#${lowerId}`.includes(rawQuery);
        });
        if (idMatches) return true;

        // 2. Tournament Name / Title
        if (String(t.title || "").toLowerCase().includes(rawQuery)) return true;
        if (String(t.name || "").toLowerCase().includes(rawQuery)) return true;

        // 3. Game Mode (Solo, Duo, Squad, CS, etc.)
        if (String(t.mode || "").toLowerCase().includes(rawQuery)) return true;

        // 4. Map Name (Bermuda, Purgatory, Kalahari, Alpine, NexTerra)
        if (String(t.map || "").toLowerCase().includes(rawQuery)) return true;

        // 5. Organizer / Host Name (Admin, BattleHub, Shopec)
        if (String(t.organizer_name || "").toLowerCase().includes(rawQuery)) return true;
        if (String(t.created_by_name || "").toLowerCase().includes(rawQuery)) return true;

        // 6. Tournament Type (Qualifier, Semifinal, Grand Final)
        if (String(t.tournament_type || "").toLowerCase().includes(rawQuery)) return true;
        if (String(t.stage || "").toLowerCase().includes(rawQuery)) return true;

        // 7. Game Name (Free Fire, BGMI)
        if (String(t.game || "").toLowerCase().includes(rawQuery)) return true;
        if (String(t.game_name || "").toLowerCase().includes(rawQuery)) return true;

        // 8. Prize Pool amount
        if (t.prize_pool && String(t.prize_pool).includes(cleanQuery)) return true;

        // 9. Winner UID, IGN/Player Name, Team Name
        if (Array.isArray(t.winners) && t.winners.length > 0) {
          const winnerMatch = t.winners.some(w => {
            const uidStr = String(w.uid || "").toLowerCase();
            const ignStr = String(w.player_name || w.ign || w.name || "").toLowerCase();
            const teamStr = String(w.team_name || "").toLowerCase();
            return uidStr.includes(cleanQuery) || uidStr.includes(rawQuery) ||
                   ignStr.includes(rawQuery) ||
                   teamStr.includes(rawQuery);
          });
          if (winnerMatch) return true;
        }

        return false;
      });
    }

    if (modeFilter !== "all") {
      filtered = filtered.filter(t => String(t.mode || "").toLowerCase() === modeFilter.toLowerCase());
    }

    setFilteredTournaments(filtered);
  };

  return (
    <div className="min-h-screen bg-gray-950 text-white p-3 sm:p-5 md:p-6 pb-28">
      <div className="max-w-6xl mx-auto space-y-3.5">
        {/* Header - Just Past Tournaments Text */}
        <div className="pt-1">
          <h1 className="text-xl sm:text-2xl font-black text-white">
            Past Tournaments
          </h1>
        </div>

        {/* Single Clean Search Box */}
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Name or Tournament ID..."
            className="w-full bg-transparent border border-gray-800 rounded-xl pl-10 pr-9 py-2.5 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-gray-600 transition-colors shadow-none"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white p-1 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Skeletons Loading */}
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3 pt-1">
            {Array(8).fill(0).map((_, i) => (
              <div key={i} className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl overflow-hidden flex flex-col">
                <div className="h-24 sm:h-28 w-full bh-shimmer" />
                <div className="p-2.5 space-y-2">
                  <div className="h-4 w-3/4 rounded bh-shimmer" />
                  <div className="h-3 w-1/2 rounded bh-shimmer" />
                  <div className="h-4 w-16 rounded bh-shimmer ml-auto" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredTournaments.length === 0 ? (
          <div className="bg-gray-950 border border-gray-800/80 rounded-2xl p-10 text-center space-y-2.5 my-3 shadow-lg shadow-black/40">
            <Trophy className="w-12 h-12 mx-auto text-gray-700" />
            <h3 className="text-sm sm:text-base font-bold text-gray-200">No Tournaments Found</h3>
            <p className="text-xs text-gray-500 max-w-xs mx-auto">
              {searchQuery || modeFilter !== "all" 
                ? "Try adjusting your search query or filter" 
                : "No completed tournaments have been recorded yet."}
            </p>
          </div>
        ) : (
          /* 2x2 Responsive Grid: Exactly 2 cards per row matching Home and Tournaments pages */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3 pt-1">
            {filteredTournaments.map((tournament) => (
              <PastTournamentCard key={tournament.id} tournament={tournament} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}