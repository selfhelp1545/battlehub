import React, { useState } from "react";
import { Tournament } from "@/entities/Tournament";
import { Match } from "@/entities/Match";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  Trophy, Key, PlusCircle, Search, Edit3, Eye, Lock, RefreshCw, Send, CheckCircle2,
  Clock, Play, CheckSquare, Sparkles, Layers, ArrowRight, ShieldCheck, Plus
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { toast } from "react-hot-toast";

export const TOURNAMENT_TEMPLATES = [
  {
    id: "cs_4v4",
    title: "Clash Squad 4v4 Knockout",
    game_type: "Clash Squad",
    mode: "Squad",
    map: "Bermuda",
    max_teams: 16,
    entry_fee: 50,
    prize_pool: 700,
    rules: "4v4 Clash Squad. Gun Property Off, Character Skill On. Limited Ammo Yes."
  },
  {
    id: "solo_br",
    title: "Solo Battle Royale Survival",
    game_type: "Battle Royale",
    mode: "Solo",
    map: "Purgatory",
    max_teams: 48,
    entry_fee: 20,
    prize_pool: 800,
    rules: "Solo BR Survival. Top 3 players win prizes. Headshot integrity rules strictly enforced."
  },
  {
    id: "duo_knockout",
    title: "Duo Fast Tournament",
    game_type: "Battle Royale",
    mode: "Duo",
    map: "Kalahari",
    max_teams: 24,
    entry_fee: 30,
    prize_pool: 600,
    rules: "Duo BR Knockout. Winner Team takes all. Room ID sent 15 mins prior."
  }
];

export default function OrganiserTournaments({ currentUser, myTournaments = [], refreshData }) {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedTournament, setSelectedTournament] = useState(null);

  // Add Child Match Modal State
  const [isAddMatchModalOpen, setIsAddMatchModalOpen] = useState(false);
  const [selectedTournamentForMatch, setSelectedTournamentForMatch] = useState(null);
  const [matchFormData, setMatchFormData] = useState({
    match_name: "Match 1 - Qualifier",
    map: "Bermuda",
    date_time: "",
    room_id: "",
    room_password: ""
  });

  // Edit Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState({
    title: "",
    game_type: "Battle Royale",
    mode: "Squad",
    map: "Bermuda",
    entry_fee: 0,
    prize_pool: 0,
    stage: "Qualifier",
    status: "Open"
  });

  const [submitting, setSubmitting] = useState(false);

  const [statusTab, setStatusTab] = useState("all"); // "all" | "open" | "live" | "completed"

  // Filter tournaments by search term and status tab
  const filteredTournaments = myTournaments.filter(t => {
    const matchesSearch = (
      t.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.game_type?.toLowerCase().includes(searchTerm.toLowerCase())
    );
    if (!matchesSearch) return false;

    if (statusTab === "open") return t.status === "Open" || t.status === "Registration Open" || t.status === "upcoming" || t.status === "Closed" || !t.status;
    if (statusTab === "live") return t.status === "Live" || t.status === "live" || t.status === "Ongoing";
    if (statusTab === "completed") return t.status === "Completed" || t.status === "completed";
    return true;
  });

  const openAddMatchModal = (tournament) => {
    setSelectedTournamentForMatch(tournament);
    setMatchFormData({
      match_name: `Match 1 - ${tournament.stage || 'Qualifier'}`,
      map: tournament.map || "Bermuda",
      date_time: "",
      room_id: "",
      room_password: ""
    });
    setIsAddMatchModalOpen(true);
  };

  const handleCreateMatch = async (e) => {
    e.preventDefault();
    if (!selectedTournamentForMatch) return;
    setSubmitting(true);
    try {
      await Match.create({
        tournament_id: selectedTournamentForMatch.id,
        tournament_title: selectedTournamentForMatch.title,
        match_name: matchFormData.match_name.trim(),
        map: matchFormData.map,
        date_time: matchFormData.date_time || new Date().toISOString(),
        room_id: matchFormData.room_id ? matchFormData.room_id.trim() : "",
        room_password: matchFormData.room_password ? matchFormData.room_password.trim() : "",
        status: "Upcoming",
        created_by: currentUser.id,
        created_at: new Date().toISOString()
      });

      toast.success(`Match "${matchFormData.match_name}" added to "${selectedTournamentForMatch.title}"! 🎮`);
      setIsAddMatchModalOpen(false);
      if (refreshData) refreshData();
    } catch (err) {
      toast.error("Failed to add match: " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (tournament) => {
    setSelectedTournament(tournament);
    setEditFormData({
      title: tournament.title || "",
      game_type: tournament.game_type || "Battle Royale",
      mode: tournament.mode || "Squad",
      map: tournament.map || "Bermuda",
      entry_fee: tournament.entry_fee || 0,
      prize_pool: tournament.prize_pool || 0,
      stage: tournament.stage || "Qualifier",
      status: tournament.status || "Open"
    });
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!selectedTournament) return;

    setSubmitting(true);
    try {
      await Tournament.update(selectedTournament.id, {
        title: editFormData.title.trim(),
        game_type: editFormData.game_type,
        mode: editFormData.mode,
        map: editFormData.map,
        entry_fee: Number(editFormData.entry_fee),
        prize_pool: Number(editFormData.prize_pool),
        stage: editFormData.stage,
        status: editFormData.status,
        updated_at: new Date().toISOString()
      });

      toast.success(`Tournament "${editFormData.title}" updated successfully! 🚀`);
      setIsEditModalOpen(false);
      if (refreshData) refreshData();
    } catch (err) {
      console.error("Tournament update error:", err);
      toast.error("Failed to update tournament: " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatusChange = async (tournamentId, newStatus) => {
    try {
      await Tournament.update(tournamentId, {
        status: newStatus,
        updated_at: new Date().toISOString()
      });
      toast.success(`Tournament status changed to "${newStatus}"`);
      if (refreshData) refreshData();
    } catch (err) {
      toast.error("Failed to change status: " + err.message);
    }
  };

  const handleQuickStageChange = async (tournamentId, newStage) => {
    try {
      await Tournament.update(tournamentId, {
        stage: newStage,
        updated_at: new Date().toISOString()
      });
      toast.success(`Moved to stage: "${newStage}" 🏆`);
      if (refreshData) refreshData();
    } catch (err) {
      toast.error("Failed to update stage: " + err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter & Status Tabs Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
        {/* Search Bar */}
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search tournament title..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 bg-slate-950/80 border-slate-800 text-xs text-white rounded-xl focus:border-cyan-400"
          />
        </div>

        {/* Status Tabs */}
        <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 w-full sm:w-auto overflow-x-auto">
          <button
            onClick={() => setStatusTab("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 ${
              statusTab === "all"
                ? "bg-orange-500 text-white shadow-md shadow-orange-500/20"
                : "text-gray-400 hover:text-white"
            }`}
          >
            All Events ({myTournaments.length})
          </button>
          <button
            onClick={() => setStatusTab("open")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 ${
              statusTab === "open"
                ? "bg-cyan-500 text-black shadow-md shadow-cyan-500/20"
                : "text-gray-400 hover:text-white"
            }`}
          >
            Open ({myTournaments.filter(t => t.status === "Open" || t.status === "Closed" || !t.status).length})
          </button>
          <button
            onClick={() => setStatusTab("live")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 ${
              statusTab === "live"
                ? "bg-red-500 text-white shadow-md shadow-red-500/20"
                : "text-gray-400 hover:text-white"
            }`}
          >
            Live ({myTournaments.filter(t => t.status === "Live").length})
          </button>
          <button
            onClick={() => setStatusTab("completed")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 ${
              statusTab === "completed"
                ? "bg-emerald-500 text-black shadow-md shadow-emerald-500/20"
                : "text-gray-400 hover:text-white"
            }`}
          >
            Hosted / Past ({myTournaments.filter(t => t.status === "Completed").length})
          </button>
        </div>
      </div>

      {/* Tournaments Grid */}
      {filteredTournaments.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-slate-800 rounded-2xl bg-slate-900/20">
          <Trophy className="w-12 h-12 text-gray-600 mx-auto mb-3 opacity-40" />
          <h3 className="text-base font-bold text-white mb-1">No Tournaments Found</h3>
          <p className="text-xs text-gray-400 max-w-sm mx-auto">
            {searchTerm ? "No results match your search term." : "No tournaments in this category."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredTournaments.map((item) => (
            <div
              key={item.id}
              className="bg-slate-900/70 border border-slate-800 hover:border-cyan-500/40 rounded-2xl p-4 flex flex-col justify-between transition-all duration-300 shadow-lg space-y-3"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div>
                    <h3 className="text-base font-bold text-white line-clamp-1">{item.title}</h3>
                    <p className="text-xs text-gray-400 mt-0.5">{item.game_type} • {item.mode} • Map: {item.map || "Bermuda"}</p>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <Badge
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                        item.status === "Completed"
                          ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                          : item.status === "Live"
                          ? "bg-red-500/20 text-red-400 border border-red-500/30 animate-pulse"
                          : "bg-cyan-500/20 text-cyan-400 border border-cyan-500/30"
                      }`}
                    >
                      {item.status || "Open"}
                    </Badge>

                    <Badge variant="outline" className="border-purple-500/30 text-purple-300 text-[10px]">
                      Stage: {item.stage || "Qualifier"}
                    </Badge>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 p-2.5 bg-slate-950/60 border border-slate-800/80 rounded-xl text-center">
                  <div>
                    <span className="text-[10px] text-gray-400">Entry Fee</span>
                    <p className="text-xs font-extrabold text-cyan-300">₹{item.entry_fee || 0}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-400">Prize Pool</span>
                    <p className="text-xs font-extrabold text-emerald-400">₹{item.prize_pool || 0}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-400">Teams</span>
                    <p className="text-xs font-extrabold text-white">{item.joined_teams || 0}/{item.max_teams || 32}</p>
                  </div>
                </div>
              </div>

              {/* Status Controls (Item viii in note) & Stage Progression (Item v) */}
              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400 font-medium">Quick Status Toggle:</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleQuickStatusChange(item.id, "Open")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${item.status === "Open" ? "bg-cyan-500 text-black" : "bg-slate-800 text-gray-400"}`}
                    >
                      Open
                    </button>
                    <button
                      onClick={() => handleQuickStatusChange(item.id, "Closed")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${item.status === "Closed" ? "bg-amber-500 text-black" : "bg-slate-800 text-gray-400"}`}
                    >
                      Close Reg
                    </button>
                    <button
                      onClick={() => handleQuickStatusChange(item.id, "Live")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${item.status === "Live" ? "bg-red-500 text-white" : "bg-slate-800 text-gray-400"}`}
                    >
                      Live
                    </button>
                    <button
                      onClick={() => handleQuickStatusChange(item.id, "Completed")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${item.status === "Completed" ? "bg-emerald-500 text-black" : "bg-slate-800 text-gray-400"}`}
                    >
                      Completed
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400 font-medium">Stage Progression:</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleQuickStageChange(item.id, "Qualifier")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${item.stage === "Qualifier" ? "bg-purple-600 text-white" : "bg-slate-800 text-gray-400"}`}
                    >
                      Qualifier
                    </button>
                    <button
                      onClick={() => handleQuickStageChange(item.id, "Semi-Final")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${item.stage === "Semi-Final" ? "bg-blue-600 text-white" : "bg-slate-800 text-gray-400"}`}
                    >
                      Semi-Final
                    </button>
                    <button
                      onClick={() => handleQuickStageChange(item.id, "Grand Final")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${item.stage === "Grand Final" ? "bg-amber-500 text-black" : "bg-slate-800 text-gray-400"}`}
                    >
                      Grand Final
                    </button>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
                <Button
                  onClick={() => openAddMatchModal(item)}
                  className="flex-1 font-bold text-xs bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400 text-white py-2 rounded-xl flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Match / Room
                </Button>

                <Button
                  onClick={() => openEditModal(item)}
                  className="font-bold text-xs bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 py-2 rounded-xl flex items-center justify-center gap-1.5 px-3"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit
                </Button>

                <Button
                  onClick={() => navigate(createPageUrl("TournamentDetail") + `?id=${item.id}`)}
                  variant="outline"
                  className="border-slate-800 text-gray-300 hover:text-white text-xs py-2 rounded-xl shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Match / Room Modal */}
      <Dialog open={isAddMatchModalOpen} onOpenChange={setIsAddMatchModalOpen}>
        <DialogContent className="bg-slate-950 border border-slate-800 text-white rounded-2xl p-6 max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-amber-400 flex items-center gap-2">
              <PlusCircle className="w-5 h-5" /> Add Match / Room
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-400">
              Add a new match/round to tournament "<strong className="text-white">{selectedTournamentForMatch?.title}</strong>".
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateMatch} className="space-y-4 my-2">
            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Match / Round Name *</Label>
              <Input
                placeholder="e.g. Match 1 - Qualifier Bermuda"
                value={matchFormData.match_name}
                onChange={(e) => setMatchFormData({ ...matchFormData, match_name: e.target.value })}
                className="bg-slate-900 border-slate-800 text-xs text-white rounded-xl focus:border-amber-400"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-gray-300 mb-1 block">Map</Label>
                <select
                  value={matchFormData.map}
                  onChange={(e) => setMatchFormData({ ...matchFormData, map: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-800 text-xs text-white rounded-xl px-3 py-2"
                >
                  <option value="Bermuda">Bermuda</option>
                  <option value="Purgatory">Purgatory</option>
                  <option value="Kalahari">Kalahari</option>
                  <option value="Alpine">Alpine</option>
                  <option value="NeXTerra">NeXTerra</option>
                  <option value="Erangel">Erangel (BGMI)</option>
                  <option value="Miramar">Miramar (BGMI)</option>
                  <option value="Sanhok">Sanhok (BGMI)</option>
                </select>
              </div>

              <div>
                <Label className="text-xs font-semibold text-gray-300 mb-1 block">Date & Time</Label>
                <Input
                  type="datetime-local"
                  value={matchFormData.date_time}
                  onChange={(e) => setMatchFormData({ ...matchFormData, date_time: e.target.value })}
                  className="bg-slate-900 border-slate-800 text-xs text-white rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 bg-slate-900/60 border border-slate-800/80 rounded-xl">
              <div>
                <Label className="text-[11px] font-semibold text-amber-400 mb-1 block">Room ID (Optional)</Label>
                <Input
                  placeholder="e.g. 7849102"
                  value={matchFormData.room_id}
                  onChange={(e) => setMatchFormData({ ...matchFormData, room_id: e.target.value })}
                  className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-amber-400 mb-1 block">Room Password (Optional)</Label>
                <Input
                  placeholder="e.g. 1234"
                  value={matchFormData.room_password}
                  onChange={(e) => setMatchFormData({ ...matchFormData, room_password: e.target.value })}
                  className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3">
              <Button type="button" variant="ghost" onClick={() => setIsAddMatchModalOpen(false)} className="text-xs text-gray-400">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="font-bold text-xs bg-gradient-to-r from-orange-600 to-amber-500 text-white px-6 py-2 rounded-xl shadow-lg"
              >
                {submitting ? "Adding..." : "Add Match 🎮"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Tournament Modal */}
      <Dialog open={isEditModalOpen} onOpenChange={setIsEditModalOpen}>
        <DialogContent className="bg-slate-950 border border-slate-800 text-white rounded-2xl p-6 max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-cyan-300 flex items-center gap-2">
              <Edit3 className="w-5 h-5" /> Edit Tournament Details
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-400">
              Update tournament settings for "<strong className="text-white">{selectedTournament?.title}</strong>".
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEdit} className="space-y-4 my-2">
            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Title *</Label>
              <Input
                value={editFormData.title}
                onChange={(e) => setEditFormData({ ...editFormData, title: e.target.value })}
                className="bg-slate-900 border-slate-800 text-xs text-white rounded-xl focus:border-cyan-400"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-gray-300 mb-1 block">Game Type</Label>
                <select
                  value={editFormData.game_type}
                  onChange={(e) => setEditFormData({ ...editFormData, game_type: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-800 text-xs text-white rounded-xl px-3 py-2"
                >
                  <option value="Battle Royale">Battle Royale</option>
                  <option value="Clash Squad">Clash Squad</option>
                  <option value="Lone Wolf">Lone Wolf</option>
                </select>
              </div>

              <div>
                <Label className="text-xs font-semibold text-gray-300 mb-1 block">Mode</Label>
                <select
                  value={editFormData.mode}
                  onChange={(e) => setEditFormData({ ...editFormData, mode: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-800 text-xs text-white rounded-xl px-3 py-2"
                >
                  <option value="Squad">Squad</option>
                  <option value="Duo">Duo</option>
                  <option value="Solo">Solo</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-gray-300 mb-1 block">Entry Fee (₹)</Label>
                <Input
                  type="number"
                  value={editFormData.entry_fee}
                  onChange={(e) => setEditFormData({ ...editFormData, entry_fee: e.target.value })}
                  className="bg-slate-900 border-slate-800 text-xs text-white rounded-xl"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-gray-300 mb-1 block">Prize Pool (₹)</Label>
                <Input
                  type="number"
                  value={editFormData.prize_pool}
                  onChange={(e) => setEditFormData({ ...editFormData, prize_pool: e.target.value })}
                  className="bg-slate-900 border-slate-800 text-xs text-emerald-400 font-bold rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3">
              <Button type="button" variant="ghost" onClick={() => setIsEditModalOpen(false)} className="text-xs text-gray-400">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="font-bold text-xs bg-gradient-to-r from-cyan-500 to-blue-600 text-white px-6 py-2 rounded-xl shadow-lg"
              >
                {submitting ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
