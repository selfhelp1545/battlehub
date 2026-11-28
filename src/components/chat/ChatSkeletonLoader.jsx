import React from 'react';
import { ArrowLeft, Phone, Video, MoreVertical, Paperclip, SmilePlus, Camera, Mic, Image, PhoneMissed, CheckCheck, Pin } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export function ChatMessagesSkeleton() {
  return (
    <div className="flex flex-col gap-2.5 p-3 w-full animate-chat-shimmer select-none mt-auto">
      {/* Date Pill */}
      <div className="flex justify-center py-2">
        <div className="h-6 px-3.5 rounded-full bg-zinc-900/90 border border-white/10 flex items-center justify-center shadow-sm ">
          <div className="w-12 h-2.5 bg-white/20 rounded-full" />
        </div>
      </div>

      {/* Missed Call Log (Left) */}
      <div className="flex justify-start my-1">
        <div className="p-2.5 px-3 rounded-2xl rounded-tl-sm bg-zinc-900/95 border border-white/10 w-60 sm:w-64 space-y-2 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-red-500/15 border border-red-500/20 flex items-center justify-center shrink-0">
              <PhoneMissed className="w-3.5 h-3.5 text-red-400" />
            </div>
            <div className="flex-1 space-y-1 min-w-0">
              <div className="h-3 w-28 bg-white/20 rounded" />
              <div className="h-2 w-14 bg-red-400/40 rounded" />
            </div>
            <div className="h-2 w-8 bg-white/10 rounded shrink-0 self-start mt-1" />
          </div>
        </div>
      </div>

      {/* Outgoing Audio Call Log (Right) */}
      <div className="flex justify-end my-1">
        <div className="p-2.5 px-3 rounded-2xl rounded-tr-sm bg-zinc-900/95 border border-white/10 w-60 sm:w-64 space-y-2 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <Phone className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="flex-1 space-y-1 min-w-0">
              <div className="h-3 w-32 bg-white/20 rounded" />
              <div className="h-2 w-16 bg-white/10 rounded" />
            </div>
            <div className="h-2 w-10 bg-white/10 rounded shrink-0 self-start mt-1" />
          </div>
        </div>
      </div>

      {/* Outgoing Text Message (Right - BattleHub Orange Theme) */}
      <div className="flex justify-end my-1">
        <div className="max-w-[75%] sm:max-w-[60%] p-3 rounded-2xl rounded-tr-sm bg-gradient-to-r from-orange-600/35 to-amber-600/35 border border-orange-500/30 space-y-2 shadow-sm">
          <div className="h-3.5 w-44 bg-white/25 rounded" />
          <div className="flex justify-end items-center gap-1.5 pt-0.5">
            <div className="h-2 w-8 bg-white/20 rounded" />
            <div className="h-2.5 w-4 bg-white/30 rounded" />
          </div>
        </div>
      </div>

      {/* Outgoing Quoted / Reply Message (Right) */}
      <div className="flex justify-end my-1">
        <div className="max-w-[80%] sm:max-w-[65%] p-2.5 rounded-2xl rounded-tr-sm bg-gradient-to-r from-orange-600/35 to-amber-600/35 border border-orange-500/30 space-y-2 shadow-sm">
          <div className="p-2 rounded-lg bg-black/25 border-l-4 border-amber-400/80 space-y-1">
            <div className="h-2.5 w-16 bg-amber-400/50 rounded" />
            <div className="h-2.5 w-36 bg-white/15 rounded" />
          </div>
          <div className="h-3.5 w-16 bg-white/25 rounded px-1" />
          <div className="flex justify-end items-center gap-1.5 pt-0.5 px-1">
            <div className="h-2 w-8 bg-white/20 rounded" />
            <div className="h-2.5 w-4 bg-white/30 rounded" />
          </div>
        </div>
      </div>

      {/* Incoming Message (Left - Neutral Dark Zinc) */}
      <div className="flex justify-start my-1">
        <div className="max-w-[70%] sm:max-w-[55%] p-3 rounded-2xl rounded-tl-sm bg-zinc-900/95 border border-white/10 space-y-2 shadow-sm">
          <div className="h-3.5 w-24 bg-white/20 rounded" />
          <div className="flex justify-end pt-0.5">
            <div className="h-2 w-8 bg-white/10 rounded" />
          </div>
        </div>
      </div>

      {/* Outgoing Media Card (Right) */}
      <div className="flex justify-end my-1">
        <div className="p-2.5 rounded-2xl rounded-tr-sm bg-gradient-to-r from-orange-600/35 to-amber-600/35 border border-orange-500/30 space-y-2 w-52 sm:w-60 shadow-sm">
          <div className="w-full h-40 rounded-xl bg-black/30 border border-white/5 flex items-center justify-center relative overflow-hidden">
            <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
              <Image className="w-5 h-5 text-white/30" />
            </div>
          </div>
          <div className="flex justify-end items-center gap-1.5 pt-0.5 px-1">
            <div className="h-2 w-8 bg-white/20 rounded" />
            <div className="h-2.5 w-4 bg-white/30 rounded" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ChatSkeletonLoader({ 
  recipient, 
  onClose, 
  roomTitle, 
  chatBgImage = "/CHAT%20BACKGROUND.png?v=2" 
}) {
  const title = recipient?.ign || recipient?.full_name || roomTitle;
  const avatarUrl = recipient?.avatar_url;

  return (
    <div 
      className="w-full h-full flex-1 min-h-0 flex flex-col relative bg-black overflow-hidden"
      style={{
        backgroundImage: `url("${chatBgImage}")`,
        backgroundPosition: 'center',
        backgroundSize: 'cover',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <div className="absolute inset-0 bg-black/25 pointer-events-none z-0" />

      {/* ── Header ── */}
      <div className="relative z-10 flex-shrink-0 bg-black px-4 py-3 shadow-2xl">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {onClose && (
              <button 
                type="button"
                onClick={onClose} 
                className="w-9 h-9 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-800 transition-all active:scale-95 cursor-pointer shrink-0"
                title="Back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}

            <div className="relative shrink-0">
              <Avatar className="w-11 h-11 ring-2 ring-orange-500/40 shadow-lg shadow-orange-950/30 overflow-hidden">
                <AvatarImage src={avatarUrl} className="object-cover w-full h-full" />
                <AvatarFallback className="bg-gradient-to-br from-amber-600 to-orange-700 text-white font-black text-sm select-none">
                  {title ? title.charAt(0).toUpperCase() : 'U'}
                </AvatarFallback>
              </Avatar>
              <div className="absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-black bg-[#00e676]" />
            </div>

            <div className="min-w-0 flex-1">
              {title ? (
                <h1 className="font-bold text-white text-[15px] leading-tight tracking-tight truncate">{title}</h1>
              ) : (
                <div className="h-4 w-28 bg-white/20 rounded animate-pulse mb-1" />
              )}
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full inline-block bg-[#00e676]" />
                <p className="text-xs font-medium text-[#00e676]">
                  {recipient?.activity_status === 'Online' ? 'Online' : 'Connecting...'}
                </p>
              </div>
            </div>
          </div>

          {/* Action Icons */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="w-9 h-9 rounded-full bg-zinc-900/70 border border-white/10 flex items-center justify-center text-zinc-500">
              <Video className="w-4 h-4" />
            </div>
            <div className="w-9 h-9 rounded-full bg-zinc-900/70 border border-white/10 flex items-center justify-center text-zinc-500">
              <Phone className="w-4 h-4" />
            </div>
            <div className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-500">
              <MoreVertical className="w-4 h-4" />
            </div>
          </div>
        </div>
      </div>

      {/* ── Chat Messages Body ── */}
      <div className="relative z-10 flex-1 overflow-y-auto chat-custom-scroll px-3 py-4 flex flex-col justify-end">
        <div className="max-w-3xl mx-auto w-full">
          <ChatMessagesSkeleton />
        </div>
      </div>

      {/* ── Input Bar Skeleton ── */}
      <div className="relative z-10 flex-shrink-0 bg-black border-t border-white/10 p-3 shadow-2xl">
        <div className="max-w-3xl mx-auto flex items-center gap-2">
          {/* Attachment Paperclip */}
          <div className="w-10 h-10 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-400 shrink-0">
            <Paperclip className="w-5 h-5" />
          </div>

          {/* Input Box Pill */}
          <div className="flex-1 h-11 bg-zinc-900 border border-white/10 rounded-full px-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <SmilePlus className="w-5 h-5 text-zinc-500" />
              <span className="text-zinc-500 text-sm">Message...</span>
            </div>
            <Camera className="w-5 h-5 text-zinc-500" />
          </div>

          {/* Mic Button */}
          <div className="w-11 h-11 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 flex items-center justify-center text-white shadow-lg shadow-orange-500/20 shrink-0 opacity-80">
            <Mic className="w-5 h-5" />
          </div>
        </div>
      </div>
    </div>
  );
}
