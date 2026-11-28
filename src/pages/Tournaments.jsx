import React, { useState, useEffect, useRef, useMemo } from "react";
import { Tournament } from "@/entities/Tournament";
import { Registration } from "@/entities/Registration";
import { User } from "@/entities/User";
import { Follower } from "@/entities/Follower";
import { Link, useLocation } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { getAllUserIds } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { 
  Calendar, 
  Users, 
  Trophy, 
  MapPin, 
  Search, 
  Plus, 
  ArrowRight,
  ArrowLeft,
  Clock,
  Flame,
  Gamepad2,
  Sparkles,
  ListChecks,
  Check,
  X
} from "lucide-react";
import { format } from "date-fns";
import { cacheGet, cacheSet } from "@/lib/cache";
import { supabase } from "@/lib/supabaseClient";
import MegaTournamentHeroSlider from "../components/tournament/MegaTournamentHeroSlider";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import LoopSlidingText from "@/components/shared/LoopSlidingText";
import VerifiedBadge from "@/components/ui/VerifiedBadge";
import seedTournaments from "@/data/seedTournaments.json";
import SmoothImage from "@/components/common/SmoothImage";
import { prewarmImages } from "@/lib/imageOptimizer";
import { prefetchTournamentPreview } from "@/lib/prefetchEngine";

// Module-level RAM Cache for Play Section (0ms instant display across navigation)
let ramTournaments = null;
let ramMyRegs = null;
let ramMyTourneysMap = null;
let ramVerifiedOrganizerIds = null;
let ramPlayLastFetchedAt = 0;
const RAM_PLAY_TTL = 30000;

const EXPLORE_FILTERS = [
  { id: "online_games", label: "Online Games" },
  { id: "offline_games", label: "Offline Games" },
  { id: "online_events", label: "Online Events" },
  { id: "offline_events", label: "Offline Events" },
];

const getTournamentFilterCategory = (t) => {
  if (!t) return "online_games";
  const explicit = String(t.category || t.event_category || t.format_category || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (
    explicit === "online_games" ||
    explicit === "offline_games" ||
    explicit === "online_events" ||
    explicit === "offline_events"
  ) {
    return explicit;
  }

  const typeText = `${t.tournament_type || ""} ${t.game_type || ""} ${t.event_type || ""} ${t.mode || ""} ${t.title || ""}`.toLowerCase();
  const isOffline = Boolean(
    t.is_offline ||
      t.venue ||
      t.location ||
      String(t.play_mode || t.format || "").toLowerCase().includes("offline") ||
      /\b(offline|lan|on-ground|onground|stadium|arena)\b/.test(typeText)
  );
  const isEvent = Boolean(
    t.is_event ||
      String(t.entry_kind || t.listing_type || "").toLowerCase().includes("event") ||
      /\b(event|meetup|watch\s*party|giveaway|workshop|webinar|expo|fest)\b/.test(typeText)
  );

  if (isOffline && isEvent) return "offline_events";
  if (!isOffline && isEvent) return "online_events";
  if (isOffline && !isEvent) return "offline_games";
  return "online_games";
};

const isRegOpen = (t) => {
  if (!t) return false;
  const s = String(t.status || "").trim().toLowerCase();
  return s === "registration open" || s === "open" || s === "upcoming";
};

const isLive = (t) => {
  if (!t) return false;
  const s = String(t.status || "").trim().toLowerCase();
  return s === "live" || s === "ongoing";
};

const isCompleted = (t) => {
  if (!t) return false;
  const s = String(t.status || "").trim().toLowerCase();
  return s === "completed" || s === "ended" || s === "cancelled";
};

const isRegClosed = (t) => {
  if (!t) return false;
  const s = String(t.status || "").trim().toLowerCase();
  return s === "registration closed" || s === "closed";
};

const TournamentCardSkeleton = () => (
  <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl overflow-hidden shadow-lg shadow-black/40 flex flex-col h-full">
    {/* Banner Skeleton */}
    <div className="h-[86px] sm:h-28 w-full bh-shimmer relative flex-shrink-0">
      <div className="absolute top-2 left-2 h-4 w-20 bg-white/[0.08] rounded-md" />
      <div className="absolute top-2 right-2 h-4 w-12 bg-white/[0.08] rounded-md" />
    </div>
    {/* Info Skeleton */}
    <div className="p-2 sm:p-2.5 pb-2.5 flex flex-col flex-grow space-y-2">
      <div className="h-4 w-3/4 bh-shimmer rounded" />
      <div className="flex gap-1.5 pt-0.5">
        <div className="h-3.5 w-12 bh-shimmer rounded" />
        <div className="h-3.5 w-14 bh-shimmer rounded" />
      </div>
      <div className="flex items-center justify-between pt-2 mt-auto">
        <div className="h-3 w-16 bh-shimmer rounded" />
        <div className="h-3 w-12 bg-yellow-500/20 rounded" />
      </div>
      <div className="flex items-center justify-between pt-1">
        <div className="h-3 w-12 bh-shimmer rounded" />
        <div className="h-5 w-14 bh-shimmer rounded-md" />
      </div>
    </div>
  </div>
);

export const getAllMatchIdsForSearch = (t) => {
  const ids = new Set();
  if (!t) return [];

  // Primary 6-digit ID matching TournamentDetail.jsx exactly:
  if (t.created_date) {
    const ms = new Date(t.created_date).getTime();
    if (!isNaN(ms)) ids.add(String(ms).slice(-6));
  }
  if (t.created_at) {
    const ms = new Date(t.created_at).getTime();
    if (!isNaN(ms)) ids.add(String(ms).slice(-6));
  }
  [t.date, t.date_time, t.start_time, t.end_time].forEach(d => {
    if (d) {
      const ms = new Date(d).getTime();
      if (!isNaN(ms)) ids.add(String(ms).slice(-6));
    }
  });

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

const matchesSearchQuery = (t, query) => {
  if (!query || !query.trim()) return true;
  if (!t) return false;
  const q = query.toLowerCase().trim();
  const cleanQ = q.replace(/^#/, "");

  const matchIds = getAllMatchIdsForSearch(t);
  const idMatch = matchIds.some(id => {
    const lower = String(id).toLowerCase();
    return lower.includes(cleanQ) || lower.includes(q) || `#${lower}`.includes(q);
  });
  if (idMatch) return true;

  return (
    String(t.title || "").toLowerCase().includes(q) ||
    String(t.name || "").toLowerCase().includes(q) ||
    String(t.map || "").toLowerCase().includes(q) ||
    String(t.mode || "").toLowerCase().includes(q) ||
    String(t.organizer_name || t.created_by_name || "").toLowerCase().includes(q) ||
    String(t.game || "").toLowerCase().includes(q) ||
    String(t.tournament_type || "").toLowerCase().includes(q)
  );
};

const getEffectiveMatchTimestamp = (dateTimeStr, now) => {
  if (!dateTimeStr) return Infinity;
  const matchDate = new Date(dateTimeStr);
  if (isNaN(matchDate.getTime())) return Infinity;

  const diff = matchDate.getTime() - now;
  if (diff > 0) return matchDate.getTime();

  // If match date was in the past (e.g. test matches with previous months like Aug 6),
  // project the time-of-day to today / tomorrow so the live countdown timer always runs
  const projected = new Date(now);
  projected.setHours(matchDate.getHours(), matchDate.getMinutes(), matchDate.getSeconds() || 0, 0);
  if (projected.getTime() > now) {
    return projected.getTime();
  }
  return projected.getTime() + 24 * 3600 * 1000;
};

const formatMatchTimer = (dateTimeStr, now) => {
  if (!dateTimeStr) return "Starting Soon";
  const effectiveTimestamp = getEffectiveMatchTimestamp(dateTimeStr, now);
  if (effectiveTimestamp === Infinity) return "Starting Soon";

  const diff = effectiveTimestamp - now;
  const totalSeconds = Math.max(0, Math.floor(diff / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
};

const TournamentCard = ({ tournament, registration, verifiedOrganizerIds, currentTime }) => {
  const [localTime, setLocalTime] = useState(() => Date.now());
  useEffect(() => {
    if (currentTime) return;
    const interval = setInterval(() => setLocalTime(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [currentTime]);

  const effectiveNow = currentTime || localTime;
  const isOpen = isRegOpen(tournament);
  const live = isLive(tournament);
  const completed = isCompleted(tournament);

  const organizerName = tournament.organizer_name || tournament.created_by_name || "BattleHub";
  const nameUpper = String(organizerName).toUpperCase();
  const orgId = tournament.organizer_id || tournament.created_by;

  const isVerified = Boolean(
    tournament.organizer_verified ||
    tournament.is_verified ||
    tournament.verified ||
    tournament.organizer_role === 'admin' ||
    (orgId && verifiedOrganizerIds && verifiedOrganizerIds.has(orgId)) ||
    nameUpper.includes("BATTLEHUB") ||
    nameUpper.includes("ADMIN") ||
    nameUpper.includes("OFFICIAL")
  );

  return (
    <div className="h-full">
      <Link
        to={createPageUrl(`TournamentDetail?id=${tournament.id}`)}
        onPointerEnter={() => prefetchTournamentPreview(tournament)}
        onPointerDown={() => prefetchTournamentPreview(tournament)}
        onTouchStart={() => prefetchTournamentPreview(tournament)}
        onClick={() => prefetchTournamentPreview(tournament)}
      >
        <div className="h-full bg-zinc-950/90 border border-white/[0.08] hover:border-[#F35F03]/50 rounded-2xl overflow-hidden group flex flex-col shadow-lg shadow-black/40 transition-all duration-200 active:scale-[0.98]">
          {/* Banner */}
          <div className="h-[86px] sm:h-28 relative overflow-hidden bg-zinc-900 flex-shrink-0">
            {tournament.banner_url ? (
              <SmoothImage
                src={tournament.banner_url}
                alt={tournament.title}
                width={480}
                loading="eager"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-zinc-900 to-black">
                <Flame className="w-8 h-8 text-orange-500/30" />
              </div>
            )}
            {/* Dark overlay matching Home */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/50 pointer-events-none" />
            
            {/* Top-Left: Organizer Name & Verified Badge (All Cards) */}
            <div className="absolute top-1.5 left-2 z-10 max-w-[62%]">
              <div className="flex items-center gap-1 drop-shadow-[0_1.5px_2px_rgba(0,0,0,0.95)]">
                <LoopSlidingText
                  text={organizerName}
                  className="text-[10px] sm:text-[11px] font-extrabold text-white tracking-wide"
                  containerClassName="max-w-[75px] sm:max-w-[100px]"
                />
                {isVerified && (
                  <VerifiedBadge className="w-3.5 h-3.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" title="Verified Organiser" />
                )}
              </div>
            </div>

            {/* Top-Right: Status Badge or Live Timer for Upcoming Registered Matches */}
            <div className="absolute top-1.5 right-1.5 z-10">
              {live ? (
                <span className="bg-red-600 text-white font-bold px-1.5 py-0.5 text-[9px] rounded-md shadow-sm flex items-center gap-1 animate-pulse border border-red-400/40">
                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  LIVE
                </span>
              ) : completed ? (
                <span className="bg-zinc-900/90 text-zinc-300 border border-white/[0.08] px-1.5 py-0.5 text-[9px] rounded-md font-bold">
                  Completed
                </span>
              ) : (registration && !live && !completed) ? (
                <div className="flex items-center gap-1 bg-black/50 backdrop-blur-xs px-1.5 py-0.5 rounded-md drop-shadow-[0_1.5px_2px_rgba(0,0,0,0.95)]">
                  <Clock className="w-2.5 h-2.5 text-orange-400 shrink-0" />
                  <span className="text-[10px] sm:text-[11px] font-mono font-bold text-white tracking-wide truncate">
                    {formatMatchTimer(tournament.date_time, effectiveNow)}
                  </span>
                </div>
              ) : isOpen ? (
                <span className="bg-emerald-500 text-white font-bold px-1.5 py-0.5 text-[9px] rounded-md shadow-sm">
                  OPEN
                </span>
              ) : (
                <span className="bg-zinc-900/90 text-zinc-300 border border-white/[0.08] px-1.5 py-0.5 text-[9px] rounded-md font-bold">
                  {tournament.status || "Closed"}
                </span>
              )}
            </div>
          </div>

          {/* Info */}
          <div className="p-2 sm:p-2.5 pb-2.5 flex flex-col flex-grow">
            <div className="mb-1.5 overflow-hidden">
              <LoopSlidingText
                text={tournament.title}
                className="text-white font-bold text-xs sm:text-sm group-hover:text-orange-400 transition-colors"
                containerClassName="w-full"
              />
            </div>
            <div className="flex items-center gap-1 flex-wrap mb-2">
              <span className="bg-zinc-900/80 text-zinc-300 border border-white/[0.08] text-[9px] px-1.5 py-0.5 rounded font-medium">{tournament.mode || "Squad"}</span>
              {tournament.tournament_type && !["qualifier", "semifinal", "grand final", "grand_final"].includes(tournament.tournament_type.toLowerCase()) && (
                <span className="bg-purple-950/60 text-purple-300 border border-purple-800/40 text-[9px] px-1.5 py-0.5 rounded font-bold">
                  {tournament.tournament_type}
                </span>
              )}
              {tournament.map && <span className="bg-zinc-900/80 text-zinc-300 border border-white/[0.08] text-[9px] px-1.5 py-0.5 rounded font-medium">{tournament.map}</span>}
            </div>
            
            <div className="flex flex-col gap-1.5 mt-auto">
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <div className="flex items-center gap-1 min-w-0">
                  <Calendar className="w-3 h-3 flex-shrink-0 text-zinc-500" />
                  <span className="whitespace-nowrap overflow-hidden text-ellipsis">
                    {(() => {
                      try {
                        const d = new Date(tournament.date_time);
                        if (isNaN(d.getTime())) return "TBD";
                        return format(d, "MMM d, h:mm a");
                      } catch(e) {
                        return "TBD";
                      }
                    })()}
                  </span>
                </div>
                <div className="flex items-center gap-0.5 text-yellow-400 font-bold flex-shrink-0">
                  <Trophy className="w-3 h-3 text-yellow-400" />
                  <span>₹{(tournament.prize_pool || 0).toLocaleString()}</span>
                </div>
              </div>
              
              <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-0.5">
                <div className="flex items-center gap-1">
                  <Users className="w-3 h-3 text-zinc-500" />
                  <span>{tournament.current_teams || 0}/{tournament.max_teams}</span>
                </div>
                {registration ? (
                  live ? (
                    <span className="text-red-400 font-bold text-[10px] flex items-center gap-0.5 group-hover:text-red-300 transition-colors">
                      <span>Room Details</span>
                      <ArrowRight className="w-2.5 h-2.5" />
                    </span>
                  ) : completed ? (
                    <span className="text-zinc-300 font-bold text-[10px] flex items-center gap-0.5 group-hover:text-white transition-colors">
                      <span>View Results</span>
                      <ArrowRight className="w-2.5 h-2.5" />
                    </span>
                  ) : (
                    <span className="text-orange-400 font-bold text-[10px] flex items-center gap-0.5 group-hover:text-orange-300 transition-colors">
                      <span>Details</span>
                      <ArrowRight className="w-2.5 h-2.5" />
                    </span>
                  )
                ) : isOpen ? (
                  <span className="bg-[#F35F03] hover:bg-[#ff761f] text-white font-bold text-[10px] px-2 py-0.5 rounded shadow-sm">
                    JOIN
                  </span>
                ) : (
                  <span className="text-zinc-400 text-[10px] flex items-center gap-0.5">
                    <span>View</span>
                    <ArrowRight className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </Link>
    </div>
  );
};

export default function Tournaments() {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const defaultTab = searchParams.get("tab") || "all";

  const autoCloseTournaments = (tournamentsList) => {
    // Preserve organizer's open status and normalize missing status
    return (tournamentsList || []).map(t => {
      if (!t.status) {
        return { ...t, status: "Registration Open" };
      }
      return t;
    });
  };

  // ⚡ FRAME-0 SYNCHRONOUS PRE-HYDRATION (Instant 0ms render from memory / local storage)
  const getInitialTournaments = () => {
    if (ramTournaments && Array.isArray(ramTournaments) && ramTournaments.length > 0) return ramTournaments;
    try {
      const mem = cacheGet('tournaments_list');
      if (mem && mem.length > 0) return autoCloseTournaments(mem);
      const local = localStorage.getItem('battlehub_tournaments_cache_v2');
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed) && parsed.length > 0) return autoCloseTournaments(parsed);
      }
    } catch (e) {}
    return [];
  };

  const getInitialMyRegs = () => {
    if (ramMyRegs && Array.isArray(ramMyRegs) && ramMyRegs.length > 0) return ramMyRegs;
    try {
      const cached = localStorage.getItem('bh_my_regs_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  };

  const initialTourns = getInitialTournaments();
  const initialMyRegs = getInitialMyRegs();

  const [tournaments, setTournaments] = useState(initialTourns);
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('bh_cached_profile_v2');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.id) return parsed;
      }
    } catch {}
    return null;
  });
  const [followedOrganizerIds, setFollowedOrganizerIds] = useState(new Set());
  const [verifiedOrganizerIds, setVerifiedOrganizerIds] = useState(new Set());
  const [loading, setLoading] = useState(() => initialTourns.length === 0);
  const [loadingMyMatches, setLoadingMyMatches] = useState(() => initialMyRegs.length === 0);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  const [statusFilter, setStatusFilter] = useState("upcoming");
  const [exploreFilters, setExploreFilters] = useState([]);
  const [draftExploreFilters, setDraftExploreFilters] = useState([]);
  const [isExploreFilterOpen, setIsExploreFilterOpen] = useState(false);
  const exploreFilterRef = useRef(null);
  const [myStatusFilter, setMyStatusFilter] = useState(() => {
    const s = new URLSearchParams(location.search).get("status");
    if (s === "closed") return "completed";
    return s || "upcoming";
  });
  const [mainTab, setMainTab] = useState(defaultTab);
  const [myRegistrations, setMyRegistrations] = useState(initialMyRegs);
  const [myTournamentsMap, setMyTournamentsMap] = useState(() => {
    if (ramMyTourneysMap && typeof ramMyTourneysMap === 'object' && Object.keys(ramMyTourneysMap).length > 0) {
      return ramMyTourneysMap;
    }
    try {
      const cached = localStorage.getItem('bh_my_tourneys_map');
      if (cached) {
        const parsed = JSON.parse(cached);
        ramMyTourneysMap = parsed;
        return parsed;
      }
    } catch (e) {}
    return {};
  });
  const [drawerSection, setDrawerSection] = useState(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 12;
  const [currentTime, setCurrentTime] = useState(() => Date.now());

  const filteredTournaments = useMemo(() => {
    let filtered = tournaments;

    if (searchQuery) {
      filtered = filtered.filter(t => matchesSearchQuery(t, searchQuery));
    }

    if (statusFilter === "upcoming") {
      filtered = filtered.filter(t => isRegOpen(t));
    } else if (statusFilter === "live") {
      filtered = filtered.filter(t => isLive(t));
    } else if (statusFilter === "closed") {
      filtered = filtered.filter(t => isRegClosed(t) || (!isRegOpen(t) && !isLive(t) && !isCompleted(t)));
    } else if (statusFilter === "completed") {
      filtered = filtered.filter(t => isCompleted(t));
    }

    return filtered;
  }, [tournaments, searchQuery, statusFilter]);

  const qualifiers = useMemo(() => filteredTournaments.filter(t => t.tournament_type === "Qualifier" || !t.tournament_type), [filteredTournaments]);
  const semifinals = useMemo(() => filteredTournaments.filter(t => t.tournament_type === "Semifinal"), [filteredTournaments]);
  const grandFinals = useMemo(() => filteredTournaments.filter(t => t.tournament_type === "Grand Final"), [filteredTournaments]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    loadData(false);
    const onAppRefresh = () => {
      if (!window.location.pathname.toLowerCase().includes('tournament')) return;
      loadData(true);
    };
    window.addEventListener('bh_app_refresh', onAppRefresh);
    window.addEventListener('bh_reload_data', onAppRefresh);
    return () => {
      window.removeEventListener('bh_app_refresh', onAppRefresh);
      window.removeEventListener('bh_reload_data', onAppRefresh);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tab = params.get("tab") || "all";
    setMainTab(tab);
    const statusParam = params.get("status");
    if (statusParam) setMyStatusFilter(statusParam === "closed" ? "completed" : statusParam);
  }, [location.search]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, statusFilter]);

  

  const loadData = async (force = false) => {
    const CACHE_STORAGE_KEY = 'battlehub_tournaments_cache_v2';

    // 1. Fetch fresh tournaments silently from Supabase (Zero-wait SWR + Boot Promise reuse)
    const fetchTournamentsPromise = (async () => {
      try {
        let t = [];
        if (!force && typeof window !== 'undefined' && window.__BH_BOOT_TOURNAMENTS_PROMISE__) {
          const bp = window.__BH_BOOT_TOURNAMENTS_PROMISE__;
          window.__BH_BOOT_TOURNAMENTS_PROMISE__ = null;
          const bootRes = await bp.catch(() => null);
          if (!bootRes?.error && Array.isArray(bootRes?.data) && bootRes.data.length > 0) {
            t = bootRes.data;
          }
        }
        if (!t || t.length === 0) {
          t = await Tournament.list("-created_date", 150).catch(() => []);
        }
        if (!t || t.length === 0) {
          t = await Tournament.list("-date_time", 150).catch(() => []);
        }
        if (!t || t.length === 0) {
          t = await Tournament.list(null, 150).catch(() => []);
        }
        const freshData = autoCloseTournaments(t || []);
        if (freshData && freshData.length > 0) {
          setTournaments(freshData);
          ramTournaments = freshData;
          ramPlayLastFetchedAt = Date.now();
          cacheSet('tournaments_list', freshData, 5 * 60 * 1000);
          prewarmImages(freshData.slice(0, 6).map(x => x.banner_url), { width: 480, limit: 6 });
          try {
            localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(freshData));
          } catch (e) {}
        }
      } catch (err) {
        console.warn("Tournament fetch fallback:", err);
      } finally {
        setLoading(false);
      }
    })();

    // 3. Verified Organizers & Admins Loader
    try {
      const [admins, verifiedUsers] = await Promise.all([
        User.filter({ role: 'admin' }).catch(() => []),
        User.filter({ is_verified: true }).catch(() => [])
      ]);
      const vIds = new Set([
        ...(admins || []).map(u => u.id),
        ...(verifiedUsers || []).map(u => u.id)
      ]);
      if (vIds.size > 0) {
        setVerifiedOrganizerIds(vIds);
      }
    } catch (e) {}

    // 4. User & Registrations Loader
    const fetchRegistrationsPromise = (async () => {
      try {
        const currentUser = await User.me().catch(() => null);
        if (currentUser) {
          setUser(currentUser);

          // Load followed organizer IDs
          try {
            const follows = await Follower.filter({ follower_id: currentUser.id }).catch(() => []);
            const fIds = new Set((follows || []).map(f => f.following_id).concat(currentUser.following || []));
            setFollowedOrganizerIds(fIds);
          } catch (e) {}

          // Query registrations for all aliases (Firebase UID, MongoDB id, Supabase UUID)
          const userIds = Array.from(getAllUserIds(currentUser));
          let regs = [];
          try {
            const orFilters = [];
            userIds.forEach(id => {
              if (id) {
                orFilters.push('team_leader_id.eq.' + id);
                orFilters.push('user_id.eq.' + id);
              }
            });
            const { data, error } = await supabase
              .from('registrations')
              .select('*')
              .or(orFilters.join(','))
              .order('created_date', { ascending: false });
            if (!error && data && data.length > 0) {
              regs = data;
            } else {
              regs = await Registration.filter({ team_leader_id: currentUser.id }, "-created_date").catch(() => []);
            }
          } catch (e) {
            regs = await Registration.filter({ team_leader_id: currentUser.id }, "-created_date").catch(() => []);
          }

          // Filter out cancelled or withdrawn registrations
          const validRegs = (regs || []).filter(r => 
            r && 
            r.status !== "Cancelled" && 
            !r.is_cancelled && 
            r.status !== "Withdrawn"
          );
          setMyRegistrations(validRegs);

          // Batch fetch ALL registered tournament details directly from Supabase
          const tournamentIds = [...new Set(validRegs.map(r => r.tournament_id).filter(Boolean))];
          if (tournamentIds.length > 0) {
            try {
              const { data: dbTournaments, error: tErr } = await supabase
                .from('tournaments')
                .select('*')
                .in('id', tournamentIds);

              const map = {};
              if (!tErr && dbTournaments) {
                dbTournaments.forEach(t => {
                  map[t.id] = t;
                });
              }
              // Ensure any tournament without DB record has fallback object from registration
              validRegs.forEach(r => {
                if (!map[r.tournament_id]) {
                  map[r.tournament_id] = {
                    id: r.tournament_id,
                    title: r.tournament_title || 'Tournament Match',
                    status: r.status === 'Registered' ? 'Upcoming' : (r.status || 'Upcoming')
                  };
                }
              });
              setMyTournamentsMap(map);
              setMyRegistrations(validRegs);
              ramMyRegs = validRegs;
              ramMyTourneysMap = map;

              // Cache registrations & tournaments map for Frame-0 instant load
              try {
                localStorage.setItem('bh_my_regs_cache', JSON.stringify(validRegs));
                localStorage.setItem('bh_my_tourneys_map', JSON.stringify(map));
                localStorage.setItem('bh_my_match_count', String(validRegs.length));
              } catch (e) {}

              // Smart Auto-Tab: If user has 0 upcoming & 0 live matches, but has completed matches,
              // automatically switch to "completed" so user immediately sees their match cards!
              const hasUpcoming = validRegs.some(r => {
                const t = map[r.tournament_id];
                if (!t) return false;
                const s = String(t.status || "").trim().toLowerCase();
                return s !== "live" && s !== "ongoing" && s !== "completed" && s !== "cancelled" && s !== "ended";
              });
              const hasLive = validRegs.some(r => {
                const t = map[r.tournament_id];
                if (!t) return false;
                const s = String(t.status || "").trim().toLowerCase();
                return s === "live" || s === "ongoing";
              });

              if (!hasUpcoming && !hasLive && validRegs.length > 0) {
                setMyStatusFilter("completed");
              }
            } catch (tEx) {
              console.warn('[Tournaments] Batch tournament fetch error:', tEx);
            }
          }
        }
      } catch (e) {}
    })();

    fetchRegistrationsPromise.finally(() => {
      setLoadingMyMatches(false);
    });
  };

  

  const liveMyMatches = useMemo(() => {
    return (myRegistrations || []).filter(r => {
      const t = myTournamentsMap[r.tournament_id] || { id: r.tournament_id, title: r.tournament_title, status: r.status || 'Upcoming' };
      if (!t) return false;
      const s = String(t.status || "").trim().toLowerCase();
      const isLiveMatch = s === "live" || s === "ongoing";
      if (!isLiveMatch) return false;
      return matchesSearchQuery(t, searchQuery);
    });
  }, [myRegistrations, myTournamentsMap, searchQuery]);

  const upcomingMyMatches = useMemo(() => {
    return (myRegistrations || [])
      .filter(r => {
        const t = myTournamentsMap[r.tournament_id] || { id: r.tournament_id, title: r.tournament_title, status: r.status || 'Upcoming' };
        if (!t) return false;
        const s = String(t.status || "").trim().toLowerCase();
        const isUpcoming = s !== "live" && s !== "ongoing" && s !== "completed" && s !== "cancelled" && s !== "ended";
        if (!isUpcoming) return false;
        return matchesSearchQuery(t, searchQuery);
      })
      .sort((a, b) => {
        const tA = myTournamentsMap[a.tournament_id];
        const tB = myTournamentsMap[b.tournament_id];
        const timeA = getEffectiveMatchTimestamp(tA?.date_time, currentTime);
        const timeB = getEffectiveMatchTimestamp(tB?.date_time, currentTime);
        return timeA - timeB;
      });
  }, [myRegistrations, myTournamentsMap, currentTime, searchQuery]);

  const pastMyMatches = useMemo(() => {
    return (myRegistrations || [])
      .filter(r => {
        const t = myTournamentsMap[r.tournament_id];
        if (!t) return false;
        const s = String(t.status || "").trim().toLowerCase();
        const isPast = s === "completed" || s === "cancelled" || s === "ended";
        if (!isPast) return false;
        return matchesSearchQuery(t, searchQuery);
      })
      .sort((a, b) => {
        const tA = myTournamentsMap[a.tournament_id];
        const tB = myTournamentsMap[b.tournament_id];
        return new Date(tB?.date_time || 0) - new Date(tA?.date_time || 0);
      });
  }, [myRegistrations, myTournamentsMap, searchQuery]);

  // Smart 3-Section Partitioning & BH-Rank Algorithm for Upcoming Tournaments
  const { followedHostTournaments, startingSoonTournaments, algorithmicTournaments } = useMemo(() => {
    if (statusFilter !== "upcoming" || searchQuery) {
      return { followedHostTournaments: [], startingSoonTournaments: [], algorithmicTournaments: [] };
    }

    const openMatches = filteredTournaments.filter(t => isRegOpen(t));
    const allocatedIds = new Set();
    const now = Date.now();

    // 1. Starting Soon Tournaments (Highest priority: starting within next 24 hours)
    const startingSoon = [];
    openMatches.forEach(t => {
      const matchTime = new Date(t.date_time).getTime();
      if (!isNaN(matchTime)) {
        const diffHours = (matchTime - now) / (1000 * 60 * 60);
        if (diffHours >= -2 && diffHours <= 24) {
          startingSoon.push(t);
          allocatedIds.add(t.id);
        }
      }
    });
    startingSoon.sort((a, b) => new Date(a.date_time || 0) - new Date(b.date_time || 0));

    // 2. Followed Host Tournaments (Excludes any matches already shown in Starting Soon)
    const followed = [];
    if (followedOrganizerIds && followedOrganizerIds.size > 0) {
      openMatches.forEach(t => {
        if (allocatedIds.has(t.id)) return;
        const isFollowed = (t.organizer_id && followedOrganizerIds.has(t.organizer_id)) ||
                           (t.created_by && followedOrganizerIds.has(t.created_by));
        if (isFollowed) {
          followed.push(t);
          allocatedIds.add(t.id);
        }
      });
      followed.sort((a, b) => new Date(a.date_time || 0) - new Date(b.date_time || 0));
    }

    // 3. Algorithmic Tournaments (Excludes matches in Starting Soon and Followed)
    const remaining = openMatches.filter(t => !allocatedIds.has(t.id));
    const calculateScore = (t) => {
      let score = 0;
      const matchTime = new Date(t.date_time).getTime();
      if (!isNaN(matchTime)) {
        const diffHours = (matchTime - now) / (1000 * 60 * 60);
        if (diffHours > 0 && diffHours <= 12) score += 150;
        else if (diffHours > 0 && diffHours <= 24) score += 100;
        else if (diffHours > 0 && diffHours <= 48) score += 50;
        else score += 10;
      }

      // Slot fill ratio
      const fill = (t.current_teams || 0) / Math.max(1, t.max_teams || 1);
      if (fill >= 1) score -= 2000;
      else if (fill >= 0.8) score += 200;
      else if (fill >= 0.5) score += 100;
      else score += 20;

      // Prize pool weight
      const prize = Number(t.prize_pool || 0);
      if (prize >= 10000) score += 120;
      else if (prize >= 5000) score += 70;
      else if (prize >= 1000) score += 40;
      else score += 10;

      return score;
    };

    remaining.sort((a, b) => calculateScore(b) - calculateScore(a));

    return {
      followedHostTournaments: followed,
      startingSoonTournaments: startingSoon,
      algorithmicTournaments: remaining
    };
  }, [filteredTournaments, statusFilter, searchQuery, followedOrganizerIds]);

  const rawExploreTournaments = algorithmicTournaments;
  const isExploreFilterActive = exploreFilters.length > 0;

  const filteredExploreTournaments = useMemo(() => {
    if (!exploreFilters || exploreFilters.length === 0) return rawExploreTournaments;
    return rawExploreTournaments.filter((t) =>
      exploreFilters.includes(getTournamentFilterCategory(t))
    );
  }, [rawExploreTournaments, exploreFilters]);

  useEffect(() => {
    if (!isExploreFilterOpen) return;
    const handleOutsideClick = (event) => {
      if (exploreFilterRef.current && !exploreFilterRef.current.contains(event.target)) {
        setDraftExploreFilters(exploreFilters);
        setIsExploreFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
    };
  }, [isExploreFilterOpen, exploreFilters]);

  const handleOpenExploreFilters = () => {
    setDraftExploreFilters(exploreFilters);
    setIsExploreFilterOpen(true);
  };

  const handleToggleDraftFilter = (filterId) => {
    setDraftExploreFilters((prev) =>
      prev.includes(filterId)
        ? prev.filter((id) => id !== filterId)
        : [...prev, filterId]
    );
  };

  const handleApplyExploreFilters = () => {
    setExploreFilters(draftExploreFilters);
    setIsExploreFilterOpen(false);
  };

  return (
    <div className="min-h-screen bg-black text-white pb-28">
      {/* Main Tabs / Morphing Sliding Search Bubble Header (Synced lockstep with global header) */}
      <div
        className="sticky left-0 right-0 z-40 bh-synced-subheader bg-black/95 border-b border-white/[0.08] before:content-[''] before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top,0px)] before:bg-black/95 before:pointer-events-none"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 3.5rem)' }}
      >
          <div className="max-w-6xl mx-auto px-2.5 sm:px-5 md:px-6 flex items-center justify-between h-10 sm:h-11">
            <div className="flex-1 relative flex items-center h-full mr-2 overflow-hidden">
              {/* Base Tabs: Swept over & erased as search bubble slides from right to left */}
              <div
                className="w-full flex items-center h-full"
                style={{
                  opacity: isSearchOpen ? 0 : 1,
                  transform: isSearchOpen ? 'translateX(-8px)' : 'translateX(0px)',
                  transition: 'opacity 220ms ease-out, transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
                  pointerEvents: isSearchOpen ? 'none' : 'auto'
                }}
              >
                <button
                  onClick={() => setMainTab("all")}
                  className={`flex-1 h-full text-sm sm:text-base font-bold relative flex items-center justify-center gap-2 cursor-pointer select-none transition-colors ${
                    mainTab === "all"
                      ? "text-[#F35F03]"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <span>All Tournaments</span>
                  {mainTab === "all" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.7)]" />
                  )}
                </button>
                <button
                  onClick={() => setMainTab("my")}
                  className={`flex-1 h-full text-sm sm:text-base font-bold relative flex items-center justify-center gap-2 cursor-pointer select-none transition-colors ${
                    mainTab === "my"
                      ? "text-[#F35F03]"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <span>My Matches</span>
                  {(upcomingMyMatches.length + liveMyMatches.length + pastMyMatches.length) > 0 && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-bold bg-zinc-900 text-zinc-300 border border-white/[0.08]">
                      {upcomingMyMatches.length + liveMyMatches.length + pastMyMatches.length}
                    </span>
                  )}
                  {mainTab === "my" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.7)]" />
                  )}
                </button>
              </div>

              {/* Sliding Search Bubble: Expands from Search Button (Right) to the Left */}
              <div
                className="absolute inset-y-1 sm:inset-y-1.5 left-0 right-0 flex items-center bg-[#0e0e11] hover:bg-[#141418] focus-within:bg-[#141418] border border-white/15 focus-within:border-[#F35F03] rounded-full overflow-hidden shadow-lg z-20"
                style={{
                  clipPath: isSearchOpen ? 'inset(0 0 0 0% round 9999px)' : 'inset(0 0 0 100% round 9999px)',
                  opacity: isSearchOpen ? 1 : 0,
                  pointerEvents: isSearchOpen ? 'auto' : 'none',
                  transition: 'clip-path 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out',
                  willChange: 'clip-path, opacity'
                }}
              >
                <Search className="w-3.5 h-3.5 text-[#F35F03] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={mainTab === "my" ? "Search your matches by name, map, mode, host..." : "Search tournaments by name, map, mode, host..."}
                  className="w-full h-full bg-transparent pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      searchInputRef.current?.focus({ preventScroll: true });
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    title="Clear text"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Right: Morphing Search/Cut Circular Button (Matching Chats & Friends Standard) */}
            <button
              type="button"
              onClick={() => {
                if (isSearchOpen) {
                  searchInputRef.current?.blur();
                  setIsSearchOpen(false);
                  setSearchQuery("");
                } else {
                  setIsSearchOpen(true);
                  setTimeout(() => {
                    searchInputRef.current?.focus({ preventScroll: true });
                  }, 80);
                }
              }}
              className={`w-8 h-8 rounded-full border relative flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 shrink-0 ${
                isSearchOpen
                  ? "text-white border-white/20 bg-zinc-800"
                  : "text-zinc-400 hover:text-white border-white/10 bg-zinc-900/90 hover:bg-zinc-800"
              }`}
              aria-label={isSearchOpen ? "Close search" : "Search Tournaments"}
              title={isSearchOpen ? "Close search" : "Search Tournaments"}
            >
              <Search
                className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                  isSearchOpen
                    ? "opacity-0 rotate-90 scale-50 pointer-events-none"
                    : "opacity-100 rotate-0 scale-100"
                }`}
              />
              <X
                className={`w-3.5 h-3.5 absolute transition-all duration-200 ease-out ${
                  isSearchOpen
                    ? "opacity-100 rotate-0 scale-100 text-white"
                    : "opacity-0 -rotate-90 scale-50 pointer-events-none"
                }`}
              />
            </button>
          </div>
      </div>

      <div className="px-2.5 sm:px-5 md:px-6 pt-3 sm:pt-3.5">
        <div className="max-w-6xl mx-auto space-y-2 sm:space-y-2.5">
          {/* Tab 1: All Tournaments */}
        {mainTab === "all" && (
          <div className="space-y-3 sm:space-y-3.5">
            {/* Mega Tournaments Hero Slider (Max 3) */}
            {!searchQuery && (
              loading && tournaments.length === 0 ? (
                <div className="w-full h-44 sm:h-52 md:h-56 bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-4 animate-pulse mb-3 overflow-hidden flex flex-col justify-between shadow-lg shadow-black/40">
                  <div className="flex justify-between items-start">
                    <div className="h-5 w-28 bg-zinc-900 rounded-md" />
                    <div className="h-5 w-16 bg-zinc-900 rounded-md" />
                  </div>
                  <div className="space-y-2">
                    <div className="h-6 w-1/2 bg-zinc-900 rounded" />
                    <div className="h-4 w-1/3 bg-zinc-900/80 rounded" />
                  </div>
                </div>
              ) : (
                <MegaTournamentHeroSlider tournaments={tournaments} />
              )
            )}

            {/* Primary Status Tabs (Standard Underline Switching) */}
            <div className="relative grid grid-cols-3 border-b border-white/[0.08] w-full">
              {[
                { key: "upcoming", label: "Upcoming" },
                { key: "live", label: "Live", live: true },
                { key: "closed", label: "Closed" },
              ].map((tab) => {
                const active = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`w-full py-3 sm:py-3.5 px-2 text-sm sm:text-base md:text-lg font-black uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer select-none ${
                      active
                        ? "text-[#F35F03]"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {tab.live && (
                      <span className="w-2 h-2 rounded-full bg-red-500" />
                    )}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
              <div
                className="pointer-events-none absolute bottom-0 left-0 w-1/3 h-[2.5px] bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.75)] transition-transform duration-200 ease-out will-change-transform"
                style={{
                  transform: `translateX(${statusFilter === "live" ? 100 : statusFilter === "closed" ? 200 : 0}%)`
                }}
              />
            </div>

            {/* Content Display */}
            {loading && tournaments.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 pt-1">
                {Array(8).fill(0).map((_, i) => (
                  <TournamentCardSkeleton key={i} />
                ))}
              </div>
            ) : filteredTournaments.length === 0 ? (
              <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-12 text-center space-y-3 my-4 shadow-xl shadow-black/50">
                <div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center mx-auto text-zinc-500">
                  <Trophy className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-zinc-200">No Tournaments Found</h3>
                  <p className="text-xs text-zinc-500 mt-1 max-w-sm mx-auto">
                    {searchQuery ? `No tournaments match "${searchQuery}". Try a different keyword.` : "There are no tournaments currently available in this status."}
                  </p>
                </div>
                {searchQuery && (
                  <Button
                    onClick={() => {
                      setSearchQuery("");
                      setIsSearchOpen(false);
                    }}
                    variant="outline"
                    size="sm"
                    className="text-xs border-white/[0.12] bg-zinc-900 text-zinc-200 hover:bg-zinc-800 mt-2"
                  >
                    Clear Search
                  </Button>
                )}
              </div>
            ) : statusFilter === "closed" ? (
              /* Closed Tournaments Category Split */
              <div className="space-y-5 pt-1">
                {qualifiers.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2.5">
                      <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                      <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">Qualifiers</h2>
                      <span className="text-[11px] text-zinc-500 font-semibold">({qualifiers.length})</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                      {qualifiers.slice(0, page * PAGE_SIZE).map((tournament) => (
                        <TournamentCard key={tournament.id} tournament={tournament} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                      ))}
                    </div>
                  </div>
                )}

                {semifinals.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2.5">
                      <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                      <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">Semifinals</h2>
                      <span className="text-[11px] text-zinc-500 font-semibold">({semifinals.length})</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                      {semifinals.slice(0, page * PAGE_SIZE).map((tournament) => (
                        <TournamentCard key={tournament.id} tournament={tournament} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                      ))}
                    </div>
                  </div>
                )}

                {grandFinals.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2.5">
                      <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                      <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">Grand Finals</h2>
                      <span className="text-[11px] text-zinc-500 font-semibold">({grandFinals.length})</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                      {grandFinals.slice(0, page * PAGE_SIZE).map((tournament) => (
                        <TournamentCard key={tournament.id} tournament={tournament} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                      ))}
                    </div>
                  </div>
                )}

                {qualifiers.length === 0 && semifinals.length === 0 && grandFinals.length === 0 && (
                  <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-10 text-center space-y-3 shadow-xl shadow-black/50">
                    <div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center mx-auto text-zinc-500">
                      <Trophy className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-zinc-200">No Closed Tournaments</h3>
                      <p className="text-xs text-zinc-500 mt-1">There are no closed tournaments available right now.</p>
                    </div>
                  </div>
                )}
              </div>
            ) : statusFilter === "upcoming" && !searchQuery ? (
              /* 3-Section Smart Feed (BH-Rank Algorithm) */
              <div className="space-y-5 pt-1">
                {/* Section 1: Starting Soon (4 Cards Preview + View All Slide Drawer) */}
                {startingSoonTournaments.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                        <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">
                          Starting Soon
                        </h2>
                        <span className="text-[11px] text-zinc-500 font-semibold">
                          ({startingSoonTournaments.length})
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                      {startingSoonTournaments.slice(0, 4).map((tournament) => (
                        <TournamentCard
                          key={tournament.id}
                          tournament={tournament}
                          verifiedOrganizerIds={verifiedOrganizerIds}
                          currentTime={currentTime}
                        />
                      ))}
                    </div>
                    {startingSoonTournaments.length > 4 && (
                      <div className="flex justify-center pt-0.5">
                        <button
                          onClick={() => setDrawerSection({ title: "Starting Soon", tournaments: startingSoonTournaments })}
                          className="w-full sm:w-auto px-6 py-2 rounded-xl bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 text-zinc-200 text-xs font-bold border border-white/[0.08] hover:border-white/20 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <span>View All ({startingSoonTournaments.length})</span>
                          <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Section 2: From Hosts You Follow (4 Cards Preview + View All Slide Drawer) */}
                {followedHostTournaments.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                        <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">
                          From Hosts You Follow
                        </h2>
                        <span className="text-[11px] text-zinc-500 font-semibold">
                          ({followedHostTournaments.length})
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                      {followedHostTournaments.slice(0, 4).map((tournament) => (
                        <TournamentCard
                          key={tournament.id}
                          tournament={tournament}
                          verifiedOrganizerIds={verifiedOrganizerIds}
                          currentTime={currentTime}
                        />
                      ))}
                    </div>
                    {followedHostTournaments.length > 4 && (
                      <div className="flex justify-center pt-0.5">
                        <button
                          onClick={() => setDrawerSection({ title: "From Hosts You Follow", tournaments: followedHostTournaments })}
                          className="w-full sm:w-auto px-6 py-2 rounded-xl bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 text-zinc-200 text-xs font-bold border border-white/[0.08] hover:border-white/20 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <span>View All ({followedHostTournaments.length})</span>
                          <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Section 3: Explore Tournaments (BH-Rank Algorithm) */}
                {rawExploreTournaments.length > 0 ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                        <h2 className="text-xs sm:text-sm font-bold text-zinc-200 uppercase tracking-wider">
                          Explore Tournaments
                        </h2>
                      </div>

                      {/* Right-aligned Checklist Filters Trigger / In-place Tick Apply */}
                      <div className="relative shrink-0" ref={exploreFilterRef}>
                        {isExploreFilterOpen ? (
                          <button
                            type="button"
                            onClick={handleApplyExploreFilters}
                            aria-label="Apply filters"
                            title="Apply filters"
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#F35F03] text-white border border-[#F35F03] shadow-md shadow-[#F35F03]/25 transition-all active:scale-95 cursor-pointer select-none"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                            <span>Apply</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleOpenExploreFilters}
                            aria-label="Open filters"
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all active:scale-95 cursor-pointer select-none border ${
                              isExploreFilterActive
                                ? "bg-zinc-950/90 text-[#F35F03] border-[#F35F03]/55 shadow-sm shadow-[#F35F03]/10"
                                : "bg-zinc-950/90 text-zinc-300 hover:text-white border-white/[0.1] hover:border-white/25"
                            }`}
                          >
                            <ListChecks className="w-3.5 h-3.5" />
                            <span>Filters</span>
                            {isExploreFilterActive && (
                              <span className="text-[11px] font-extrabold leading-none">
                                {exploreFilters.length}
                              </span>
                            )}
                          </button>
                        )}

                        {isExploreFilterOpen && (
                          <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-white/[0.12] p-1.5 shadow-2xl shadow-black/90 z-30 space-y-0.5">
                            {EXPLORE_FILTERS.map((filter) => {
                              const checked = draftExploreFilters.includes(filter.id);
                              return (
                                <button
                                  key={filter.id}
                                  type="button"
                                  onClick={() => handleToggleDraftFilter(filter.id)}
                                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer select-none ${
                                    checked
                                      ? "bg-white/[0.06] text-white font-semibold"
                                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 font-medium"
                                  }`}
                                >
                                  <span>{filter.label}</span>
                                  <span
                                    className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors shrink-0 ${
                                      checked
                                        ? "bg-[#F35F03] border-[#F35F03] text-white"
                                        : "border-zinc-600 bg-transparent"
                                    }`}
                                  >
                                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {filteredExploreTournaments.length > 0 ? (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                          {filteredExploreTournaments.slice(0, 8).map((tournament) => (
                            <TournamentCard key={tournament.id} tournament={tournament} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                          ))}
                        </div>
                        {filteredExploreTournaments.length > 8 && (
                          <div className="flex justify-center pt-0.5">
                            <button
                              onClick={() => setDrawerSection({
                                title: exploreFilters.length === 1
                                  ? `Explore · ${EXPLORE_FILTERS.find((f) => f.id === exploreFilters[0])?.label || "Tournaments"}`
                                  : "Explore Tournaments",
                                tournaments: filteredExploreTournaments
                              })}
                              className="w-full sm:w-auto px-6 py-2 rounded-xl bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 text-zinc-200 text-xs font-bold border border-white/[0.08] hover:border-white/20 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                            >
                              <span>View All ({filteredExploreTournaments.length})</span>
                              <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl px-4 py-7 text-center flex flex-col items-center justify-center gap-2.5 shadow-lg shadow-black/40">
                        <div className="w-9 h-9 rounded-full bg-[#F35F03]/10 border border-[#F35F03]/25 flex items-center justify-center text-[#F35F03]">
                          {exploreFilters.length === 1 && exploreFilters[0] === "offline_games" ? (
                            <MapPin className="w-4 h-4" />
                          ) : exploreFilters.length === 1 && exploreFilters[0] === "online_events" ? (
                            <Sparkles className="w-4 h-4" />
                          ) : exploreFilters.length === 1 && exploreFilters[0] === "offline_events" ? (
                            <Calendar className="w-4 h-4" />
                          ) : (
                            <Gamepad2 className="w-4 h-4" />
                          )}
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-zinc-200">
                            {exploreFilters.length === 1
                              ? `No ${EXPLORE_FILTERS.find((f) => f.id === exploreFilters[0])?.label} live right now`
                              : "No matching tournaments live right now"}
                          </p>
                          <p className="text-[11px] text-zinc-500 max-w-xs">
                            Try selecting different categories in Filters or clear filters to show all open tournaments.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setExploreFilters([]);
                            setDraftExploreFilters([]);
                          }}
                          className="px-3.5 py-1.5 rounded-full text-[11px] font-bold bg-zinc-900 hover:bg-zinc-800 text-[#F35F03] border border-[#F35F03]/40 transition-all cursor-pointer"
                        >
                          Clear Filters
                        </button>
                      </div>
                    )}
                  </div>
                ) : (followedHostTournaments.length === 0 && startingSoonTournaments.length === 0 && (
                  <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-10 text-center space-y-3 shadow-xl shadow-black/50">
                    <div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center mx-auto text-zinc-500">
                      <Trophy className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-zinc-200">No Upcoming Tournaments</h3>
                      <p className="text-xs text-zinc-500 mt-1">There are no open tournaments available right now.</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              /* Regular / Search / Live Grid */
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 pt-1">
                  {filteredTournaments.slice(0, page * PAGE_SIZE).map((tournament) => (
                    <TournamentCard key={tournament.id} tournament={tournament} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                  ))}
                </div>
                {filteredTournaments.length > page * PAGE_SIZE && (
                  <div className="flex justify-center mt-6">
                    <Button 
                      onClick={() => setPage(p => p + 1)} 
                      variant="outline" 
                      className="border-white/[0.08] bg-zinc-950/90 text-zinc-300 hover:bg-zinc-900 hover:text-white text-xs font-semibold px-6 py-2 rounded-xl transition-all shadow-sm"
                    >
                      Load More ({filteredTournaments.length - page * PAGE_SIZE} more)
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Tab 2: My Matches */}
        {mainTab === "my" && (
          <div className="space-y-3 sm:space-y-3.5">
            {/* Primary Status Tabs (Standard Underline Switching) */}
            <div className="relative grid grid-cols-3 border-b border-white/[0.08] w-full">
              {[
                { key: "upcoming", label: "Upcoming", count: upcomingMyMatches.length },
                { key: "live", label: "Live", count: liveMyMatches.length, hasLiveMatches: liveMyMatches.length > 0 },
                { key: "completed", label: "Completed", count: pastMyMatches.length },
              ].map((tab) => {
                const active = myStatusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setMyStatusFilter(tab.key)}
                    className={`w-full py-3 sm:py-3.5 px-1.5 text-[13px] sm:text-base font-black uppercase tracking-wide transition-colors flex items-center justify-center gap-1.5 cursor-pointer select-none ${
                      active
                        ? "text-[#F35F03]"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {tab.hasLiveMatches && (
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                    )}
                    <span>{tab.label}</span>
                    <span className={`text-[11px] sm:text-xs font-bold ${
                      active ? "text-[#F35F03]/85" : "text-zinc-500"
                    }`}>
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
              <div
                className="pointer-events-none absolute bottom-0 left-0 w-1/3 h-[2.5px] bg-[#F35F03] shadow-[0_0_10px_rgba(243,95,3,0.75)] transition-transform duration-200 ease-out will-change-transform"
                style={{
                  transform: `translateX(${myStatusFilter === "live" ? 100 : (myStatusFilter === "completed" || myStatusFilter === "closed") ? 200 : 0}%)`
                }}
              />
            </div>

            {loadingMyMatches && myRegistrations.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 pt-1">
                {Array(8).fill(0).map((_, i) => (
                  <TournamentCardSkeleton key={i} />
                ))}
              </div>
            ) : myRegistrations.length === 0 ? (
              <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-12 text-center space-y-4 my-4 shadow-xl shadow-black/50">
                <div className="w-14 h-14 rounded-full bg-zinc-900 flex items-center justify-center mx-auto text-zinc-500">
                  <Trophy className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-semibold text-zinc-200">No Registered Matches</h3>
                  <p className="text-xs sm:text-sm text-zinc-500 mt-1 max-w-sm mx-auto">
                    You haven't registered for any tournaments yet. Join an open tournament to start playing!
                  </p>
                </div>
                <button 
                  onClick={() => setMainTab("all")} 
                  className="bg-[#F35F03] hover:bg-[#ff761f] active:scale-95 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition-all shadow-md shadow-[#F35F03]/25"
                >
                  Browse Tournaments
                </button>
              </div>
            ) : myStatusFilter === "live" ? (
              liveMyMatches.length > 0 ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 pt-1">
                    {liveMyMatches.slice(0, 20).map((registration) => {
                      const tournament = myTournamentsMap[registration.tournament_id];
                      if (!tournament) return null;
                      return (
                        <TournamentCard key={registration.id} tournament={tournament} registration={registration} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                      );
                    })}
                  </div>
                  {liveMyMatches.length > 20 && (
                    <div className="flex justify-center pt-1">
                      <button
                        onClick={() => setDrawerSection({
                          title: "Live Matches",
                          tournaments: liveMyMatches.map(r => ({ ...myTournamentsMap[r.tournament_id], registration: r })).filter(t => t.id)
                        })}
                        className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 text-zinc-200 text-xs font-bold border border-white/[0.08] hover:border-white/20 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <span>View All ({liveMyMatches.length})</span>
                        <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-12 text-center space-y-3 my-4 shadow-xl shadow-black/50">
                  <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto text-red-400">
                    <span className="w-3 h-3 rounded-full bg-red-500 animate-ping" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-zinc-200">
                      {searchQuery ? "No Matches Found" : "No Live Matches"}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
                      {searchQuery 
                        ? `No live matches found matching "${searchQuery}".`
                        : "None of your registered matches are live right now. When the organizer starts the room, your match will appear here!"}
                    </p>
                  </div>
                </div>
              )
            ) : (myStatusFilter === "completed" || myStatusFilter === "closed") ? (
              pastMyMatches.length > 0 ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 pt-1">
                    {pastMyMatches.slice(0, 20).map((registration) => {
                      const tournament = myTournamentsMap[registration.tournament_id];
                      if (!tournament) return null;
                      return (
                        <TournamentCard key={registration.id} tournament={tournament} registration={registration} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                      );
                    })}
                  </div>
                  {pastMyMatches.length > 20 && (
                    <div className="flex justify-center pt-1">
                      <button
                        onClick={() => setDrawerSection({
                          title: "Completed Matches",
                          tournaments: pastMyMatches.map(r => ({ ...myTournamentsMap[r.tournament_id], registration: r })).filter(t => t.id)
                        })}
                        className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 text-zinc-200 text-xs font-bold border border-white/[0.08] hover:border-white/20 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <span>View All ({pastMyMatches.length})</span>
                        <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-12 text-center space-y-3 my-4 shadow-xl shadow-black/50">
                  <div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center mx-auto text-zinc-500">
                    <Trophy className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-zinc-200">
                      {searchQuery ? "No Matches Found" : "No Completed Matches"}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
                      {searchQuery
                        ? `No completed matches found matching "${searchQuery}".`
                        : "You don't have any completed match history yet."}
                    </p>
                  </div>
                </div>
              )
            ) : (
              /* myStatusFilter === "upcoming" (default) */
              upcomingMyMatches.length > 0 ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 pt-1">
                    {upcomingMyMatches.slice(0, 20).map((registration) => {
                      const tournament = myTournamentsMap[registration.tournament_id];
                      if (!tournament) return null;
                      return (
                        <TournamentCard key={registration.id} tournament={tournament} registration={registration} verifiedOrganizerIds={verifiedOrganizerIds} currentTime={currentTime} />
                      );
                    })}
                  </div>
                  {upcomingMyMatches.length > 20 && (
                    <div className="flex justify-center pt-1">
                      <button
                        onClick={() => setDrawerSection({
                          title: "Upcoming Matches",
                          tournaments: upcomingMyMatches.map(r => ({ ...myTournamentsMap[r.tournament_id], registration: r })).filter(t => t.id)
                        })}
                        className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-zinc-950/90 hover:bg-zinc-900 active:scale-95 text-zinc-200 text-xs font-bold border border-white/[0.08] hover:border-white/20 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <span>View All ({upcomingMyMatches.length})</span>
                        <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl p-12 text-center space-y-3 my-4 shadow-xl shadow-black/50">
                  <div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center mx-auto text-zinc-500">
                    <Trophy className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-zinc-200">
                      {searchQuery ? "No Matches Found" : "No Upcoming Matches"}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
                      {searchQuery
                        ? `No upcoming matches found matching "${searchQuery}".`
                        : "You haven't registered for any upcoming tournaments yet. Join an open tournament!"}
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                    <button 
                      onClick={() => { setMainTab("all"); setStatusFilter("upcoming"); }} 
                      className="bg-[#F35F03] hover:bg-[#ff761f] active:scale-95 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition-all shadow-md shadow-[#F35F03]/25"
                    >
                      Browse Tournaments
                    </button>
                    {pastMyMatches.length > 0 && (
                      <button 
                        onClick={() => setMyStatusFilter("completed")} 
                        className="bg-zinc-900 hover:bg-zinc-800 text-orange-400 border border-[#F35F03]/30 hover:border-[#F35F03]/60 active:scale-95 text-xs font-bold px-4 py-2.5 rounded-xl transition-all"
                      >
                        View Completed Matches ({pastMyMatches.length})
                      </button>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        )}

        </div>
      </div>

      {/* Floating Action Button for Admin: Create Tournament */}
      {user?.role === 'admin' && (
        <Link to={createPageUrl("CreateTournament")}>
          <button 
            className="fixed bottom-20 right-4 sm:right-6 z-40 bg-[#F35F03] hover:bg-[#ff761f] active:scale-90 text-white w-13 h-13 sm:w-14 sm:h-14 rounded-full shadow-[0_0_20px_rgba(243,95,3,0.5)] flex items-center justify-center border border-orange-400/50 transition-all cursor-pointer"
            title="Create Tournament"
            aria-label="Create Tournament"
          >
            <Plus className="w-7 h-7 stroke-[2.5]" />
          </button>
        </Link>
      )}

      {/* Side Slide-in Sheet for View All Tournaments */}
      <Sheet open={Boolean(drawerSection)} onOpenChange={(open) => !open && setDrawerSection(null)}>
        <SheetContent 
          side="right" 
          hideClose={true}
          className="w-full sm:max-w-lg md:max-w-xl bg-black border-l border-white/[0.08] p-0 flex flex-col h-full z-[150] text-white"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{drawerSection?.title || "Tournaments"}</SheetTitle>
            <SheetDescription>Full list of {drawerSection?.title || "tournaments"}</SheetDescription>
          </SheetHeader>

          {/* Drawer Header with Back Button */}
          <div className="p-3.5 sm:p-4 border-b border-white/[0.08] flex items-center justify-between sticky top-0 bg-black/95 backdrop-blur-md z-10">
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => setDrawerSection(null)}
                className="text-zinc-300 hover:text-white p-1.5 -ml-1 rounded-full hover:bg-zinc-900 active:scale-90 transition-all cursor-pointer flex items-center justify-center"
                title="Back"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5 text-zinc-200" />
              </button>
              <div className="flex items-center gap-2">
                <span className="w-1 h-3.5 rounded-full bg-[#F35F03] shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-zinc-200 uppercase tracking-wider">
                  {drawerSection?.title}
                </h2>
                <span className="text-xs text-zinc-500 font-semibold">
                  ({drawerSection?.tournaments?.length || 0})
                </span>
              </div>
            </div>
          </div>

          {/* Drawer Body: All Tournaments in 2-Column Grid */}
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 pb-24 no-scrollbar">
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              {drawerSection?.tournaments?.map((tournament) => (
                <div key={tournament.id || tournament.registration?.id} onClick={() => setDrawerSection(null)}>
                  <TournamentCard
                    tournament={tournament}
                    registration={tournament.registration}
                    verifiedOrganizerIds={verifiedOrganizerIds}
                    currentTime={currentTime}
                  />
                </div>
              ))}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}