import React, { useState, useEffect } from "react";
import { Registration } from "@/entities/Registration";
import { Tournament } from "@/entities/Tournament";
import { User } from "@/entities/User";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { getAllUserIds } from "@/lib/utils";
import { supabase } from "@/lib/supabaseClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Trophy, Calendar, Users, ArrowRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import RegistrationInvoiceDownload from "@/components/tournament/RegistrationInvoiceDownload";

import { format } from "date-fns";

export default function MyTournaments() {
  const [registrations, setRegistrations] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem('bh_my_regs_cache') || '[]');
      return Array.isArray(cached) ? cached : [];
    } catch { return []; }
  });
  const [tournaments, setTournaments] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem('bh_my_tourneys_map') || localStorage.getItem('bh_my_tourneys_map_cache') || '{}');
      return cached && typeof cached === 'object' ? cached : {};
    } catch { return {}; }
  });
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem('bh_my_regs_cache') || '[]');
      return !cached || cached.length === 0;
    } catch { return true; }
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const currentUser = await User.me();
      setUser(currentUser);

      const userIds = Array.from(getAllUserIds(currentUser));
      let myRegistrations = [];
      try {
        const orFilters = [];
        userIds.forEach(id => {
          if (id) {
            orFilters.push('team_leader_id.eq.' + id);
            orFilters.push('user_id.eq.' + id);
          }
        });
        const { data, error } = await supabase
          .from('registrations')
          .select('*')
          .or(orFilters.join(','))
          .order('created_date', { ascending: false });
        if (!error && data && data.length > 0) {
          myRegistrations = data;
        } else {
          myRegistrations = await Registration.filter({ team_leader_id: currentUser.id }, "-created_date").catch(() => []);
        }
      } catch (e) {
        myRegistrations = await Registration.filter({ team_leader_id: currentUser.id }, "-created_date").catch(() => []);
      }

      const activeRegistrations = (myRegistrations || []).filter(r => r && r.status !== "Cancelled" && !r.is_cancelled);
      setRegistrations(activeRegistrations);

      // Load tournament details in parallel using cache + Promise.all (0ms cached, 10x faster)
      const tournamentIds = [...new Set(activeRegistrations.map(r => r.tournament_id))];
      const tournamentsMap = { ...tournaments };
      
      // 1. Resolve from existing tournaments cache first
      let allCachedTourneys = [];
      try {
        const raw = localStorage.getItem('battlehub_tournaments_cache_v2') || localStorage.getItem('t_home_cache');
        if (raw) allCachedTourneys = JSON.parse(raw);
      } catch {}

      const missingIds = [];
      for (const tid of tournamentIds) {
        const match = (allCachedTourneys || []).find(t => String(t.id) === String(tid));
        if (match) {
          tournamentsMap[tid] = match;
        } else if (!tournamentsMap[tid]) {
          missingIds.push(tid);
        }
      }

      // 2. Fetch any missing tournaments in parallel (not sequential loop)
      if (missingIds.length > 0) {
        const fetched = await Promise.all(
          missingIds.map(tid => Tournament.get(tid).catch(() => null))
        );
        fetched.forEach((t, idx) => {
          if (t) tournamentsMap[missingIds[idx]] = t;
        });
      }

      setTournaments(tournamentsMap);
      try {
        localStorage.setItem('bh_my_regs_cache', JSON.stringify(activeRegistrations));
        localStorage.setItem('bh_my_tourneys_map', JSON.stringify(tournamentsMap));
        localStorage.setItem('bh_my_tourneys_map_cache', JSON.stringify(tournamentsMap));
      } catch {}
    } catch (error) {
      console.error("Error loading registrations:", error);
    }
    setLoading(false);
  };

  const filterByStatus = (status) => {
    if (status === "all") return registrations;
    if (status === "Completed") {
      return registrations.filter(r => {
        const tournament = tournaments[r.tournament_id];
        return tournament?.status === "Completed";
      });
    }
    return registrations.filter(r => r.status === status);
  };

  return (
    <div className="min-h-screen bg-gray-950 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl md:text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-cyan-400">
            My Tournaments
          </h1>
          <p className="text-gray-400 mt-1">Track all your tournament registrations</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <StatsCard
            title="Total Registered"
            value={registrations.length}
            icon={Trophy}
            color="purple"
          />
          <StatsCard
            title="Active"
            value={registrations.filter(r => r.status === "Registered" || r.status === "Confirmed").length}
            icon={Users}
            color="cyan"
          />
          <StatsCard
            title="Completed"
            value={registrations.filter(r => {
              const tournament = tournaments[r.tournament_id];
              return tournament?.status === "Completed";
            }).length}
            icon={Calendar}
            color="purple"
          />
        </div>

        <RegistrationList registrations={registrations} tournaments={tournaments} loading={loading} />
      </div>
    </div>
  );
}

function StatsCard({ title, value, icon: Icon, color }) {
  return (
    <div>
      <Card className={`bg-gradient-to-br ${
        color === 'purple' 
          ? 'from-purple-900/30 to-purple-800/10 border-purple-500/20' 
          : 'from-cyan-900/30 to-cyan-800/10 border-cyan-500/20'
      } backdrop-blur-sm`}>
        <CardContent className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-400">{title}</p>
              <p className="text-3xl font-bold text-gray-100 mt-1">{value}</p>
            </div>
            <div className={`w-12 h-12 rounded-lg bg-gradient-to-br ${
              color === 'purple' ? 'from-purple-500 to-purple-600' : 'from-cyan-500 to-cyan-600'
            } flex items-center justify-center`}>
              <Icon className="w-6 h-6 text-white" />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function RegistrationList({ registrations, tournaments, loading }) {
  if (loading) {
    return (
      <div className="space-y-4">
        {Array(3).fill(0).map((_, i) => (
          <Card key={i} className="bg-zinc-950/90 border-white/[0.08]">
            <CardContent className="p-6">
              <Skeleton className="h-6 w-3/4 bg-zinc-900" />
              <Skeleton className="h-4 w-1/2 bg-zinc-900/70 mt-2" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (registrations.length === 0) {
    return (
      <Card className="p-12 text-center bg-gray-900 border-gray-800 shadow-xl">
        <Trophy className="w-16 h-16 mx-auto text-gray-700 mb-4" />
        <h3 className="text-xl font-semibold text-gray-300 mb-2">No Tournaments</h3>
        <p className="text-gray-500 mb-6">You haven't registered for any tournaments yet</p>
        <Link to={createPageUrl("Tournaments")}>
          <Button className="bg-gradient-to-r from-purple-500 to-cyan-500 hover:from-purple-600 hover:to-cyan-600">
            Browse Tournaments
          </Button>
        </Link>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {registrations.map((registration) => {
        const tournament = tournaments[registration.tournament_id];
        const isCompleted = tournament?.status === "Completed";
        
        return (
          <div key={registration.id}>
            <Link to={createPageUrl(`TournamentDetail?id=${registration.tournament_id}`)}>
              <Card className="bg-gray-900 border border-gray-800 hover:border-cyan-500/50 shadow-lg transition-all duration-300 overflow-hidden group rounded-xl">
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 flex-1">
                    <div className="w-12 h-12 rounded-lg bg-gray-800/80 border border-gray-700 flex items-center justify-center shrink-0 group-hover:border-cyan-500/50 transition-colors">
                      <Trophy className="w-6 h-6 text-cyan-400 group-hover:text-cyan-300" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold text-gray-100 truncate group-hover:text-cyan-400 transition-colors">
                        {registration.tournament_title}
                      </h3>
                      <div className="flex items-center gap-3 text-xs text-gray-400 mt-1">
                        <span className="flex items-center gap-1">
                          <Users className="w-3 h-3 text-purple-400" /> {registration.team_name}
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-purple-400" /> {format(new Date(registration.created_date), "MMM d")}
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 mt-2 sm:mt-0">
                    <div className="flex flex-col items-start sm:items-end gap-1">
                      <Badge variant="outline" className={`text-[10px] uppercase tracking-wider px-2 py-0.5 h-auto ${
                        registration.status === "Confirmed" ? "bg-green-500/10 text-green-400 border-green-500/20" :
                        registration.status === "Registered" ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" :
                        registration.status === "Disqualified" ? "bg-red-500/10 text-red-400 border-red-500/20" :
                        "bg-gray-500/10 text-gray-400 border-gray-500/20"
                      }`}>
                        {isCompleted ? "COMPLETED" : registration.status}
                      </Badge>
                    </div>
                    
                    <div className="flex items-center gap-2">
                      <div onClick={(e) => e.stopPropagation()}>
                        <RegistrationInvoiceDownload registration={registration} tournament={tournament} />
                      </div>
                      <div className="w-8 h-8 rounded-full bg-gray-800/80 flex items-center justify-center group-hover:bg-cyan-500/20 transition-colors">
                        <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-cyan-400" />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
          </Link>
        </div>
      );
      })}
    </div>
  );
}