import React, { useState } from "react";
import { Tournament } from "@/entities/Tournament";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Trophy, Award, Upload, CheckCircle2, ShieldAlert, Sparkles, Send, DollarSign, Image as ImageIcon } from "lucide-react";
import { toast } from "react-hot-toast";

export default function OrganiserResultsManager({ currentUser, myTournaments = [], refreshData }) {
  const [selectedTournamentId, setSelectedTournamentId] = useState(myTournaments[0]?.id || "");
  const [winner1st, setWinner1st] = useState("");
  const [winner2nd, setWinner2nd] = useState("");
  const [winner3rd, setWinner3rd] = useState("");

  // Kills & points data
  const [topFragger, setTopFragger] = useState("");
  const [totalKills, setTotalKills] = useState("");

  // Payment/Prize Proof (Item vi in note)
  const [prizeProofUrl, setPrizeProofUrl] = useState("");
  const [paymentTransactionId, setPaymentTransactionId] = useState("");

  const [submitting, setSubmitting] = useState(false);

  const selectedTournament = myTournaments.find(t => t.id === selectedTournamentId);

  const handleSubmitResults = async (e) => {
    e.preventDefault();
    if (!selectedTournamentId) {
      toast.error("Please select a tournament");
      return;
    }

    if (!winner1st.trim()) {
      toast.error("Please enter 1st Place Winner Team/Player name");
      return;
    }

    setSubmitting(true);
    try {
      await Tournament.update(selectedTournamentId, {
        status: "Completed",
        winners: {
          first: winner1st.trim(),
          second: winner2nd.trim(),
          third: winner3rd.trim(),
          top_fragger: topFragger.trim(),
          total_kills: totalKills.trim()
        },
        prize_payment_proof: {
          proof_url: prizeProofUrl.trim(),
          txn_id: paymentTransactionId.trim(),
          sent_at: new Date().toISOString()
        },
        completed_at: new Date().toISOString()
      });

      toast.success(`Winners & Prize Proof declared for "${selectedTournament?.title || "Tournament"}"! 🏆`);
      setWinner1st("");
      setWinner2nd("");
      setWinner3rd("");
      setTopFragger("");
      setTotalKills("");
      setPrizeProofUrl("");
      setPaymentTransactionId("");
      if (refreshData) refreshData();
    } catch (err) {
      console.error("Results submit error:", err);
      toast.error("Failed to submit results: " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Award className="w-6 h-6 text-amber-400" /> Match Results, Kills & Prize Payment Proof
        </h2>
        <p className="text-xs text-gray-400 mt-1">
          Record tournament winners, kills, top fragger, and upload prize distribution payment receipts.
        </p>
      </div>

      {/* Main Form */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
        <form onSubmit={handleSubmitResults} className="space-y-5">
          <div>
            <Label className="text-xs font-semibold text-gray-300 mb-1 block">Select Tournament *</Label>
            <select
              value={selectedTournamentId}
              onChange={(e) => setSelectedTournamentId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 text-sm text-white rounded-xl px-4 py-2.5 focus:border-cyan-400"
              required
            >
              <option value="" disabled>-- Select a Tournament --</option>
              {myTournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.status || "Upcoming"})
                </option>
              ))}
            </select>
          </div>

          {selectedTournament && (
            <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl text-xs flex items-center justify-between text-gray-300">
              <span>Prize Pool: <strong className="text-emerald-400">₹{selectedTournament.prize_pool || 0}</strong></span>
              <span>Stage: <strong className="text-purple-300">{selectedTournament.stage || "Qualifier"}</strong></span>
              <span>Status: <strong className="text-amber-400">{selectedTournament.status || "Open"}</strong></span>
            </div>
          )}

          {/* Winners & Kills Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-800/80 pt-4">
            <div className="p-4 bg-amber-500/5 border border-amber-500/20 rounded-2xl space-y-2">
              <Label className="text-xs font-extrabold text-amber-400 flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-400" /> 🥇 1st Place Winner *
              </Label>
              <Input
                placeholder="Team / Player IGN"
                value={winner1st}
                onChange={(e) => setWinner1st(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-amber-400"
                required
              />
            </div>

            <div className="p-4 bg-slate-400/5 border border-slate-400/20 rounded-2xl space-y-2">
              <Label className="text-xs font-bold text-gray-300 flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-gray-400" /> 🥈 2nd Place Runner-up
              </Label>
              <Input
                placeholder="Team / Player IGN"
                value={winner2nd}
                onChange={(e) => setWinner2nd(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-gray-400"
              />
            </div>

            <div className="p-4 bg-amber-900/10 border border-amber-800/20 rounded-2xl space-y-2">
              <Label className="text-xs font-bold text-amber-600 flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-600" /> 🥉 3rd Place
              </Label>
              <Input
                placeholder="Team / Player IGN"
                value={winner3rd}
                onChange={(e) => setWinner3rd(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-amber-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Top Fragger / MVP</Label>
              <Input
                placeholder="Player IGN (e.g. MOPA_KILLER)"
                value={topFragger}
                onChange={(e) => setTopFragger(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-cyan-300 rounded-xl focus:border-cyan-400"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Total Team Kills</Label>
              <Input
                placeholder="e.g. 18 Kills"
                value={totalKills}
                onChange={(e) => setTotalKills(e.target.value)}
                className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Send Prize / Payment Proof Section (Item vi in note) */}
          <div className="p-4 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl space-y-3">
            <span className="text-xs font-extrabold text-emerald-400 flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-emerald-400" /> Prize Distribution Payment Proof (UPI Receipt)
            </span>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-[11px] font-medium text-gray-300 mb-1 block">Payment Receipt Screenshot URL</Label>
                <Input
                  placeholder="https://imgur.com/receipt.jpg"
                  value={prizeProofUrl}
                  onChange={(e) => setPrizeProofUrl(e.target.value)}
                  className="bg-slate-950 border-slate-800 text-xs text-emerald-300 rounded-xl focus:border-emerald-400"
                />
              </div>

              <div>
                <Label className="text-[11px] font-medium text-gray-300 mb-1 block">Transaction / Reference ID</Label>
                <Input
                  placeholder="e.g. UPI/4920194812"
                  value={paymentTransactionId}
                  onChange={(e) => setPaymentTransactionId(e.target.value)}
                  className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-emerald-400"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button
              type="submit"
              disabled={submitting}
              className="font-bold text-xs bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-400 hover:to-orange-400 text-black px-8 py-2.5 rounded-xl shadow-lg shadow-amber-500/20 flex items-center gap-2"
            >
              {submitting ? "Submitting..." : <><Send className="w-4 h-4" /> Finalize Match & Send Prize Proof</>}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
