import React, { useState, useEffect } from 'react';
import { Play, Film } from 'lucide-react';
import { MediaPost } from '@/api/entities';
import { useNavigate } from 'react-router-dom';
import { createPageUrl } from '@/utils';

export default function SharedReelCard({ postId }) {
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [imgError, setImgError] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let isMounted = true;
    if (postId) {
      MediaPost.get(postId).then(res => {
        if (isMounted && res) {
          setPost(res);
        }
        if (isMounted) setLoading(false);
      }).catch(() => {
        if (isMounted) setLoading(false);
      });
    } else {
      setLoading(false);
    }
    return () => { isMounted = false; };
  }, [postId]);

  if (loading) {
    return (
      <div className="w-[155px] sm:w-[170px] h-[210px] sm:h-[230px] bg-zinc-900/90 rounded-2xl animate-pulse flex items-center justify-center border-0 my-1">
        <div className="w-9 h-9 rounded-full bg-white/5 flex items-center justify-center">
          <Play className="w-3.5 h-3.5 text-white/20 ml-0.5" />
        </div>
      </div>
    );
  }

  if (!post) {
    return (
      <div className="w-[155px] p-3 bg-zinc-900/80 rounded-2xl border-0 text-center text-xs text-zinc-400 my-1">
        Reel unavailable or deleted
      </div>
    );
  }

  const rawVideoUrl = post.video_url || post.media_url || (Array.isArray(post.media_urls) && post.media_urls[0]) || "";
  let rawThumbUrl = post.thumbnail_url || "";

  const isVideo = Boolean(
    post.type === 'video' ||
    post.type === 'reel' ||
    (typeof rawVideoUrl === 'string' && (rawVideoUrl.includes('/video/') || rawVideoUrl.match(/\.(mp4|webm|mov|mkv)$/i)))
  );

  // If Cloudinary video and no custom thumbnail provided, auto-generate JPG poster
  if (!rawThumbUrl && typeof rawVideoUrl === 'string' && rawVideoUrl.includes('cloudinary.com') && rawVideoUrl.includes('/video/upload/')) {
    rawThumbUrl = rawVideoUrl.replace('/video/upload/', '/video/upload/so_0,f_jpg,w_500,c_limit/');
  }

  const handleOpenReel = () => {
    try {
      const page = typeof createPageUrl === 'function' ? createPageUrl("MediaFeed") : "/MediaFeed";
      navigate(`${page}?tab=reels&postId=${post.id}`);
    } catch (_) {
      navigate(`/MediaFeed?postId=${post.id}`);
    }
  };

  return (
    <div 
      onClick={handleOpenReel}
      className="relative w-[155px] sm:w-[170px] h-[210px] sm:h-[230px] rounded-2xl overflow-hidden cursor-pointer group shadow-2xl bg-zinc-950 border-0 select-none transition-all duration-200 active:scale-[0.98] my-0.5"
    >
      {/* Background Thumbnail or Video Frame */}
      {rawThumbUrl && !imgError ? (
        <img 
          src={rawThumbUrl} 
          alt={post.title || "Reel"} 
          onError={() => setImgError(true)}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
      ) : isVideo && rawVideoUrl ? (
        <video 
          src={`${rawVideoUrl}#t=0.5`} 
          className="w-full h-full object-cover pointer-events-none group-hover:scale-105 transition-transform duration-300"
          preload="metadata"
          muted 
          playsInline
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-orange-950/40 flex flex-col items-center justify-center p-3 text-center">
          <Film className="w-8 h-8 text-orange-500/60 mb-1.5" />
          <span className="text-[11px] text-zinc-300 font-semibold">{post.title || "BattleHub Reel"}</span>
        </div>
      )}

      {/* Top Header Overlay: Creator info & REEL pill */}
      <div className="absolute top-0 inset-x-0 p-2 bg-gradient-to-b from-black/85 via-black/45 to-transparent flex items-center justify-between z-10">
        <div className="flex items-center gap-1.5 min-w-0 pr-1.5">
          <img 
            src={post.author_avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${post.author_id || post.author_name || 'BH'}`} 
            alt="Author" 
            className="w-4 h-4 rounded-full border border-white/30 bg-zinc-900 object-cover shrink-0"
          />
          <span className="text-white text-[10px] font-bold truncate drop-shadow">
            {post.author_name || "Creator"}
          </span>
        </div>
        <div className="px-1.5 py-0.5 rounded-full bg-black/65 backdrop-blur-md text-[7.5px] font-black text-orange-400 tracking-wider shrink-0 flex items-center gap-0.5">
          <Play className="w-2 h-2 fill-orange-400 text-orange-400" />
          <span>REEL</span>
        </div>
      </div>

      {/* Center Frosted Glass Play Button Overlay */}
      <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
        <div className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-md border border-white/20 flex items-center justify-center group-hover:scale-110 group-hover:bg-orange-600 transition-all duration-200 shadow-xl shadow-black/60">
          <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
        </div>
      </div>

      {/* Bottom Info Overlay: Title & Watch Reel CTA */}
      <div className="absolute bottom-0 inset-x-0 p-2.5 pt-5 bg-gradient-to-t from-black/95 via-black/75 to-transparent z-10">
        <p className="text-white text-[11px] font-semibold line-clamp-1 leading-snug drop-shadow">
          {post.title || post.description || "Watch this reel on BattleHub!"}
        </p>
        <div className="flex items-center justify-between mt-1 pt-1 border-t border-white/10 text-[9.5px]">
          <span className="text-orange-400 font-bold group-hover:text-orange-300 transition-colors flex items-center gap-0.5">
            Watch Reel <span className="group-hover:translate-x-0.5 transition-transform">→</span>
          </span>
          <span className="text-zinc-400 text-[8.5px]">Tap to open</span>
        </div>
      </div>
    </div>
  );
}
