import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Upload, Video, Image as ImageIcon, FileText, 
  CheckCircle2, ChevronRight, ChevronLeft, Globe, Lock, MessageSquare, EyeOff
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabaseClient';
import { Notification } from '@/api/entities';
import { MediaPost } from '@/entities/MediaPost';
import { UploadFile } from '@/api/integrations';
import { cacheInvalidateAll } from '@/lib/cache';
import { toast } from 'sonner';
import { useHideBottomNav } from '@/utils/bottomNavManager';

const STEPS = [
  { id: 1, title: 'Media' },
  { id: 2, title: 'Details' },
  { id: 3, title: 'Thumbnail' },
  { id: 4, title: 'Publish' }
];

const FALLBACK_THUMBNAIL = 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&q=80';

export default function MediaUploadModal({ isOpen, onClose, user, onUploadComplete, initialFile }) {
  useHideBottomNav(isOpen, 'media-upload-modal');
  const [step, setStep] = useState(initialFile ? 2 : 1);
  const [uploadType, setUploadType] = useState('video'); 
  const [file, setFile] = useState(initialFile || null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  
  const [thumbnailPreview, setThumbnailPreview] = useState('');
  const [thumbnailFile, setThumbnailFile] = useState(null);
  const [autoThumbnailFile, setAutoThumbnailFile] = useState(null);
  const [visibility, setVisibility] = useState('published');
  const [privateOptions, setPrivateOptions] = useState({ friends: false, followers: false });
  const [commentsEnabled, setCommentsEnabled] = useState(true);

  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [isSuccess, setIsSuccess] = useState(false);
  
  const [duration, setDuration] = useState(0);
  const isCancelledRef = useRef(false);
  const fileInputRef = useRef(null);
  const changeFileInputRef = useRef(null);
  const thumbInputRef = useRef(null);

  const parseVideoMetadata = (selectedFile) => {
    try {
      const objectUrl = URL.createObjectURL(selectedFile);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;

      const cleanup = () => {
        try { URL.revokeObjectURL(objectUrl); } catch {}
      };

      video.onloadedmetadata = () => {
        if (video.videoHeight > video.videoWidth) {
          setUploadType('reel');
        } else {
          setUploadType('video');
        }
        const dur = Number(video.duration) || 0;
        setDuration(dur);
        // Seek to ~1s (or mid-point for ultra-short clips) to generate a real JPEG frame thumbnail
        video.currentTime = Math.min(1.0, dur > 0 ? dur / 2 : 0.2);
      };

      video.onseeked = () => {
        try {
          const w = video.videoWidth || 640;
          const h = video.videoHeight || 360;
          const maxW = 720;
          const scale = w > maxW ? maxW / w : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(w * scale);
          canvas.height = Math.round(h * scale);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            canvas.toBlob((blob) => {
              if (blob) {
                const thumbFile = new File([blob], `thumb_${Date.now()}.jpg`, { type: 'image/jpeg' });
                setAutoThumbnailFile(thumbFile);
                setThumbnailPreview(prev => prev || URL.createObjectURL(blob));
              }
              cleanup();
            }, 'image/jpeg', 0.85);
            return;
          }
        } catch (capErr) {
          console.warn('Auto-thumbnail capture note:', capErr);
        }
        cleanup();
      };

      video.onerror = () => {
        console.warn('Could not parse video metadata');
        cleanup();
      };
      video.src = objectUrl;
    } catch (e) {
      console.warn('Error reading video object url:', e);
    }
  };

  useEffect(() => {
    if (initialFile) {
      setFile(initialFile);
      if (!title && initialFile.name) {
        setTitle(initialFile.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' '));
      }
      parseVideoMetadata(initialFile);
      setStep(2);
    }
  }, [initialFile]);

  const handleFileSelect = (e) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      const prevFileDefaultTitle = file?.name ? file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ') : '';
      if (!title || title === prevFileDefaultTitle) {
        setTitle(selectedFile.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' '));
      }
      setThumbnailPreview('');
      setThumbnailFile(null);
      setAutoThumbnailFile(null);
      setFile(selectedFile);
      parseVideoMetadata(selectedFile);
      setStep(2);
    }
    if (e.target) {
      e.target.value = '';
    }
  };

  const handleBack = () => {
    if (step === 1 || (step === 2 && initialFile)) {
      onClose();
    } else {
      setStep(step - 1);
    }
  };

  const handleCancelUpload = () => {
    isCancelledRef.current = true;
    setIsUploading(false);
    onClose();
  };

  const handleThumbnailUpload = (e) => {
    const thumbFile = e.target.files?.[0];
    if (thumbFile) {
      setThumbnailFile(thumbFile);
      setThumbnailPreview(URL.createObjectURL(thumbFile));
    }
    if (e.target) e.target.value = '';
  };

  const handleUpload = async () => {
    if (!file) {
      toast.error("No Video Selected", {
        description: "Please select a video file to upload."
      });
      setStep(1);
      return;
    }

    const finalTitle = (title || file.name || 'Untitled Video').trim();

    setIsUploading(true);
    setIsSuccess(false);
    isCancelledRef.current = false;
    setStep(5);
    setUploadedBytes(0);
    setTotalBytes(file.size || 0);
    setProgress(0);

    try {
      // 1. Upload Video + Thumbnail cleanly in parallel (Thumbnail -> Cloud URL, never base64)
      const thumbToUpload = thumbnailFile || autoThumbnailFile;
      const [uploadResult, thumbResult] = await Promise.all([
        UploadFile({
          file,
          onProgress: (loaded, total) => {
            if (isCancelledRef.current) return;
            setUploadedBytes(loaded);
            setTotalBytes(total);
            setProgress(Math.min(99, Math.round((loaded / (total || 1)) * 100)));
          }
        }),
        thumbToUpload ? UploadFile({ file: thumbToUpload }).catch(() => null) : Promise.resolve(null),
      ]);

      if (isCancelledRef.current) return;
      
      const videoUrl = uploadResult?.file_url;
      if (!videoUrl) {
        throw new Error("Could not retrieve uploaded video URL");
      }

      const finalThumbnailUrl = thumbResult?.file_url || FALLBACK_THUMBNAIL;
      setProgress(100);

      if (isCancelledRef.current) return;

      const userIds = Array.from(new Set([user?.id, user?.auth_id].filter(Boolean).map(String)));
      const channelOr = userIds.flatMap(id => [`owner_id.eq.${id}`, `user_id.eq.${id}`]).join(',');

      let author_name = user?.ign || user?.full_name || user?.name || "Creator";
      let author_avatar = user?.avatar_url || "";
      let author_role = user?.role || "user";
      let activeChannel = null;
      
      try {
        const { data: userChannels } = userIds.length > 0
          ? await supabase.from('channels').select('*').or(channelOr).limit(1)
          : { data: [] };

        if (userChannels && userChannels.length > 0) {
          activeChannel = userChannels[0];
          author_name = activeChannel.name || author_name;
          author_avatar = activeChannel.logo_url || author_avatar;
        } else if (user?.id) {
          const displayName = user?.ign || user?.full_name || user?.name || 'Creator';
          const avatarUrl = user?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.id || 'creator'}`;
          const baseHandle = displayName.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'creator';

          const newChannelData = {
            id: 'ch_' + Date.now() + Math.random().toString(36).slice(2, 6),
            owner_id: user.id,
            user_id: user.id,
            name: displayName,
            handle: `@${baseHandle}_${String(user.id).slice(-4).replace(/[^a-z0-9]/gi, '')}`,
            description: '',
            logo_url: avatarUrl,
            banner_url: 'https://images.unsplash.com/photo-1614680376593-902f74cf0d41?q=80&w=1000',
            is_verified: false,
            subscribers_count: 0,
            created_date: new Date().toISOString()
          };
          const { data: createdCh, error: chErr } = await supabase
            .from('channels')
            .insert([newChannelData])
            .select()
            .single();

          activeChannel = (!chErr && createdCh) ? createdCh : newChannelData;
          author_name = displayName;
          author_avatar = avatarUrl;
        }
      } catch (err) {
        console.warn("Failed to fetch/create channel details for post:", err);
      }

      const nowIso = new Date().toISOString();
      const newPostPayload = {
        id: 'post_' + Date.now() + Math.random().toString(36).slice(2, 7),
        user_id: user?.id || 'anonymous',
        author_id: user?.id || 'anonymous',
        channel_id: activeChannel?.id || null,
        author_name,
        author_avatar,
        author_role,
        type: uploadType,
        video_type: uploadType,
        title: finalTitle,
        description: description || '',
        tags: tags ? tags.split(',').map(t => t.trim()).filter(Boolean) : [],
        video_url: videoUrl,
        media_url: videoUrl,
        media_urls: [videoUrl],
        thumbnail_url: finalThumbnailUrl,
        duration: String(Math.round(duration || 0)),
        views: 0,
        likes: [],
        saves: [],
        watch_time: 0,
        shares: 0,
        comments_disabled: !commentsEnabled,
        status: visibility,
        visibility_settings: visibility === 'private' ? {
          friends: privateOptions.friends,
          followers: privateOptions.followers,
          public: false
        } : { public: visibility === 'published' },
        created_date: nowIso,
        created_at: nowIso
      };

      const { error: postErr } = await supabase
        .from('media_posts')
        .insert([newPostPayload])
        .select()
        .single();

      if (postErr) {
        console.warn("Supabase insert warning for media_posts:", postErr);
        await MediaPost.create(newPostPayload);
      }

      cacheInvalidateAll();

      if (user?.id) {
        Notification.create({
          recipient_id: user.id,
          title: "Upload Complete 🎉",
          message: `Your ${uploadType === 'reel' ? 'short' : 'video'} has been successfully published.`,
          type: "system",
          read: false
        }).catch(console.error);
      }

      setIsSuccess(true);
      toast.success(
        visibility === 'published' ? "Video Published! 🚀" : "Video Saved! 📂",
        {
          description: visibility === 'published'
            ? `"${finalTitle}" is now live on BattleHub.`
            : `"${finalTitle}" saved to your Creator Studio.`,
        }
      );

      setTimeout(() => {
        setIsUploading(false);
        setIsSuccess(false);
        onUploadComplete?.(activeChannel);
      }, 1200);

    } catch (err) {
      console.error("Error uploading video:", err);
      setIsUploading(false);
      setStep(4);
      toast.error("Upload Failed", {
        description: err.message || "Failed to upload video. Please check your network and try again."
      });
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <AnimatePresence>
      <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          className="bg-zinc-950 border border-white/10 rounded-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92dvh] shadow-2xl"
        >
          {/* Header */}
          <div className="p-4 border-b border-white/10 flex items-center justify-between bg-zinc-900/60">
            <div>
              <h2 className="text-base sm:text-lg font-black text-white uppercase tracking-wide">
                {isUploading ? 'Publishing Content...' : 'Upload Video'}
              </h2>
              <p className="text-[11px] text-zinc-400 font-medium">
                {isUploading ? 'Please do not close this window' : 'Share your videos & clips with the community'}
              </p>
            </div>
          </div>

          {/* Stepper UI */}
          {!isUploading && step <= 4 && (
            <div className="px-4 sm:px-6 py-3.5 bg-zinc-900/40 border-b border-white/5">
              <div className="flex items-center justify-between">
                {STEPS.map((s, idx) => (
                  <React.Fragment key={s.id}>
                    <div className="flex flex-col items-center gap-1.5">
                      <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center font-black text-xs transition-colors ${
                        step === s.id ? 'bg-white text-black shadow-md shadow-white/20' : 
                        step > s.id ? 'bg-[#F35F03] text-black shadow-sm shadow-[#F35F03]/20' : 
                        'bg-zinc-800 text-zinc-400'
                      }`}>
                        {step > s.id ? <CheckCircle2 className="w-4 h-4 text-black stroke-[2.5]" /> : s.id}
                      </div>
                      <span className={`text-[10px] sm:text-xs font-semibold ${step === s.id ? 'text-white' : step > s.id ? 'text-zinc-200' : 'text-zinc-500'}`}>
                        {s.title}
                      </span>
                    </div>
                    {idx < STEPS.length - 1 && (
                      <div className={`flex-1 h-0.5 mx-2 sm:mx-3 ${step > s.id ? 'bg-[#F35F03]' : 'bg-zinc-800'}`} />
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}

          <div className="p-4 sm:p-6 flex-1 overflow-y-auto">
            {/* STEP 1: SELECT FILE */}
            {step === 1 && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-black text-zinc-400 uppercase tracking-wider mb-2.5">
                    Select Format
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <button 
                      type="button"
                      onClick={() => setUploadType('video')}
                      className={`p-3.5 rounded-xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                        uploadType === 'video' 
                          ? 'bg-[#F35F03]/10 border-[#F35F03] text-[#F35F03]' 
                          : 'bg-zinc-900 border-white/10 text-zinc-400 hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <Video className="w-6 h-6" />
                      <span className="font-bold text-xs uppercase tracking-wide">Long Video</span>
                    </button>
                    <button 
                      type="button"
                      onClick={() => setUploadType('reel')}
                      className={`p-3.5 rounded-xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                        uploadType === 'reel' 
                          ? 'bg-[#F35F03]/10 border-[#F35F03] text-[#F35F03]' 
                          : 'bg-zinc-900 border-white/10 text-zinc-400 hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <FileText className="w-6 h-6" />
                      <span className="font-bold text-xs uppercase tracking-wide">Reel / Short</span>
                    </button>
                  </div>
                </div>

                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-white/15 hover:border-[#F35F03]/60 rounded-2xl p-8 sm:p-12 flex flex-col items-center justify-center text-center bg-zinc-900/50 hover:bg-zinc-900 transition-colors relative group cursor-pointer"
                >
                  <input 
                    ref={fileInputRef}
                    type="file" 
                    accept="video/*"
                    onChange={handleFileSelect}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
                    title="Select video file"
                  />
                  <div className="w-14 h-14 bg-[#F35F03] rounded-full flex items-center justify-center mb-3 group-hover:scale-105 transition-transform shadow-lg shadow-[#F35F03]/25">
                    <Upload className="w-7 h-7 text-black stroke-[2.5]" />
                  </div>
                  <h3 className="text-base sm:text-lg font-black text-white uppercase tracking-wide mb-1">
                    Select video to upload
                  </h3>
                  <p className="text-zinc-400 text-xs font-medium">
                    Tap anywhere to open device gallery or camera roll
                  </p>
                </div>
              </div>
            )}

            {/* STEP 2: DETAILS */}
            {step === 2 && (
              <div className="space-y-4">
                <div className="flex items-center gap-3 bg-zinc-900/80 p-3 rounded-xl border border-white/10">
                  <div className="w-14 h-14 bg-black rounded-lg flex items-center justify-center border border-white/10 overflow-hidden relative shrink-0">
                    <Video className="w-6 h-6 text-[#F35F03]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-white font-bold text-xs sm:text-sm truncate">{file?.name || 'Selected Video'}</h4>
                    <p className="text-zinc-400 text-[11px] font-medium mt-0.5">
                      {file?.size ? `${(file.size / (1024 * 1024)).toFixed(2)} MB` : ''} • {uploadType.toUpperCase()}
                    </p>
                  </div>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    type="button"
                    onClick={() => changeFileInputRef.current?.click()} 
                    className="text-[#F35F03] hover:text-[#ff6e1a] hover:bg-[#F35F03]/10 text-xs font-bold"
                  >
                    Change
                  </Button>
                  <input
                    ref={changeFileInputRef}
                    type="file"
                    accept="video/*"
                    onChange={handleFileSelect}
                    className="hidden"
                  />
                </div>

                <div className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-zinc-300 uppercase tracking-wider">
                      Title <span className="text-[#F35F03]">*</span>
                    </label>
                    <Input 
                      value={title}
                      onChange={e => setTitle(e.target.value)}
                      placeholder="Add a catchy title..."
                      className="bg-zinc-900 border-white/10 text-white h-11 focus:border-[#F35F03] rounded-xl text-sm"
                    />
                  </div>
                  
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-zinc-300 uppercase tracking-wider">Description</label>
                    <Textarea 
                      value={description}
                      onChange={e => setDescription(e.target.value)}
                      placeholder="Tell viewers about your video..."
                      className="bg-zinc-900 border-white/10 text-white min-h-[90px] focus:border-[#F35F03] rounded-xl text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-zinc-300 uppercase tracking-wider">Tags</label>
                    <Input 
                      value={tags}
                      onChange={e => setTags(e.target.value)}
                      placeholder="headshot, freefire, 1v4 (comma separated)"
                      className="bg-zinc-900 border-white/10 text-white h-11 focus:border-[#F35F03] rounded-xl text-sm"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: THUMBNAIL */}
            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-black text-white uppercase tracking-wider mb-1">Custom Thumbnail</h3>
                  <p className="text-xs text-zinc-400 mb-4">
                    Choose a photo or screenshot to display on feeds. (Optional)
                  </p>
                  
                  <div 
                    onClick={() => thumbInputRef.current?.click()}
                    className="border-2 border-dashed border-white/15 hover:border-[#F35F03]/60 rounded-xl aspect-video flex flex-col items-center justify-center bg-zinc-900/60 hover:bg-zinc-900 cursor-pointer transition-all relative overflow-hidden max-w-sm mx-auto group"
                  >
                    {thumbnailPreview ? (
                      <>
                        <img src={thumbnailPreview} alt="Thumbnail Preview" className="absolute inset-0 w-full h-full object-cover" />
                        <div className="absolute bottom-2 inset-x-2 bg-black/75 backdrop-blur-sm rounded-lg px-2.5 py-1 text-[10px] font-bold text-zinc-200 text-center">
                          {thumbnailFile ? 'Custom thumbnail selected (tap to change)' : 'Auto-captured from video (tap to replace)'}
                        </div>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-8 h-8 text-zinc-500 mb-2" />
                        <span className="text-xs text-zinc-300 font-bold uppercase tracking-wider">Upload Thumbnail</span>
                        <span className="text-[10px] text-zinc-500 mt-0.5">JPG, PNG up to 5MB</span>
                      </>
                    )}
                    <input 
                      type="file" 
                      ref={thumbInputRef} 
                      accept="image/*" 
                      className="hidden" 
                      onChange={handleThumbnailUpload} 
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 4: VISIBILITY & SETTINGS */}
            {step === 4 && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-sm font-black text-white uppercase tracking-wider mb-1">Visibility</h3>
                  <p className="text-xs text-zinc-400 mb-3">Choose who can view this content.</p>
                  
                  <div className="space-y-2.5">
                    <label className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                      visibility === 'published' ? 'border-[#F35F03] bg-[#F35F03]/10' : 'border-white/10 bg-zinc-900/70'
                    }`}>
                      <input 
                        type="radio" 
                        name="visibility" 
                        value="published" 
                        checked={visibility === 'published'} 
                        onChange={() => setVisibility('published')} 
                        className="mt-1 text-[#F35F03] focus:ring-[#F35F03]" 
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <Globe className="w-4 h-4 text-emerald-400" />
                          <span className="font-bold text-white text-xs uppercase tracking-wider">Public</span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">Everyone on BattleHub can watch and share.</p>
                      </div>
                    </label>

                    <label className={`flex flex-col gap-2.5 p-3.5 rounded-xl border cursor-pointer transition-all ${
                      visibility === 'private' ? 'border-[#F35F03] bg-[#F35F03]/10' : 'border-white/10 bg-zinc-900/70'
                    }`}>
                      <div className="flex items-start gap-3">
                        <input 
                          type="radio" 
                          name="visibility" 
                          value="private" 
                          checked={visibility === 'private'} 
                          onChange={() => setVisibility('private')} 
                          className="mt-1 text-[#F35F03] focus:ring-[#F35F03]" 
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <Lock className="w-4 h-4 text-yellow-500" />
                            <span className="font-bold text-white text-xs uppercase tracking-wider">Private</span>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-0.5">Hidden from public feed; visible in your Creator Studio.</p>
                        </div>
                      </div>
                      {visibility === 'private' && (
                        <div className="pl-7 pt-2 border-t border-white/10 flex flex-wrap gap-3">
                          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={privateOptions.friends}
                              onChange={(e) => setPrivateOptions(prev => ({ ...prev, friends: e.target.checked }))}
                              className="rounded border-white/20 accent-[#F35F03]"
                            />
                            Allow Friends
                          </label>
                          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={privateOptions.followers}
                              onChange={(e) => setPrivateOptions(prev => ({ ...prev, followers: e.target.checked }))}
                              className="rounded border-white/20 accent-[#F35F03]"
                            />
                            Allow Followers
                          </label>
                        </div>
                      )}
                    </label>

                    <label className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                      visibility === 'unpublished' ? 'border-[#F35F03] bg-[#F35F03]/10' : 'border-white/10 bg-zinc-900/70'
                    }`}>
                      <input 
                        type="radio" 
                        name="visibility" 
                        value="unpublished" 
                        checked={visibility === 'unpublished'} 
                        onChange={() => setVisibility('unpublished')} 
                        className="mt-1 text-[#F35F03] focus:ring-[#F35F03]" 
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <EyeOff className="w-4 h-4 text-zinc-400" />
                          <span className="font-bold text-white text-xs uppercase tracking-wider">Save as Draft (Unpublished)</span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">Save in Creator Studio and publish later when ready.</p>
                      </div>
                    </label>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between p-3.5 bg-zinc-900/70 border border-white/10 rounded-xl">
                    <div className="flex items-center gap-3">
                      <MessageSquare className="w-4 h-4 text-[#F35F03]" />
                      <div>
                        <span className="font-bold text-white text-xs uppercase tracking-wider block">Allow Comments</span>
                        <span className="text-[11px] text-zinc-400">Viewers can comment on your video</span>
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        className="sr-only peer" 
                        checked={commentsEnabled} 
                        onChange={(e) => setCommentsEnabled(e.target.checked)} 
                      />
                      <div className="w-11 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#F35F03]"></div>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 5: UPLOADING SCREEN */}
            {step === 5 && isUploading && (
              <div className="flex flex-col items-center justify-center py-8">
                <div className="w-28 h-28 mb-6 relative flex items-center justify-center">
                  {!isSuccess ? (
                    <>
                      <svg className="animate-spin w-full h-full text-zinc-800" viewBox="0 0 100 100">
                        <circle cx="50" cy="50" r="45" fill="none" strokeWidth="8" stroke="currentColor"/>
                        <circle 
                          cx="50" 
                          cy="50" 
                          r="45" 
                          fill="none" 
                          strokeWidth="8" 
                          stroke="#F35F03" 
                          strokeDasharray="283" 
                          strokeDashoffset={283 - (progress / 100) * 283} 
                          className="transition-all duration-300"
                        />
                      </svg>
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-white font-black text-xl">{progress}%</span>
                      </div>
                    </>
                  ) : (
                    <motion.div
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className="w-full h-full bg-[#F35F03] rounded-full flex items-center justify-center shadow-lg shadow-[#F35F03]/40"
                    >
                      <CheckCircle2 className="w-14 h-14 text-black stroke-[2.5]" />
                    </motion.div>
                  )}
                </div>

                <h3 className="text-xl font-black text-white uppercase tracking-wider mb-2">
                  {isSuccess ? 'Published Successfully!' : (progress === 100 ? 'Finalizing Video...' : 'Uploading Video...')}
                </h3>
                
                {!isSuccess && totalBytes > 0 && (
                  <div className="text-zinc-400 text-xs font-bold mb-2 flex items-center gap-1.5">
                    <span className={progress === 100 ? "text-[#F35F03]" : "text-white"}>
                      {(uploadedBytes / (1024 * 1024)).toFixed(2)} MB
                    </span> 
                    <span>/</span> 
                    <span>{(totalBytes / (1024 * 1024)).toFixed(2)} MB</span>
                  </div>
                )}

                <p className="text-zinc-400 text-xs text-center max-w-sm px-4">
                  {isSuccess 
                    ? 'Your content is now live on BattleHub.'
                    : (progress === 100 ? 'Upload finished. Saving video post to database...' : 'Please do not close or refresh this screen until complete.')}
                </p>

                {progress < 100 && (
                  <Button 
                    variant="outline" 
                    onClick={handleCancelUpload} 
                    className="mt-6 border-white/20 text-zinc-400 hover:text-white hover:bg-white/5 bg-transparent px-6 rounded-xl text-xs font-bold"
                  >
                    Cancel
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          {!isUploading && step <= 4 && (
            <div className="p-3.5 sm:p-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-white/10 flex justify-between items-center bg-zinc-900/60">
              <Button 
                variant="outline" 
                onClick={handleBack} 
                className="bg-transparent border-white/10 text-zinc-300 hover:bg-white/5 rounded-xl text-xs font-bold"
              >
                <ChevronLeft className="w-4 h-4 mr-1" /> Back
              </Button>
              
              {step < 4 ? (
                <Button 
                  onClick={() => setStep(step + 1)} 
                  disabled={(step === 1 && !file) || (step === 2 && !title)}
                  className="bg-[#F35F03] hover:bg-[#ff6e1a] text-black font-black uppercase text-xs tracking-wider px-6 rounded-xl active:scale-95 transition-all shadow-md shadow-[#F35F03]/20"
                >
                  Next <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              ) : (
                <Button 
                  onClick={handleUpload} 
                  className="bg-[#F35F03] hover:bg-[#ff6e1a] text-black font-black uppercase text-xs tracking-wider px-7 rounded-xl active:scale-95 transition-all shadow-lg shadow-[#F35F03]/30"
                >
                  Publish Content
                </Button>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
