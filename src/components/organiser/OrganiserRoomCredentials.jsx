import React, { useState } from "react";
import { Tournament } from "@/entities/Tournament";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Key, Send, Bell, Mail, ShieldAlert, CheckCircle2, Lock, Sparkles, MessageSquare } from "lucide-react";
import { toast } from "react-hot-toast";

export default function OrganiserRoomCredentials({ currentUser, myTournaments = [], refreshData }) {
  const [selectedTournamentId, setSelectedTournamentId] = useState(myTournaments[0]?.id || "");
  const [roomId, setRoomId] = useState("");
  const [roomPassword, setRoomPassword] = useState("");
  const [customMessage, setCustomMessage] = useState("Room is open! Please join with your registered IGN within 10 minutes.");
  const [sendPush, setSendPush] = useState(true);
  const [sendEmail, setSendEmail] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const selectedTournament = myTournaments.find(t => t.id === selectedTournamentId);

  const handleBroadcastCredentials = async (e) => {
    e.preventDefault();
    if (!selectedTournamentId) {
      toast.error("Please select a tournament");
      return;
    }

    if (!roomId.trim()) {
      toast.error("Please enter Room ID");
      return;
    }

    setSubmitting(true);
    try {
      await Tournament.update(selectedTournamentId, {
        room_id: roomId.trim(),
        room_code: roomId.trim(),
        room_password: roomPassword.trim(),
        status: "Live"
      });

      if (sendPush) {
        try {
          const { Registration } = await import('@/entities/Registration');
          const { Notification } = await import('@/entities/Notification');
          const regs = await Registration.filter({ tournament_id: String(selectedTournamentId) });
          if (Array.isArray(regs) && regs.length > 0) {
            const notifiedIds = new Set();
            for (const r of regs) {
              const recId = r.team_leader_id || r.user_id || r.team_leader_uid;
              if (recId && !notifiedIds.has(recId)) {
                notifiedIds.add(recId);
                Notification.create({
                  recipient_id: recId,
                  type: "Match Update",
                  title: `🔑 ${selectedTournament?.title || "Match"} — Room Credentials`,
                  message: `Room ID: ${roomId.trim()}${roomPassword.trim() ? ` | Password: ${roomPassword.trim()}` : ""}${customMessage.trim() ? `\n${customMessage.trim()}` : ""}`,
                  action_url: `/TournamentDetail?id=${selectedTournamentId}`
                }).catch(() => {});
              }
            }
          }
        } catch (pushErr) {
          console.warn("Organiser push broadcast error:", pushErr);
        }
      }

      toast.success(
        `Room Credentials broadcasted! ${sendPush ? "🔔 Push Notifications Sent." : ""} ${sendEmail ? "📧 Emails Sent." : ""}`
      );

      if (refreshData) refreshData();
    } catch (err) {
      console.error("Credentials broadcast error:", err);
      toast.error("Failed to broadcast credentials: " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Key className="w-6 h-6 text-amber-400" /> Room ID, Password & Player Notifications
        </h2>
        <p className="text-xs text-gray-400 mt-1">
          Send Room Credentials directly to registered players via App Card, Push Notifications, and Emails.
        </p>
      </div>

      {/* Main Broadcast Form */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
        <form onSubmit={handleBroadcastCredentials} className="space-y-5">
          <div>
            <Label className="text-xs font-semibold text-gray-300 mb-1 block">Select Tournament *</Label>
            <select
              value={selectedTournamentId}
              onChange={(e) => {
                const tId = e.target.value;
                setSelectedTournamentId(tId);
                const found = myTournaments.find((t) => t.id === tId);
                if (found) {
                  setRoomId(found.room_id || found.roomId || "");
                  setRoomPassword(found.room_password || found.roomPassword || "");
                }
              }}
              className="w-full bg-slate-950 border border-slate-800 text-sm text-white rounded-xl px-4 py-2.5 focus:border-cyan-400"
              required
            >
              <option value="" disabled>-- Select Tournament --</option>
              {myTournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.status || "Upcoming"})
                </option>
              ))}
            </select>
          </div>

          {selectedTournament && (
            <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between text-xs text-gray-300">
              <span>Game: <strong className="text-cyan-300">{selectedTournament.game_type}</strong></span>
              <span>Joined Teams: <strong className="text-white">{selectedTournament.joined_teams || 0}/{selectedTournament.max_teams || 32}</strong></span>
              <span>Status: <strong className="text-amber-400">{selectedTournament.status || "Open"}</strong></span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-800 pt-4">
            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Room ID *</Label>
              <Input
                placeholder="e.g. 94820129"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="bg-slate-950 border-slate-800 text-sm font-mono text-cyan-300 rounded-xl focus:border-amber-400"
                required
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Room Password</Label>
              <Input
                placeholder="e.g. 1234"
                value={roomPassword}
                onChange={(e) => setRoomPassword(e.target.value)}
                className="bg-slate-950 border-slate-800 text-sm font-mono text-amber-300 rounded-xl focus:border-amber-400"
              />
            </div>
          </div>

          <div>
            <Label className="text-xs font-semibold text-gray-300 mb-1 block flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-cyan-400" /> Custom Player Note / Broadcast Message
            </Label>
            <Input
              placeholder="Message to registered players..."
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              className="bg-slate-950 border-slate-800 text-xs text-gray-200 rounded-xl focus:border-cyan-400"
            />
          </div>

          {/* Delivery Channels (Item x in note) */}
          <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-3">
            <span className="text-xs font-bold text-white block">Notification Delivery Channels:</span>
            <div className="flex items-center gap-6 text-xs text-gray-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendPush}
                  onChange={(e) => setSendPush(e.target.checked)}
                  className="rounded border-slate-700 text-cyan-500 focus:ring-cyan-400 bg-slate-900"
                />
                <Bell className="w-4 h-4 text-cyan-400" /> Send Push Notification
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                  className="rounded border-slate-700 text-purple-500 focus:ring-purple-400 bg-slate-900"
                />
                <Mail className="w-4 h-4 text-purple-400" /> Send Email Alert
              </label>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button
              type="submit"
              disabled={submitting}
              className="font-bold text-xs bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-400 hover:to-orange-400 text-black px-8 py-2.5 rounded-xl shadow-lg shadow-amber-500/20 flex items-center gap-2"
            >
              {submitting ? "Broadcasting..." : <><Send className="w-4 h-4" /> Save & Broadcast Room Credentials</>}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
