import React, { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Banner } from "@/entities/Banner";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cacheGet, cacheSet } from "@/lib/cache";
import SmoothImage from "@/components/common/SmoothImage";
import { prewarmImages } from "@/lib/imageOptimizer";

const DEFAULT_BANNERS = [
  {
    id: "default_banner_1",
    image_url: "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=960&q=75",
    title: "BattleHub FF Esports",
    caption: "Daily Custom Tournaments & Cash Prizes",
    redirect_url: "/Tournaments"
  },
  {
    id: "default_banner_2",
    image_url: "https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=960&q=75",
    title: "Squad Scrims & Ranked Matches",
    caption: "Team up and dominate the battlegrounds",
    redirect_url: "/Tournaments"
  }
];

export default function BannerCarousel({ tournaments = [], initialBanners = null }) {
  const [banners, setBanners] = useState(() => {
    if (initialBanners && initialBanners.length > 0) return initialBanners.slice(0, 3);
    const cached = cacheGet("banners_active");
    if (cached && cached.length > 0) return cached.slice(0, 3);
    return DEFAULT_BANNERS;
  });
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);

  useEffect(() => {
    if (initialBanners && initialBanners.length > 0) {
      setBanners(initialBanners.slice(0, 3));
    }
  }, [initialBanners]);

  useEffect(() => {
    if (!initialBanners || initialBanners.length === 0) {
      loadBanners();
    }
  }, [tournaments]);

  useEffect(() => {
    if (banners && banners.length > 0) {
      prewarmImages(banners.map((b) => b.image_url), { width: 960, limit: 3 });
    }
  }, [banners]);

  // Auto-slide every 4.5s like Play section
  useEffect(() => {
    if (banners.length <= 1 || isPaused) return;

    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % banners.length);
    }, 4500);

    return () => clearInterval(interval);
  }, [banners.length, isPaused]);

  const loadBanners = async () => {
    const CACHE_KEY = "banners_active";
    const cached = cacheGet(CACHE_KEY);
    if (cached && cached.length > 0) {
      setBanners(cached.slice(0, 3));
      setLoading(false);
    }

    try {
      const activeBanners = await Banner.filter({ active: true }, "order").catch(() => []);
      if (activeBanners && activeBanners.length > 0) {
        const top3 = activeBanners.slice(0, 3);
        cacheSet(CACHE_KEY, top3, 10 * 60 * 1000);
        setBanners(top3);
      } else if (tournaments && tournaments.length > 0) {
        // Fallback to top 3 open tournaments if no banners are set
        const fallback = tournaments
          .filter(t => t.banner_url && String(t.status || "").toLowerCase().includes("open"))
          .slice(0, 3)
          .map(t => ({
            id: t.id,
            image_url: t.banner_url,
            title: t.title,
            caption: `Prize Pool: ₹${(t.prize_pool || 0).toLocaleString()}`,
            redirect_url: `/TournamentDetail?id=${t.id}`
          }));
        const resolved = fallback.length > 0 ? fallback : DEFAULT_BANNERS;
        setBanners(resolved);
        cacheSet(CACHE_KEY, resolved, 5 * 60 * 1000);
      } else if (!cached || cached.length === 0) {
        setBanners(DEFAULT_BANNERS);
      }
    } catch (e) {
      console.warn("Banner load error:", e);
    } finally {
      setLoading(false);
    }
  };

  const goTo = (idx) => {
    setCurrentIndex(idx);
  };

  const handlePrev = (e) => {
    e?.stopPropagation?.();
    setCurrentIndex((prev) => (prev - 1 + banners.length) % banners.length);
  };

  const handleNext = (e) => {
    e?.stopPropagation?.();
    setCurrentIndex((prev) => (prev + 1) % banners.length);
  };

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    setIsPaused(true);
  };

  const handleTouchEnd = (e) => {
    const diffX = touchStartX.current - e.changedTouches[0].clientX;
    const diffY = touchStartY.current - e.changedTouches[0].clientY;

    if (Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY)) {
      if (diffX > 0) {
        // Swipe left -> Next
        setCurrentIndex((prev) => (prev + 1) % banners.length);
      } else {
        // Swipe right -> Prev
        setCurrentIndex((prev) => (prev - 1 + banners.length) % banners.length);
      }
    }

    setTimeout(() => setIsPaused(false), 2000);
  };

  if (loading) {
    return (
      <div className="w-full h-[calc(15.5rem+env(safe-area-inset-top,0px))] sm:h-[calc(18.5rem+env(safe-area-inset-top,0px))] md:h-[calc(21rem+env(safe-area-inset-top,0px))] bh-shimmer" />
    );
  }

  if (banners.length === 0) return null;

  return (
    <div
      className="relative w-full h-[calc(15.5rem+env(safe-area-inset-top,0px))] sm:h-[calc(18.5rem+env(safe-area-inset-top,0px))] md:h-[calc(21rem+env(safe-area-inset-top,0px))] overflow-hidden bg-black group select-none"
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
        {banners.map((banner, idx) => (
          <div
            key={banner.id}
            className="w-full h-full flex-shrink-0 relative overflow-hidden"
          >
            {banner.redirect_url ? (
              banner.redirect_url.startsWith("http") ? (
                <a
                  href={banner.redirect_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-full h-full"
                >
                  <SmoothImage
                    src={banner.image_url}
                    alt={banner.title || "Banner"}
                    width={960}
                    priority={idx === 0}
                    fallback={DEFAULT_BANNERS[0].image_url}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                  />
                </a>
              ) : (
                <Link to={banner.redirect_url} className="block w-full h-full">
                  <SmoothImage
                    src={banner.image_url}
                    alt={banner.title || "Banner"}
                    width={960}
                    priority={idx === 0}
                    fallback={DEFAULT_BANNERS[0].image_url}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                  />
                </Link>
              )
            ) : (
              <SmoothImage
                src={banner.image_url}
                alt={banner.title || "Banner"}
                width={960}
                priority={idx === 0}
                fallback={DEFAULT_BANNERS[0].image_url}
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
              />
            )}
          </div>
        ))}
      </div>

      {/* Subtle Top Vignette so transparent header controls remain crisp over bright banners */}
      <div
        className="absolute inset-x-0 top-0 h-24 sm:h-28 pointer-events-none z-10"
        style={{
          background: "linear-gradient(to bottom, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.26) 54%, rgba(0,0,0,0) 100%)"
        }}
      />

      {/* Subtle Bottom Fade - Keeps banner artwork visible while melting cleanly into OLED Black */}
      <div
        className="absolute inset-x-0 bottom-0 h-10 sm:h-12 md:h-14 pointer-events-none z-10"
        style={{
          background: "linear-gradient(to top, #000000 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0) 100%)"
        }}
      />

      {/* Slide Indicator Dots: Positioned cleanly on the banner */}
      {banners.length > 1 && (
        <div className="absolute bottom-3.5 sm:bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-20 px-2 py-1 rounded-full bg-black/35 backdrop-blur-sm border border-white/10">
          {banners.map((_, idx) => (
            <button
              key={idx}
              onClick={(e) => {
                e.stopPropagation();
                goTo(idx);
              }}
              className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                currentIndex === idx
                  ? "w-4 bg-[#F35F03] shadow-[0_0_6px_rgba(243,95,3,0.75)]"
                  : "w-1.5 bg-white/55 hover:bg-white/85"
              }`}
              aria-label={`Slide ${idx + 1}`}
            />
          ))}
        </div>
      )}

      {/* Prev / Next Arrows (Desktop Only on hover) */}
      {banners.length > 1 && (
        <>
          <button
            onClick={handlePrev}
            className="hidden sm:flex absolute left-2 top-[calc(50%+1.5rem)] -translate-y-1/2 w-8 h-8 rounded-full bg-black/80 border border-white/10 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-zinc-900 active:scale-90 z-20 cursor-pointer"
            aria-label="Previous Slide"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={handleNext}
            className="hidden sm:flex absolute right-2 top-[calc(50%+1.5rem)] -translate-y-1/2 w-8 h-8 rounded-full bg-black/80 border border-white/10 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-zinc-900 active:scale-90 z-20 cursor-pointer"
            aria-label="Next Slide"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </>
      )}
    </div>
  );
}