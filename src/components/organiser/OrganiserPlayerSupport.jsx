import React, { useState, useEffect, useMemo } from "react";
import { SupportTicket } from "@/entities/SupportTicket";
import { db } from '@/lib/supabaseAdapter';
import { collection, query, where, onSnapshot } from '@/lib/supabaseAdapter';
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { 
  Search, CheckCircle2, MessageSquare, 
  ExternalLink, ChevronRight, ArrowLeft
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import SharedChatInterface from "@/components/chat/SharedChatInterface";
import TournamentDetail from "@/pages/TournamentDetail";
import { toast } from "sonner";
import { format } from "date-fns";
import { useHideBottomNav } from "@/utils/bottomNavManager";

export default function OrganiserPlayerSupport({ 
  currentUser, 
  myTournaments = [],
  refreshData
}) {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "open" | "resolved"
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [viewTournamentId, setViewTournamentId] = useState(null);

  // Manage hide-bottom-nav class so bottom navigation doesn't overlap drawer or message input
  useHideBottomNav(Boolean(selectedTicketId || viewTournamentId), "organiser-player-support");

  // Tournament IDs hosted by this organizer
  const hostedTournamentIds = useMemo(() => {
    return new Set(myTournaments.map(t => String(t.id)));
  }, [myTournaments]);

  // Real-time listener for organiser support tickets
  useEffect(() => {
    if (!currentUser?.id) return;

    setLoading(true);
    let unsubscribe = () => {};

    try {
      const ticketsRef = collection(db, "support_tickets");
      const q = query(
        ticketsRef,
        where("ticket_type", "==", "organiser_support")
      );

      unsubscribe = onSnapshot(q, (snapshot) => {
        const loaded = [];
        snapshot.forEach((d) => {
          const data = { id: d.id, ...d.data() };
          const isOrganiserMatch = 
            data.organiser_id === currentUser.id ||
            hostedTournamentIds.has(String(data.tournament_id)) ||
            currentUser.role === "admin";

          if (isOrganiserMatch) {
            loaded.push(data);
          }
        });

        // Sort by updated_at or created_at descending
        loaded.sort((a, b) => {
          const tA = new Date(a.updated_at || a.created_at || 0).getTime();
          const tB = new Date(b.updated_at || b.created_at || 0).getTime();
          return tB - tA;
        });

        setTickets(loaded);
        setLoading(false);
      }, (err) => {
        console.error("Organiser support listener error:", err);
        setLoading(false);
      });
    } catch (err) {
      console.error("Tickets listener init error:", err);
      setLoading(false);
    }

    return () => unsubscribe();
  }, [currentUser?.id, hostedTournamentIds]);

  // Selected Ticket Object
  const selectedTicket = useMemo(() => {
    return tickets.find(t => t.id === selectedTicketId) || null;
  }, [tickets, selectedTicketId]);

  // Filtered tickets list
  const filteredTickets = useMemo(() => {
    let list = tickets;

    if (statusFilter === "open") {
      list = list.filter(t => t.status === "Open" || !t.status);
    } else if (statusFilter === "resolved") {
      list = list.filter(t => t.status === "Resolved");
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(t => 
        String(t.user_name || "").toLowerCase().includes(q) ||
        String(t.user_ign || "").toLowerCase().includes(q) ||
        String(t.user_game_uid || "").toLowerCase().includes(q) ||
        String(t.tournament_title || "").toLowerCase().includes(q) ||
        String(t.subject || "").toLowerCase().includes(q) ||
        String(t.last_message || "").toLowerCase().includes(q)
      );
    }

    return list;
  }, [tickets, statusFilter, searchQuery]);

  // Counts
  const openCount = useMemo(() => tickets.filter(t => t.status === "Open" || !t.status).length, [tickets]);
  const resolvedCount = useMemo(() => tickets.filter(t => t.status === "Resolved").length, [tickets]);

  // Toggle Resolved Status
  const handleToggleStatus = async () => {
    if (!selectedTicket) return;
    const newStatus = selectedTicket.status === "Resolved" ? "Open" : "Resolved";
    try {
      await SupportTicket.update(selectedTicket.id, {
        status: newStatus,
        updated_at: new Date().toISOString()
      });
      toast.success(newStatus === "Resolved" ? "Ticket marked as Resolved! ✅" : "Ticket reopened! 🔄");
    } catch (err) {
      toast.error("Failed to update status");
    }
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* 3 Clean Underlined Tab Sections */}
      <div className="flex items-center border-b border-slate-800 bg-slate-900/60 rounded-xl overflow-hidden text-xs">
        {[
          { id: "all", label: "All", count: tickets.length },
          { id: "open", label: "Pending", count: openCount },
          { id: "resolved", label: "Resolved", count: resolvedCount }
        ].map(tab => {
          const isActive = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`flex-1 py-3 px-2 sm:px-4 text-center flex items-center justify-center gap-1.5 font-bold transition-all relative cursor-pointer border-b-2 ${
                isActive
                  ? "text-orange-400 border-orange-500 bg-orange-500/10"
                  : "text-slate-400 hover:text-slate-200 border-transparent hover:bg-slate-800/40"
              }`}
            >
              <span>{tab.label}</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                isActive 
                  ? "bg-orange-500/20 text-orange-400 border border-orange-500/30" 
                  : "bg-slate-800 text-slate-400"
              }`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search Input Bar */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search player name, IGN, UID or tournament..."
          className="w-full bg-slate-900/80 border border-slate-800 rounded-xl pl-10 pr-8 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-orange-500/60 shadow-inner"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs p-1"
          >
            ✕
          </button>
        )}
      </div>

      {/* Player Inquiries List */}
      <div className="space-y-2">
        {loading ? (
          <div className="p-12 text-center text-xs text-slate-400 font-mono">Loading inquiries...</div>
        ) : filteredTickets.length === 0 ? (
          <div className="p-12 text-center space-y-2 bg-slate-900/40 border border-slate-800/60 rounded-2xl">
            <MessageSquare className="w-8 h-8 text-slate-600 mx-auto opacity-50" />
            <h4 className="text-xs font-bold text-white">No Player Messages</h4>
            <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
              {searchQuery 
                ? "No messages match your search filter." 
                : "When players who played in your tournaments send a support message, it will appear here."}
            </p>
          </div>
        ) : (
          filteredTickets.map((t) => {
            const isOpen = t.status === "Open" || !t.status;
            return (
              <div
                key={t.id}
                onClick={() => setSelectedTicketId(t.id)}
                className="group p-3.5 rounded-2xl bg-slate-900/50 hover:bg-slate-900 border border-slate-800/60 hover:border-orange-500/40 transition-all cursor-pointer select-none flex items-center justify-between gap-3 active:scale-[0.99] shadow-sm"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar className="w-10 h-10 rounded-xl border border-slate-800 bg-slate-950 shrink-0">
                    <AvatarImage src={t.user_avatar} />
                    <AvatarFallback className="bg-slate-800 text-orange-400 font-bold text-xs">
                      {t.user_ign?.substring(0, 2).toUpperCase() || "PL"}
                    </AvatarFallback>
                  </Avatar>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs sm:text-sm font-bold text-white truncate leading-tight group-hover:text-orange-400 transition-colors">
                        {t.user_ign || t.user_name || "Player"}
                      </p>
                      <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded-full font-bold uppercase ${
                        isOpen 
                          ? "bg-amber-500/10 text-amber-400 border border-amber-500/30" 
                          : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30"
                      }`}>
                        {isOpen ? "Pending" : "Resolved"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono mt-0.5 truncate">
                      {t.user_game_uid && (
                        <span>UID: <span className="text-amber-400 font-semibold">{t.user_game_uid}</span></span>
                      )}
                      {t.user_team_name && (
                        <span>• Team: <span className="text-slate-200">{t.user_team_name}</span></span>
                      )}
                    </div>

                    <p className="text-[11px] font-medium text-orange-300/90 truncate mt-0.5">
                      {t.tournament_title}
                    </p>

                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {t.last_message || t.subject || "Tap to chat with player..."}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0 text-[10px] text-slate-500 font-mono">
                  <span>{t.updated_at ? format(new Date(t.updated_at), "MMM d, h:mm a") : ""}</span>
                  <div className="w-7 h-7 rounded-full bg-slate-800/60 flex items-center justify-center text-slate-400 group-hover:text-orange-400 group-hover:bg-orange-500/10 transition-all">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* RIGHT SIDE SLIDING CHAT DRAWER */}
      <Sheet open={Boolean(selectedTicket)} onOpenChange={(open) => { if (!open) setSelectedTicketId(null); }}>
        <SheetContent
          side="right"
          className="] w-full sm:w-[500px] sm:max-w-lg h-full bg-slate-950 border-l border-slate-800 p-0 flex flex-col overflow-hidden [&>button]:hidden text-white shadow-2xl"
        >
          {selectedTicket && (
            <div className="h-full flex flex-col min-h-0 bg-slate-950">
              {/* Top Drawer Action Bar with Back Button instead of Cut */}
              <div className="bg-slate-900/95 border-b border-slate-800/80 px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0 backdrop-blur-md">
                <div className="flex items-center gap-2 min-w-0">
                  {/* Back Button (Replaces "Cut"/X button) */}
                  <button
                    onClick={() => setSelectedTicketId(null)}
                    className="w-8 h-8 rounded-full bg-slate-800/80 border border-slate-700/80 hover:bg-slate-750 hover:border-orange-500/40 text-slate-300 hover:text-white flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95"
                    title="Back to inquiries"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <Avatar className="w-9 h-9 rounded-xl border border-slate-700 bg-slate-800 shrink-0">
                    <AvatarImage src={selectedTicket.user_avatar} />
                    <AvatarFallback className="bg-slate-800 text-orange-400 font-black text-xs">
                      {selectedTicket.user_ign?.substring(0, 2).toUpperCase() || "PL"}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-bold text-white text-xs sm:text-sm truncate">
                        {selectedTicket.user_ign || selectedTicket.user_name || "Player"}
                      </h3>
                      <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded-full font-bold uppercase ${
                        selectedTicket.status === "Resolved" 
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" 
                          : "bg-orange-500/10 text-orange-400 border border-orange-500/20"
                      }`}>
                        {selectedTicket.status || "Pending"}
                      </span>
                    </div>
                    {selectedTicket.user_game_uid && (
                      <p className="text-[10px] text-slate-400 font-mono truncate">
                        UID: <span className="text-slate-200">{selectedTicket.user_game_uid}</span>
                        {selectedTicket.user_team_name && ` • ${selectedTicket.user_team_name}`}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* View Tournament & Results button -> Slides open from right side! */}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setViewTournamentId(selectedTicket.tournament_id)}
                    className="bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 border border-orange-500/30 text-[11px] font-bold rounded-xl h-8 px-2.5 flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title="Open Tournament Details Drawer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Tournament</span>
                  </Button>

                  {/* Mark Resolved / Reopen */}
                  <button
                    onClick={handleToggleStatus}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors shrink-0 flex items-center gap-1 border cursor-pointer ${
                      selectedTicket.status === "Resolved"
                        ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                        : "bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-400 border-emerald-500/30"
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{selectedTicket.status === "Resolved" ? "Reopen" : "Resolve"}</span>
                  </button>
                </div>
              </div>

              {/* SharedChatInterface: The rich messaging chat UI */}
              <div className="flex-1 min-h-0 flex flex-col relative bg-slate-950">
                <SharedChatInterface
                  key={selectedTicket.id}
                  roomType="group"
                  groupId={`support_${selectedTicket.tournament_id}_${selectedTicket.user_id}`}
                  roomTitle={`${selectedTicket.user_ign || selectedTicket.user_name || "Player"}`}
                  roomAvatar={selectedTicket.user_avatar}
                  user={currentUser}
                  hideHeader={true}
                  disableCalling={true}
                  tournamentContext={{
                    id: selectedTicket.tournament_id,
                    title: selectedTicket.tournament_title || "Tournament",
                    date_time: selectedTicket.tournament_date,
                    team_name: selectedTicket.user_team_name,
                    slot: selectedTicket.user_slot
                  }}
                />
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* SLIDE-OVER TOURNAMENT DETAIL DRAWER (RIGHT SIDE SLIDE - NO NEW WINDOW) */}
      <Sheet open={Boolean(viewTournamentId)} onOpenChange={(open) => { if (!open) setViewTournamentId(null); }}>
        <SheetContent
          side="right"
          className="] w-full sm:w-[580px] sm:max-w-xl h-full bg-gray-950 border-l border-slate-800 p-0 flex flex-col overflow-hidden [&>button]:hidden text-white shadow-2xl"
        >
          {viewTournamentId && (
            <div className="h-full flex flex-col min-h-0 bg-gray-950">
              {/* Top Sticky Header */}
              <div className="sticky top-0 z-30 bg-gray-950/95 backdrop-blur-md border-b border-gray-800/80 px-4 py-3 flex items-center justify-between gap-3 shrink-0 shadow-lg">
                <button
                  onClick={() => setViewTournamentId(null)}
                  className="flex items-center gap-1.5 text-xs font-bold text-gray-200 bg-gray-900 hover:bg-gray-800 hover:text-orange-400 border border-gray-700/60 rounded-xl px-3 py-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Support Chat</span>
                </button>
                <span className="text-[11px] font-mono text-orange-400 font-bold bg-orange-500/10 border border-orange-500/20 px-2.5 py-0.5 rounded-full">
                  Match Details
                </span>
              </div>

              {/* Full Tournament Detail */}
              <div className="flex-1 overflow-y-auto">
                <TournamentDetail
                  tournamentId={viewTournamentId}
                  isPastTournament={true}
                  isDrawer={true}
                  onClose={() => setViewTournamentId(null)}
                />
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
