import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, createContext, useContext } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
const MenuPage = React.lazy(() => import("./pages/Menu"));
import { createPageUrl } from "@/utils";
import { User } from "@/entities/User";
import { Diamond } from "@/entities/Diamond";
import { auth } from '@/api/firebaseClient';
import { db } from '@/lib/supabaseAdapter';
import { supabase } from '@/lib/supabaseClient';
import { collection, query, where, onSnapshot } from '@/lib/supabaseAdapter';
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import {
  ChevronLeft,
  Home,
  Trophy,
  Users,
  Shield,
  Menu,
  X,
  PlusCircle, Plus,
  BarChart2,
  Wallet,
  LogOut,
  User as UserIcon,
  HelpCircle,
  Bell,
  Star,
  BookOpen,
  MessageCircle,
  Gift,
  Coins,
  Gem
} from "lucide-react";
import { PlayerMessage } from "@/entities/PlayerMessage";
import { AppSettings } from "@/entities/AppSettings";
import { BHCoinStackIcon } from "@/components/ui/BHCoinIcon";
import { useRegisterBackHandler } from "@/lib/backNavigation";

import GlobalRegistrationMessage from "./components/GlobalRegistrationMessage";
import GlobalMatchCredentials from "./components/GlobalMatchCredentials";
const GlobalInviteManager = React.lazy(() => import("./components/GlobalInviteManager"));
const PartyInviteDrawer = React.lazy(() => import("./components/profile/v2/PartyInviteDrawer"));
const GlobalPartyInviteManager = React.lazy(() => import("./components/GlobalPartyInviteManager"));
import NotificationBell from "./components/NotificationBell";
import BottomNavigation from "./components/BottomNavigation";
import GlobalPullToRefresh from "@/components/common/GlobalPullToRefresh";
const WelcomeBonusHandler = React.lazy(() => import("./components/WelcomeBonusHandler"));
import ChatUnreadTracker from "./components/ChatUnreadTracker";
import ProfileUnreadTracker from "./components/ProfileUnreadTracker";
const PhoneNumberModal = React.lazy(() => import("./components/PhoneNumberModal"));
const GlobalGiftMailHandler = React.lazy(() => import("./components/GlobalGiftMailHandler"));
import GlobalRealtimeInbox from "./components/chat/GlobalRealtimeInbox";
import ShareTargetModal from "./components/chat/ShareTargetModal";
import { useAuth } from "@/lib/AuthContext";



import { useSupportUnreadCount } from "./components/admin/UnreadTrackers";
import { getCoreTabKey } from "@/utils/coreNavigation";

// --- CONTEXT LOGIC MOVED HERE ---
const SidebarContext = createContext();

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (context === undefined) {
    throw new Error('useSidebar must be used within a SidebarProvider');
  }
  return context;
}

function SidebarProvider({ children }) {
  const [open, setOpen] = useState(false);

  return (
    <SidebarContext.Provider value={{ open, setOpen }}>
      {children}
    </SidebarContext.Provider>
  );
}

function SidebarContent({ navItems, user, unreadMessages, unreadSupport, onLogout }) {
  const { setOpen } = useSidebar();
  const location = useLocation();

  return (
    <div className="flex flex-col h-full bg-gray-900 text-white">
      <div className="p-6 border-b border-gray-800 flex items-center gap-3">
        <img src="/logo.png" alt="Logo" className="w-8 h-8 object-contain drop-shadow-md" />
        <div className="flex items-center">
          <span className="font-bold text-2xl text-white tracking-normal">Battle</span>
          <span className="font-bold text-2xl text-orange-500 tracking-normal">Hub</span>
        </div>
      </div>
      <nav className="flex-1 px-4 py-6 space-y-2">
        {navItems.map((item) => (
          <Link
            key={item.name}
            to={item.href}
            onClick={() => setOpen(false)}
            className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-semibold transition-all ${
              location.pathname === item.href
                ? "bg-gradient-to-r from-orange-600/20 to-red-500/20 text-orange-300"
                : "text-gray-300 hover:bg-gray-800 hover:text-white"
            }`}
          >
            <item.icon className="w-5 h-5" />
            <span>{item.name}</span>
            {item.name === "Support" && unreadSupport > 0 && (
              <Badge className="ml-auto bg-red-500 text-white animate-pulse">{unreadSupport}</Badge>
            )}
          </Link>
        ))}
        {user?.role === "admin" && (
          <Link
            to={createPageUrl("AdminDashboard")}
            onClick={() => setOpen(false)}
            className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-semibold transition-all ${
              location.pathname === createPageUrl("AdminDashboard")
                ? "bg-gradient-to-r from-red-500/20 to-orange-600/20 text-red-300"
                : "text-gray-300 hover:bg-gray-800 hover:text-white"
            }`}
          >
            <Shield className="w-5 h-5 text-red-400" />
            <span>Admin Dashboard</span>
          </Link>
        )}
      </nav>
      <div className="p-4 border-t border-gray-800">
        <Button onClick={onLogout} className="w-full bg-red-600 hover:bg-red-700">
          <LogOut className="w-4 h-4 mr-2" />
          Logout
        </Button>
      </div>
    </div>
  );
}

const isHomePath = (pathname = "") => {
  const normalized = String(pathname).toLowerCase();
  return normalized === "/" || normalized === "/home" || normalized === createPageUrl("Home").toLowerCase();
};

function Header({ user, onLogout, unreadMessages, onLoginClick, isMenuOpen, setIsMenuOpen }) {
  const { user: authUser } = useAuth();
  const currentUser = user || authUser;
  const { open, setOpen } = useSidebar();
  const navigate = useNavigate();
  const location = useLocation();
  const isHomePage = isHomePath(location.pathname);
  const headerRef = useRef(null);

  useRegisterBackHandler(isMenuOpen, () => setIsMenuOpen(false));
  const [searchParams] = useSearchParams();
  const isProfileSubpage = location.pathname.toLowerCase().includes('profile') && Boolean(
    searchParams.get('panel') || 
    searchParams.get('tab') === 'store'
  );

  const shouldHideHeader = isProfileSubpage;
  const isWalletPage = location.pathname.toLowerCase().includes("wallet");

  // Auto-hide header on scroll down, show immediately on scroll up
  const [isScrollHidden, setIsScrollHidden] = useState(false);
  const lastScrollY = useRef(0);

  const applyHomeScrollBackdrop = useCallback((scrollY) => {
    const el = headerRef.current;
    if (!el) return;
    if (!isHomePage) {
      el.style.backgroundColor = "";
      el.style.borderBottomColor = "";
      el.style.backdropFilter = "";
      el.style.WebkitBackdropFilter = "";
      return;
    }

    const progress = Math.min(1, Math.max(0, scrollY / 110));
    const bgAlpha = (progress * 0.92).toFixed(3);
    const borderAlpha = (progress * 0.1).toFixed(3);
    const blurPx = (progress * 16).toFixed(1);

    el.style.backgroundColor = `rgba(0, 0, 0, ${bgAlpha})`;
    el.style.borderBottomColor = `rgba(255, 255, 255, ${borderAlpha})`;
    const blurValue = progress > 0.02 ? `blur(${blurPx}px)` : "none";
    el.style.backdropFilter = blurValue;
    el.style.WebkitBackdropFilter = blurValue;
  }, [isHomePage]);

  useLayoutEffect(() => {
    const hidden = shouldHideHeader || (!isWalletPage && isScrollHidden);
    document.documentElement.setAttribute("data-header-hidden", hidden ? "1" : "0");
    return () => {
      document.documentElement.setAttribute("data-header-hidden", "0");
    };
  }, [shouldHideHeader, isWalletPage, isScrollHidden]);

  useLayoutEffect(() => {
    setIsScrollHidden(false);
    const initialY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    lastScrollY.current = initialY;
    applyHomeScrollBackdrop(initialY);
  }, [location.pathname, applyHomeScrollBackdrop]);

  useEffect(() => {
    if (isWalletPage) {
      setIsScrollHidden(false);
      applyHomeScrollBackdrop(0);
      return;
    }

    let ticking = false;

    const onScroll = () => {
      if (isMenuOpen) return;
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
          const deltaY = currentScrollY - lastScrollY.current;

          applyHomeScrollBackdrop(currentScrollY);

          if (currentScrollY <= 20) {
            setIsScrollHidden(false);
            lastScrollY.current = currentScrollY;
            ticking = false;
            return;
          }

          const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight || 0;
          const clientHeight = window.innerHeight || 0;
          if (currentScrollY + clientHeight > scrollHeight + 10 && deltaY > 0) {
            lastScrollY.current = currentScrollY;
            ticking = false;
            return;
          }

          if (deltaY > 2) {
            setIsScrollHidden(true);
          } else if (deltaY < -2) {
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
  }, [isMenuOpen, isWalletPage, applyHomeScrollBackdrop]);

  const [balances, setBalances] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem("bh_wallet_cache_v2") || "null");
      if (cached && typeof cached.coins === 'number') {
        return { diamonds: cached.diamonds || 0, coins: cached.coins || 0 };
      }
    } catch (e) {}
    return { diamonds: 0, coins: 0 };
  });

  // Reset glass-mode just in case it was applied
  useEffect(() => {
    document.documentElement.classList.remove("glass-mode");
    localStorage.removeItem("glassMode");
  }, []);

  useEffect(() => {
    const uid = currentUser?.id;
    const authId = currentUser?.auth_id || auth.currentUser?.uid;
    if (!uid && !authId) return;

    // ⚡ Direct Fast-Path Wallet Fetch from Supabase wallets table
    const fetchWalletBalance = async () => {
      try {
        const filters = [];
        if (uid) {
          filters.push(`user_id.eq.${uid}`);
          filters.push(`id.eq.${uid}`);
        }
        if (authId && authId !== uid) {
          filters.push(`user_id.eq.${authId}`);
          filters.push(`id.eq.${authId}`);
        }

        const { data, error } = await supabase
          .from('wallets')
          .select('id, user_id, bh_coin_balance, diamond_balance, deposit, bonus, winnings')
          .or(filters.join(','))
          .order('bh_coin_balance', { ascending: false })
          .limit(1);

        if (data && data.length > 0) {
          const w = data[0];
          const totalCoins = Number(w.bh_coin_balance ?? 0);
          const totalDiamonds = Number(w.diamond_balance ?? 0);
          setBalances({
            diamonds: totalDiamonds,
            coins: totalCoins
          });
          try {
            const existingCache = JSON.parse(localStorage.getItem("bh_wallet_cache_v2") || "{}");
            localStorage.setItem("bh_wallet_cache_v2", JSON.stringify({
              ...existingCache,
              coins: totalCoins,
              diamonds: totalDiamonds
            }));
          } catch (e) {}
        }
      } catch (err) {
        console.warn("Wallet balance fetch error:", err);
      }
    };

    fetchWalletBalance();

    const handleBalanceUpdate = (e) => {
      if (e?.detail?.newBalances) {
        setBalances({
          diamonds: Number(e?.detail?.newBalances?.diamonds || 0),
          coins: Number(e?.detail?.newBalances?.totalCoins || e?.detail?.newBalances?.coins || 0)
        });
      } else {
        fetchWalletBalance();
      }
    };

    window.addEventListener("wallet_updated", handleBalanceUpdate);
    window.addEventListener("wallet-balance-updated", handleBalanceUpdate);
    window.addEventListener("wallet_balance_updated", handleBalanceUpdate);

    return () => {
      window.removeEventListener("wallet_updated", handleBalanceUpdate);
      window.removeEventListener("wallet-balance-updated", handleBalanceUpdate);
      window.removeEventListener("wallet_balance_updated", handleBalanceUpdate);
    };
  }, [currentUser?.id, currentUser?.auth_id]);

  return (
    <header 
      ref={headerRef}
      id="main-header"
      className={`fixed top-0 left-0 right-0 z-[300] border-b bh-synced-header ${
        isHomePage
          ? "border-transparent"
          : "bg-black/90 backdrop-blur-lg border-white/10"
      }`}
      style={{
        paddingTop: "env(safe-area-inset-top, 0px)",
        height: "calc(3.5rem + env(safe-area-inset-top, 0px))"
      }}
    >
      <div className="max-w-screen-2xl mx-auto pl-0.5 pr-1 sm:px-6 lg:px-8 h-full">
        <div className="flex items-center justify-between h-full">
          <div className="flex items-center h-full">
            {isWalletPage ? (
              <div className="flex items-center gap-2.5 select-none pl-1 sm:pl-0">
                <button 
                  type="button"
                  onClick={() => {
                    if ((window.history.state?.idx ?? 0) > 0) {
                      navigate(-1);
                    } else {
                      navigate(createPageUrl("Home"));
                    }
                  }}
                  className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
                  aria-label="Go back"
                  title="Go back"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-[#F35F03] shrink-0" />
                  <h1 className="text-base font-black tracking-wider text-white uppercase leading-tight">
                    WALLET
                  </h1>
                </div>
              </div>
            ) : currentUser ? (
              <button 
                type="button"
                onClick={() => {
                  setIsMenuOpen(prev => !prev);
                }}
                className={`relative h-full pl-1 pr-2 sm:px-3 flex flex-shrink-0 items-center justify-center cursor-pointer hover:text-white hover:bg-white/5 active:bg-white/10 active:scale-95 transition-all duration-200 rounded-xl bg-transparent border-none outline-none select-none touch-manipulation z-20 pointer-events-auto ${
                  isHomePage ? "text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]" : "text-gray-300"
                }`}
                aria-label="Toggle menu"
              >
                {isMenuOpen ? (
                  <X className="w-7 h-7 text-white transition-transform duration-200 rotate-90" strokeWidth={1.8} />
                ) : (
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-7 h-7 transition-transform duration-200 hover:scale-105">
                    <line x1="3" y1="7" x2="16" y2="7"></line>
                    <line x1="3" y1="12" x2="21" y2="12"></line>
                    <line x1="3" y1="17" x2="11" y2="17"></line>
                  </svg>
                )}
              </button>
            ) : (
              <div className="w-10 h-10" />
            )}
          </div>
          <div className="flex items-center h-full gap-1 sm:gap-2.5">
            {!isWalletPage && currentUser && (
              <button 
                type="button"
                onClick={() => navigate(createPageUrl("Wallet"))}
                className="relative flex items-center h-full py-1.5 cursor-pointer outline-none select-none z-20 pointer-events-auto touch-manipulation group"
                title="Wallet"
              >
                <div className={`flex items-center gap-2 sm:gap-2.5 h-10 px-3 sm:px-3.5 rounded-full border transition-all group-active:scale-95 ${
                  isHomePage
                    ? "bg-black/45 backdrop-blur-md group-hover:bg-black/60 group-active:bg-black/75 border-white/20 group-hover:border-white/35"
                    : "bg-white/[0.04] group-hover:bg-white/[0.08] group-active:bg-white/[0.12] border-white/15 group-hover:border-white/30"
                }`}>
                  <BHCoinStackIcon className="w-[28px] h-[20px] shrink-0 group-hover:scale-105 transition-transform drop-shadow-[0_1px_6px_rgba(243,95,3,0.35)]" />
                  <span className="text-sm font-bold text-white tracking-wide drop-shadow-sm">
                    {balances.coins.toLocaleString()}
                  </span>
                  <div className="w-[22px] h-[22px] flex items-center justify-center rounded-[5px] border border-gray-600/70 group-hover:border-white/50 bg-white/[0.05] group-hover:bg-white/[0.15] transition-colors shrink-0 ml-0.5">
                    <Plus className="w-3.5 h-3.5 text-gray-200 group-hover:text-white" strokeWidth={2.5} />
                  </div>
                </div>
              </button>
            )}
            {!isWalletPage && currentUser && <NotificationBell user={currentUser} />}
            {!currentUser && location.pathname !== createPageUrl("Login") && location.pathname !== "/login" && location.pathname !== "/auth/login" && (
              <Button onClick={() => navigate(createPageUrl("Login"))} size="sm" className="bg-gradient-to-r from-orange-600 to-red-500">
                Login
              </Button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

const getBottomNavIndex = (pathName, pageName) => {
  const normPath = (pathName || "").replace(/^\//, '').toLowerCase();
  const normPage = (pageName || "").toLowerCase();
  if (normPath === "" || normPath === "home" || normPage === "home") return 0;
  if (normPath.startsWith("tournaments") || normPage === "tournaments") return 1;
  if (normPath.startsWith("profile") || normPage === "profile") return 2;
  if (normPath.startsWith("community") || normPage === "community") return 3;
  if (normPath.startsWith("mediafeed") || normPage === "mediafeed") return 4;
  return -1;
};

function LayoutContent({ children, currentPageName }) {
  const [user, setUser] = useState(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { user: authUser, logout: authLogout } = useAuth();
  const [loading, setLoading] = useState(true);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [referralPageVisible, setReferralPageVisible] = useState(true);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const { open, setOpen } = useSidebar();
  const navigate = useNavigate();
  const location = useLocation();

  const currentTabIdx = getBottomNavIndex(location.pathname, currentPageName);
  const prevTabIdxRef = React.useRef(currentTabIdx);
  const [slideDirection, setSlideDirection] = useState(0);

  useEffect(() => {
    if (currentTabIdx !== -1 && prevTabIdxRef.current !== -1 && currentTabIdx !== prevTabIdxRef.current) {
      setSlideDirection(currentTabIdx > prevTabIdxRef.current ? 1 : -1);
    } else {
      setSlideDirection(0);
    }
    prevTabIdxRef.current = currentTabIdx;
  }, [location.pathname, currentPageName, currentTabIdx]);
  
  const unreadSupport = useSupportUnreadCount(user?.id);

  const baseNavItems = [
    { name: "Home", href: createPageUrl("Home"), icon: Home },
    { name: "Tournaments", href: createPageUrl("Tournaments"), icon: Trophy },
    { name: "My Tournaments", href: createPageUrl("Tournaments") + "?tab=my", icon: Star },
    { name: "Past Tournaments", href: createPageUrl("PastTournaments"), icon: BookOpen },
    { name: "Leaderboard", href: createPageUrl("Leaderboard"), icon: BarChart2 },
    { name: "Ratings", href: createPageUrl("Ratings"), icon: Star },
    { name: "Notices", href: createPageUrl("Notices"), icon: Bell },
    { name: "Support", href: createPageUrl("Support"), icon: HelpCircle },
    { name: "Referrals", href: createPageUrl("Referrals"), icon: Gift, requireVisible: true },
    { name: "About Us", href: createPageUrl("AboutUs"), icon: BookOpen }
  ];

  // Filter nav items based on visibility settings
  const navItems = baseNavItems.filter(item => {
    if (item.name === "Referrals" && !referralPageVisible) return false;
    return true;
  });

  useEffect(() => {
    const handleOpenLogin = () => navigate('/auth/login');
    window.addEventListener('open-login-modal', handleOpenLogin);
    return () => window.removeEventListener('open-login-modal', handleOpenLogin);
  }, [navigate]);

  useEffect(() => {
    setLoading(false);

    AppSettings.filter({ setting_key: "referral_page_visible" })
      .then(s => s.length > 0 && setReferralPageVisible(s[0].is_enabled))
      .catch(() => {});

    if (authUser) {
      const syncUser = async () => {
        if (authUser.is_banned) {
          // Auto-unban users accidentally banned by the old Media Post logic
          

          if (authUser.is_banned) {
            const banUntil = authUser.ban_until ? new Date(authUser.ban_until) : null;
            if (!banUntil || banUntil > new Date()) {
              await authLogout();
              alert(`🚫 Banned: ${authUser.ban_reason || 'Violation'}`);
              navigate('/auth/login');
              return;
            }
          }
        }
        
        let currentUser = { ...authUser };
        
        setUser(currentUser);
      };
      syncUser();
    } else {
      setUser(null);
    }
  }, [authUser]);

  const handleLogout = async () => {
    await authLogout();
    navigate(createPageUrl("Home"));
    setUser(null);
  };



  const isHomePage = currentPageName === "Home" || isHomePath(location.pathname);
  const isWalletPage = location.pathname.toLowerCase().includes("wallet");
  const isTournamentDetailPage = location.pathname.toLowerCase().includes("tournamentdetail");
  const isOrganiserDashboard = currentPageName === "OrganiserDashboard" || location.pathname.toLowerCase().includes('organiserdashboard');
  const hideHeader = currentPageName === "MediaFeed" || isTournamentDetailPage || isOrganiserDashboard;
  const hideBottomNav = currentPageName === "MediaFeed" || isWalletPage || isTournamentDetailPage;

  return (
    <div 
      className={`min-h-screen bg-black text-white ${user && !hideBottomNav ? "pb-16" : ""}`}
      style={{ 
        WebkitTouchCallout: 'none', 
        WebkitUserSelect: 'none', 
        userSelect: 'none'
      }}
    >
      <div className="absolute inset-0 bg-black z-0"></div>

      {!hideHeader && (
        <Header user={user || authUser} onLogout={handleLogout} unreadMessages={unreadMessages} onLoginClick={() => navigate('/auth/login')} isMenuOpen={isMenuOpen} setIsMenuOpen={setIsMenuOpen} />
      )}
      {/* The actual Menu Component */}
      <React.Suspense fallback={null}>
        <MenuPage 
          isOpen={isMenuOpen} 
          onClose={() => setIsMenuOpen(false)} 
          user={user || authUser} 
          onLogout={handleLogout} 
        />
      </React.Suspense>

      <div className="relative z-10 min-h-screen flex flex-col">

        <main 
          className="overflow-x-clip"
          style={{ 
            paddingTop: currentPageName === "MediaFeed"
              ? undefined
              : isOrganiserDashboard
                ? "env(safe-area-inset-top, 0px)"
                : (!hideHeader && !isHomePage)
                  ? "calc(3.5rem + env(safe-area-inset-top, 0px))"
                  : undefined
          }}
        >
          <div className={`max-w-screen-2xl mx-auto px-0 ${currentPageName === "MediaFeed" ? 'p-0' : (isHomePage || isOrganiserDashboard || location.pathname.toLowerCase().includes('profile') || location.pathname.toLowerCase() === '/tournaments' || location.pathname.toLowerCase() === '/community' || isTournamentDetailPage ? 'pt-0 pb-2 sm:pb-6' : 'py-2 sm:p-6 lg:p-8')}`}>
            <React.Suspense fallback={
              <div className="max-w-3xl mx-auto p-4 space-y-4 min-h-[60vh]">
                <div className="h-40 rounded-2xl bh-shimmer" />
                <div className="h-24 rounded-2xl bh-shimmer" />
                <div className="h-24 rounded-2xl bh-shimmer" />
              </div>
            }>
              <GlobalPullToRefresh enabled={currentPageName !== "MediaFeed"}>
                <motion.div
                  key={getCoreTabKey(location.pathname) ? "core-stack" : location.pathname}
                  initial={{
                    opacity: 0.94,
                    x: slideDirection === 0 ? 0 : slideDirection * 26
                  }}
                  animate={{
                    opacity: 1,
                    x: 0
                  }}
                  transition={{
                    duration: 0.20,
                    ease: [0.16, 1, 0.3, 1]
                  }}
                  transformTemplate={(_, generated) => (!generated || generated === 'none' || generated === 'translateX(0px)' || generated === 'translateX(0px) translateZ(0)') ? 'none' : generated}
                  className="w-full"
                >
                  {children}
                </motion.div>
              </GlobalPullToRefresh>
            </React.Suspense>
          </div>
        </main>
      </div>
      
      {/* Bottom Navigation - hide on MediaFeed, Wallet, and TournamentDetail */}
      {user && !hideBottomNav && <BottomNavigation />}
      
      {/* Global Modals */}
      <GlobalMatchCredentials />
      <ChatUnreadTracker />
      <ProfileUnreadTracker />
      <GlobalRealtimeInbox />
      <React.Suspense fallback={null}>
        <GlobalInviteManager />
        <GlobalPartyInviteManager />
        <PartyInviteDrawer user={user} />
        <WelcomeBonusHandler />
        <GlobalGiftMailHandler />
        <ShareTargetModal />
      </React.Suspense>
      
    </div>
  );
}


export default function Layout({ children, currentPageName }) {
  return (
    <SidebarProvider>
      <LayoutContent currentPageName={currentPageName}>
        {children}
      </LayoutContent>
    </SidebarProvider>
  );
}
