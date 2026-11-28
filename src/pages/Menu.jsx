import React, { useState, useEffect } from "react";
import { User } from "@/entities/User";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { LogOut, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import VerifiedBadge from "@/components/ui/VerifiedBadge";

export default function Menu({ isOpen = true, onClose, user: propUser, onLogout: propLogout }) {
  const { user: authUser, logout: authLogout } = useAuth() || {};
  const [user, setUser] = useState(propUser || authUser || null);
  const [mounted, setMounted] = useState(isOpen);
  const [active, setActive] = useState(isOpen);
  const navigate = useNavigate();
  const location = useLocation();

  // Keep user state in sync with props or auth context
  useEffect(() => {
    if (propUser) {
      setUser(propUser);
    } else if (authUser) {
      setUser(authUser);
    } else {
      User.me().then(u => {
        if (u) setUser(u);
      }).catch(() => {});
    }
  }, [propUser, authUser]);

  // Smooth animation handling without mount jank
  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      document.body.style.overflow = "hidden";
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setActive(true);
        });
      });
      return () => cancelAnimationFrame(raf);
    } else {
      setActive(false);
      document.body.style.overflow = "";
      const timer = setTimeout(() => {
        setMounted(false);
      }, 280);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Handle close events and keyboard shortcuts
  useEffect(() => {
    const handleCloseEvent = () => {
      if (onClose) onClose();
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen && onClose) {
        onClose();
      }
    };
    window.addEventListener("close-menu", handleCloseEvent);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("close-menu", handleCloseEvent);
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [onClose, isOpen]);

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      navigate(-1);
    }
  };

  const handleLogout = async () => {
    try {
      if (onClose) onClose();
      if (propLogout) {
        await propLogout();
      } else if (authLogout) {
        await authLogout();
      } else {
        await User.logout();
      }
      navigate("/auth/login", { replace: true });
    } catch (e) {
      console.error('Logout error:', e);
    }
  };

  const handleShareApp = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const appUrl = "https://battlehub.in";
    const shareMessage = `Join BattleHub - India's #1 Esports Tournament Platform!\n\nCompete in verified tournaments, track your stats, and win real rewards.\n\nJoin now: ${appUrl}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "BattleHub", text: shareMessage, url: appUrl });
      } catch {}
    } else {
      try {
        await navigator.clipboard.writeText(appUrl);
        toast.success("Invite link copied!");
      } catch {}
    }
  };

  const currentUser = user || propUser || authUser;
  const isAdmin = currentUser?.role === "admin" || currentUser?.is_admin || currentUser?.email === "shopecdiv@gmail.com";

  const menuItems = [
    { name: "Profile", path: createPageUrl("Profile") },
    { name: "Wallet", path: createPageUrl("Wallet") },
    { name: "Tournaments", path: createPageUrl("Tournaments") },
    { name: "Past Tournaments", path: createPageUrl("PastTournaments") },
    { name: "Leaderboard", path: createPageUrl("Leaderboard") },
    { name: "Earn Diamonds", path: createPageUrl("EarnDiamonds") },
    { name: "Referrals", path: createPageUrl("Referrals") },
    { name: "Support", path: createPageUrl("Support") },
    { name: "FAQs", path: createPageUrl("FAQs") },
    { name: "Legal Policies", path: createPageUrl("LegalPolicies") },
    { name: "Share App", path: "#", onClick: handleShareApp },
  ];

  if (!mounted && !isOpen) return null;

  const MenuItem = ({ item, onNav }) => {
    const isCurrent = location.pathname === item.path || (item.path !== "/" && location.pathname.startsWith(item.path));

    if (item.onClick) {
      return (
        <button
          type="button"
          onClick={() => { item.onClick(); handleClose(); }}
          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.04] active:bg-white/[0.07] transition-all text-left cursor-pointer group select-none"
        >
          <span className="text-[13px] font-medium tracking-wide group-hover:translate-x-0.5 transition-transform">
            {item.name}
          </span>
        </button>
      );
    }

    return (
      <Link
        to={item.path}
        onClick={() => { onNav(); handleClose(); }}
        className={`w-full flex items-center px-3.5 py-2.5 rounded-xl transition-all duration-150 cursor-pointer select-none group ${
          isCurrent 
            ? "bg-white/[0.06] text-[#F35F03]" 
            : "text-zinc-400 hover:text-white hover:bg-white/[0.04] active:bg-white/[0.07]"
        }`}
      >
        <span className={`text-[13px] tracking-wide group-hover:translate-x-0.5 transition-transform ${isCurrent ? "font-bold text-[#F35F03]" : "font-medium"}`}>
          {item.name}
        </span>
      </Link>
    );
  };

  return (
    <div 
      className={`fixed inset-0 z-[600] transition-opacity duration-250 ${
        active ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      {/* Backdrop */}
      <div
        onClick={handleClose}
        className={`absolute inset-0 bg-black/80 backdrop-blur-sm transition-opacity duration-250 ${
          active ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Sidebar Drawer */}
      <div 
        className={`absolute top-0 left-0 h-full w-[80%] max-w-[290px] bg-black border-r border-white/[0.08] shadow-2xl flex flex-col will-change-transform transform transition-transform duration-300 ease-out ${
          active ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
      >
        {/* User Profile Header */}
        <div className="p-4 pt-10 pb-4 border-b border-white/[0.08] bg-black flex items-center justify-between relative shrink-0">
          {currentUser ? (
            <div className="flex items-center gap-3 min-w-0 pr-8">
              <Avatar className="h-10 w-10 border border-[#F35F03]/50 ring-2 ring-[#F35F03]/20 shadow-md shrink-0">
                <AvatarImage src={currentUser.avatar_url} className="object-cover" />
                <AvatarFallback className="bg-zinc-900 text-[#F35F03] text-xs font-black uppercase">
                  {(currentUser.ign || currentUser.full_name || currentUser.email || "BH").substring(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="text-sm font-extrabold text-white truncate uppercase tracking-wider leading-tight">
                    {currentUser.ign || currentUser.full_name || currentUser.email?.split('@')[0] || "Player"}
                  </p>
                  {currentUser.is_verified && <VerifiedBadge size="sm" />}
                </div>
                <p className="text-[11px] text-zinc-500 truncate mt-0.5 leading-snug font-medium">
                  {currentUser.email}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 min-w-0 pr-8">
              <div className="w-10 h-10 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center shrink-0">
                <span className="text-xs font-bold text-zinc-400">BH</span>
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <p className="text-xs font-black text-white uppercase tracking-wider">Welcome Guest</p>
                <p className="text-[10px] text-zinc-500">Sign in to sync your progress</p>
              </div>
            </div>
          )}

          {/* Close button */}
          <button
            onClick={handleClose}
            className="absolute top-4 right-3 w-8 h-8 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Menu Items */}
        <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          <div className="py-3 px-3 space-y-0.5">
            {menuItems.map((item, idx) => (
              <MenuItem key={idx} item={item} onNav={handleClose} />
            ))}

            {/* Organiser Section */}
            <div className="pt-4 px-1">
              <p className="text-[10px] uppercase tracking-[0.16em] font-black text-zinc-500 px-3 pb-1.5">
                Organiser
              </p>
              <Link
                to={createPageUrl("OrganiserDashboard")}
                onClick={handleClose}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all duration-150 group cursor-pointer ${
                  location.pathname === createPageUrl("OrganiserDashboard")
                    ? "bg-white/[0.06] text-[#F35F03] font-bold"
                    : "text-[#F35F03] hover:bg-[#F35F03]/10"
                }`}
              >
                <span className="text-[13px] font-bold tracking-wide group-hover:translate-x-0.5 transition-transform">
                  Organiser Dashboard
                </span>
                <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30">
                  PRO
                </span>
              </Link>
            </div>

            {/* Admin Section */}
            {isAdmin && (
              <div className="pt-3 px-1">
                <p className="text-[10px] uppercase tracking-[0.16em] font-black text-zinc-500 px-3 pb-1.5">
                  Administration
                </p>
                <Link
                  to={createPageUrl("AdminDashboard")}
                  onClick={handleClose}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all duration-150 group cursor-pointer ${
                    location.pathname === createPageUrl("AdminDashboard")
                      ? "bg-white/[0.06] text-[#F35F03] font-bold"
                      : "text-[#F35F03] hover:bg-[#F35F03]/10"
                  }`}
                >
                  <span className="text-[13px] font-bold tracking-wide group-hover:translate-x-0.5 transition-transform">
                    Admin Dashboard
                  </span>
                  <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-[#F35F03]/15 text-[#F35F03] border border-[#F35F03]/30">
                    ADMIN
                  </span>
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-white/[0.08] shrink-0 space-y-2 bg-black">
          {currentUser ? (
            <button
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold text-red-400 bg-red-500/10 hover:bg-red-500/15 active:bg-red-500/20 border border-red-500/20 transition-all cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          ) : (
            <Link
              to="/auth/login"
              onClick={handleClose}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold text-black bg-[#F35F03] hover:bg-[#ff6e1a] transition-all cursor-pointer shadow-[0_0_15px_rgba(243,95,3,0.3)]"
            >
              <span>Sign In</span>
            </Link>
          )}
          <p className="text-center text-[9px] text-zinc-600 tracking-[0.2em] uppercase font-bold select-none">
            BattleHub v3.0
          </p>
        </div>
      </div>
    </div>
  );
}
