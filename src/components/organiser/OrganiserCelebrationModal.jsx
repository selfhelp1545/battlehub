import { supabase } from "@/lib/supabaseClient";
import React, { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Trophy, 
  Crown, 
  Sparkles, 
  CheckCircle2, 
  ShieldCheck, 
  Zap, 
  ArrowRight, 
  X,
  Flame,
  Users
} from "lucide-react";
import { Button } from "@/components/ui/button";
import confetti from "canvas-confetti";

// Synthesize pleasant celebratory chime using Web Audio API (zero external assets needed)
const playCelebrationFanfare = () => {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }
    
    // Notes: C5 (523Hz), E5 (659Hz), G5 (784Hz), C6 (1046Hz)
    const notes = [523.25, 659.25, 783.99, 1046.50];
    const now = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.6);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.65);
    });
  } catch (e) {
    // Audio might be muted or blocked by browser policy
  }
};

// Clean & elegant single celebratory burst
export const triggerGlitterBlast = () => {
  playCelebrationFanfare();

  // Single clean professional confetti burst
  confetti({
    particleCount: 75,
    spread: 70,
    origin: { y: 0.6, x: 0.5 },
    colors: ['#f97316', '#fbbf24', '#f59e0b', '#38bdf8', '#ffffff'],
    scalar: 1.1,
    zIndex: 99999
  });
};

export default function OrganiserCelebrationModal({ isOpen, onClose, subscriptionDetails, onOpenConsole }) {
  useEffect(() => {
    if (isOpen) {
      triggerGlitterBlast();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const planName = subscriptionDetails?.planName || subscriptionDetails?.planId || "Organiser Pass";
  const billingCycle = subscriptionDetails?.billingCycle || "Monthly";
  const userName = subscriptionDetails?.userName || "Organiser";
  const formattedExpiry = subscriptionDetails?.expiresAt 
    ? new Date(subscriptionDetails.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : "30 Days Access";

  const handleOpenDashboard = () => {
    onClose();
    if (onOpenConsole) onOpenConsole();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="w-full max-w-md bg-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-7 text-center shadow-2xl relative overflow-hidden my-auto"
        >
          {/* Subtle Accent Glow */}
          <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-48 h-48 bg-orange-500/15 rounded-full blur-3xl pointer-events-none" />

          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-200 bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors cursor-pointer z-10"
          >
            <X className="w-4 h-4" />
          </button>

          {/* Crown Emblem */}
          <div className="mx-auto w-14 h-14 mb-3.5 flex items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 shadow-lg shadow-orange-500/25">
            <Crown className="w-7 h-7 text-white" />
          </div>

          {/* Clean Badge */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-500/10 border border-orange-500/25 text-orange-400 text-[11px] font-bold tracking-wider uppercase mb-2.5">
            <Sparkles className="w-3 h-3" />
            <span>Organiser Pass Activated</span>
          </div>

          {/* Title */}
          <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            Welcome, {userName}
          </h2>

          <p className="text-xs text-slate-400 mt-1 leading-relaxed max-w-xs mx-auto">
            Your organizer subscription is active. All tournament hosting and player management tools are now available.
          </p>

          {/* Plan Details Card */}
          <div className="mt-4 p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 text-left space-y-2 text-xs">
            <div className="flex justify-between items-center pb-2 border-b border-slate-800">
              <span className="text-slate-400">Current Plan</span>
              <span className="font-bold text-orange-400 capitalize">{planName}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Billing Interval</span>
              <span className="font-medium text-slate-200 capitalize">{billingCycle}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Valid Until</span>
              <span className="font-medium text-slate-200">{formattedExpiry}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Status</span>
              <span className="font-semibold text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Active
              </span>
            </div>
          </div>

          {/* Capabilities Grid */}
          <div className="mt-3.5 grid grid-cols-2 gap-2 text-left">
            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
              <Trophy className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-semibold text-white">Create Tournaments</p>
                <p className="text-[10px] text-slate-400">Custom match formats</p>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
              <Users className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-semibold text-white">Team Rosters</p>
                <p className="text-[10px] text-slate-400">Slot & team controls</p>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-semibold text-white">Anti-Cheat System</p>
                <p className="text-[10px] text-slate-400">Match fairness review</p>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
              <Zap className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-semibold text-white">Automated Brackets</p>
                <p className="text-[10px] text-slate-400">Room & score tracking</p>
              </div>
            </div>
          </div>

          {/* Single Clean Professional Action Button */}
          <div className="mt-5">
            <Button
              onClick={handleOpenDashboard}
              className="w-full py-5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-orange-600/20 transition-all cursor-pointer"
            >
              <span>Go to Organiser Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
