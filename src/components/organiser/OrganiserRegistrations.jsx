import React, { useState, useEffect, useMemo, useRef } from "react";
import { User } from "@/entities/User";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, ChevronRight, ChevronLeft, Users } from "lucide-react";
import PlayerProfile from "@/pages/PlayerProfile";

const PAGE_SIZE = 100;

export default function OrganiserRegistrations({
  currentUser,
  myTournaments = [],
  myRegistrations = []
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [avatarsMap, setAvatarsMap] = useState({});
  const listRef = useRef(null);

  // Extract unique players who have registered/played in this organizer's tournaments
  const uniquePlayers = useMemo(() => {
    const map = new Map();

    (myRegistrations || []).forEach((reg) => {
      // 1. Leader
      const leaderIgn = reg.team_leader_ign || reg.player_name || reg.leader_name || reg.team_name || "Unknown";
      const leaderUid = String(reg.team_leader_uid || reg.game_uid || reg.uid || "").trim();
      const leaderUserId = reg.team_leader_id || reg.user_id || null;
      const leaderKey = leaderUid || leaderUserId || leaderIgn.toLowerCase();

      if (leaderKey && !map.has(leaderKey)) {
        map.set(leaderKey, {
          id: leaderKey,
          userId: leaderUserId || leaderUid,
          name: leaderIgn,
          game_uid: leaderUid,
          avatar_url: reg.avatar_url || reg.team_logo_url || ""
        });
      }

      // 2. Squad Members
      if (Array.isArray(reg.team_members)) {
        reg.team_members.forEach((m) => {
          const mIgn = m.ign || "Player";
          const mUid = String(m.uid || "").trim();
          const mUserId = m.userId || m.user_id || m.id || null;
          const mKey = mUid || mUserId || mIgn.toLowerCase();

          if (mKey && !map.has(mKey)) {
            map.set(mKey, {
              id: mKey,
              userId: mUserId || mUid,
              name: mIgn,
              game_uid: mUid,
              avatar_url: m.avatar_url || ""
            });
          }
        });
      }
    });

    return Array.from(map.values());
  }, [myRegistrations]);

  // Reset to page 1 whenever user searches
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  // Filter players by search term
  const filteredPlayers = useMemo(() => {
    if (!searchTerm.trim()) return uniquePlayers;
    const q = searchTerm.toLowerCase();
    return uniquePlayers.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.game_uid.toLowerCase().includes(q)
    );
  }, [uniquePlayers, searchTerm]);

  // Pagination calculation: 100 per page for high performance & zero lag
  const totalPages = Math.ceil(filteredPlayers.length / PAGE_SIZE) || 1;
  const paginatedPlayers = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredPlayers.slice(start, start + PAGE_SIZE);
  }, [filteredPlayers, currentPage]);

  // Lightweight avatar fetch only for players on the current page
  useEffect(() => {
    const fetchAvatars = async () => {
      const needed = paginatedPlayers.filter(
        (p) => p.userId && !p.avatar_url && !avatarsMap[p.userId]
      );
      if (needed.length === 0) return;

      const newMap = {};
      await Promise.all(
        needed.slice(0, 30).map(async (p) => {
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

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col max-w-3xl w-full mx-auto overflow-hidden">
      {/* 1. ULTRA-COMPACT SINGLE-LINE HEADER: SEARCH + STATS + PAGE CONTROL */}
      <div className="shrink-0 pb-2 border-b border-slate-800/80 bg-slate-950 z-10">
        <div className="flex items-center gap-2">
          {/* Compact Search Bar */}
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder={`Search ${filteredPlayers.length} players...`}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 pr-7 bg-slate-900 border-slate-800 text-xs text-white rounded-xl h-8 focus:border-orange-500"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-[10px] p-0.5"
              >
                ✕
              </button>
            )}
          </div>

          {/* Compact Page Controls */}
          {totalPages > 1 && (
            <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-800 rounded-xl px-1 py-0.5 shrink-0 h-8">
              <Button
                variant="ghost"
                size="sm"
                disabled={currentPage === 1}
                onClick={() => handlePageChange(currentPage - 1)}
                className="h-6 w-6 p-0 text-slate-300 hover:text-white disabled:opacity-25 rounded-lg"
                title="Previous Page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>

              <span className="text-[11px] font-bold text-slate-300 px-1.5 min-w-[45px] text-center font-mono">
                {currentPage}/{totalPages}
              </span>

              <Button
                variant="ghost"
                size="sm"
                disabled={currentPage >= totalPages}
                onClick={() => handlePageChange(currentPage + 1)}
                className="h-6 w-6 p-0 text-slate-300 hover:text-white disabled:opacity-25 rounded-lg"
                title="Next Page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* 2. CLEAN FLAT MESSAGE-STYLE PLAYER LIST (NO BOXES) */}
      <div ref={listRef} className="flex-1 overflow-y-auto pb-28 divide-y divide-slate-800/50">
        {filteredPlayers.length === 0 ? (
          <div className="text-center py-16">
            <Users className="w-10 h-10 text-slate-600 mx-auto mb-2.5 opacity-40" />
            <h3 className="text-xs font-bold text-white mb-0.5">No Players Found</h3>
            <p className="text-[11px] text-slate-400">
              {searchTerm
                ? "No player matches your search."
                : "No players have played in your tournaments yet."}
            </p>
          </div>
        ) : (
          paginatedPlayers.map((player) => {
            const avatarSrc = avatarsMap[player.userId] || player.avatar_url;
            return (
              <div
                key={player.id}
                onClick={() => setSelectedUserId(player.userId || player.game_uid)}
                className="flex items-center justify-between gap-3 px-2 sm:px-3 py-2.5 hover:bg-slate-900/50 active:bg-slate-900/80 cursor-pointer transition-colors select-none group"
              >
                {/* Left: Round Avatar Profile Pic (Message / Contact style) */}
                <div className="relative shrink-0">
                  <Avatar className="w-10 h-10 rounded-full border border-slate-800/80 bg-slate-900 pointer-events-none">
                    <AvatarImage src={avatarSrc} className="object-cover rounded-full" />
                    <AvatarFallback className="bg-slate-900 text-orange-500 font-bold text-[11px] rounded-full">
                      {player.name?.substring(0, 2).toUpperCase() || "PL"}
                    </AvatarFallback>
                  </Avatar>
                </div>

                {/* Middle: Name & UID */}
                <div className="flex-1 min-w-0">
                  <h3 className="text-xs sm:text-sm font-semibold text-white truncate group-hover:text-orange-400 transition-colors leading-tight">
                    {player.name}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                    UID: <span className="text-amber-400 font-medium">{player.game_uid || "N/A"}</span>
                  </p>
                </div>

                {/* Right: Subtle Chevron */}
                <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-slate-400 transition-colors shrink-0" />
              </div>
            );
          })
        )}
      </div>

      {/* Modern Player Profile Drawer Overlay (Positioned cleanly below main app header) */}
      {selectedUserId && (
        <div 
          className="fixed inset-x-0 bottom-0 z-50 bg-slate-950 overflow-y-auto animate-in slide-in-from-right-full duration-300 shadow-2xl"
          style={{
            top: "calc(4rem + env(safe-area-inset-top, 0px))",
            height: "calc(100dvh - 4rem - env(safe-area-inset-top, 0px))"
          }}
        >
          <PlayerProfile
            inlineUid={selectedUserId}
            isDrawer={true}
            onClose={() => setSelectedUserId(null)}
          />
        </div>
      )}
    </div>
  );
}
