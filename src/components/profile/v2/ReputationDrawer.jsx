import React, { useState, useEffect } from 'react';
import { 
  Sheet, 
  SheetContent, 
  SheetTrigger
} from "@/components/ui/sheet";
import { ReputationLog, User } from '@/api/entities';
import { Star, ChevronLeft, TrendingUp, TrendingDown, ShieldAlert, Heart, MessageSquareWarning, ZapOff } from 'lucide-react';
import { db } from '@/lib/supabaseAdapter';
import { collection, query, where, onSnapshot } from '@/lib/supabaseAdapter';

const REASON_ICONS = {
  'Toxic Behavior': <MessageSquareWarning className="w-4 h-4 text-[#F35F03]" />,
  'AFK': <ZapOff className="w-4 h-4 text-[#F35F03]" />,
  'Cheating': <ShieldAlert className="w-4 h-4 text-red-500" />,
  'Good Teammate': <Heart className="w-4 h-4 text-emerald-400" />,
  'Default_Negative': <TrendingDown className="w-4 h-4 text-red-500" />,
  'Default_Positive': <TrendingUp className="w-4 h-4 text-emerald-400" />,
};

export default function ReputationDrawer({ children, user, isMe, open: controlledOpen, onOpenChange }) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (val) => {
    if (controlledOpen === undefined) setInternalOpen(val);
    onOpenChange?.(val);
  };
  const [logs, setLogs] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open || !user?.id) return;

    setLoading(true);
    
    // Fetch Reputation Logs
    const qLogs = query(
      collection(db, 'reputation_logs'),
      where('user_id', '==', user.id)
    );

    const unsubLogs = onSnapshot(qLogs, (snap) => {
      const parsedLogs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setLogs(parsedLogs);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching reputation logs:", error);
      setLoading(false);
    });

    // Fetch Pending/Dismissed Reports
    const qReports = query(
      collection(db, 'reports'),
      where('reported_user_id', '==', user.id),
      where('type', '==', 'reputation')
    );

    const unsubReports = onSnapshot(qReports, (snap) => {
      const parsedReports = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setReports(parsedReports.filter(r => r.status !== 'Resolved'));
    }, (error) => {
      console.error("Error fetching reports:", error);
    });

    return () => {
      unsubLogs();
      unsubReports();
    };
  }, [open, user?.id]);

  const combinedItems = [...logs, ...reports].sort((a, b) => {
    const dateA = new Date(a.timestamp || a.created_date || 0);
    const dateB = new Date(b.timestamp || b.created_date || 0);
    return dateB - dateA;
  });

  const formatDate = (isoString) => {
    if (!isoString) return '';
    const date = new Date(isoString);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {children && (
        <SheetTrigger asChild>
          {children}
        </SheetTrigger>
      )}
      
      <SheetContent 
        side="right" 
        hideClose={true}
        className="w-full sm:w-[480px] sm:max-w-md p-0 bg-black border-l border-white/10 flex flex-col h-full overflow-hidden [&>button]:hidden gap-0"
      >
        {/* Modern BattleHub Header */}
        <div className="h-14 bg-black px-4 flex items-center justify-between shrink-0 border-b border-white/[0.08] z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button 
              type="button"
              onClick={() => setOpen(false)}
              className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 select-none">
              <Star className="w-5 h-5 fill-yellow-500 text-yellow-500 shrink-0" />
              <h2 className="text-base font-black tracking-wider text-white uppercase leading-tight truncate">
                REPUTATION
              </h2>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 custom-scrollbar space-y-4 bg-black">
          {/* Current Score Hero Card */}
          <div className="bg-zinc-950/80 rounded-2xl p-4 sm:p-5 border border-white/10 flex items-center justify-between shadow-md">
            <div className="space-y-0.5">
              <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">
                Current Score
              </span>
              <span className="text-xs text-zinc-500 font-medium">
                {Number(user?.reputation_score || 5.0) >= 4.5 ? 'Excellent standing' : 'Fair standing'}
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-3xl sm:text-4xl font-black text-white leading-none font-mono tracking-tight">
                {user?.reputation_score !== undefined ? Number(user.reputation_score).toFixed(1) : '5.0'}
              </span>
              <span className="text-zinc-500 text-sm font-bold">/ 5.0</span>
            </div>
          </div>

          {/* History / Logs */}
          {loading ? (
            <div className="flex flex-col gap-3 py-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="animate-pulse flex items-start gap-3 bg-zinc-950 p-4 rounded-xl border border-white/10">
                  <div className="w-8 h-8 rounded-full bg-zinc-800 shrink-0" />
                  <div className="flex-1">
                    <div className="h-4 bg-zinc-800 rounded w-1/3 mb-2" />
                    <div className="h-3 bg-zinc-800/70 rounded w-2/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : combinedItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center select-none space-y-4">
              <div className="w-16 h-16 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center shadow-[0_0_20px_rgba(234,179,8,0.15)]">
                <Star className="w-8 h-8 fill-yellow-500 text-yellow-500" />
              </div>
              <div className="space-y-1">
                <h4 className="text-white font-black text-base uppercase tracking-wider">
                  {isMe ? "Clean Record" : "No History"}
                </h4>
                <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                  {isMe ? "You have no reputation logs or penalties. Keep up the good work!" : "This player has no reputation logs on record."}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest pl-1 block">
                History & Activity
              </span>
              {combinedItems.map(item => {
                const isReport = item.type === 'reputation';
                const isPositive = !isReport && item.type === 'positive';
                const Icon = isReport 
                  ? <ShieldAlert className={`w-4 h-4 ${item.status === 'Dismissed' ? 'text-zinc-400' : 'text-[#F35F03]'}`} /> 
                  : (REASON_ICONS[item.reason] || (isPositive ? REASON_ICONS['Default_Positive'] : REASON_ICONS['Default_Negative']));
                
                return (
                  <div 
                    key={item.id} 
                    className="flex items-start gap-3 bg-zinc-950/80 p-3.5 rounded-xl border border-white/10 hover:border-white/20 transition-all"
                  >
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-white/5 ${
                      isPositive 
                        ? 'bg-emerald-500/10 text-emerald-400' 
                        : (isReport 
                            ? (item.status === 'Dismissed' ? 'bg-zinc-800 text-zinc-400' : 'bg-[#F35F03]/10 text-[#F35F03]') 
                            : 'bg-red-500/10 text-red-500')
                    }`}>
                      {Icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white text-xs sm:text-sm truncate">
                          {isReport ? `Reported: ${item.reason}` : item.reason}
                        </span>
                        <span className={`text-xs font-black shrink-0 ${
                          isPositive 
                            ? 'text-emerald-400' 
                            : (isReport 
                                ? (item.status === 'Dismissed' ? 'text-zinc-500' : 'text-[#F35F03]') 
                                : 'text-red-500')
                        }`}>
                          {isReport ? item.status : `${isPositive ? '+' : ''}${item.change_amount}`}
                        </span>
                      </div>
                      <span className="text-[10px] text-zinc-500 font-medium block mt-0.5">
                        {formatDate(item.timestamp || item.created_date)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
