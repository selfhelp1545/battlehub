import React from "react";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { prefetchTournamentPreview } from "@/lib/prefetchEngine";
import { Calendar, Users, Trophy, Flame, ArrowRight } from "lucide-react";
import { format } from "date-fns";
import LoopSlidingText from "@/components/shared/LoopSlidingText";
import SmoothImage from "@/components/common/SmoothImage";
import VerifiedBadge from "@/components/ui/VerifiedBadge";

export default function HomeTournamentCard({ tournament, registration, isMyMatch }) {
  if (!tournament) return null;

  const isOpen = String(tournament.status || "").trim().toLowerCase().includes("open") || String(tournament.status || "").trim().toLowerCase() === "upcoming";
  const isLive = String(tournament.status || "").trim().toLowerCase() === "live" || String(tournament.status || "").trim().toLowerCase() === "ongoing";

  const organizerName = tournament.organizer_name || tournament.created_by_name || "BattleHub";
  const nameUpper = String(organizerName).toUpperCase();
  const isVerified = Boolean(
    tournament.organizer_verified ||
    tournament.is_verified ||
    tournament.verified ||
    tournament.organizer_role === "admin" ||
    nameUpper.includes("BATTLEHUB") ||
    nameUpper.includes("ADMIN") ||
    nameUpper.includes("OFFICIAL")
  );

  const formatMatchDate = (dateTimeStr) => {
    try {
      const d = new Date(dateTimeStr);
      if (isNaN(d.getTime())) return "TBD";
      return format(d, "MMM d, h:mm a");
    } catch (e) {
      return "TBD";
    }
  };

  return (
    <div className="h-full">
      <Link
        to={createPageUrl(`TournamentDetail?id=${tournament.id}`)}
        draggable={false}
        onPointerEnter={() => prefetchTournamentPreview(tournament)}
        onTouchStart={() => prefetchTournamentPreview(tournament)}
        onClick={() => {
          try {
            sessionStorage.setItem(`t_preview_${tournament.id}`, JSON.stringify(tournament));
          } catch (e) {}
        }}
        className="block h-full outline-none select-none"
      >
        <div className="h-full bg-zinc-950/90 border border-white/[0.08] hover:border-[#F35F03]/50 rounded-2xl overflow-hidden group flex flex-col shadow-lg shadow-black/40 transition-all duration-200 active:scale-[0.98]">
          {/* Banner Container */}
          <div className="h-[86px] sm:h-28 relative overflow-hidden bg-zinc-900 flex-shrink-0">
            {tournament.banner_url ? (
              <SmoothImage
                src={tournament.banner_url}
                alt={tournament.title}
                width={480}
                loading="eager"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none select-none"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-zinc-900 to-black">
                <Flame className="w-8 h-8 text-orange-500/30" />
              </div>
            )}

            {/* Dark overlay */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/50 pointer-events-none" />

            {/* Top-Left: Organizer / Verified Badge */}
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

            {/* Top-Right: Status Badge */}
            <div className="absolute top-1.5 right-1.5 z-10">
              {isLive ? (
                <span className="bg-red-600 text-white font-bold px-1.5 py-0.5 text-[9px] rounded-md shadow-sm flex items-center gap-1 animate-pulse border border-red-400/40">
                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  LIVE
                </span>
              ) : isMyMatch ? (
                (() => {
                  const regStatus = String(registration?.status || "").trim().toLowerCase();
                  const isPlain = !regStatus || regStatus === "registered" || regStatus === "paid & confirmed" || regStatus === "confirmed";
                  if (isPlain) return null;
                  return (
                    <span className="bg-emerald-500/90 text-white font-bold px-1.5 py-0.5 text-[9px] rounded-md shadow-sm border border-emerald-400/40">
                      {registration.status}
                    </span>
                  );
                })()
              ) : isOpen ? (
                <span className="bg-emerald-500 text-white font-bold px-1.5 py-0.5 text-[9px] rounded-md shadow-sm">
                  OPEN
                </span>
              ) : (
                <span className="bg-zinc-900/90 text-zinc-300 font-bold px-1.5 py-0.5 text-[9px] rounded-md border border-white/[0.08]">
                  {tournament.status || "Closed"}
                </span>
              )}
            </div>
          </div>

          {/* Info Body */}
          <div className="p-2 sm:p-2.5 pb-2.5 flex flex-col flex-grow">
            <div className="mb-1.5 overflow-hidden">
              <LoopSlidingText
                text={tournament.title}
                className="text-white font-bold text-xs sm:text-sm group-hover:text-orange-400 transition-colors"
                containerClassName="w-full"
              />
            </div>

            {/* Pills / Tags */}
            <div className="flex items-center gap-1 flex-wrap mb-2">
              <span className="bg-zinc-900/80 text-zinc-300 border border-white/[0.08] text-[9px] px-1.5 py-0.5 rounded font-medium">
                {tournament.mode || "Squad"}
              </span>
              {tournament.tournament_type && tournament.tournament_type !== "Qualifier" && (
                <span className="bg-purple-950/60 text-purple-300 border border-purple-800/40 text-[9px] px-1.5 py-0.5 rounded font-bold">
                  {tournament.tournament_type}
                </span>
              )}
              {tournament.map && (
                <span className="bg-zinc-900/80 text-zinc-300 border border-white/[0.08] text-[9px] px-1.5 py-0.5 rounded font-medium">
                  {tournament.map}
                </span>
              )}
            </div>

            {/* Date & Prize Pool */}
            <div className="flex flex-col gap-1.5 mt-auto">
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <div className="flex items-center gap-1 min-w-0">
                  <Calendar className="w-3 h-3 flex-shrink-0 text-zinc-500" />
                  <span className="whitespace-nowrap overflow-hidden text-ellipsis">
                    {formatMatchDate(tournament.date_time)}
                  </span>
                </div>
                <div className="flex items-center gap-0.5 text-yellow-400 font-bold flex-shrink-0">
                  <Trophy className="w-3 h-3 text-yellow-400" />
                  <span>₹{(tournament.prize_pool || 0).toLocaleString()}</span>
                </div>
              </div>

              {/* Teams & CTA button */}
              <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-0.5">
                <div className="flex items-center gap-1">
                  <Users className="w-3 h-3 text-zinc-500" />
                  <span>{tournament.current_teams || 0}/{tournament.max_teams}</span>
                </div>

                {isMyMatch ? (
                  isLive ? (
                    <span className="text-red-400 font-bold text-[10px] flex items-center gap-0.5 group-hover:text-red-300 transition-colors">
                      Room Details <ArrowRight className="w-2.5 h-2.5" />
                    </span>
                  ) : (
                    <span className="text-orange-400 font-bold text-[10px] flex items-center gap-0.5 group-hover:text-orange-300 transition-colors">
                      Details <ArrowRight className="w-2.5 h-2.5" />
                    </span>
                  )
                ) : isOpen ? (
                  <span className="bg-[#F35F03] hover:bg-[#ff761f] text-white font-bold text-[10px] px-2 py-0.5 rounded shadow-sm">
                    JOIN
                  </span>
                ) : (
                  <span className="text-zinc-400 text-[10px] flex items-center gap-0.5">
                    View <ArrowRight className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </Link>
    </div>
  );
}
