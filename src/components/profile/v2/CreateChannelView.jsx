import React, { useState } from 'react';
import { Video, Film, BarChart2, Sparkles, ArrowRight, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { Channel, Notification } from '@/api/entities';

export default function CreateChannelView({ user, onChannelCreated }) {
  const [isActivating, setIsActivating] = useState(false);

  const displayName = user?.name || user?.ign || user?.username || 'Creator';
  const rawHandle = (user?.username || user?.ign || user?.name || 'creator')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  const handleWithAt = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const avatarUrl = user?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.id || 'creator'}`;

  const handleActivate = async () => {
    setIsActivating(true);
    try {
      const newChannelData = {
        user_id: user.id,
        name: displayName,
        handle: handleWithAt,
        description: user?.bio || '',
        logo_url: avatarUrl,
        banner_url: 'https://images.unsplash.com/photo-1614680376593-902f74cf0d41?q=80&w=1000',
        created_at: new Date().toISOString(),
        subscribers: 0,
        total_views: 0
      };

      const docRef = await Channel.create(newChannelData);
      const createdChannel = { id: docRef.id, ...newChannelData };

      Notification.create({
        recipient_id: user.id,
        title: "Creator Studio Activated! 🚀",
        message: "Welcome to Creator Studio. Start publishing your gaming videos & shorts!",
        type: "system",
        read: false
      }).catch(console.error);

      onChannelCreated(createdChannel);
    } catch (err) {
      console.error("Error activating creator studio:", err);
      toast.error("Activation Failed", {
        description: "Could not activate Creator Studio. Please try again."
      });
    } finally {
      setIsActivating(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-black text-white">
      <div className="max-w-md mx-auto px-4 py-8 pb-14 flex flex-col items-center">
        
        {/* User Official Profile Card */}
        <div className="flex flex-col items-center text-center mb-8">
          <div className="relative mb-3">
            <div className="w-24 h-24 rounded-full bg-zinc-950 border-2 border-[#F35F03] p-0.5 shadow-[0_0_25px_rgba(243,95,3,0.25)] overflow-hidden">
              <img 
                src={avatarUrl} 
                alt={displayName} 
                className="w-full h-full rounded-full object-cover" 
              />
            </div>
            <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#F35F03] text-black flex items-center justify-center shadow-lg border-2 border-black">
              <Video className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
          </div>

          <h2 className="text-xl font-black text-white uppercase tracking-tight flex items-center gap-1.5">
            {displayName}
          </h2>
          <span className="text-xs font-bold text-[#F35F03] mt-0.5">
            {handleWithAt}
          </span>
          <p className="text-[11px] text-zinc-500 mt-2">
            Your BattleHub profile is your official creator identity
          </p>
        </div>

        {/* Feature Highlights */}
        <div className="w-full space-y-3.5 mb-8">
          <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-zinc-950/60 border border-white/5">
            <div className="w-9 h-9 rounded-lg bg-[#F35F03]/10 border border-[#F35F03]/20 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4 text-[#F35F03]" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                Upload Videos & Shorts
              </h3>
              <p className="text-[11px] text-zinc-400 leading-relaxed mt-0.5">
                Publish high-res gameplay videos, tournament clutches, and vertical shorts to the BattleHub community feed.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-zinc-950/60 border border-white/5">
            <div className="w-9 h-9 rounded-lg bg-[#F35F03]/10 border border-[#F35F03]/20 flex items-center justify-center shrink-0">
              <BarChart2 className="w-4 h-4 text-[#F35F03]" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                Track Performance & Views
              </h3>
              <p className="text-[11px] text-zinc-400 leading-relaxed mt-0.5">
                Real-time creator studio with view counts, likes, watch time stats, and audience engagement analytics.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-zinc-950/60 border border-white/5">
            <div className="w-9 h-9 rounded-lg bg-[#F35F03]/10 border border-[#F35F03]/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#F35F03]" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                Build Your Gaming Fanbase
              </h3>
              <p className="text-[11px] text-zinc-400 leading-relaxed mt-0.5">
                Get discovered by tournament players, squads, and esports fans directly under your official IGN handle.
              </p>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div className="w-full flex flex-col gap-3">
          <button 
            type="button"
            onClick={handleActivate}
            disabled={isActivating}
            className="w-full bg-[#F35F03] hover:bg-[#ff6e1a] text-black font-black uppercase tracking-wider text-xs sm:text-sm h-12 rounded-xl shadow-[0_0_20px_rgba(243,95,3,0.3)] active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isActivating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-black" />
                <span>Activating Studio...</span>
              </>
            ) : (
              <>
                <span>Start Creating</span>
                <ArrowRight className="w-4 h-4 stroke-[3]" />
              </>
            )}
          </button>
          
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 text-center">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            <span>Instant activation · No separate channel setup required</span>
          </div>
        </div>

      </div>
    </div>
  );
}
