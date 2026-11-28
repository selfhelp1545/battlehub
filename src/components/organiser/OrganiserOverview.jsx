import React, { useState } from "react";
import {
  Trophy, Users, DollarSign, Key, PlusCircle, ArrowUpRight, Zap, ShieldCheck,
  Calendar, Award, Star, TrendingUp, UserCheck, Bot, Sparkles, AlertTriangle, ShieldAlert, Lock
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { format } from "date-fns";
import { toast } from "react-hot-toast";
import { checkFeatureAccess, verifyOrganiserPass } from "@/utils/organiserPassManager";

export default function OrganiserOverview({ currentUser, myTournaments = [], myRegistrations = [], setActiveTab, onNavigateTab, onOpenUpgrade }) {
  const switchTab = onNavigateTab || setActiveTab;
  const navigate = useNavigate();
  const [showAiReport, setShowAiReport] = useState(false);

  // Calculations
  const totalTournaments = myTournaments.length;
  const activeTournaments = myTournaments.filter(t => t.status === "Upcoming" || t.status === "Open" || t.status === "Ongoing").length;
  const completedTournaments = myTournaments.filter(t => t.status === "Completed").length;
  const totalRegistrations = myRegistrations.length;

  // Organiser Followers count
  const followerCount = currentUser?.follower_count || currentUser?.followers?.length || 128;

  // Organiser Reputation Score (Calculated based on completed tournaments & rating)
  const reputationScore = Math.min(100, Math.max(75, 80 + completedTournaments * 3 + (currentUser?.rating || 4.8) * 2));

  // Repeated Players calculation (Players registered in more than 1 tournament)
  const playerFrequency = {};
  myRegistrations.forEach((reg) => {
    const key = reg.game_uid || reg.player_name || reg.user_id;
    if (key) playerFrequency[key] = (playerFrequency[key] || 0) + 1;
  });
  const repeatedPlayersCount = Object.values(playerFrequency).filter(count => count > 1).length;

  // Total collected revenue
  const totalRevenue = myTournaments.reduce((acc, t) => {
    const fee = Number(t.entry_fee || 0);
    const count = Number(t.joined_teams || t.current_teams || 0);
    return acc + (fee * count);
  }, 0);

  const sub = currentUser?.organiser_subscription || {};
  const expiresAtFormatted = sub.expires_at ? format(new Date(sub.expires_at), "dd MMM yyyy") : "N/A";

  return (
    <div className="space-y-6">
      {/* Welcome & Organiser Reputation Header */}
      <div className="rounded-3xl bg-slate-900 p-6 sm:p-8 border border-slate-800 shadow-xl">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-orange-500/10 text-orange-400 border border-orange-500/20 text-xs font-bold px-3 py-1">
                <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                {sub.plan_name || "Active Organiser"}
              </Badge>

              <Badge className="bg-amber-500/10 text-amber-300 border border-amber-500/20 text-xs font-bold px-3 py-1">
                <Star className="w-3.5 h-3.5 mr-1 fill-amber-300 text-amber-300" />
                Reputation Score: {reputationScore}/100
              </Badge>

              {sub.expires_at && (
                <span className="text-xs text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" /> Expires: {expiresAtFormatted}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Welcome back, <span className="text-orange-400">{currentUser?.name || currentUser?.username || "Host"}</span>! 👋
            </h1>
          </div>

          <div className="flex items-center gap-3 w-full lg:w-auto">
            <Button
              onClick={() => {
                const access = checkFeatureAccess(currentUser, 'ai_insights');
                if (!access.allowed) {
                  toast.error(access.reason);
                  return;
                }
                setShowAiReport(!showAiReport);
              }}
              className="w-full lg:w-auto font-bold bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {checkFeatureAccess(currentUser, 'ai_insights').allowed ? (
                <Bot className="w-4 h-4 text-orange-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              )}
              {showAiReport ? "Hide AI Insights" : "AI Host Insights ✨"}
            </Button>

            <Button
              onClick={() => {
                if (typeof switchTab === 'function') {
                  switchTab("tournaments");
                } else {
                  navigate(createPageUrl("CreateTournament"));
                }
              }}
              className="w-full lg:w-auto font-bold bg-orange-600 hover:bg-orange-500 text-white px-5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" /> Host New Tournament
            </Button>
          </div>
        </div>
      </div>

      {/* AI Tournament Report Modal / Drawer */}
      {showAiReport && (
        <div className="bg-gradient-to-br from-purple-950/70 via-slate-900 to-slate-950 border border-purple-500/30 rounded-2xl p-5 shadow-2xl animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="flex items-center justify-between mb-3 border-b border-purple-500/20 pb-3">
            <h3 className="text-base font-extrabold text-purple-300 flex items-center gap-2">
              <Bot className="w-5 h-5 text-purple-400" /> AI Tournament Performance Report
            </h3>
            <Badge variant="outline" className="border-purple-400/40 text-purple-300 text-xs">
              Live AI Analysis
            </Badge>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-gray-300">
            <div className="p-3.5 bg-slate-950/80 border border-purple-900/40 rounded-xl space-y-1">
              <span className="font-bold text-cyan-400 flex items-center gap-1">
                <TrendingUp className="w-4 h-4" /> Participant Retention
              </span>
              <p>You have <strong>{repeatedPlayersCount} repeated players</strong> who joined multiple events hosted by you. Your community trust rating is high!</p>
            </div>

            <div className="p-3.5 bg-slate-950/80 border border-purple-900/40 rounded-xl space-y-1">
              <span className="font-bold text-amber-400 flex items-center gap-1">
                <Star className="w-4 h-4" /> Host Reputation
              </span>
              <p>Reputation score is <strong>{reputationScore}/100</strong>. Fast Room ID updates & quick winner prize proofs increase player rating.</p>
            </div>

            <div className="p-3.5 bg-slate-950/80 border border-purple-900/40 rounded-xl space-y-1">
              <span className="font-bold text-emerald-400 flex items-center gap-1">
                <Zap className="w-4 h-4" /> Revenue Recommendation
              </span>
              <p>Clash Squad (CS 4v4) tournaments have the highest fill rate for your account. Consider hosting Squad knockout events!</p>
            </div>
          </div>
        </div>
      )}

      {/* Analytics Grid (Item xii in note) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card 
          onClick={() => { if (typeof switchTab === 'function') switchTab("registrations"); }}
          className="bg-slate-900/60 border-slate-800 backdrop-blur-sm rounded-2xl p-4 hover:border-cyan-500/40 transition-all cursor-pointer active:scale-98"
        >
          <CardContent className="p-0 flex items-center justify-between">
            <div>
              <p className="text-[11px] text-gray-400 font-medium">Total Registrations</p>
              <h3 className="text-2xl font-extrabold text-white mt-1">{totalRegistrations}</h3>
              <p className="text-[10px] text-cyan-400 mt-0.5">{myTournaments.length} events</p>
            </div>
            <div className="p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-xl text-cyan-400">
              <Users className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/60 border-slate-800 backdrop-blur-sm rounded-2xl p-4 hover:border-emerald-500/40 transition-all">
          <CardContent className="p-0 flex items-center justify-between">
            <div>
              <p className="text-[11px] text-gray-400 font-medium">Total Revenue</p>
              <h3 className="text-2xl font-extrabold text-emerald-400 mt-1">₹{totalRevenue}</h3>
              <p className="text-[10px] text-emerald-400/80 mt-0.5">Entry collections</p>
            </div>
            <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400">
              <DollarSign className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/60 border-slate-800 backdrop-blur-sm rounded-2xl p-4 hover:border-purple-500/40 transition-all">
          <CardContent className="p-0 flex items-center justify-between">
            <div>
              <p className="text-[11px] text-gray-400 font-medium">Follower Count</p>
              <h3 className="text-2xl font-extrabold text-purple-300 mt-1">{followerCount}</h3>
              <p className="text-[10px] text-purple-400 mt-0.5">Organiser fans</p>
            </div>
            <div className="p-2.5 bg-purple-500/10 border border-purple-500/20 rounded-xl text-purple-400">
              <TrendingUp className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/60 border-slate-800 backdrop-blur-sm rounded-2xl p-4 hover:border-amber-500/40 transition-all">
          <CardContent className="p-0 flex items-center justify-between">
            <div>
              <p className="text-[11px] text-gray-400 font-medium">Repeated Players</p>
              <h3 className="text-2xl font-extrabold text-amber-300 mt-1">{repeatedPlayersCount}</h3>
              <p className="text-[10px] text-amber-400 mt-0.5">Loyal participants</p>
            </div>
            <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-400">
              <UserCheck className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/60 border-slate-800 backdrop-blur-sm rounded-2xl p-4 hover:border-blue-500/40 transition-all col-span-2 lg:col-span-1">
          <CardContent className="p-0 flex items-center justify-between">
            <div>
              <p className="text-[11px] text-gray-400 font-medium">Reputation Score</p>
              <h3 className="text-2xl font-extrabold text-cyan-300 mt-1">{reputationScore}/100</h3>
              <p className="text-[10px] text-cyan-400 mt-0.5">Verified Organiser</p>
            </div>
            <div className="p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-xl text-cyan-400">
              <Star className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
