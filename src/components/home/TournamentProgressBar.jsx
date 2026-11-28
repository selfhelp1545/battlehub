import React, { useState, useEffect } from "react";
import { Registration } from "@/entities/Registration";
import { Tournament } from "@/entities/Tournament";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Trophy, ChevronRight, CheckCircle, XCircle, Flame } from "lucide-react";
import { format } from "date-fns";

// Group registrations into journeys: each Qualifier starts a new journey
function buildJourneys(regs, tournamentsMap) {
  // Sort regs by registration date ascending
  const sorted = [...regs].sort((a, b) => new Date(a.created_date) - new Date(b.created_date));

  const journeys = [];
  let current = null;

  for (const reg of sorted) {
    const t = tournamentsMap[reg.tournament_id];
    if (!t) continue;
    const type = t.tournament_type || (t.stage === "semifinal" ? "Semifinal" : t.stage === "grand_final" ? "Grand Final" : "Qualifier");

    if (type === "Qualifier") {
      // Start a new journey
      current = { qualifierReg: { reg, tournament: t }, semifinalReg: null, grandFinalReg: null };
      journeys.push(current);
    } else if (type === "Semifinal") {
      if (!current) {
        current = { qualifierReg: null, semifinalReg: { reg, tournament: t }, grandFinalReg: null };
        journeys.push(current);
      } else if (!current.semifinalReg) {
        current.semifinalReg = { reg, tournament: t };
      }
    } else if (type === "Grand Final") {
      if (!current) {
        current = { qualifierReg: null, semifinalReg: null, grandFinalReg: { reg, tournament: t } };
        journeys.push(current);
      } else if (!current.grandFinalReg) {
        current.grandFinalReg = { reg, tournament: t };
      }
    }
  }
  return journeys.reverse(); // Most recent first
}

const safeFormatDate = (dateStr, formatStr, defaultText = "Past") => {
  if (!dateStr) return defaultText;
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return defaultText;
    return format(d, formatStr);
  } catch (e) {
    return defaultText;
  }
};

function JourneyBar({ journey, isLatest }) {
  const { qualifierReg, semifinalReg, grandFinalReg } = journey;

  const highestReg = grandFinalReg || semifinalReg || qualifierReg;
  const isHighestCompleted = highestReg?.tournament?.status === "Completed";

  const finished = !!grandFinalReg && grandFinalReg.tournament?.status === "Completed";
  
  // Disqualified if highest tournament is completed AND they are NOT qualified for the next stage.
  // And it's not finished (because if they finished GF, they are done, not disqualified)
  const disqualified = isHighestCompleted && highestReg?.reg?.status !== "Qualified" && !finished;

  const steps = [
    { key: "qualifier", label: "Qualifier", emoji: "🎯", data: qualifierReg, color: "blue" },
    { key: "semifinal", label: "Semifinal", emoji: "⚔️", data: semifinalReg, color: "purple" },
    { key: "grandfinal", label: "Grand Final", emoji: "🏆", data: grandFinalReg, color: "orange" },
  ];

  const currentStepIdx = grandFinalReg ? 2 : semifinalReg ? 1 : 0;
  const progressPercent = disqualified ? (currentStepIdx * 50 + 15) : finished ? 100 : currentStepIdx === 0 ? 33 : currentStepIdx === 1 ? 66 : 90;

  const colorMap = {
    blue: { ring: "ring-orange-500", bg: "bg-orange-500", text: "text-blue-400", light: "bg-orange-500/15 border-orange-500/30" },
    purple: { ring: "ring-purple-500", bg: "bg-purple-500", text: "text-purple-400", light: "bg-purple-500/15 border-purple-500/30" },
    orange: { ring: "ring-orange-600", bg: "bg-orange-600", text: "text-orange-500", light: "bg-orange-600/15 border-orange-600/30" },
  };

  const activeStep = steps[currentStepIdx];
  const activeData = activeStep.data;

  return (
    <div className="bg-gray-950 border border-gray-800/80 shadow-lg shadow-black/40 rounded-2xl overflow-hidden mb-4">
      <div className="px-4 pt-3.5 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Flame className={`w-4 h-4 ${isLatest ? 'text-orange-500' : 'text-gray-600'}`} />
          <span className={`font-bold text-sm ${isLatest ? 'text-white' : 'text-gray-400'}`}>
            {isLatest ? 'Current Journey' : `Journey — ${qualifierReg ? safeFormatDate(qualifierReg.tournament?.date_time, "MMM yyyy", "Past") : "Past"}`}
          </span>
          {disqualified && <span className="text-[10px] font-bold bg-red-500/20 text-red-400 px-1.5 py-0.5 rounded-full border border-red-500/30">Disqualified</span>}
          {finished && <span className="text-[10px] font-bold bg-yellow-500/20 text-yellow-400 px-1.5 py-0.5 rounded-full border border-yellow-500/30">🏆 Completed</span>}
        </div>
        {activeData && isLatest && (
          <Link to={createPageUrl(`TournamentDetail?id=${activeData.tournament.id}`)}>
            <span className="text-orange-500 text-xs font-semibold flex items-center gap-0.5 hover:text-orange-400 transition-colors">View <ChevronRight className="w-3 h-3" /></span>
          </Link>
        )}
      </div>

      <div className="px-4 mb-3">
        <div className="h-2.5 bg-gray-900 border border-gray-800/80 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-700 ${disqualified ? 'bg-red-500' : 'bg-gradient-to-r from-orange-500 via-purple-500 to-orange-600'}`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      <div className="px-4 pb-4 grid grid-cols-3 gap-2.5">
        {steps.map((step, idx) => {
          const c = colorMap[step.color];
          const isActive = idx === currentStepIdx && !disqualified;
          const isPast = idx < currentStepIdx || (finished && idx <= 2);
          return (
            <div
              key={step.key}
              className={`rounded-xl border p-2 flex items-center justify-center gap-2 transition-all ${
                isActive ? c.light : isPast ? "bg-gray-900/60 border-gray-800/80 opacity-80" : disqualified && idx > 0 ? "bg-gray-900/20 border-gray-800/30 opacity-25" : "bg-gray-900/30 border-gray-800/50 opacity-40"
              }`}
            >
              <div className={`text-lg ${!isActive && !isPast ? "grayscale opacity-50" : ""}`}>{step.emoji}</div>
              <div className="text-left">
                <p className={`text-[11px] font-bold leading-tight ${isActive ? c.text : isPast ? "text-gray-400" : "text-gray-600"}`}>{step.label}</p>
                {isActive && step.data && <p className="text-[9px] text-gray-500 truncate w-[60px] sm:w-[90px]">{step.data.tournament?.title}</p>}
              </div>
              {isPast && !disqualified && <CheckCircle className="w-3 h-3 text-emerald-400 ml-auto" />}
              {disqualified && idx === 0 && <XCircle className="w-3 h-3 text-red-400 ml-auto" />}
            </div>
          );
        })}
      </div>

      {activeData && isLatest && (
        <div className="border-t border-gray-800/80 bg-gray-950/80 px-4 py-2.5 flex items-center justify-between">
          <div>
            <p className="text-white text-xs font-semibold">{activeData.tournament?.title}</p>
            <p className="text-gray-500 text-[10px]">
              Team: <span className="text-gray-300">{activeData.reg?.team_name || "Team"}</span>
              {" · "}
              {safeFormatDate(activeData.tournament?.date_time, "MMM d, h:mm a", "Upcoming")}
            </p>
          </div>
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
            activeData.reg?.status === "Qualified" ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30" :
            activeData.reg?.status === "Confirmed" ? "bg-orange-500/15 text-blue-400 border border-blue-500/30" :
            "bg-gray-900 border border-gray-800 text-gray-400"
          }`}>
            {activeData.reg?.status}
          </span>
        </div>
      )}
    </div>
  );
}

export default function TournamentProgressBar({ user, tournaments }) {
  const [journeys, setJourneys] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user?.id) loadJourney();
    else setLoading(false);
  }, [user, tournaments]);

  const loadJourney = async () => {
    try {
      const regs = await Registration.filter({ team_leader_id: user.id }).catch(() => []);
      if (!regs || regs.length === 0) { setJourneys([]); setLoading(false); return; }
      
      let allTournaments = tournaments;
      if (!allTournaments || allTournaments.length === 0) {
        allTournaments = await Tournament.list("-created_date", 100).catch(() => []);
      }
      
      const tournamentsMap = {};
      (allTournaments || []).forEach(t => { tournamentsMap[t.id] = t; });
      const built = buildJourneys(regs, tournamentsMap);
      setJourneys(built);
    } catch {}
    setLoading(false);
  };

  if (loading || journeys.length === 0) return null;

  // On home: find the first journey that has at least one active phase (not fully finished)
  const activeJourney = journeys.find(j => {
    const highestReg = j.grandFinalReg || j.semifinalReg || j.qualifierReg;
    if (!highestReg) return false;
    
    // If the highest tournament is not yet completed, the journey is active
    if (highestReg.tournament?.status !== "Completed") return true;

    // If it IS completed, but they are Qualified (waiting to register for next stage) AND they haven't reached Grand Final yet
    if (highestReg.reg?.status === "Qualified" && !j.grandFinalReg) return true;

    // Otherwise, it's either disqualified, or they finished the Grand Final (so journey is over)
    return false;
  });

  if (!activeJourney) return null;

  return (
    <div className="mb-5">
      <JourneyBar journey={activeJourney} isLatest={true} />
    </div>
  );
}

export { buildJourneys, JourneyBar };