import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Home, Trophy, MessageCircle, Menu, Film, Users, User as UserIcon, LayoutGrid, SquarePlay } from "lucide-react";
import { Registration } from "@/entities/Registration";
import { User } from "@/entities/User";
import { isBottomNavHidden } from "@/utils/bottomNavManager";
import { prefetchTabData } from "@/lib/prefetchEngine";

const SWIPE_PAGES = [
  createPageUrl("Home"),
  createPageUrl("Tournaments"),
  createPageUrl("GlobalChat"),
  createPageUrl("MediaFeed"),
  createPageUrl("Profile"),
];

// Refined, modern video play button with smooth squircle frame & optical center play arrow
export const WatchIcon = ({ className = "w-[22px] h-[22px]", ...props }) => (
  <svg 
    viewBox="0 0 24 24" 
    fill="none" 
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    {...props}
  >
    <rect 
      x="2.5" 
      y="3.5" 
      width="19" 
      height="17" 
      rx="4.5" 
      stroke="currentColor" 
      strokeWidth="1.9" 
      strokeLinecap="round" 
      strokeLinejoin="round" 
    />
    <path 
      d="M10 8.5L16 12L10 15.5V8.5Z" 
      fill="currentColor" 
      stroke="currentColor" 
      strokeWidth="1.2" 
      strokeLinejoin="round" 
      strokeLinecap="round"
    />
  </svg>
);

export default function BottomNavigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const [unreadChat, setUnreadChat] = useState(0);
  const [profileUnread, setProfileUnread] = useState(0);
  const [isNavHidden, setIsNavHidden] = useState(() => isBottomNavHidden());
  const [isScrollHidden, setIsScrollHidden] = useState(false);
  const lastScrollY = useRef(0);

  useEffect(() => {
    // Show navbar immediately when changing tabs/pages
    setIsScrollHidden(false);
    lastScrollY.current = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
  }, [location.pathname]);

  useEffect(() => {
    let ticking = false;

    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
          const deltaY = currentScrollY - lastScrollY.current;

          // 1. Always keep visible near the top of the page
          if (currentScrollY <= 20) {
            setIsScrollHidden(false);
            lastScrollY.current = currentScrollY;
            ticking = false;
            return;
          }

          // 2. Prevent overscroll beyond the page bottom from blocking up-scroll (iOS rubber-banding)
          const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight || 0;
          const clientHeight = window.innerHeight || 0;
          if (currentScrollY + clientHeight > scrollHeight + 10 && deltaY > 0) {
            lastScrollY.current = currentScrollY;
            ticking = false;
            return;
          }

          // 3. Instant trigger on scroll direction (no delay, start moving immediately)
          if (deltaY > 2) {
            // Started scrolling DOWN -> start hiding immediately
            setIsScrollHidden(true);
          } else if (deltaY < -2) {
            // Started scrolling UP (even from the very bottom of the page) -> start restoring immediately
            setIsScrollHidden(false);
          }

          lastScrollY.current = currentScrollY;
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    const handleVis = (e) => {
      setIsNavHidden(Boolean(e.detail?.hidden));
    };
    window.addEventListener("bottom-nav-visibility-change", handleVis);
    return () => {
      window.removeEventListener("bottom-nav-visibility-change", handleVis);
    };
  }, []);

  const [myMatchCount, setMyMatchCount] = useState(() => parseInt(localStorage.getItem('bh_my_match_count') || '0', 10));
  const lastMatchesLoadRef = useRef(0);
  const touchStartX = useRef(null);
  const touchStartY = useRef(null);

  useEffect(() => {
    // Read initial values from localStorage
    const syncFromStorage = () => {
      const count = parseInt(localStorage.getItem('unreadChatCount') || '0');
      setUnreadChat(count);
      const pCount = parseInt(localStorage.getItem('totalProfileUnread') || '0');
      setProfileUnread(pCount);
    };

    syncFromStorage();

    // Listen to instant events instead of polling every second
    const onProfileUpdate = (e) => {
      const total = e.detail?.total ?? parseInt(localStorage.getItem('totalProfileUnread') || '0');
      setProfileUnread(total);
    };

    window.addEventListener('profileUnreadUpdated', onProfileUpdate);

    // Fallback poll every 5s (not 1s) in case events are missed
    const interval = setInterval(syncFromStorage, 5000);

    return () => {
      window.removeEventListener('profileUnreadUpdated', onProfileUpdate);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const loadMyMatches = async () => {
      const now = Date.now();
      if (now - lastMatchesLoadRef.current < 60000 && lastMatchesLoadRef.current > 0) return;
      lastMatchesLoadRef.current = now;
      try {
        const user = await User.me();
        if (!user?.id) return;
        
        const regs = await Registration.filter({ team_leader_id: user.id }, null, 20);
        const validRegs = (regs || []).filter(r => r.status !== "Withdrawn" && r.status !== "Disqualified");
        if (validRegs.length === 0) {
          setMyMatchCount(0);
          return;
        }

        const tourneyIds = [...new Set(validRegs.map(r => r.tournament_id).filter(Boolean))];
        // Use cached Tournament.get lookups
        const tourneys = await Promise.all(tourneyIds.slice(0, 10).map(id => Tournament.get(id)));
        const activeCount = tourneys.filter(t => t && t.status !== "Completed").length;
        setMyMatchCount(activeCount);
        try { localStorage.setItem('bh_my_match_count', String(activeCount)); } catch(e) {}
      } catch {}
    };
    loadMyMatches();
  }, []);

  // Swipe navigation removed per user request

  if (location.pathname.includes('/MediaFeed') || location.pathname.includes('/SavedMedia')) {
    return null;
  }

  const navItems = [
    { name: "Home", path: createPageUrl("Home"), icon: Home },
    { name: "Play", path: createPageUrl("Tournaments"), icon: Trophy },
    { name: "Hub", path: createPageUrl("Profile"), icon: LayoutGrid },
    { name: "Community", path: createPageUrl("Community"), icon: Users },
    { name: "Watch", path: createPageUrl("MediaFeed"), icon: WatchIcon }
  ];


  return (
    <nav 
      id="bottom-nav" 
      className={`fixed bottom-0 left-0 right-0 z-[500] pointer-events-auto transition-transform duration-500 ease-[cubic-bezier(0.25,1,0.5,1)] will-change-transform ${
        (isNavHidden || isScrollHidden) ? 'translate-y-[calc(100%+36px)] pointer-events-none' : 'translate-y-0'
      }`}
    >
      {/* SVG Curved Cutout Notch Background */}
      <div className="relative h-16 w-full">
        <svg 
          className="absolute inset-0 w-full h-full drop-shadow-[0_-5px_15px_rgba(0,0,0,0.6)] pointer-events-none" 
          viewBox="0 0 375 64" 
          preserveAspectRatio="none"
        >
          {/* Base fill */}
          <path 
            d="M 0,10 Q 0,0 10,0 L 140,0 C 158,0 162,32 187.5,32 C 213,32 217,0 235,0 L 365,0 Q 375,0 375,10 L 375,64 L 0,64 Z" 
            className="fill-black"
            stroke="none"
          />
          {/* Top curve border only - NO side or bottom box strokes */}
          <path 
            d="M 0,10 Q 0,0 10,0 L 140,0 C 158,0 162,32 187.5,32 C 213,32 217,0 235,0 L 365,0 Q 375,0 375,10" 
            fill="none"
            className="stroke-white/10"
            strokeWidth="1.2"
          />
        </svg>

        {/* Navigation Grid */}
        <div className="relative z-10 grid grid-cols-5 gap-1 items-center h-full px-2">
          {navItems.map((item) => {
            const currentPath = location.pathname.toLowerCase();
            const targetPath = item.path.toLowerCase();
            const isHomeMatch = (targetPath === '/home' || targetPath === '/') && (currentPath === '/' || currentPath === '/home');
            const isActive = isHomeMatch || currentPath === targetPath || (targetPath !== '/' && targetPath !== '/home' && currentPath.startsWith(targetPath + '/'));
            const isCenter = item.name === "Hub" || item.name === "Menu";

            const handleTabClick = () => {
              if (isActive) {
                window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                if (document.documentElement) {
                  document.documentElement.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                }
              } else {
                window.scrollTo(0, 0);
                if (document.documentElement) document.documentElement.scrollTop = 0;
                if (document.body) document.body.scrollTop = 0;
              }
            };

            if (isCenter) {
              return (
                <div key={item.name} className="relative flex-1 flex justify-center h-full pointer-events-none group">
                  <Link
                    to={item.path}
                    onClick={handleTabClick}
                    onPointerEnter={() => prefetchTabData(item.name)}
                    onTouchStart={() => prefetchTabData(item.name)}
                    className={`pointer-events-auto absolute -top-4 w-[52px] h-[52px] rounded-full bg-black border-2 ${
                      isActive 
                        ? 'border-orange-500 shadow-[0_0_15px_rgba(243,95,3,0.5)]' 
                        : 'border-white/20 hover:border-white/40'
                    } flex items-center justify-center shadow-xl shadow-black/80 transition-all duration-300 hover:scale-105 active:scale-95`}
                  >
                    <item.icon className={`w-6 h-6 transition-all duration-300 ${isActive ? 'text-orange-500 scale-110 drop-shadow-[0_0_8px_rgba(243,95,3,0.5)]' : 'text-zinc-400 group-hover:text-zinc-200'}`} />
                    {profileUnread > 0 && (
                      <span className="absolute -top-1 -right-1 z-20 min-w-[18px] h-[18px] bg-red-500 rounded-full flex items-center justify-center text-[10px] font-bold text-white px-1 shadow-md border-2 border-black">
                        {profileUnread > 99 ? '99+' : profileUnread}
                      </span>
                    )}
                  </Link>
                  <span className={`absolute bottom-1 text-[10px] font-medium pointer-events-auto transition-colors ${isActive ? "text-orange-500 font-bold" : "text-zinc-400 group-hover:text-zinc-200"}`}>
                    <Link to={item.path} onClick={handleTabClick}>{item.name}</Link>
                  </span>
                </div>
              );
            }

            return (
              <Link
                key={item.name}
                to={item.path}
                onClick={handleTabClick}
                onPointerEnter={() => prefetchTabData(item.name)}
                onTouchStart={() => prefetchTabData(item.name)}
                className={`pointer-events-auto cursor-pointer flex flex-col items-center justify-center flex-1 h-full transition-all relative group outline-none select-none [-webkit-tap-highlight-color:transparent] ${isActive ? 'text-orange-500' : 'text-zinc-400 hover:text-zinc-200'}`}
              >
                {isActive && (
                  <div className="absolute top-0 w-8 h-[3px] bg-gradient-to-r from-orange-500 to-red-500 rounded-b-full shadow-[0_0_10px_rgba(243,95,3,0.8)]"></div>
                )}
                <div className="relative flex flex-col items-center justify-center h-full pt-1">
                  <item.icon className={`w-[22px] h-[22px] transition-transform ${isActive ? "scale-110 mb-0.5 drop-shadow-[0_0_8px_rgba(243,95,3,0.5)]" : ""}`} />
                  {item.name === "Chat" && unreadChat > 0 && (
                    <span className="absolute top-0 -right-2 w-2 h-2 bg-red-500 rounded-full animate-pulse border-2 border-black"></span>
                  )}
                  {(item.name === "Play" || item.name === "Tournament") && myMatchCount > 0 && location.pathname.toLowerCase().includes("tournaments") && (
                    <span className="absolute -top-1 -right-3 min-w-[16px] h-4 bg-orange-500 rounded-full flex items-center justify-center text-[9px] font-bold text-white px-1.5 border border-black">{myMatchCount}</span>
                  )}
                  <span className={`text-[10px] mt-1 font-medium transition-all ${isActive ? "font-bold" : ""}`}>
                    {item.name}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
      {/* Mobile gesture bar safe area solid black backing */}
      <div className="h-[env(safe-area-inset-bottom,0px)] bg-black w-full" />
    </nav>
  );
}
