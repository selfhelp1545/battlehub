import React, { useRef } from 'react';
import { 
  Drawer, 
  DrawerContent, 
  DrawerHeader, 
  DrawerTitle, 
  DrawerDescription, 
  DrawerFooter 
} from '@/components/ui/drawer';
import { Video, ArrowRight } from 'lucide-react';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { useHideBottomNav } from '@/utils/bottomNavManager';

export default function CreatorOnboardingSheet({ 
  isOpen, 
  onClose, 
  user, 
  onFileSelected,
  onActivated, 
  onEditProfile 
}) {
  useHideBottomNav(isOpen, 'creator-onboarding-sheet');
  const fileInputRef = useRef(null);

  const displayName = user?.name || user?.ign || user?.username || 'Creator';
  const rawHandle = (user?.username || user?.ign || user?.name || 'creator')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  const handleWithAt = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const avatarUrl = user?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.id || 'creator'}`;

  const handleFileChosen = (e) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    // Reset input value so re-selecting same file works cleanly
    e.target.value = '';

    if (onFileSelected) {
      onFileSelected(selectedFile);
    } else if (onActivated) {
      onActivated(null, selectedFile);
    }
  };

  return (
    <Drawer open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DrawerContent className="bg-zinc-950 border-white/10 text-white outline-none z-[1200] max-w-lg mx-auto">
        {/* Header - Matching PlayerCardExport MY CARD Style */}
        <DrawerHeader className="text-center pt-5 pb-1">
          <DrawerTitle className="text-xl sm:text-2xl font-black italic tracking-wider text-white/40 uppercase">
            CREATOR ACCESS
          </DrawerTitle>
          <DrawerDescription className="text-zinc-400 text-xs sm:text-sm mt-1 font-medium leading-normal">
            Create videos, share highlights & build your audience
          </DrawerDescription>
        </DrawerHeader>

        {/* Content Body - Clean, Flat & Mobile Optimized */}
        <div className="px-5 py-3">
          <div className="bg-zinc-900/60 border border-white/10 rounded-2xl p-4 flex flex-col">
            {/* Top row: Avatar + Name + Handle */}
            <div className="flex items-center gap-3.5">
              {/* Clean Avatar without camera icon or fake glow */}
              <div className="w-14 h-14 rounded-full border border-white/10 bg-zinc-900 overflow-hidden shrink-0">
                <img
                  src={avatarUrl}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              </div>

              {/* User Details */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-black text-white uppercase tracking-wide truncate">
                    {displayName}
                  </span>
                  <VerifiedBadge className="w-4 h-4 shrink-0" />
                </div>
                
                <span className="text-xs font-semibold text-zinc-400 block truncate mt-0.5">
                  {handleWithAt}
                </span>
              </div>
            </div>

            {/* Bottom Row: Full-width line for Official Creator Identity and Want to change? */}
            <div className="mt-3 pt-2.5 border-t border-white/5 flex items-center justify-between text-[11px]">
              <span className="text-zinc-500 font-medium">Official Creator Identity</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditProfile?.();
                }}
                className="text-[#F35F03] hover:text-[#ff6e1a] font-bold transition-colors cursor-pointer"
              >
                Want to change?
              </button>
            </div>
          </div>
        </div>

        {/* Drawer Footer with Direct Native File Picker on Button */}
        <DrawerFooter className="px-5 pt-2 pb-8 flex flex-col gap-2.5">
          {/* Main Action: Native input overlay for 100% mobile trusted file picker */}
          <div className="relative w-full overflow-hidden rounded-xl">
            <input 
              type="file"
              ref={fileInputRef}
              accept="video/*"
              onChange={handleFileChosen}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
              title="Select video to start creating"
            />
            
            <div className="w-full bg-[#F35F03] hover:bg-[#ff6e1a] text-white font-black uppercase tracking-wider text-xs sm:text-sm h-12 rounded-xl active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg select-none">
              <Video className="w-4 h-4 text-white stroke-[2.5]" />
              <span>Start Creating</span>
              <ArrowRight className="w-4 h-4 text-white stroke-[3]" />
            </div>
          </div>

          <p className="text-[11px] text-zinc-500 text-center leading-relaxed px-2 mt-1">
            By clicking Start Creating, you agree to BattleHub's Terms of Service and Creator Guidelines.
          </p>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
