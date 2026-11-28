import { formatUserUid } from '@/lib/utils';
import React, { useRef, useState, useEffect, useCallback } from 'react';
import html2canvas from 'html2canvas';
import { motion, useScroll, useTransform } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Drawer, DrawerContent, DrawerTrigger, DrawerHeader, DrawerTitle, DrawerDescription, DrawerFooter } from '@/components/ui/drawer';
import { Share2, Download, Star, Shield, Target, Skull, Swords, Zap, CheckCircle2, Copy, Users } from 'lucide-react';
import { toast } from 'sonner';
import { QRCodeSVG } from 'qrcode.react';
import { calculateLevelFromXP } from '@/api/entities';
import { useHideBottomNav } from '@/utils/bottomNavManager';
import { nativeCopy } from '@/lib/nativeBridge';

export default function PlayerCardExport({ player: _player, stats: _stats, inline = false, isMe = false, isFriend = false, scrollContainerRef = undefined, children }) {
  const player = _player || {};
  const stats = _stats || {};
  const cardRef = useRef(null);
  const containerRef = useRef(null);
  const drawerContainerRef = useRef(null);

  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [scale, setScale] = useState(1);
  const [cardHeight, setCardHeight] = useState(445);
  const [isOpen, setIsOpen] = useState(false);
  const [drawerWidth, setDrawerWidth] = useState(() => {
    if (typeof window !== 'undefined') {
      return Math.min(window.innerWidth, 512);
    }
    return 380;
  });

  useHideBottomNav(isOpen, 'player-card-export');

  // Smooth scroll-to-scale animation for inline mode
  const { scrollYProgress } = useScroll({
    target: containerRef,
    ...(scrollContainerRef ? { container: scrollContainerRef } : {}),
    offset: ["start 95%", "start 70%"]
  });
  
  const scrollScale = useTransform(scrollYProgress, [0, 1], [0.85, 1]);

  // Inline mode resize observer
  useEffect(() => {
    if (!inline || !containerRef.current) return;
    
    if (cardRef.current) {
      setCardHeight(cardRef.current.offsetHeight || 445);
    }

    const observer = new ResizeObserver((entries) => {
      for (let entry of entries) {
        const width = entry.contentRect.width;
        setScale(width / 800);
        if (cardRef.current) {
          setCardHeight(cardRef.current.offsetHeight || 445);
        }
      }
    });

    observer.observe(containerRef.current);
    if (cardRef.current) {
      observer.observe(cardRef.current);
    }
    
    return () => observer.disconnect();
  }, [inline]);

  // Drawer mode responsive scaling to maximize card width & eliminate empty spaces
  useEffect(() => {
    if (!isOpen) return;

    const measureDrawer = () => {
      if (drawerContainerRef.current) {
        const measured = drawerContainerRef.current.clientWidth;
        if (measured > 0) setDrawerWidth(measured);
      }
      if (cardRef.current) {
        setCardHeight(cardRef.current.offsetHeight || 445);
      }
    };

    measureDrawer();
    const frameId = requestAnimationFrame(() => {
      measureDrawer();
      setTimeout(measureDrawer, 120);
      setTimeout(measureDrawer, 300);
    });

    const observer = new ResizeObserver((entries) => {
      for (let entry of entries) {
        const w = entry.contentRect.width;
        if (w > 0) setDrawerWidth(w);
      }
      if (cardRef.current) {
        setCardHeight(cardRef.current.offsetHeight || 445);
      }
    });

    if (drawerContainerRef.current) {
      observer.observe(drawerContainerRef.current);
    }

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, [isOpen]);

  // Scale calculation: fills almost 100% of drawer width (subtract only 4px margin)
  const drawerScale = Math.min(Math.max((drawerWidth - 4) / 800, 0.38), 0.65);

  // High-Resolution Card Generation Helper
  const generateCardCanvas = async () => {
    if (!cardRef.current) throw new Error("Card element not found");
    
    try {
      await document.fonts.ready;
    } catch (e) {}

    // Brief tick to ensure all graphics are settled
    await new Promise(resolve => setTimeout(resolve, 80));

    const canvas = await html2canvas(cardRef.current, {
      scale: 2, // High resolution (1600px width crisp retina output)
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#0a0a0c',
      logging: false,
      windowWidth: 1200,
      onclone: (clonedDoc) => {
        const el = clonedDoc.querySelector('[data-player-card="true"]');
        if (el) {
          // Remove parent transform in clone so html2canvas renders the card unconstrained
          let parent = el.parentElement;
          while (parent && parent !== clonedDoc.body) {
            parent.style.transform = 'none';
            parent.style.webkitTransform = 'none';
            parent.style.margin = '0';
            parent.style.padding = '0';
            parent = parent.parentElement;
          }
          el.style.transform = 'none';
          el.style.webkitTransform = 'none';
          el.style.margin = '0';
        }
      }
    });

    return canvas;
  };

  // Safe file downloader with Blob URL support
  const triggerFileDownload = (url, fileName) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (link.parentNode) {
        document.body.removeChild(link);
      }
    }, 1500);
  };

  // Handle Download Action
  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    toast.info("Generating Signature Card...");

    try {
      const canvas = await generateCardCanvas();
      const fileName = `BattleHub_${player.ign || player.username || 'Player'}_Card.png`;

      if (canvas.toBlob) {
        canvas.toBlob((blob) => {
          if (!blob) {
            const dataUrl = canvas.toDataURL("image/png");
            triggerFileDownload(dataUrl, fileName);
          } else {
            const blobUrl = URL.createObjectURL(blob);
            triggerFileDownload(blobUrl, fileName);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
          }
          toast.success("Card downloaded successfully!");
          setDownloading(false);
        }, 'image/png');
      } else {
        const dataUrl = canvas.toDataURL("image/png");
        triggerFileDownload(dataUrl, fileName);
        toast.success("Card downloaded successfully!");
        setDownloading(false);
      }
    } catch (e) {
      console.error("Download error:", e);
      toast.error("Failed to generate card");
      setDownloading(false);
    }
  };

  // Handle Share Action
  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    toast.info("Preparing card for sharing...");

    try {
      const canvas = await generateCardCanvas();
      const fileName = `BattleHub_${player.ign || player.username || 'Player'}_Card.png`;

      canvas.toBlob(async (blob) => {
        try {
          if (!blob) {
            toast.error("Failed to create image file.");
            setSharing(false);
            return;
          }

          const file = new File([blob], fileName, { type: 'image/png' });
          const shareText = `Check out my BATTLEHUB Player Card!\nPlayer: ${player.ign || 'Player'}\nBATTLEHUB ID: ${formatUserUid(player)}`;

          // 1. Native Web Share with image file support
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: `${player.ign || 'Player'}'s BattleHub Card`,
              text: shareText,
              files: [file],
            });
            toast.success("Card shared successfully!");
          } else if (navigator.share) {
            // 2. Web Share with text & link fallback
            await navigator.share({
              title: `${player.ign || 'Player'}'s BattleHub Card`,
              text: shareText,
              url: window.location.origin
            });
            // Also trigger download of the card image so the user has the file
            const blobUrl = URL.createObjectURL(blob);
            triggerFileDownload(blobUrl, fileName);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
            toast.success("Card downloaded & share opened!");
          } else {
            // 3. Fallback: Download file & copy player link
            const blobUrl = URL.createObjectURL(blob);
            triggerFileDownload(blobUrl, fileName);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
            nativeCopy(`${shareText}\n${window.location.origin}`);
            toast.success("Card downloaded & text copied to clipboard!");
          }
        } catch (shareErr) {
          // If user simply closed the share sheet, AbortError is normal
          if (shareErr.name !== 'AbortError') {
            console.error("Share error:", shareErr);
            toast.error("Sharing cancelled or unsupported.");
          }
        } finally {
          setSharing(false);
        }
      }, 'image/png');
    } catch (e) {
      console.error("Share generation error:", e);
      toast.error("Failed to share card");
      setSharing(false);
    }
  };

  const cardElement = (
    <div 
      ref={cardRef} 
      data-player-card="true"
      className="w-[800px] relative p-[1.5px] rounded-[30px] bg-gradient-to-b from-orange-400/70 via-gray-700/50 to-orange-500/40 shadow-2xl overflow-hidden select-none"
    >
      {/* Top Razor-Sharp Accent Line */}
      <div className="absolute top-0 left-12 right-12 h-[1.5px] bg-gradient-to-r from-transparent via-orange-400 to-transparent z-20 pointer-events-none" />
      
      {/* Main Card Background */}
      <div 
        className="w-full h-full relative z-10 p-8 flex flex-col gap-6 bg-gradient-to-b from-[#0d0f14] via-[#080a0e] to-[#040507] rounded-[28.5px]"
      >
        
        {/* Top Section */}
        <div className="flex justify-between items-start">
          
          {/* Left: Avatar & Info */}
          <div className="flex gap-8">
            {/* Avatar */}
            <div className="relative">
              <div className="w-32 h-32 rounded-full p-1 bg-gradient-to-b from-gray-700 to-gray-900 border border-gray-700/60">
                <div className="w-full h-full rounded-full overflow-hidden border-4 border-[#0a0a0c] bg-black">
                    {(!isMe && !isFriend && player?.is_private) ? (
                      <div className="w-full h-full bg-[#0a0a0c] flex items-center justify-center font-bold text-4xl text-white">
                        {player?.ign ? player.ign[0].toUpperCase() : 'U'}
                      </div>
                    ) : player?.avatar_url ? (
                      <img 
                        src={player.avatar_url} 
                        alt={player.ign || 'Avatar'} 
                        className="w-full h-full object-cover"
                        crossOrigin="anonymous"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#0a0a0c] flex items-center justify-center font-bold text-4xl text-white">
                        {player?.ign ? player.ign[0].toUpperCase() : 'U'}
                      </div>
                    )}
                </div>
              </div>
              {/* Level Badge */}
              <div className="absolute bottom-0 translate-y-1/2 left-1/2 -translate-x-1/2 bg-orange-600 text-white text-[11px] font-black px-3 py-1 rounded-full shadow-sm whitespace-nowrap border-2 border-gray-900 flex items-center gap-1 z-20">
                <Star className="w-3 h-3 fill-white" />
                LVL {calculateLevelFromXP(player.xp || 0)}
              </div>
            </div>

            {/* Player Info */}
            <div className="flex flex-col justify-center pt-2">
              <div className="flex items-center gap-2 mb-1">
                <h2 className="text-4xl font-black text-white">{player.ign || player.username || 'GUEST_PLAYER'}</h2>
                {player?.role === 'admin' && (
                  <CheckCircle2 className="w-6 h-6 text-orange-500 fill-orange-500/20" />
                )}
              </div>
              <div className="flex items-center gap-2 mb-4 mt-3">
                <span className="text-white/80 font-mono text-sm">BATTLEHUB ID: {formatUserUid(player)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xl">🇮🇳</span>
                <span className="text-white font-medium">India</span>
                <span className="text-white/40 text-[8px] mx-1">●</span>
                <span className="text-white/80 font-medium text-sm">Joined {player?.created_at ? new Date(player.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : "May 2023"}</span>
              </div>
            </div>
          </div>

          {/* Right: Logo and QR */}
          <div className="flex flex-col items-end">
            <div className="flex items-center gap-3 mb-4">
              <span className="text-2xl font-black text-white italic tracking-wide">BATTLEHUB <span className="text-orange-500">FF</span></span>
            </div>
            <div className="bg-white p-2 rounded-xl shadow-md border border-gray-300">
              <QRCodeSVG 
                value={player?.unique_id || formatUserUid(player) || (player?.id ? `bh_${player.id}` : 'https://battlehub.app')} 
                size={84} 
                level="M" 
              />
            </div>
          </div>
        </div>

        {/* Middle Section: Stats Grid */}
        <div className="grid grid-cols-5 gap-4 border border-gray-800/80 rounded-2xl p-5 bg-black/50 backdrop-blur-sm mt-2">
          {/* Followers */}
          <div className="border-r border-white/10 pr-4">
            <p className="text-white/80 text-[10px] font-bold mb-3">FOLLOWERS</p>
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-orange-500" />
              <span className="text-xl font-black text-white">{(!isMe && !isFriend && player?.is_private) ? '***' : (player.followers_count || '2.45K')}</span>
            </div>
          </div>
          {/* Reputation */}
          <div className="border-r border-white/10 pr-4">
            <p className="text-white/80 text-[10px] font-bold mb-3">REPUTATION</p>
            <div className="flex items-center gap-2">
              <Star className="w-5 h-5 text-orange-500 fill-orange-500" />
              <span className="text-xl font-black text-white">{player.reputation_score || '4.8'}</span>
            </div>
          </div>
          {/* Win Rate */}
          <div className="border-r border-white/10 pr-4">
            <p className="text-white/80 text-[10px] font-bold mb-3">WIN RATE</p>
            <div className="flex items-center gap-2">
              <Target className="w-5 h-5 text-orange-500" />
              <span className="text-xl font-black text-white">{stats?.winRate || player.win_rate || '30.6'}%</span>
            </div>
          </div>
          {/* Total Kills */}
          <div className="border-r border-white/10 pr-4">
            <p className="text-white/80 text-[10px] font-bold mb-3">TOTAL KILLS</p>
            <div className="flex items-center gap-2">
              <Skull className="w-5 h-5 text-orange-500" />
              <span className="text-xl font-black text-white">{stats?.kd || stats?.kills || player.kills || '8,540'}</span>
            </div>
          </div>
          {/* Total Matches */}
          <div>
            <p className="text-white/80 text-[10px] font-bold mb-3">TOTAL MATCHES</p>
            <div className="flex items-center gap-2">
              <Swords className="w-5 h-5 text-orange-500" />
              <span className="text-xl font-black text-white">{stats?.matches || player.matches_played || '842'}</span>
            </div>
          </div>
        </div>

        {/* Bottom Section */}
        <div className="flex justify-between items-end border border-gray-800/80 rounded-2xl p-5 bg-black/50 backdrop-blur-sm relative overflow-hidden">
          {/* Background image / subtle tactical accent */}
          {player?.banner_url ? (
            <img 
              src={player.banner_url} 
              alt="banner"
              crossOrigin="anonymous"
              className="absolute inset-0 w-full h-full object-cover opacity-10 pointer-events-none"
            />
          ) : (
            <div className="absolute inset-0 opacity-15 bg-gradient-to-r from-orange-500/20 via-transparent to-orange-500/10 pointer-events-none" />
          )}
          
          <div className="relative z-10 w-full min-w-0 pr-4">
            <p className="text-white/80 text-[10px] font-bold mb-2">PLAYING STYLE</p>
            <div className="flex items-center gap-2 mb-2">
              <Zap className="w-6 h-6 text-orange-500 fill-orange-500" />
              <span className="text-2xl font-black text-white uppercase">{player?.playing_style || 'RUSHER'}</span>
            </div>
            <p className="text-sm text-white/90 font-medium whitespace-nowrap overflow-hidden text-ellipsis max-w-full">
              {player.bio || 'Aggressive player who loves to take fights and lead the way to victory.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  if (inline) {
    return (
      <div className="w-full mt-10 mb-4 relative" ref={containerRef}>
        <div className="flex flex-col items-center justify-center w-full relative z-10">
          <div className="flex justify-center w-full relative z-10">
            <div 
              className="origin-top"
              style={{ transform: `scale(${scale})`, height: `${cardHeight * scale}px` }}
            >
              <motion.div style={{ scale: isMe ? scrollScale : 1 }} className="relative origin-top">
                {/* Centered background text */}
                <div className="absolute -top-[110px] left-0 right-0 flex justify-center pointer-events-none z-[-1]">
                  <span className="text-[100px] font-black text-white/10 whitespace-nowrap tracking-widest uppercase">
                    BH CARD
                  </span>
                </div>
                {cardElement}
              </motion.div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Drawer open={isOpen} onOpenChange={setIsOpen}>
      <DrawerTrigger asChild>
        {children ? children : (
          <Button className="w-full bg-[#F35F03] hover:bg-[#F35F03]/90 text-white shadow-lg font-bold">
            <Share2 className="w-4 h-4 mr-2" /> Share Card
          </Button>
        )}
      </DrawerTrigger>
      <DrawerContent className="bg-[#0b0c10] border-t border-white/10 text-white outline-none rounded-t-3xl shadow-2xl z-[600] max-w-lg mx-auto pb-4">
        <DrawerHeader className="text-center pt-3 pb-2 px-4">
          <DrawerTitle className="text-xl sm:text-2xl font-black italic tracking-wider text-white uppercase">
            MY CARD
          </DrawerTitle>
          <DrawerDescription className="text-zinc-400 text-xs mt-0.5 font-medium">
            Check out my BATTLEHUB Player Card!
          </DrawerDescription>
        </DrawerHeader>
        
        {/* Dynamic Card Container: Automatically expands to fill width without empty spaces */}
        <div 
          ref={drawerContainerRef}
          className="w-full flex justify-center items-center px-1.5 sm:px-3 my-2 overflow-hidden"
        >
          <div 
            style={{ 
              width: `${Math.round(800 * drawerScale)}px`, 
              height: `${Math.round(cardHeight * drawerScale)}px`,
              maxWidth: '100%',
              position: 'relative'
            }}
            className="rounded-2xl sm:rounded-3xl shadow-2xl flex-shrink-0"
          >
            <div 
              style={{ 
                transform: `scale(${drawerScale})`, 
                transformOrigin: 'top left',
                width: '800px',
                height: `${cardHeight}px`
              }}
            >
              {cardElement}
            </div>
          </div>
        </div>

        <DrawerFooter className="flex-row justify-center gap-3 px-3 sm:px-4 pt-3 pb-4">
          <Button 
            onClick={handleDownload} 
            disabled={downloading}
            className="flex-1 bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white font-bold h-12 rounded-xl text-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {downloading ? (
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-1" />
            ) : (
              <Download className="w-4 h-4 text-zinc-300" />
            )}
            {downloading ? 'Saving Card...' : 'Download'}
          </Button>
          <Button 
            onClick={handleShare}
            disabled={sharing}
            className="flex-1 bg-[#F35F03] hover:bg-[#ff761f] text-white font-black h-12 rounded-xl text-sm shadow-[0_4px_20px_rgba(243,95,3,0.35)] active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {sharing ? (
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-1" />
            ) : (
              <Share2 className="w-4 h-4" />
            )}
            {sharing ? 'Preparing...' : 'Share'}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
