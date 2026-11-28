import React, { useState, useEffect } from 'react';
import { ChevronLeft, Video, BarChart2, Plus, ThumbsUp, Eye, MoreVertical, Film, Clock, Globe, MessageCircle, AlertTriangle, Edit3, Lock, EyeOff, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import MediaUploadModal from './MediaUploadModal';
import AnalyticsCharts from './AnalyticsCharts';
import VideoDetailModal from './VideoDetailModal';
import EditChannelModal from './EditChannelModal';
import { supabase } from '@/lib/supabaseClient';
import { Notification, Follower } from '@/api/entities';
import { Report } from '@/entities/Report';
import { cacheInvalidateAll } from '@/lib/cache';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";

function formatRelativeTime(dateInput) {
  if (!dateInput) return 'Recently';
  const ts = new Date(dateInput).getTime();
  if (isNaN(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

function formatDuration(seconds) {
  const num = Number(seconds) || 0;
  if (!num) return '0:00';
  const mins = Math.floor(num / 60);
  const secs = Math.floor(num % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getLikeCount(post) {
  if (Array.isArray(post?.likes)) return post.likes.length;
  return Number(post?.likes_count ?? post?.likes ?? 0) || 0;
}

export default function CreatorStudioPanel({ 
  user, 
  onClose, 
  initialFile = null, 
  autoOpenUpload = false, 
  channel: propChannel = null,
  onChannelUpdated = null,
  onMediaCountChange = null,
}) {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isUploadOpen, setIsUploadOpen] = useState(autoOpenUpload || Boolean(initialFile));
  const [uploadInitialFile, setUploadInitialFile] = useState(initialFile);
  const [isEditChannelOpen, setIsEditChannelOpen] = useState(false);
  const [videoModal, setVideoModal] = useState({ video: null, mode: null });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [appealTarget, setAppealTarget] = useState(null);
  const [appealReason, setAppealReason] = useState('');
  const [isSubmittingAppeal, setIsSubmittingAppeal] = useState(false);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [channel, setChannel] = useState(propChannel || null);
  const [followerCount, setFollowerCount] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);

  const onChannelUpdatedRef = React.useRef(onChannelUpdated);
  const onMediaCountChangeRef = React.useRef(onMediaCountChange);
  const propChannelRef = React.useRef(propChannel);
  onChannelUpdatedRef.current = onChannelUpdated;
  onMediaCountChangeRef.current = onMediaCountChange;
  propChannelRef.current = propChannel;

  useEffect(() => {
    if (propChannel) setChannel(prev => prev || propChannel);
  }, [propChannel]);

  useEffect(() => {
    if (initialFile) {
      setUploadInitialFile(initialFile);
      setIsUploadOpen(true);
    }
  }, [initialFile]);

  const userIdsKey = React.useMemo(
    () => Array.from(new Set([user?.id, user?.auth_id].filter(Boolean).map(String))).join('|'),
    [user?.id, user?.auth_id]
  );

  useEffect(() => {
    const ids = userIdsKey ? userIdsKey.split('|').filter(Boolean) : [];
    if (ids.length === 0) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    const fetchAllStudioData = async () => {
      setLoading(true);
      try {
        const channelOr = ids.flatMap(id => [`owner_id.eq.${id}`, `user_id.eq.${id}`]).join(',');
        const postOr = ids.flatMap(id => [`user_id.eq.${id}`, `author_id.eq.${id}`]).join(',');

        const [chRes, postsRes] = await Promise.all([
          supabase.from('channels').select('*').or(channelOr).limit(1),
          supabase.from('media_posts').select('*').or(postOr).order('created_date', { ascending: false }),
        ]);

        if (cancelled) return;

        const foundCh = Array.isArray(chRes.data) && chRes.data.length > 0 ? chRes.data[0] : propChannelRef.current;
        if (foundCh) {
          setChannel(foundCh);
          onChannelUpdatedRef.current?.(foundCh);
        }

        const ownerKey = foundCh?.owner_id || foundCh?.user_id || ids[0];
        if (ownerKey) {
          Follower.filter({ following_id: ownerKey })
            .then(res => {
              if (!cancelled) setFollowerCount(Array.isArray(res) ? res.length : 0);
            })
            .catch(() => {});
        }

        if (postsRes.error) throw postsRes.error;

        const list = (Array.isArray(postsRes.data) ? postsRes.data : []).filter(p => p?.status !== 'deleted');
        setPosts(list);
        onMediaCountChangeRef.current?.(list.length);
      } catch (err) {
        if (cancelled) return;
        console.error("Error fetching studio posts:", err);
        toast.error("Load Error", { description: err?.message || "Failed to load your videos." });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchAllStudioData();
    return () => {
      cancelled = true;
    };
  }, [userIdsKey, refreshKey]);

  const confirmDeletePost = async () => {
    if (!deleteTarget?.id) return;
    setIsDeleting(true);
    try {
      const postId = deleteTarget.id;
      const { error: delErr } = await supabase.from('media_posts').delete().eq('id', postId);
      if (delErr) throw delErr;

      // Best-effort cleanup of related comments
      supabase.from('media_comments').delete().eq('post_id', postId).then(() => {}, () => {});

      cacheInvalidateAll();
      const nextPosts = posts.filter(p => p.id !== postId);
      setPosts(nextPosts);
      onMediaCountChange?.(nextPosts.length);
      setDeleteTarget(null);
      toast.success("Video Deleted", { description: "Your video has been permanently removed." });
    } catch (err) {
      console.error("Failed to delete post:", err);
      toast.error("Delete Failed", { description: err.message || "Could not delete video." });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSetStatus = async (post, newStatus) => {
    const prevStatus = post.status;
    setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, status: newStatus } : p)));
    try {
      const { error: upErr } = await supabase
        .from('media_posts')
        .update({
          status: newStatus,
          visibility_settings: { ...(post.visibility_settings || {}), public: newStatus === 'published' },
          updated_date: new Date().toISOString(),
        })
        .eq('id', post.id);

      if (upErr) throw upErr;

      cacheInvalidateAll();
      toast.success("Visibility Updated", { description: `Video is now ${newStatus}.` });
      if (user?.id) {
        Notification.create({
          recipient_id: user.id,
          title: "Visibility Updated",
          message: `"${post.title || 'Video'}" is now ${newStatus}.`,
          type: "system",
          read: false
        }).catch(() => {});
      }
    } catch (err) {
      setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, status: prevStatus } : p)));
      toast.error("Update Failed", { description: err.message || "Could not update status." });
    }
  };

  const submitAppeal = async () => {
    if (!appealTarget || !appealReason.trim()) return;
    setIsSubmittingAppeal(true);
    try {
      await Report.create({
        type: 'media_appeal',
        target_id: appealTarget.id,
        reporter_id: user?.id,
        reporter_ign: activeChannel.name || user?.ign || user?.full_name || 'Creator',
        reason: "Media Appeal",
        description: appealReason.trim(),
        evidence_urls: [appealTarget.media_url || appealTarget.video_url || ''].filter(Boolean),
        status: 'Pending',
        created_date: new Date().toISOString()
      });
      toast.success("Appeal Submitted", { description: "Admins will review your appeal shortly." });
      setAppealTarget(null);
      setAppealReason('');
    } catch (err) {
      console.error("Failed to submit appeal:", err);
      toast.error("Appeal Failed", { description: err.message || "Please try again." });
    } finally {
      setIsSubmittingAppeal(false);
    }
  };

  const rawHandle = (user?.username || user?.ign || user?.name || 'creator')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '') || 'creator';

  const activeChannel = channel || propChannel || {
    id: 'ch_' + (user?.id || 'me'),
    owner_id: user?.id,
    user_id: user?.id,
    name: user?.ign || user?.full_name || user?.name || 'Creator',
    handle: `@${rawHandle}`,
    logo_url: user?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.id || 'creator'}`,
    description: '',
  };

  const renderTable = (filterType) => {
    const filteredPosts = posts.filter(p => p.type === filterType);

    return (
      <div className="bg-[#0c0d12] border border-white/10 rounded-2xl overflow-hidden mt-4 shadow-sm">
        <div className="px-5 py-4 border-b border-white/10 flex justify-between items-center bg-black/40">
          <div className="flex items-center gap-2">
            <div className="w-1 h-4 rounded-full bg-[#F35F03]" />
            <h3 className="text-xs font-black text-white uppercase tracking-wider">
              {filterType === 'video' ? 'Your Videos' : 'Your Shorts'} ({filteredPosts.length})
            </h3>
          </div>
        </div>
        
        {loading ? (
          <div className="w-full flex flex-col divide-y divide-white/5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex flex-row p-3 sm:p-4 gap-3 sm:gap-4 animate-pulse">
                <div className={`${filterType === 'reel' ? 'w-16 sm:w-24 aspect-[9/16]' : 'w-32 sm:w-40 h-20 sm:h-24'} bg-zinc-800/60 rounded-xl shrink-0`}></div>
                <div className="flex-1 flex flex-col gap-3 py-1">
                  <div className="h-4 bg-zinc-800/60 rounded-md w-3/4"></div>
                  <div className="h-3 bg-zinc-800/60 rounded-md w-1/2"></div>
                  <div className="flex gap-4 mt-auto">
                    <div className="h-3 bg-zinc-800/60 rounded-md w-8"></div>
                    <div className="h-3 bg-zinc-800/60 rounded-md w-12"></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="p-12 text-center flex flex-col items-center justify-center">
            <Video className="w-12 h-12 text-zinc-600 mb-4" />
            <h3 className="text-sm font-black text-zinc-300 uppercase tracking-wide">
              No {filterType === 'reel' ? 'shorts' : 'videos'} yet
            </h3>
            <p className="text-zinc-500 text-xs mt-1.5 mb-6">
              Upload your first {filterType === 'reel' ? 'short' : 'video'} to build your channel.
            </p>
            <Button onClick={() => setIsUploadOpen(true)} className="bg-[#F35F03] hover:bg-[#ff6e1a] text-black font-black uppercase text-xs tracking-wider rounded-xl shadow-[0_0_15px_rgba(243,95,3,0.25)] cursor-pointer">
              Upload Content
            </Button>
          </div>
        ) : (
          <div className="w-full flex flex-col divide-y divide-white/5">
            {filteredPosts.map((post) => {
              const dateSrc = post.created_at || post.created_date;
              const likesCount = getLikeCount(post);
              return (
                <div 
                  key={post.id} 
                  onClick={() => setVideoModal({ video: post, mode: 'analytics' })}
                  className="flex flex-row p-3 sm:p-4 gap-3 sm:gap-4 hover:bg-white/5 transition-colors group cursor-pointer"
                >
                  {/* Thumbnail */}
                  <div className={`${post.type === 'reel' ? 'w-16 sm:w-24 aspect-[9/16]' : 'w-32 sm:w-40 h-20 sm:h-24'} bg-black border border-white/10 rounded-xl overflow-hidden relative shrink-0`}>
                    <img src={post.thumbnail_url || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=400&q=80'} alt={post.title} className="w-full h-full object-cover" />
                    <div className="absolute bottom-1 right-1 bg-black/80 backdrop-blur-sm text-[9px] px-1.5 py-0.5 rounded text-white font-bold tracking-wider">
                      {formatDuration(post.duration)}
                    </div>
                  </div>
                  
                  {/* Details */}
                  <div className="flex-1 flex flex-col overflow-hidden">
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex flex-col overflow-hidden mt-1">
                        <h4 className="font-bold text-gray-200 text-sm line-clamp-2 leading-tight uppercase tracking-tight">{post.title}</h4>
                        {post.type === 'reel' && (
                          <div className="text-xs text-gray-400 mt-1.5 flex items-center gap-1">
                            <BarChart2 className="w-3 h-3 text-gray-500" />
                            <span>{(post.views || 0).toLocaleString()}</span>
                            <span className="text-[10px]">•</span>
                            <span>{formatRelativeTime(dateSrc)}</span>
                          </div>
                        )}
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-7 w-7 text-gray-500 hover:text-white shrink-0 -mt-1 -mr-1 cursor-pointer"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 bg-slate-900 border-gray-800 text-gray-300 z-[1400]">
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setVideoModal({ video: post, mode: 'analytics' }); }}>
                            <BarChart2 className="w-3.5 h-3.5 mr-2 text-[#F35F03]" /> View Analytics
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setVideoModal({ video: post, mode: 'edit' }); }}>
                            <Edit3 className="w-3.5 h-3.5 mr-2 text-blue-400" /> Edit Details
                          </DropdownMenuItem>
                          {post.status !== 'banned' && (
                            <>
                              <DropdownMenuSeparator className="bg-gray-800" />
                              {post.status !== 'published' && (
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleSetStatus(post, 'published'); }}>
                                  <Globe className="w-3.5 h-3.5 mr-2 text-emerald-400" /> Make Public
                                </DropdownMenuItem>
                              )}
                              {post.status !== 'private' && (
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleSetStatus(post, 'private'); }}>
                                  <Lock className="w-3.5 h-3.5 mr-2 text-amber-400" /> Make Private
                                </DropdownMenuItem>
                              )}
                              {post.status !== 'unpublished' && (
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleSetStatus(post, 'unpublished'); }}>
                                  <EyeOff className="w-3.5 h-3.5 mr-2 text-zinc-400" /> Unpublish
                                </DropdownMenuItem>
                              )}
                            </>
                          )}
                          <DropdownMenuSeparator className="bg-gray-800" />
                          <DropdownMenuItem 
                            onClick={(e) => { e.stopPropagation(); setDeleteTarget(post); }} 
                            className="text-red-500 focus:text-red-500 focus:bg-red-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete Video
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    
                    {/* Banned Alert */}
                    {post.status === 'banned' && (
                      <div className="mt-2 bg-red-500/10 border border-red-500/20 rounded-md p-2 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                          <div className="flex flex-col">
                            <span className="text-red-500 text-[11px] font-black uppercase tracking-widest">Banned by Admin</span>
                            <span className="text-red-400/80 text-[10px] line-clamp-2 mt-0.5">{post.ban_reason || 'Violation of Community Guidelines'}</span>
                          </div>
                        </div>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          onClick={(e) => { e.stopPropagation(); setAppealTarget(post); setAppealReason(''); }}
                          className="h-6 text-[10px] px-2 py-0 border-red-500/30 text-red-400 hover:bg-red-500/20 hover:text-red-300 shrink-0 uppercase tracking-wider font-bold cursor-pointer"
                        >
                          Appeal
                        </Button>
                      </div>
                    )}

                    {/* Stats Row */}
                    <div className="mt-auto pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-gray-400 font-medium">
                      {post.status !== 'banned' && (
                        <div className={`flex items-center gap-1 ${post.status === 'private' ? 'text-yellow-500' : post.status === 'unpublished' ? 'text-gray-500' : 'text-emerald-500'}`}>
                          <Eye className="w-3.5 h-3.5" /> <span className="uppercase font-bold tracking-wider">{post.status || 'published'}</span>
                        </div>
                      )}

                      <div className="flex items-center gap-1">
                        <Globe className="w-3.5 h-3.5" />
                        <span>{dateSrc ? new Date(dateSrc).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Recent'}</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <BarChart2 className="w-3.5 h-3.5" />
                        <span>{(post.views || 0).toLocaleString()}</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <ThumbsUp className="w-3.5 h-3.5" />
                        <span>{likesCount}</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{post.comments_count || 0}</span>
                      </div>

                      {post.type !== 'reel' && (
                        <div className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{post.watch_time || Math.floor((post.views || 0) * 0.05) || 0}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full bg-black flex flex-col text-white pb-16 relative">
      {/* Studio Header */}
      <div className="sticky top-0 z-20 bg-black/95 backdrop-blur-md border-b border-white/10 px-4 h-14 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
            title="Back to Hub"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setIsEditChannelOpen(true)}
            className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer"
            title="Edit Channel Profile"
          >
            <div className="w-9 h-9 rounded-full overflow-hidden bg-zinc-900 border border-white/15 group-hover:border-[#F35F03] transition-colors shrink-0">
              <img src={activeChannel.logo_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.id || 'creator'}`} alt="Channel Logo" className="w-full h-full object-cover" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-black text-white leading-tight flex items-center gap-1.5 uppercase tracking-wide truncate group-hover:text-[#F35F03] transition-colors">
                <span className="truncate">{activeChannel.name}</span>
                <Edit3 className="w-3 h-3 text-zinc-500 group-hover:text-[#F35F03] shrink-0" />
              </h1>
              <p className="text-[11px] text-zinc-400 font-medium truncate">
                {activeChannel.handle || `@${rawHandle}`}
              </p>
            </div>
          </button>
        </div>
        
        <div className="flex items-center gap-2 shrink-0">
          <button 
            type="button"
            onClick={() => setIsUploadOpen(true)}
            className="bg-[#F35F03] hover:bg-[#ff6e1a] text-black font-black uppercase text-xs tracking-wider h-9 px-3.5 rounded-xl shadow-[0_0_15px_rgba(243,95,3,0.25)] flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[3]" /> Upload
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
        {activeTab === 'dashboard' && (
          <div className="animate-in fade-in duration-500">
            <AnalyticsCharts posts={posts} followerCount={followerCount} />
          </div>
        )}

        {activeTab === 'video' && (
          <div className="animate-in fade-in duration-500">
            {renderTable('video')}
          </div>
        )}

        {activeTab === 'shorts' && (
          <div className="animate-in fade-in duration-500">
            {renderTable('reel')}
          </div>
        )}
      </div>

      {/* Studio Bottom Navigation */}
      <div className="fixed bottom-0 left-0 right-0 h-16 bg-black/95 backdrop-blur-md border-t border-white/10 flex items-center justify-around z-[1100] px-4">
        <button 
          onClick={() => { setActiveTab('dashboard'); setVideoModal({ video: null, mode: null }); setIsUploadOpen(false); setIsEditChannelOpen(false); }} 
          className={`flex flex-col items-center gap-1 px-4 py-2 rounded-xl transition-colors cursor-pointer ${activeTab === 'dashboard' ? 'text-[#F35F03]' : 'text-zinc-500 hover:text-zinc-300'}`}
        >
           <BarChart2 className="w-5 h-5" />
           <span className="text-[10px] font-bold uppercase tracking-wider">Dashboard</span>
        </button>
        <button 
          onClick={() => { setActiveTab('video'); setVideoModal({ video: null, mode: null }); setIsUploadOpen(false); setIsEditChannelOpen(false); }} 
          className={`flex flex-col items-center gap-1 px-4 py-2 rounded-xl transition-colors cursor-pointer ${activeTab === 'video' ? 'text-[#F35F03]' : 'text-zinc-500 hover:text-zinc-300'}`}
        >
           <Video className="w-5 h-5" />
           <span className="text-[10px] font-bold uppercase tracking-wider">Video</span>
        </button>
        <button 
          onClick={() => { setActiveTab('shorts'); setVideoModal({ video: null, mode: null }); setIsUploadOpen(false); setIsEditChannelOpen(false); }} 
          className={`flex flex-col items-center gap-1 px-4 py-2 rounded-xl transition-colors cursor-pointer ${activeTab === 'shorts' ? 'text-[#F35F03]' : 'text-zinc-500 hover:text-zinc-300'}`}
        >
           <Film className="w-5 h-5" />
           <span className="text-[10px] font-bold uppercase tracking-wider">Shorts</span>
        </button>
      </div>

      {/* Delete Video Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[1500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !isDeleting && setDeleteTarget(null)}>
          <div className="bg-zinc-950 border border-white/10 rounded-2xl w-full max-w-sm p-5 space-y-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-wide">Delete Video?</h3>
                <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-1">{deleteTarget.title}</p>
              </div>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              This will permanently remove the video and its comments. This action cannot be undone.
            </p>
            <div className="flex gap-2.5 pt-1">
              <Button variant="outline" disabled={isDeleting} onClick={() => setDeleteTarget(null)} className="flex-1 border-white/10 bg-zinc-900 text-zinc-300 hover:text-white rounded-xl text-xs font-bold cursor-pointer">
                Cancel
              </Button>
              <Button disabled={isDeleting} onClick={confirmDeletePost} className="flex-1 bg-red-600 hover:bg-red-500 text-white font-black uppercase text-xs tracking-wider rounded-xl cursor-pointer">
                {isDeleting ? 'Deleting...' : 'Delete'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Banned Video Appeal Modal */}
      {appealTarget && (
        <div className="fixed inset-0 z-[1500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !isSubmittingAppeal && setAppealTarget(null)}>
          <div className="bg-zinc-950 border border-white/10 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div>
              <h3 className="text-sm font-black text-white uppercase tracking-wide">Submit Ban Appeal</h3>
              <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-1">{appealTarget.title}</p>
            </div>
            <textarea
              value={appealReason}
              onChange={(e) => setAppealReason(e.target.value)}
              placeholder="Explain clearly why this video follows Community Guidelines..."
              className="w-full bg-black/60 border border-white/10 rounded-xl text-white focus:outline-none focus:border-[#F35F03] p-3 text-xs min-h-[100px] resize-none"
            />
            <div className="flex gap-2.5">
              <Button variant="outline" disabled={isSubmittingAppeal} onClick={() => setAppealTarget(null)} className="flex-1 border-white/10 bg-zinc-900 text-zinc-300 hover:text-white rounded-xl text-xs font-bold cursor-pointer">
                Cancel
              </Button>
              <Button disabled={isSubmittingAppeal || !appealReason.trim()} onClick={submitAppeal} className="flex-1 bg-[#F35F03] hover:bg-[#ff6e1a] text-black font-black uppercase text-xs tracking-wider rounded-xl cursor-pointer">
                {isSubmittingAppeal ? 'Submitting...' : 'Submit Appeal'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {isUploadOpen && (
        <MediaUploadModal 
          isOpen={isUploadOpen} 
          onClose={() => {
            setIsUploadOpen(false);
            setUploadInitialFile(null);
          }} 
          user={user}
          initialFile={uploadInitialFile}
          onUploadComplete={(uploadedChannel) => {
            setIsUploadOpen(false);
            setUploadInitialFile(null);
            if (uploadedChannel) {
              setChannel(uploadedChannel);
              onChannelUpdated?.(uploadedChannel);
            }
            setRefreshKey(prev => prev + 1);
          }}
        />
      )}

      {videoModal.video && (
        <VideoDetailModal 
          video={videoModal.video}
          user={user}
          initialMode={videoModal.mode}
          onClose={() => setVideoModal({ video: null, mode: null })}
          onSave={(updatedVideo) => {
            setPosts(posts.map(p => p.id === updatedVideo.id ? updatedVideo : p));
            setVideoModal({ video: null, mode: null });
          }}
        />
      )}

      {isEditChannelOpen && (
        <EditChannelModal 
          channel={activeChannel}
          onClose={() => setIsEditChannelOpen(false)}
          onSave={(updatedChannel) => {
            setChannel(updatedChannel);
            onChannelUpdated?.(updatedChannel);
            setIsEditChannelOpen(false);
          }}
        />
      )}
    </div>
  );
}
