import React, { useState, useEffect } from 'react';
import {
  AreaChart, Area, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import { 
  Trophy, Crosshair, Medal, Flame, Clock, Calendar, ChevronDown, Star
} from 'lucide-react';
import { PlayerMatchHistory } from '@/api/entities';
import AddMatchModal from './AddMatchModal';

export default function PerformanceReport({ player, stats, userRegistrations = [] }) {
  if (!player || !stats) return null;

  const [showAddModal, setShowAddModal] = useState(false);
  const [matchHistory, setMatchHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  
  // Graph Filters
  const [weeklyFilter, setWeeklyFilter] = useState('overall');
  const [killsFilter, setKillsFilter] = useState('overall');
  const [placementFilter, setPlacementFilter] = useState('overall');

  const fetchHistory = async () => {
    try {
      let hist = await PlayerMatchHistory.filter({ user_id: player.id });
      
      // Cleanup old fake dummy data
      const fakeDamages = [2540, 1830, 2210, 1120, 2890, 1950, 3200];
      const fakeMatches = hist.filter(m => fakeDamages.includes(m.damage));
      if (fakeMatches.length > 0) {
        for (const m of fakeMatches) await PlayerMatchHistory.delete(m.id);
        hist = await PlayerMatchHistory.filter({ user_id: player.id });
      }

      // Fetch from TournamentLeaderboard — the real source
      let lbMatches = [];
      try {
        const { TournamentLeaderboard, Tournament } = await import('@/api/entities');
        const leaderboards = await TournamentLeaderboard.filter({ user_id: player.id });

        const tournamentCache = {};
        const getTournament = async (id) => {
          if (!id) return null;
          if (tournamentCache[id] !== undefined) return tournamentCache[id];
          try { tournamentCache[id] = await Tournament.get(id); } catch { tournamentCache[id] = null; }
          return tournamentCache[id];
        };

        for (const lb of leaderboards) {
          const t = await getTournament(lb.tournament_id);
          const mode = t?.mode || 'Squad';
          const map = t?.map || 'Bermuda';
          const tName = lb.tournament_title || t?.title || 'Tournament';
          const tDate = t?.date_time || lb.registration_time || new Date().toISOString();

          const matchResults = lb.match_results || [];

          if (matchResults.length > 0) {
            // Grand Final: each match round = separate row
            matchResults.forEach((mr, i) => {
              if (mr.kills > 0 || mr.placement > 0) {
                lbMatches.push({
                  id: `${lb.id}_${mr.match_number || i}`,
                  mode, map,
                  position: mr.placement || 0,
                  kills: mr.kills || 0,
                  play_time_minutes: mode === 'Solo' ? 15 : 20,
                  created_at: new Date(new Date(tDate).getTime() + i * 3600000).toISOString(),
                  tournament_name: `${tName} (${mr.match_number || `M${i+1}`})`,
                  points: mr.points || 0
                });
              }
            });
          } else if (lb.kills > 0 || (lb.rank > 0 && lb.rank <= 100)) {
            // Regular tournament: 1 row
            lbMatches.push({
              id: lb.id,
              mode, map,
              position: lb.rank || lb.placement || 0,
              kills: lb.kills || 0,
              play_time_minutes: mode === 'Solo' ? 15 : 20,
              created_at: tDate,
              tournament_name: tName,
              points: lb.points || 0
            });
          }
        }
      } catch (e) {
        console.error("Failed to fetch leaderboard matches:", e);
      }

      const combined = [...hist, ...lbMatches].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      setMatchHistory(combined);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => { fetchHistory(); }, [player.id]);

  const hasRealData = matchHistory.length > 0;

  // ── STATS ────────────────────────────────────────────────
  const totalKills = stats?.kills || 0;
  const totalWins = stats?.wins || 0;
  const totalTournaments = stats?.tournaments || 0;
  // Top 3: prefer pre-computed from PlayerProfile, fallback to matchHistory
  const top3FromHistory = stats?.top3 ?? matchHistory.filter(m => m.position > 0 && m.position <= 3).length;
  // Win streak: pre-computed from PlayerProfile
  const winStreak = stats?.win_streak ?? 0;

  // Play time: from leaderboard matches
  const totalPlayMins = matchHistory.reduce((s, m) => s + (m.play_time_minutes || 0), 0);
  const playTimeStr = totalPlayMins > 0 
    ? `${Math.floor(totalPlayMins / 60)}h ${totalPlayMins % 60}m`
    : `${totalTournaments * 20 >= 60 ? Math.floor(totalTournaments * 20 / 60) + 'h ' : ''}${(totalTournaments * 20) % 60}m`;

  const lastMatchAgo = (() => {
    // Use pre-computed last_match_date from stats, or fall back to matchHistory
    const lastDate = stats?.last_match_date || (hasRealData ? matchHistory[matchHistory.length - 1]?.created_at : null);
    if (!lastDate) return 'N/A';
    const diff = Date.now() - new Date(lastDate).getTime();
    if (diff < 3600000) return `${Math.floor(diff / 60000)} Mins Ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)} Hours Ago`;
    return `${Math.floor(diff / 86400000)} Days Ago`;
  })();

  // ── FILTER HELPER ────────────────────────────────────────
  const filterByTime = (data, type) => {
    if (type === 'overall') return data;
    const periods = { '24h': 86400000, '60d': 5184000000, '1y': 31536000000 };
    const cutoff = Date.now() - periods[type];
    return data.filter(m => new Date(m.created_at).getTime() >= cutoff);
  };

  // ── GRAPH DATA ───────────────────────────────────────────
  // Weekly Trend: performance score per day (kills*10 + (12-rank bonus))
  const weeklyTrendData = (() => {
    const filtered = filterByTime(matchHistory, weeklyFilter).filter(m => m.kills > 0 || m.position > 0);
    const grouped = {};
    filtered.forEach(m => {
      const d = new Date(m.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      if (!grouped[d]) grouped[d] = { sum: 0, count: 0 };
      const score = (m.kills * 10) + Math.max(0, 100 - (m.position * 5));
      grouped[d].sum += score;
      grouped[d].count += 1;
    });
    return Object.keys(grouped).map(date => ({
      date, score: Math.round(grouped[date].sum / grouped[date].count)
    }));
  })();

  // Kills Per Match
  const killsFiltered = filterByTime(matchHistory, killsFilter).filter(m => m.kills >= 0);
  const killsPerMatchData = killsFiltered.map((m, i) => ({
    name: m.tournament_name ? m.tournament_name.split(' ').slice(0, 2).join(' ') : `T${i + 1}`,
    kills: m.kills
  }));
  const avgKillsValue = killsPerMatchData.length > 0
    ? (killsPerMatchData.reduce((s, d) => s + d.kills, 0) / killsPerMatchData.length).toFixed(1)
    : (totalKills > 0 && totalTournaments > 0 ? (totalKills / totalTournaments).toFixed(1) : '0.0');

  // Placement History
  const placementFiltered = filterByTime(matchHistory, placementFilter).filter(m => m.position > 0);
  const placementData = placementFiltered.map((m, i) => ({
    name: m.tournament_name ? m.tournament_name.split(' ').slice(0, 2).join(' ') : `T${i + 1}`,
    pos: m.position
  }));
  const bestPlacement = placementData.length > 0 ? Math.min(...placementData.map(d => d.pos)) : 'N/A';
  const avgPlacement = placementData.length > 0
    ? (placementData.reduce((s, d) => s + d.pos, 0) / placementData.length).toFixed(1)
    : 'N/A';

  // Pie Chart (Match Result Distribution)
  const matchesWithPos = matchHistory.filter(m => m.position > 0);
  const total = matchesWithPos.length || 1;
  const winsCount = matchesWithPos.filter(m => m.position === 1).length;
  const top3Count = matchesWithPos.filter(m => m.position > 1 && m.position <= 3).length;
  const top10Count = matchesWithPos.filter(m => m.position > 3 && m.position <= 10).length;
  const othersCount = matchesWithPos.filter(m => m.position > 10).length;
  const pieData = [
    { name: 'Wins', value: Math.round((winsCount / total) * 100), count: winsCount, color: '#fbbf24' },
    { name: 'Top 3', value: Math.round((top3Count / total) * 100), count: top3Count, color: '#F35F03' },
    { name: 'Top 10', value: Math.round((top10Count / total) * 100), count: top10Count, color: '#00FFFF' },
    { name: 'Others', value: Math.round((othersCount / total) * 100), count: othersCount, color: '#71717a' }
  ].filter(d => d.count > 0);

  // Last 10 Matches
  const lastMatches = matchHistory.slice().reverse().slice(0, 10).map(m => ({
    tournament: m.tournament_name || 'Tournament',
    mode: m.mode || 'Squad',
    map: m.map || 'Bermuda',
    pos: m.position > 0 ? `#${m.position}` : '-',
    posNum: m.position,
    kills: m.kills,
    pts: m.points > 0 ? `+${m.points}` : (m.kills > 0 ? `+${m.kills * 2}` : '-')
  }));

  // ── COMPONENTS ───────────────────────────────────────────
  const FilterHeader = ({ title, filterValue, onFilterChange }) => (
    <div className="flex justify-between items-center mb-4">
      <div className="flex items-center gap-2">
        <div className="w-1.5 h-4 rounded-full bg-[#F35F03]" />
        <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wider">{title}</h3>
      </div>
      {onFilterChange && (
        <select
          value={filterValue}
          onChange={e => onFilterChange(e.target.value)}
          className="bg-zinc-900 text-xs font-semibold text-zinc-300 border border-white/10 hover:border-white/20 rounded-lg px-2.5 py-1.5 outline-none focus:border-[#F35F03] cursor-pointer transition-colors"
        >
          <option value="24h" className="bg-zinc-900 text-white">24 Hours</option>
          <option value="60d" className="bg-zinc-900 text-white">Last 60 Days</option>
          <option value="1y" className="bg-zinc-900 text-white">1 Year</option>
          <option value="overall" className="bg-zinc-900 text-white">Overall</option>
        </select>
      )}
    </div>
  );

  const StatBox = ({ icon: Icon, title, value, color, bgBadge, sub }) => (
    <div className="bg-zinc-950/90 border border-white/[0.08] hover:border-white/20 p-2 sm:p-4 flex flex-col items-center sm:items-start justify-center sm:justify-between rounded-xl sm:rounded-2xl transition-all shadow-md group relative overflow-hidden">
      <div className="flex flex-col sm:flex-row items-center sm:justify-between w-full mb-1 sm:mb-2 gap-1 sm:gap-0">
        <div className={`w-6 h-6 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center shrink-0 ${bgBadge || 'bg-white/[0.05] border border-white/10'}`}>
          <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${color}`} />
        </div>
        <span className="text-[7px] sm:text-[10px] text-zinc-400 font-bold uppercase tracking-wider text-center sm:text-right truncate w-full sm:w-auto">{title}</span>
      </div>
      <span className="text-sm sm:text-2xl font-black text-white tracking-tight">{value}</span>
      {sub && <span className="text-[9px] text-zinc-500 mt-0.5 hidden sm:block font-medium">{sub}</span>}
    </div>
  );

  const EmptyState = ({ message }) => (
    <div className="flex flex-col items-center justify-center h-full text-zinc-500 text-xs gap-1 py-8">
      <span className="text-2xl">📊</span>
      <span className="font-medium text-zinc-400">{message}</span>
    </div>
  );

  return (
    <div className="flex flex-col gap-4 sm:gap-6 w-full pb-20 font-sans text-white">

      {/* ── TOP STAT CARDS ── */}
      <div className="grid grid-cols-5 gap-1.5 sm:gap-3 w-full">
        <StatBox icon={Trophy}    title="Matches"       value={totalTournaments}   color="text-amber-400"  bgBadge="bg-amber-500/10 border border-amber-500/20" />
        <StatBox icon={Medal}     title="Wins"          value={totalWins}           color="text-yellow-400" bgBadge="bg-yellow-500/10 border border-yellow-500/20" />
        <StatBox icon={Star}      title="Top 3"         value={top3FromHistory}     color="text-[#F35F03]"  bgBadge="bg-[#F35F03]/10 border border-[#F35F03]/20" />
        <StatBox icon={Flame}     title="Win Streak"    value={winStreak || 0}      color="text-orange-500" bgBadge="bg-orange-500/10 border border-orange-500/20" />
        <StatBox icon={Crosshair} title="Total Kills"   value={totalKills}          color="text-red-400"    bgBadge="bg-red-500/10 border border-red-500/20" />
      </div>

      {/* ── INFO BAR ── */}
      <div className="flex justify-between items-center bg-zinc-950/80 border border-white/[0.08] px-4 py-3 rounded-xl flex-wrap gap-4 shadow-sm">
        <div className="flex gap-4 sm:gap-6 text-xs text-zinc-400">
          <span className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#F35F03]" /> Total Play Time: <strong className="text-white font-bold">{playTimeStr}</strong>
          </span>
          <span className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#F35F03]" /> Last Match: <strong className="text-white font-bold">{lastMatchAgo}</strong>
          </span>
        </div>
      </div>

      {/* ── PERFORMANCE TREND ── */}
      <div className="bg-zinc-950/80 border border-white/[0.08] p-4 sm:p-6 rounded-2xl flex flex-col shadow-lg">
        <FilterHeader title="Performance Trend" filterValue={weeklyFilter} onFilterChange={setWeeklyFilter} />
        <div className="w-full min-h-[200px]">
          {weeklyTrendData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={weeklyTrendData} margin={{ top: 20, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F35F03" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#F35F03" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="date" stroke="#71717a" tick={{ fontSize: 10, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <YAxis stroke="#71717a" tick={{ fontSize: 10, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <RechartsTooltip
                  contentStyle={{ backgroundColor: '#09090b', borderColor: 'rgba(255,255,255,0.1)', borderRadius: '12px', color: '#fff', boxShadow: '0 10px 25px rgba(0,0,0,0.8)' }}
                  formatter={(val) => [`Score: ${val}`, '']}
                />
                <Area type="monotone" dataKey="score" stroke="#F35F03" strokeWidth={3} fill="url(#scoreGrad)"
                  dot={{ r: 4, fill: '#F35F03', stroke: '#fff', strokeWidth: 1.5 }}
                  activeDot={{ r: 6, fill: '#fff', stroke: '#F35F03', strokeWidth: 2 }}
                  label={{ position: 'top', fill: '#fed7aa', fontSize: 11, fontWeight: 'bold' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState message={weeklyFilter === '24h' ? 'No matches in last 24 hours' : 'No match data for this period'} />
          )}
        </div>
      </div>

      {/* ── KILLS + PLACEMENT ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">

        {/* Kills Per Match */}
        <div className="bg-zinc-950/80 border border-white/[0.08] p-4 sm:p-5 rounded-2xl flex flex-col shadow-lg">
          <FilterHeader title="Kills Per Tournament" filterValue={killsFilter} onFilterChange={setKillsFilter} />
          <div className="h-36 w-full mt-2">
            {killsPerMatchData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={killsPerMatchData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis dataKey="name" stroke="#71717a" tick={{ fontSize: 8, fill: '#71717a' }} axisLine={false} tickLine={false} />
                  <YAxis hide domain={[0, 'dataMax + 3']} />
                  <RechartsTooltip contentStyle={{ backgroundColor: '#09090b', borderColor: 'rgba(255,255,255,0.1)', borderRadius: '10px' }}
                    formatter={(val, name, props) => [`${val} Kills`, props.payload.name]} />
                  <Line type="monotone" dataKey="kills" stroke="#F35F03" strokeWidth={2.5}
                    dot={{ r: 4, fill: '#F35F03', stroke: '#fff', strokeWidth: 1.5 }}
                    label={{ position: 'top', fill: '#fed7aa', fontSize: 11, fontWeight: 'bold' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState message="No kill data" />
            )}
          </div>
          <div className="mt-3 flex justify-between items-center bg-white/[0.03] border border-white/[0.06] p-3 rounded-xl">
            <span className="text-xs text-zinc-400 font-semibold">Avg Kills / Tournament</span>
            <span className="text-lg font-black text-[#F35F03]">{avgKillsValue}</span>
          </div>
        </div>

        {/* Placement History */}
        <div className="bg-zinc-950/80 border border-white/[0.08] p-4 sm:p-5 rounded-2xl flex flex-col shadow-lg">
          <FilterHeader title="Placement History" filterValue={placementFilter} onFilterChange={setPlacementFilter} />
          <div className="h-36 w-full mt-2">
            {placementData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={placementData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis dataKey="name" stroke="#71717a" tick={{ fontSize: 8, fill: '#71717a' }} axisLine={false} tickLine={false} />
                  <YAxis reversed stroke="#71717a" tick={{ fontSize: 9, fill: '#71717a' }} axisLine={false} tickLine={false}
                    tickFormatter={v => `#${v}`} width={28} />
                  <RechartsTooltip contentStyle={{ backgroundColor: '#09090b', borderColor: 'rgba(255,255,255,0.1)', borderRadius: '10px' }}
                    formatter={(val, name, props) => [`#${val}`, props.payload.name]} />
                  <Line type="monotone" dataKey="pos" stroke="#00FFFF" strokeWidth={2.5}
                    dot={{ r: 4, fill: '#00FFFF', stroke: '#fff', strokeWidth: 1.5 }}
                    label={{ position: 'top', fill: '#a5f3fc', fontSize: 11, fontWeight: 'bold', formatter: v => `#${v}` }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState message="No placement data" />
            )}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="bg-white/[0.03] border border-white/[0.06] p-2.5 rounded-xl text-center">
              <span className="text-[10px] text-zinc-400 font-semibold block mb-0.5">Best Rank</span>
              <span className="text-sm font-black text-amber-400">{bestPlacement !== 'N/A' ? `#${bestPlacement}` : 'N/A'}</span>
            </div>
            <div className="bg-white/[0.03] border border-white/[0.06] p-2.5 rounded-xl text-center">
              <span className="text-[10px] text-zinc-400 font-semibold block mb-0.5">Avg Placement</span>
              <span className="text-sm font-black text-cyan-400">{avgPlacement !== 'N/A' ? `#${avgPlacement}` : 'N/A'}</span>
            </div>
            <div className="bg-white/[0.03] border border-white/[0.06] p-2.5 rounded-xl text-center">
              <span className="text-[10px] text-zinc-400 font-semibold block mb-0.5">Matches</span>
              <span className="text-sm font-black text-white">{placementData.length}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── PIE CHART ── */}
      {pieData.length > 0 && (
        <div className="bg-zinc-950/80 border border-white/[0.08] p-4 sm:p-6 rounded-2xl shadow-lg">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1.5 h-4 rounded-full bg-[#F35F03]" />
            <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wider">Match Result Distribution</h3>
          </div>
          <div className="flex items-center gap-6">
            <div className="w-36 h-36 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} innerRadius={38} outerRadius={58} paddingAngle={3} dataKey="value" stroke="none">
                    {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                  </Pie>
                  <RechartsTooltip contentStyle={{ backgroundColor: '#09090b', borderColor: 'rgba(255,255,255,0.1)', borderRadius: '10px' }}
                    formatter={(val, name) => [`${val}%`, name]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-col gap-3 flex-1">
              {pieData.map((d, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                    <span className="text-zinc-400 font-medium">{d.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-500 font-semibold">{d.count}x</span>
                    <span className="font-black text-white">{d.value}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── LAST 10 MATCHES TABLE ── */}
      <div className="bg-zinc-950/80 border border-white/[0.08] p-4 sm:p-6 rounded-2xl w-full overflow-x-auto shadow-lg [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-zinc-800 [&::-webkit-scrollbar-thumb]:rounded-full">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-1.5 h-4 rounded-full bg-[#F35F03]" />
          <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wider">Last 10 Matches</h3>
        </div>
        {lastMatches.length > 0 ? (
          <table className="w-full text-left text-xs min-w-[520px]">
            <thead className="text-zinc-500 uppercase tracking-wider text-[10px] font-bold border-b border-white/[0.08]">
              <tr>
                <th className="pb-3 font-bold">Tournament</th>
                <th className="pb-3 font-bold">Mode</th>
                <th className="pb-3 font-bold">Map</th>
                <th className="pb-3 font-bold">Rank</th>
                <th className="pb-3 font-bold">Kills</th>
                <th className="pb-3 font-bold text-right">Points</th>
              </tr>
            </thead>
            <tbody>
              {lastMatches.map((m, i) => (
                <tr key={i} className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors">
                  <td className="py-3 font-bold text-white max-w-[140px] truncate">{m.tournament}</td>
                  <td className="py-3 text-zinc-400 font-medium">{m.mode}</td>
                  <td className="py-3 text-zinc-400 font-medium">{m.map}</td>
                  <td className="py-3">
                    <span className={`font-black text-sm ${m.posNum === 1 ? 'text-amber-400' : m.posNum === 2 ? 'text-zinc-200' : m.posNum === 3 ? 'text-[#F35F03]' : m.posNum <= 10 ? 'text-cyan-400' : 'text-zinc-500'}`}>
                      {m.pos}
                    </span>
                  </td>
                  <td className="py-3 font-bold text-white">{m.kills}</td>
                  <td className="py-3 font-black text-emerald-400 text-right">{m.pts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="text-center py-8 text-zinc-500 text-sm">
            <p className="text-3xl mb-2">🎮</p>
            <p className="font-semibold text-zinc-400">No tournament matches found</p>
            <p className="text-xs mt-1 text-zinc-600">Data appears after admin updates Kill Tracker / Match Leaderboard</p>
          </div>
        )}
      </div>

      {showAddModal && (
        <AddMatchModal
          user={player}
          userRegistrations={userRegistrations}
          onClose={() => setShowAddModal(false)}
          onMatchAdded={() => fetchHistory()}
        />
      )}
    </div>
  );
}
