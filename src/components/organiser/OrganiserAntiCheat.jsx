import React, { useState, useEffect } from "react";
import { BanRecord } from "@/entities/BanRecord";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ShieldAlert, Ban, Upload, AlertTriangle, CheckCircle2, Search, Trash2, ShieldCheck, Crosshair } from "lucide-react";
import { toast } from "react-hot-toast";

export default function OrganiserAntiCheat({ currentUser, myTournaments = [] }) {
  const [bannedPlayers, setBannedPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Form State
  const [playerName, setPlayerName] = useState("");
  const [gameUid, setGameUid] = useState("");
  const [cheatType, setCheatType] = useState("Auto Headshot (>80%)");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [reason, setReason] = useState("");

  const fetchBannedPlayers = async () => {
    try {
      const allBans = await BanRecord.list("-created_at", 100);
      const organiserBans = allBans.filter(
        (b) => b.organiser_id === currentUser?.id || b.banned_by === currentUser?.username
      );
      setBannedPlayers(organiserBans);
    } catch (err) {
      console.error("Error fetching bans:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser) {
      fetchBannedPlayers();
    }
  }, [currentUser]);

  const handleBanPlayer = async (e) => {
    e.preventDefault();

    if (!gameUid.trim() && !playerName.trim()) {
      toast.error("Please enter Player IGN or Game UID");
      return;
    }

    setSubmitting(true);
    try {
      await BanRecord.create({
        player_name: playerName.trim(),
        game_uid: gameUid.trim(),
        cheat_type: cheatType,
        evidence_url: evidenceUrl.trim(),
        reason: reason.trim(),
        organiser_id: currentUser.id,
        banned_by: currentUser.name || currentUser.username || "Organiser",
        scope: "Organiser_Tournaments_Only",
        created_at: new Date().toISOString()
      });

      toast.success(`Player "${playerName || gameUid}" banned from your tournaments! 🛡️`);
      setPlayerName("");
      setGameUid("");
      setEvidenceUrl("");
      setReason("");
      fetchBannedPlayers();
    } catch (err) {
      console.error("Ban error:", err);
      toast.error("Failed to ban player: " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnban = async (banId) => {
    try {
      await BanRecord.delete(banId);
      toast.success("Player unbanned from your tournaments.");
      fetchBannedPlayers();
    } catch (err) {
      toast.error("Failed to unban: " + err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              Anti-Cheat Protection & Player Ban System
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Keep your tournaments hack-free! Report suspicious players, upload video proof, and ban hackers from your hosted events.
            </p>
          </div>
        </div>
      </div>

      {/* Grid: Report Form & Ban List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Report & Ban Form */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Crosshair className="w-5 h-5 text-red-400" /> Report & Ban Suspected Hacker
          </h3>

          <form onSubmit={handleBanPlayer} className="space-y-4">
            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Player IGN / Name *</Label>
              <Input
                placeholder="e.g. HACKER_OP"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-red-400"
                required
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Game UID *</Label>
              <Input
                placeholder="e.g. 1948291048"
                value={gameUid}
                onChange={(e) => setGameUid(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-amber-300 font-mono rounded-xl focus:border-red-400"
                required
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Cheat / Hack Type</Label>
              <select
                value={cheatType}
                onChange={(e) => setCheatType(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 text-xs text-white rounded-xl px-3 py-2.5"
              >
                <option value="Auto Headshot (>80%)">Auto Headshot (&gt;80%)</option>
                <option value="Wallhack / ESP">Wallhack / ESP</option>
                <option value="Speed Hack / High Teleport">Speed Hack / Teleport</option>
                <option value="Emulator In Mobile Match">Emulator in Mobile Match</option>
                <option value="Team Teaming Cheating">Teaming / Cross Teaming</option>
              </select>
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Evidence Screenshot / Video Link URL</Label>
              <Input
                placeholder="https://youtube.com/... or image proof URL"
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-cyan-300 rounded-xl focus:border-red-400"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Ban Reason / Notes</Label>
              <Input
                placeholder="e.g. Auto headshot spike in match #3"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-gray-300 rounded-xl focus:border-red-400"
              />
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="w-full font-bold text-xs bg-gradient-to-r from-red-600 to-amber-600 hover:from-red-500 hover:to-amber-500 text-white py-2.5 rounded-xl shadow-lg shadow-red-500/20 flex items-center justify-center gap-2 mt-2"
            >
              {submitting ? "Processing..." : <><Ban className="w-4 h-4" /> Ban Player From My Tournaments</>}
            </Button>
          </form>
        </div>

        {/* Banned Players List */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Ban className="w-4 h-4 text-red-400" /> Banned Players Roster
              </h3>
              <Badge variant="outline" className="border-red-500/40 text-red-400 text-xs">
                {bannedPlayers.length} Banned
              </Badge>
            </div>

            {loading ? (
              <div className="text-center py-8 text-xs text-gray-400">Loading ban records...</div>
            ) : bannedPlayers.length === 0 ? (
              <div className="text-center py-10 text-xs text-gray-500 border border-dashed border-slate-800 rounded-xl">
                No banned players in your organiser list. Your tournaments are safe!
              </div>
            ) : (
              <div className="space-y-3 max-h-[360px] overflow-y-auto custom-scrollbar pr-1">
                {bannedPlayers.map((b) => (
                  <div key={b.id} className="p-3.5 bg-slate-950/80 border border-slate-800 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{b.player_name || "Unknown"}</span>
                        <Badge className="bg-red-500/20 text-red-400 border border-red-500/30 text-[10px]">
                          {b.cheat_type || "Cheating"}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-amber-300 font-mono mt-0.5">UID: {b.game_uid}</p>
                    </div>

                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleUnban(b.id)}
                      className="text-xs text-gray-400 hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
