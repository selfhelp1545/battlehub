import React, { useState, useEffect } from "react";
import { SupportTicket } from "@/entities/SupportTicket";
import { Announcement } from "@/entities/Announcement";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Megaphone, MessageSquare, CheckCircle, Clock, Send, Users, HelpCircle, ShieldCheck } from "lucide-react";
import { toast } from "react-hot-toast";

export default function OrganiserSupport({ currentUser, myTournaments = [] }) {
  const [tickets, setTickets] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);

  // Broadcast Form
  const [announcementText, setAnnouncementText] = useState("");
  const [submittingBroadcast, setSubmittingBroadcast] = useState(false);

  const fetchData = async () => {
    try {
      // Fetch support tickets
      const allTickets = await SupportTicket.list("-created_at", 100);
      const organiserTickets = allTickets.filter(
        (t) => t.organiser_id === currentUser?.id || myTournaments.some((tourn) => tourn.id === t.tournament_id)
      );
      setTickets(organiserTickets);

      // Fetch announcements
      const allAnnounce = await Announcement.list("-created_at", 50);
      const organiserAnnounce = allAnnounce.filter(
        (a) => a.organiser_id === currentUser?.id || a.author === currentUser?.username
      );
      setAnnouncements(organiserAnnounce);
    } catch (err) {
      console.error("Error fetching support/announcements:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser) {
      fetchData();
    }
  }, [currentUser]);

  const handlePostAnnouncement = async (e) => {
    e.preventDefault();
    if (!announcementText.trim()) return;

    setSubmittingBroadcast(true);
    try {
      await Announcement.create({
        content: announcementText.trim(),
        author: currentUser.name || currentUser.username || "Organiser",
        organiser_id: currentUser.id,
        created_at: new Date().toISOString()
      });

      toast.success("Organiser announcement broadcasted successfully! 📢");
      setAnnouncementText("");
      fetchData();
    } catch (err) {
      toast.error("Failed to post announcement: " + err.message);
    } finally {
      setSubmittingBroadcast(false);
    }
  };

  const handleResolveTicket = async (ticketId) => {
    try {
      await SupportTicket.update(ticketId, {
        status: "Resolved",
        resolved_at: new Date().toISOString()
      });
      toast.success("Support ticket resolved!");
      fetchData();
    } catch (err) {
      toast.error("Failed to resolve ticket: " + err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl text-blue-400">
            <Megaphone className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              Participant Support Tickets & Organiser Broadcast Feed
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Resolve player queries regarding missing coins/prizes, and broadcast tournament updates to your followers.
            </p>
          </div>
        </div>
      </div>

      {/* Grid: Broadcast Feed & Support Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Post Broadcast Announcement */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-cyan-400" /> Post Organiser Announcement
          </h3>

          <form onSubmit={handlePostAnnouncement} className="space-y-4">
            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Announcement Message *</Label>
              <textarea
                rows={4}
                placeholder="e.g. Grand Final tournament registration closes in 2 hours! Get your slots reserved now."
                value={announcementText}
                onChange={(e) => setAnnouncementText(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 text-xs text-white rounded-xl p-3 focus:border-cyan-400"
                required
              />
            </div>

            <Button
              type="submit"
              disabled={submittingBroadcast}
              className="w-full font-bold text-xs bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white py-2.5 rounded-xl shadow-lg shadow-cyan-500/20 flex items-center justify-center gap-2"
            >
              {submittingBroadcast ? "Broadcasting..." : <><Send className="w-4 h-4" /> Broadcast Announcement</>}
            </Button>
          </form>

          {/* Recent Broadcasts */}
          <div className="pt-4 border-t border-slate-800 space-y-2">
            <span className="text-xs font-bold text-gray-400 block">Recent Broadcasts:</span>
            {announcements.length === 0 ? (
              <p className="text-xs text-gray-500">No broadcasts posted yet.</p>
            ) : (
              <div className="space-y-2 max-h-[180px] overflow-y-auto custom-scrollbar">
                {announcements.map((a) => (
                  <div key={a.id} className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl text-xs text-gray-300">
                    <p className="font-medium text-white">{a.content}</p>
                    <span className="text-[10px] text-cyan-400 mt-1 block">Posted by {a.author}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Participant Support Tickets */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-amber-400" /> Participant Support Tickets
              </h3>
              <Badge variant="outline" className="border-slate-700 text-gray-400 text-xs">
                {tickets.length} Tickets
              </Badge>
            </div>

            {loading ? (
              <div className="text-center py-8 text-xs text-gray-400">Loading support tickets...</div>
            ) : tickets.length === 0 ? (
              <div className="text-center py-10 text-xs text-gray-500 border border-dashed border-slate-800 rounded-xl">
                No open support tickets from participants.
              </div>
            ) : (
              <div className="space-y-3 max-h-[360px] overflow-y-auto custom-scrollbar pr-1">
                {tickets.map((t) => (
                  <div key={t.id} className="p-3.5 bg-slate-950/80 border border-slate-800 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">{t.user_name || "Participant"}</span>
                      <Badge
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          t.status === "Resolved"
                            ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                            : "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                        }`}
                      >
                        {t.status || "Pending"}
                      </Badge>
                    </div>

                    <p className="text-xs text-gray-300">{t.message || t.issue || "Coin/Prize not received claim"}</p>

                    {t.status !== "Resolved" && (
                      <Button
                        size="sm"
                        onClick={() => handleResolveTicket(t.id)}
                        className="font-bold text-[11px] bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/40 rounded-lg px-3 py-1"
                      >
                        <CheckCircle className="w-3.5 h-3.5 mr-1" /> Mark Resolved
                      </Button>
                    )}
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
