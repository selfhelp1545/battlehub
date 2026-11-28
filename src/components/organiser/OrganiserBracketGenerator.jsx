import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Trophy, RefreshCw, Sparkles, Layers, ArrowRight, ShieldCheck } from "lucide-react";
import { toast } from "react-hot-toast";

export default function OrganiserBracketGenerator({ myTournaments = [] }) {
  const [selectedTournamentId, setSelectedTournamentId] = useState(myTournaments[0]?.id || "");
  const [numTeams, setNumTeams] = useState(8);
  const [teamNames, setTeamNames] = useState([
    "Team Alpha", "Team Bravo", "Team Charlie", "Team Delta",
    "Team Echo", "Team Foxtrot", "Team Golf", "Team Hotel"
  ]);

  const handleNumTeamsChange = (val) => {
    const count = Number(val);
    setNumTeams(count);
    const newNames = [];
    for (let i = 1; i <= count; i++) {
      newNames.push(teamNames[i - 1] || `Team ${String.fromCharCode(64 + i)}`);
    }
    setTeamNames(newNames);
  };

  const updateTeamName = (idx, name) => {
    const copy = [...teamNames];
    copy[idx] = name;
    setTeamNames(copy);
  };

  // Generate Quarter-Finals, Semi-Finals, Finals pairs
  const quarterPairs = [];
  for (let i = 0; i < teamNames.length; i += 2) {
    if (teamNames[i] && teamNames[i + 1]) {
      quarterPairs.push([teamNames[i], teamNames[i + 1]]);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-xl text-purple-400">
            <Trophy className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              Tournament Match Bracket Generator
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Automatically generate single/double elimination brackets & match matchups for your knockout tournaments.
            </p>
          </div>
        </div>
      </div>

      {/* Bracket Config & Controls */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label className="text-xs font-semibold text-gray-300 mb-1 block">Select Tournament</Label>
            <select
              value={selectedTournamentId}
              onChange={(e) => setSelectedTournamentId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 text-xs text-white rounded-xl px-3 py-2.5"
            >
              <option value="">-- Custom Bracket --</option>
              {myTournaments.map((t) => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </select>
          </div>

          <div>
            <Label className="text-xs font-semibold text-gray-300 mb-1 block">Number of Teams in Knockout</Label>
            <select
              value={numTeams}
              onChange={(e) => handleNumTeamsChange(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 text-xs text-cyan-300 font-bold rounded-xl px-3 py-2.5"
            >
              <option value={4}>4 Teams (Semi-Finals + Final)</option>
              <option value={8}>8 Teams (Quarter-Finals + Semi + Final)</option>
              <option value={16}>16 Teams (Round of 16 + Quarters + Semi + Final)</option>
            </select>
          </div>
        </div>

        {/* Team Names Input Grid */}
        <div className="border-t border-slate-800 pt-4 space-y-2">
          <span className="text-xs font-bold text-white block">Participating Teams Setup:</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {teamNames.map((name, idx) => (
              <Input
                key={idx}
                value={name}
                onChange={(e) => updateTeamName(idx, e.target.value)}
                placeholder={`Team #${idx + 1}`}
                className="bg-slate-950 border-slate-800 text-xs text-gray-200 rounded-xl focus:border-cyan-400"
              />
            ))}
          </div>
        </div>
      </div>

      {/* Visual Bracket Preview */}
      <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 shadow-2xl overflow-x-auto custom-scrollbar">
        <h3 className="text-sm font-extrabold text-cyan-300 mb-4 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-400" /> Interactive Knockout Bracket
        </h3>

        <div className="flex items-center gap-8 min-w-[700px] justify-between py-4">
          {/* Quarter Finals */}
          <div className="space-y-4 flex-1">
            <span className="text-[11px] font-bold text-purple-400 uppercase tracking-wider block text-center mb-2">Round 1 / Quarters</span>
            {quarterPairs.map((pair, idx) => (
              <div key={idx} className="bg-slate-900 border border-purple-500/30 rounded-xl p-2.5 text-xs space-y-1 shadow-md">
                <div className="flex items-center justify-between bg-slate-950 p-1.5 rounded border border-slate-800 text-white font-bold">
                  <span>{pair[0]}</span>
                  <Badge variant="outline" className="border-slate-700 text-[10px] text-cyan-300">VS</Badge>
                </div>
                <div className="flex items-center justify-between bg-slate-950 p-1.5 rounded border border-slate-800 text-white font-bold">
                  <span>{pair[1]}</span>
                  <Badge variant="outline" className="border-slate-700 text-[10px] text-cyan-300">VS</Badge>
                </div>
              </div>
            ))}
          </div>

          {/* Arrow */}
          <ArrowRight className="w-6 h-6 text-purple-500 shrink-0" />

          {/* Semi Finals */}
          <div className="space-y-8 flex-1">
            <span className="text-[11px] font-bold text-cyan-400 uppercase tracking-wider block text-center mb-2">Semi-Finals</span>
            <div className="bg-slate-900 border border-cyan-500/30 rounded-xl p-3 text-xs space-y-2 shadow-md">
              <div className="p-2 bg-slate-950 rounded text-cyan-300 font-bold">Winner QF #1</div>
              <div className="p-2 bg-slate-950 rounded text-cyan-300 font-bold">Winner QF #2</div>
            </div>
            <div className="bg-slate-900 border border-cyan-500/30 rounded-xl p-3 text-xs space-y-2 shadow-md">
              <div className="p-2 bg-slate-950 rounded text-cyan-300 font-bold">Winner QF #3</div>
              <div className="p-2 bg-slate-950 rounded text-cyan-300 font-bold">Winner QF #4</div>
            </div>
          </div>

          {/* Arrow */}
          <ArrowRight className="w-6 h-6 text-cyan-500 shrink-0" />

          {/* Grand Final */}
          <div className="space-y-4 flex-1">
            <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider block text-center mb-2">🏆 Grand Final</span>
            <div className="bg-gradient-to-br from-amber-950/60 to-slate-900 border-2 border-amber-500/50 rounded-xl p-4 text-xs space-y-2 shadow-xl text-center">
              <Trophy className="w-8 h-8 text-amber-400 mx-auto animate-bounce" />
              <div className="p-2 bg-slate-950 rounded border border-amber-500/40 text-amber-300 font-extrabold">
                Finalist #1 vs Finalist #2
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
