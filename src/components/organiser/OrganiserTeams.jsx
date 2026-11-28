import { supabase } from "@/lib/supabaseClient";
import React, { useState, useMemo, useRef, useEffect } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, ChevronRight, ChevronLeft, Users, Shield, ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { motion, AnimatePresence } from "framer-motion";
import PlayerProfile from "@/pages/PlayerProfile";
import { useRegisterBackHandler } from "@/lib/backNavigation";

const PAGE_SIZE = 100;

export default function OrganiserTeams({
  currentUser,
  myTournaments = [],
  myRegistrations = []
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const listRef = useRef(null);

  // Handle physical/gesture back button for the drawer
  useRegisterBackHandler(Boolean(selectedTeam), () => setSelectedTeam(null));

  // Extract Teams from registrations
  const uniqueTeams = useMemo(() => {
    return (myRegistrations || []).map((reg) => {
      const teamName = reg.team_name || reg.player_name || reg.team_leader_ign || "Unknown Team";
      const leaderName = reg.team_leader_ign || reg.player_name || "Unknown Leader";
      const memberCount = Array.isArray(reg.team_members) ? reg.team_members.length + 1 : 1;
      
      return {
        id: reg.id,
        team_name: teamName,
        leader_name: leaderName,
        leader_uid: reg.team_leader_id || reg.user_id || reg.team_leader_uid || reg.game_uid || reg.uid,
        members_count: memberCount,
        members: reg.team_members || [],
        tournament_id: reg.tournament_id,
        status: reg.status,
        logo_url: reg.team_logo_url || reg.avatar_url || ""
      };
    });
  }, [myRegistrations]);

  // Filter teams by search term
  const filteredTeams = useMemo(() => {
    if (!searchTerm.trim()) return uniqueTeams;
    const q = searchTerm.toLowerCase();
    return uniqueTeams.filter(
      (t) =>
        t.team_name.toLowerCase().includes(q) ||
        t.leader_name.toLowerCase().includes(q)
    );
  }, [uniqueTeams, searchTerm]);

  // Pagination calculation: 100 per page for high performance & zero lag
  const totalPages = Math.ceil(filteredTeams.length / PAGE_SIZE) || 1;
  const paginatedTeams = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredTeams.slice(start, start + PAGE_SIZE);
  }, [filteredTeams, currentPage]);

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col max-w-3xl w-full mx-auto overflow-hidden">
      {/* 1. ULTRA-COMPACT HEADER: SEARCH + STATS + PAGE CONTROL */}
      <div className="shrink-0 pb-2 border-b border-slate-800/80 bg-slate-950 z-10">
        <div className="flex items-center gap-2">
          {/* Compact Search Bar */}
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder={`Search ${filteredTeams.length} teams...`}
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              className="pl-8 pr-7 bg-slate-900 border-slate-800 text-xs text-white rounded-xl h-8 focus:border-orange-500"
            />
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
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* 2. TEAM LIST */}
      <div ref={listRef} className="flex-1 overflow-y-auto pb-28 divide-y divide-slate-800/50">
        {filteredTeams.length === 0 ? (
          <div className="text-center py-16">
            <Users className="w-10 h-10 text-slate-600 mx-auto mb-2.5 opacity-40" />
            <h3 className="text-xs font-bold text-white mb-0.5">No Teams Found</h3>
            <p className="text-[11px] text-slate-400">
              {searchTerm
                ? "No team matches your search."
                : "No teams have registered in your tournaments yet."}
            </p>
          </div>
        ) : (
          paginatedTeams.map((team) => {
            // Find which tournament this belongs to
            const tourney = myTournaments.find(t => String(t.id) === String(team.tournament_id));
            
            return (
              <div
                key={team.id}
                onClick={() => setSelectedTeam(team)}
                className="flex items-center justify-between gap-3 px-2 sm:px-3 py-3 hover:bg-slate-900/50 cursor-pointer transition-colors group"
              >
                {/* Left: Team Avatar */}
                <div className="relative shrink-0">
                  <Avatar className="w-10 h-10 rounded-lg border border-slate-800/80 bg-slate-900 pointer-events-none">
                    <AvatarImage src={team.logo_url} className="object-cover rounded-lg" />
                    <AvatarFallback className="bg-slate-900 text-cyan-500 font-bold text-[11px] rounded-lg">
                      {team.team_name?.substring(0, 2).toUpperCase() || "TM"}
                    </AvatarFallback>
                  </Avatar>
                </div>

                {/* Middle: Team Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-white truncate leading-tight group-hover:text-orange-400 transition-colors">
                      {team.team_name}
                    </h3>
                  </div>
                </div>

                {/* Right: Chevron */}
                <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-slate-400 transition-colors shrink-0" />
              </div>
            );
          })
        )}
      </div>

      {/* Team Performance Drawer */}
      <AnimatePresence>
        {selectedTeam && (
          <motion.div 
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className="fixed inset-x-0 bottom-0 z-[100] bg-slate-950 shadow-2xl overflow-y-auto flex flex-col"
            style={{
              top: "calc(4rem + env(safe-area-inset-top, 0px))",
              height: "calc(100dvh - 4rem - env(safe-area-inset-top, 0px))"
            }}
          >
              <PlayerProfile 
                inlineUid={selectedTeam.leader_uid || selectedTeam.id}
                isDrawer={true}
                onClose={() => window.history.back()}
                initialPanel="team_performance"
              />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
