import React, { useState, useEffect, useRef, useMemo } from "react";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Trophy, Calendar, Users, ChevronLeft, ChevronRight, Flame, ArrowRight } from "lucide-react";
import { format } from "date-fns";
import SmoothImage from "@/components/common/SmoothImage";
import { prewarmImages } from "@/lib/imageOptimizer";

export default function MegaTournamentHeroSlider({ tournaments = [] }) {
  const isRegOpen = (t) => {
    if (!t) return false;
    const s = String(t.status || "").trim().toLowerCase();
    return s === "registration open" || s === "open" || s === "upcoming";
  };

  // Select maximum 3 top/mega tournaments
  const megaTournaments = useMemo(() => {
    if (!tournaments || tournaments.length === 0) return [];

    // Filter for tournaments with Registration Open
    const openTournaments = tournaments.filter(isRegOpen);

    // Sort by highest prize pool first, then closest upcoming date
    const sorted = [...openTournaments].sort((a, b) => {
      const prizeA = Number(a.prize_pool || 0);
      const prizeB = Number(b.prize_pool || 0);
      if (prizeB !== prizeA) return prizeB - prizeA;

      return new Date(a.date_time || 0) - new Date(b.date_time || 0);
    });

    return sorted.slice(0, 3);
  }, [tournaments]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);

  useEffect(() => {
    if (megaTournaments.length > 0) {
      prewarmImages(megaTournaments.map((t) => t.banner_url), { width: 960, limit: 3 });
    }
  }, [megaTournaments]);

  // Auto-slide every 4.5 seconds
  useEffect(() => {
    if (megaTournaments.length <= 1 || isPaused) return;

    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % megaTournaments.length);
    }, 4500);

    return () => clearInterval(interval);
  }, [megaTournaments.length, isPaused]);

  if (megaTournaments.length === 0) return null;

  const goTo = (idx) => {
    setCurrentIndex(idx);
  };

  const handlePrev = (e) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev - 1 + megaTournaments.length) % megaTournaments.length);
  };

  const handleNext = (e) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev + 1) % megaTournaments.length);
  };

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    setIsPaused(true);
  };

  const handleTouchEnd = (e) => {
    const diffX = touchStartX.current - e.changedTouches[0].clientX;
    const diffY = touchStartY.current - e.changedTouches[0].clientY;

    // Ensure horizontal swipe
    if (Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY)) {
      if (diffX > 0) {
        // Swipe left -> Next
        setCurrentIndex((prev) => (prev + 1) % megaTournaments.length);
      } else {
        // Swipe right -> Prev
        setCurrentIndex((prev) => (prev - 1 + megaTournaments.length) % megaTournaments.length);
      }
    }

    setTimeout(() => setIsPaused(false), 2000);
  };

  return (
    <div 
      className="relative w-full h-44 sm:h-52 md:h-56 rounded-2xl overflow-hidden border border-white/[0.08] bg-zinc-950 group select-none shadow-lg shadow-black/50"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Sliding Track */}
      <div 
        className="flex w-full h-full transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${currentIndex * 100}%)` }}
      >
        {megaTournaments.map((tournament, idx) => {
          const isLive = tournament.status === "Live";
          const formattedDate = (() => {
            try {
              const d = new Date(tournament.date_time);
              if (isNaN(d.getTime())) return "TBD";
              return format(d, "MMM d, h:mm a");
            } catch (e) {
              return "TBD";
            }
          })();

          return (
            <div 
              key={tournament.id}
              className="w-full h-full flex-shrink-0 relative overflow-hidden"
            >
              {/* Background Image / Banner */}
              {tournament.banner_url ? (
                <SmoothImage
                  src={tournament.banner_url}
                  alt={tournament.title}
                  width={960}
                  priority={idx === 0}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-zinc-900 to-black flex items-center justify-center">
                  <Trophy className="w-16 h-16 text-orange-500/30" />
                </div>
              )}

              {/* Subtle gradient overlay: soft bottom for text/stats and subtle top for badges while keeping image clear */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/45 pointer-events-none" />

              {/* Slide Content: Clean top-to-bottom layout */}
              <div className="absolute inset-0 px-3.5 sm:px-12 pt-4 pb-6 sm:pb-6 flex flex-col justify-between z-10 pointer-events-none">
                {/* Top Row: Badges, Mode/Map */}
                <div className="flex items-center justify-between gap-2 pointer-events-auto">
                  {/* Left: Badges */}
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className="bg-emerald-500 text-white text-[10px] sm:text-xs font-bold px-2.5 py-0.5 rounded-md shadow-md">
                      OPEN
                    </span>
                    {tournament.tournament_type && tournament.tournament_type !== "Qualifier" && (
                      <span className="bg-black/75 backdrop-blur-sm text-zinc-200 border border-white/15 text-[10px] sm:text-xs px-2.5 py-0.5 rounded-md font-semibold shadow-md">
                        {tournament.tournament_type}
                      </span>
                    )}
                  </div>

                  {/* Right: Mode & Map */}
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {tournament.mode && (
                      <span className="bg-black/75 backdrop-blur-sm border border-white/15 text-zinc-200 text-[10px] sm:text-xs px-2.5 py-0.5 rounded-md font-medium shadow-md">
                        {tournament.mode}
                      </span>
                    )}
                    {tournament.map && (
                      <span className="bg-black/75 backdrop-blur-sm border border-white/15 text-zinc-300 text-[10px] sm:text-xs px-2.5 py-0.5 rounded-md font-medium hidden xs:inline-block shadow-md">
                        {tournament.map}
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Main Info & Action CTA */}
                <div className="space-y-2 pointer-events-auto">
                  {/* Tournament Title */}
                  <h2 className="text-white font-extrabold text-base sm:text-xl md:text-2xl line-clamp-1 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                    {tournament.title}
                  </h2>

                  {/* Bottom Stats & CTA Row */}
                  <div className="flex items-center justify-between gap-3 pt-0.5">
                    {/* Stats */}
                    <div className="flex items-center gap-3 sm:gap-4 text-xs text-zinc-200 flex-wrap drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                      {/* Prize Pool */}
                      <div className="flex items-center gap-1.5 text-yellow-400 font-extrabold text-sm sm:text-base">
                        <Trophy className="w-4 h-4 text-yellow-400 flex-shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]" />
                        <span>₹{(tournament.prize_pool || 0).toLocaleString()}</span>
                      </div>

                      {/* Schedule */}
                      <div className="flex items-center gap-1 text-zinc-200 text-[11px] sm:text-xs font-semibold">
                        <Calendar className="w-3.5 h-3.5 text-zinc-300 flex-shrink-0" />
                        <span>{formattedDate}</span>
                      </div>

                      {/* Slots */}
                      <div className="flex items-center gap-1 text-zinc-200 text-[11px] sm:text-xs font-semibold hidden sm:flex">
                        <Users className="w-3.5 h-3.5 text-zinc-300 flex-shrink-0" />
                        <span>{tournament.current_teams || 0}/{tournament.max_teams} Teams</span>
                      </div>
                    </div>

                    {/* CTA Button */}
                    <Link 
                      to={createPageUrl(`TournamentDetail?id=${tournament.id}`)}
                      onClick={() => {
                        try {
                          sessionStorage.setItem(`t_preview_${tournament.id}`, JSON.stringify(tournament));
                        } catch (e) {}
                      }}
                    >
                      <button className="bg-[#F35F03] hover:bg-[#ff761f] text-white font-bold text-xs sm:text-sm px-3.5 sm:px-5 py-2 rounded-xl flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer flex-shrink-0 shadow-lg shadow-[#F35F03]/25 whitespace-nowrap">
                        <span>Join Now</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Slide Indicator Dots: Bottom Center (Simple & Normal) */}
      {megaTournaments.length > 1 && (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-20">
          {megaTournaments.map((_, idx) => (
            <button
              key={idx}
              onClick={(e) => {
                e.stopPropagation();
                goTo(idx);
              }}
              className={`w-2 h-2 rounded-full transition-all duration-200 cursor-pointer ${
                currentIndex === idx
                  ? "bg-[#F35F03] scale-110"
                  : "bg-white/40 hover:bg-white/70"
              }`}
              aria-label={`Slide ${idx + 1}`}
            />
          ))}
        </div>
      )}

      {/* Prev / Next Arrows (Desktop Only - Never collides with text) */}
      {megaTournaments.length > 1 && (
        <>
          <button
            onClick={handlePrev}
            className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/80 border border-white/15 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-zinc-900 active:scale-90 z-20 cursor-pointer"
            aria-label="Previous Slide"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={handleNext}
            className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/80 border border-white/15 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-zinc-900 active:scale-90 z-20 cursor-pointer"
            aria-label="Next Slide"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </>
      )}
    </div>
  );
}
