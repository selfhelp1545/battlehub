import React, { useState, useRef } from 'react';
import { toast } from 'sonner';
import { CommunityPost } from '@/entities/CommunityPost';
import { Notification } from '@/entities/Notification';
import { Follower } from '@/api/entities';
import { uploadFileToAWS } from '@/utils/awsStorage';
import { compressImageForChat } from '@/utils/imageCompressor';
import { X, Image as ImageIcon, BarChart2, CheckSquare, Plus, Loader2, UploadCloud, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { containsProfanity } from '@/utils/profanityFilter';

const MAX_CAROUSEL_IMAGES = 10;

const POST_TYPES = [
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'image_poll', label: 'Image poll', icon: BarChart2 },
  { id: 'text_poll', label: 'Text poll', icon: BarChart2 },
  { id: 'quiz', label: 'Quiz', icon: CheckSquare },
];

export default function CreatePostModal({ isOpen, onClose, user, onPostCreated }) {
  const [text, setText] = useState('');
  const [postType, setPostType] = useState('text'); // default text, changes when clicking options
  
  // States for different types
  const [imageUrls, setImageUrls] = useState([]);
  const imageUrlsRef = useRef([]);
  imageUrlsRef.current = imageUrls;
  const [options, setOptions] = useState([{ text: '', image_url: '' }, { text: '', image_url: '' }]);
  const [correctAnswer, setCorrectAnswer] = useState(0); // for quiz

  const [loading, setLoading] = useState(false);
  const [activeUploads, setActiveUploads] = useState(0);
  const [mainUploads, setMainUploads] = useState([]); // [{ id, previewUrl, progress }]
  const [optionUploads, setOptionUploads] = useState({}); // { [idx]: { previewUrl, progress } }
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const fileInputRef = useRef(null);
  const previewTouchStartX = useRef(null);
  const uploadingImage = activeUploads > 0 || mainUploads.length > 0 || Object.keys(optionUploads).length > 0;

  if (!isOpen) return null;

  const resetState = () => {
    mainUploads.forEach((u) => { try { URL.revokeObjectURL(u.previewUrl); } catch {} });
    Object.values(optionUploads).forEach((u) => { try { URL.revokeObjectURL(u.previewUrl); } catch {} });
    setText('');
    setPostType('text');
    setImageUrls([]);
    setMainUploads([]);
    setOptionUploads({});
    setActiveUploads(0);
    setActivePreviewIdx(0);
    setOptions([{ text: '', image_url: '' }, { text: '', image_url: '' }]);
    setCorrectAnswer(0);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileUpload = async (file, onPercent) => {
    if (!file) return null;
    try {
      onPercent?.(8);
      const prepared = await compressImageForChat(file, 1600, 0.84);
      onPercent?.(18);
      const url = await uploadFileToAWS(prepared || file, (loaded, total) => {
        if (total > 0) {
          const pct = Math.min(99, Math.max(18, Math.round((loaded / total) * 100)));
          onPercent?.(pct);
        }
      });
      if (url) onPercent?.(100);
      return url;
    } catch (error) {
      toast.error("Error uploading image. Please try again.");
      return null;
    }
  };

  const handleMainImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = MAX_CAROUSEL_IMAGES - (imageUrls.length + mainUploads.length);
    if (remaining <= 0) {
      toast.error(`You can upload a maximum of ${MAX_CAROUSEL_IMAGES} images.`);
      return;
    }

    const selectedFiles = files.length > remaining ? files.slice(0, remaining) : files;
    if (files.length > remaining) {
      toast.error(`Only ${remaining} more photo${remaining === 1 ? '' : 's'} can be added (max ${MAX_CAROUSEL_IMAGES}).`);
    }

    setPostType('image');
    const batch = selectedFiles.map((file, i) => ({
      file,
      id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      previewUrl: URL.createObjectURL(file),
      progress: 5,
    }));

    setMainUploads(prev => [...prev, ...batch.map(({ id, previewUrl, progress }) => ({ id, previewUrl, progress }))]);
    setActiveUploads(c => c + batch.length);

    const results = await Promise.all(
      batch.map(async (item) => {
        try {
          return await handleFileUpload(item.file, (pct) => {
            setMainUploads(prev => prev.map(u => u.id === item.id ? { ...u, progress: pct } : u));
          });
        } finally {
          setMainUploads(prev => prev.filter(u => u.id !== item.id));
          try { URL.revokeObjectURL(item.previewUrl); } catch {}
          setActiveUploads(c => Math.max(0, c - 1));
        }
      })
    );

    const uploadedUrls = results.filter(Boolean);
    if (uploadedUrls.length > 0) {
      const nextFocusIdx = imageUrlsRef.current.length;
      setImageUrls(prev => [...prev, ...uploadedUrls]);
      setActivePreviewIdx(nextFocusIdx);
    } else if (imageUrlsRef.current.length === 0) {
      setPostType('text');
    }
  };

  const moveImage = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= imageUrls.length) return;
    setImageUrls(prev => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setActivePreviewIdx(toIdx);
  };

  const removeImageAt = (idx) => {
    const newUrls = imageUrls.filter((_, i) => i !== idx);
    setImageUrls(newUrls);
    if (newUrls.length === 0) {
      setActivePreviewIdx(0);
      if (mainUploads.length === 0) setPostType('text');
    } else if (activePreviewIdx >= newUrls.length) {
      setActivePreviewIdx(newUrls.length - 1);
    } else if (idx < activePreviewIdx) {
      setActivePreviewIdx(activePreviewIdx - 1);
    }
  };

  const handleOptionImageUpload = async (index, file) => {
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    setOptionUploads(prev => ({ ...prev, [index]: { previewUrl, progress: 5 } }));
    setActiveUploads(c => c + 1);
    try {
      const url = await handleFileUpload(file, (pct) => {
        setOptionUploads(prev => prev[index] ? { ...prev, [index]: { ...prev[index], progress: pct } } : prev);
      });
      if (url) {
        setOptions(prev => prev.map((opt, i) => i === index ? { ...opt, image_url: url } : opt));
      }
    } finally {
      setOptionUploads(prev => {
        const next = { ...prev };
        delete next[index];
        return next;
      });
      try { URL.revokeObjectURL(previewUrl); } catch {}
      setActiveUploads(c => Math.max(0, c - 1));
    }
  };

  const addOption = () => {
    if (options.length < 4) {
      setOptions([...options, { text: '', image_url: '' }]);
    }
  };

  const removeOption = (index) => {
    if (options.length > 2) {
      const newOptions = options.filter((_, i) => i !== index);
      setOptions(newOptions);
      if (correctAnswer >= newOptions.length) {
        setCorrectAnswer(newOptions.length - 1);
      }
    }
  };

  const updateOptionText = (index, value) => {
    const newOptions = [...options];
    newOptions[index].text = value;
    setOptions(newOptions);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) { toast.error("Please login to post"); return; }

    if (containsProfanity(text)) {
      toast.error("Inappropriate language detected in your post. Please modify your text.");
      return;
    }

    let hasProfaneOptions = false;
    options.forEach(opt => {
      if (containsProfanity(opt.text)) hasProfaneOptions = true;
    });

    if (hasProfaneOptions) {
      toast.error("Inappropriate language detected in your options. Please modify them.");
      return;
    }

    if (!text.trim() && (postType === 'text' || (postType === 'image' && imageUrls.length === 0))) return;

    // Validations
    if (postType.includes('poll') || postType === 'quiz') {
      const emptyOption = options.some(o => !o.text.trim() && !o.image_url);
      if (emptyOption) { toast.error("Please fill all poll options."); return; }
    }

    setLoading(true);
    try {
      const resolvedType = postType === 'image' && imageUrls.length === 0 ? 'text' : postType;
      const postData = {
        author_id: user.id,
        author_name: user.ign || user.full_name || 'Player',
        author_avatar: user.avatar_url || '',
        text: text.trim(),
        type: resolvedType,
        likes: [],
        dislikes: [],
        viewers: [],
        comments: [],
        comments_count: 0,
        created_date: new Date().toISOString()
      };

      if (resolvedType === 'image') {
        postData.image_url = imageUrls[0] || '';
        postData.options = imageUrls;
      } else if (resolvedType === 'text_poll' || resolvedType === 'image_poll' || resolvedType === 'quiz') {
        postData.options = options.map(o => ({ text: o.text.trim(), image_url: o.image_url }));
        postData.votes = {};
        if (postType === 'quiz') {
          postData.correct_answer_index = correctAnswer;
        }
      }

      const newPost = await CommunityPost.create(postData);
      toast.success("Post published!");
      if (onPostCreated) onPostCreated(newPost);
      handleClose();

      // Background follower notifications — never blocks modal close or feed update
      void (async () => {
        try {
          const friends = user.friends || [];
          const followersSnap = await Follower.filter({ following_id: user.id });
          const followerIds = (followersSnap || []).map(f => f.follower_id);
          const allToNotify = Array.from(new Set([...friends, ...followerIds])).filter(id => id && id !== user.id);
          if (allToNotify.length > 0) {
            await Promise.all(allToNotify.map(targetId =>
              Notification.create({
                recipient_id: targetId,
                title: 'New Community Post',
                message: `${user.ign || user.name || 'Someone you follow'} posted a new update.`,
                type: 'social',
                link: '/profile?tab=activity_feed',
                is_read: false,
                created_at: new Date().toISOString()
              }).catch(() => {})
            ));
          }
        } catch (notifyErr) {
          console.error("Failed to notify followers", notifyErr);
        }
      })();
    } catch (err) {
      console.error(err);
      toast.error("Failed to create post");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={handleClose} />
      
      <div className="relative bg-zinc-950 border border-white/[0.12] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold text-white">Create Post</h2>
          <button onClick={handleClose} className="text-zinc-400 hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 custom-scrollbar">
          {/* User Info */}
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-zinc-900 border border-white/10">
              <img 
                src={user?.avatar_url || `https://api.dicebear.com/6.x/bottts/svg?seed=${user?.id}`} 
                alt="Me" 
                className="w-full h-full object-cover" 
              />
            </div>
            <span className="font-bold text-zinc-200">{user?.ign || user?.full_name || 'Player'}</span>
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={postType === 'quiz' ? "Ask a question..." : "What's on your mind?"}
            className="w-full bg-transparent text-white placeholder:text-zinc-600 resize-none outline-none text-lg min-h-[100px]"
            autoFocus
          />

          {/* Type Specific Inputs */}
          {(imageUrls.length > 0 || mainUploads.length > 0) && postType === 'image' && (
            <div className="w-full mb-4 space-y-2.5">
              {mainUploads.length > 0 && (() => {
                const avgPct = Math.round(mainUploads.reduce((acc, u) => acc + u.progress, 0) / mainUploads.length);
                return (
                  <div data-testid="main-upload-progress-banner" className="bg-zinc-900/90 border border-white/10 rounded-xl px-3 py-2 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-[#F35F03]">Uploading {mainUploads.length} image{mainUploads.length > 1 ? 's' : ''}...</span>
                      <span className="text-white tabular-nums">{avgPct}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-zinc-950 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#F35F03] to-[#ff8533] rounded-full transition-all duration-150"
                        style={{ width: `${avgPct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
              {imageUrls.length > 0 && (
                <div
                  className="relative w-full h-56 sm:h-64 rounded-xl overflow-hidden bg-black border border-white/10 select-none"
                  onTouchStart={(e) => {
                    previewTouchStartX.current = e.touches?.[0]?.clientX ?? null;
                  }}
                  onTouchEnd={(e) => {
                    if (previewTouchStartX.current === null) return;
                    const endX = e.changedTouches?.[0]?.clientX ?? previewTouchStartX.current;
                    const delta = endX - previewTouchStartX.current;
                    previewTouchStartX.current = null;
                    if (Math.abs(delta) < 40) return;
                    if (delta < 0 && activePreviewIdx < imageUrls.length - 1) {
                      setActivePreviewIdx(activePreviewIdx + 1);
                    } else if (delta > 0 && activePreviewIdx > 0) {
                      setActivePreviewIdx(activePreviewIdx - 1);
                    }
                  }}
                >
                  <img
                    src={imageUrls[Math.min(activePreviewIdx, imageUrls.length - 1)]}
                    alt={`Preview ${activePreviewIdx + 1}`}
                    draggable={false}
                    className="w-full h-full object-cover"
                  />

                  <button
                    type="button"
                    onClick={() => removeImageAt(activePreviewIdx)}
                    title="Remove photo"
                    className="absolute top-2.5 left-2.5 bg-black/70 hover:bg-red-500 text-white rounded-full p-1.5 backdrop-blur-md border border-white/10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>

                  {imageUrls.length > 1 && (
                    <>
                      <div className="absolute top-2.5 right-2.5 bg-black/75 backdrop-blur-md text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-white/10">
                        {Math.min(activePreviewIdx, imageUrls.length - 1) + 1}/{imageUrls.length}
                      </div>
                      {activePreviewIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => setActivePreviewIdx(activePreviewIdx - 1)}
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center border border-white/15 backdrop-blur-sm transition-colors"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                      )}
                      {activePreviewIdx < imageUrls.length - 1 && (
                        <button
                          type="button"
                          onClick={() => setActivePreviewIdx(activePreviewIdx + 1)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center border border-white/15 backdrop-blur-sm transition-colors"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      )}
                      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 bg-black/45 px-2.5 py-1 rounded-full backdrop-blur-sm">
                        {imageUrls.map((_, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setActivePreviewIdx(idx)}
                            className={`rounded-full transition-all ${
                              idx === activePreviewIdx ? 'w-2 h-2 bg-[#F35F03]' : 'w-1.5 h-1.5 bg-white/50'
                            }`}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {imageUrls.map((url, idx) => {
                  const isSelected = idx === activePreviewIdx;
                  return (
                    <div
                      key={idx}
                      onClick={() => setActivePreviewIdx(idx)}
                      className={`relative w-16 h-16 bg-black rounded-lg overflow-hidden border shrink-0 cursor-pointer transition-all ${
                        isSelected ? 'border-[#F35F03] ring-2 ring-[#F35F03]/40' : 'border-white/15 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img src={url} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
                      <span className="absolute top-1 left-1 bg-black/75 text-white text-[9px] font-bold px-1 rounded">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeImageAt(idx);
                        }}
                        className="absolute top-1 right-1 bg-black/70 text-white rounded-full p-0.5 hover:bg-red-500 transition-colors"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                      {isSelected && imageUrls.length > 1 && (
                        <div className="absolute bottom-0 inset-x-0 bg-black/75 flex items-center justify-between px-1 py-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={(e) => { e.stopPropagation(); moveImage(idx, idx - 1); }}
                            className="text-white disabled:opacity-30 hover:text-[#F35F03]"
                            title="Move left"
                          >
                            <ChevronLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === imageUrls.length - 1}
                            onClick={(e) => { e.stopPropagation(); moveImage(idx, idx + 1); }}
                            className="text-white disabled:opacity-30 hover:text-[#F35F03]"
                            title="Move right"
                          >
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                
                {mainUploads.map((item) => (
                  <div
                    key={item.id}
                    data-testid="main-upload-slot-progress"
                    className="relative w-16 h-16 border border-[#F35F03]/40 bg-black rounded-lg overflow-hidden shrink-0"
                  >
                    <img src={item.previewUrl} alt="Uploading preview" className="w-full h-full object-cover opacity-50" />
                    <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center p-1.5">
                      <span className="text-[11px] font-bold text-white tabular-nums drop-shadow">{item.progress}%</span>
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-black/80">
                      <div
                        className="h-full bg-gradient-to-r from-[#F35F03] to-[#ff8533] transition-all duration-150"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  </div>
                ))}

                {(!postType || postType === 'text' || postType === 'image') && (imageUrls.length + mainUploads.length) < MAX_CAROUSEL_IMAGES && (
                  <label className="w-16 h-16 border border-dashed border-white/20 rounded-lg flex flex-col items-center justify-center hover:bg-zinc-900 cursor-pointer transition-colors text-zinc-400 hover:text-white shrink-0">
                    <Plus className="w-4 h-4 mb-0.5" />
                    <span className="text-[9px] font-semibold">{imageUrls.length + mainUploads.length}/{MAX_CAROUSEL_IMAGES}</span>
                    <input 
                      type="file" 
                      accept="image/*" 
                      multiple 
                      className="hidden" 
                      onChange={handleMainImageUpload} 
                    />
                  </label>
                )}
              </div>
              <p className="text-[11px] text-zinc-500">
                Select multiple photos at once or tap + to add up to {MAX_CAROUSEL_IMAGES} photos (swipeable carousel).
              </p>
            </div>
          )}

          {(postType === 'text_poll' || postType === 'quiz') && (
            <div className="space-y-3 mb-4">
              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  {postType === 'quiz' && (
                    <input 
                      type="radio" 
                      name="correct_answer" 
                      checked={correctAnswer === idx}
                      onChange={() => setCorrectAnswer(idx)}
                      className="w-5 h-5 accent-green-500"
                    />
                  )}
                  <div className="flex-1 relative">
                    <input
                      type="text"
                      value={opt.text}
                      onChange={(e) => updateOptionText(idx, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      className="w-full bg-zinc-900 border border-white/10 rounded-lg px-4 py-2.5 text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03]"
                    />
                  </div>
                  {options.length > 2 && (
                    <button type="button" onClick={() => removeOption(idx)} className="text-zinc-500 hover:text-red-500 p-2">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  )}
                </div>
              ))}
              {options.length < 4 && (
                <button type="button" onClick={addOption} className="text-[#F35F03] text-sm font-medium hover:underline p-2">
                  + Add Option
                </button>
              )}
            </div>
          )}

          {postType === 'image_poll' && (
            <div className="grid grid-cols-2 gap-3 mb-4">
              {options.map((opt, idx) => {
                const upState = optionUploads[idx];
                return (
                  <div key={idx} className="relative bg-zinc-900 border border-white/10 rounded-lg p-2 flex flex-col gap-2">
                    <div className="h-24 bg-black rounded flex items-center justify-center overflow-hidden relative">
                      {upState ? (
                        <div data-testid={`option-upload-progress-${idx}`} className="w-full h-full relative">
                          <img src={upState.previewUrl} className="w-full h-full object-cover opacity-50" alt={`Uploading ${idx}`} />
                          <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-1 px-2">
                            <span className="text-xs font-bold text-white tabular-nums drop-shadow">{upState.progress}%</span>
                            <div className="w-full h-1.5 bg-zinc-950/90 rounded-full overflow-hidden border border-white/10">
                              <div
                                className="h-full bg-gradient-to-r from-[#F35F03] to-[#ff8533] rounded-full transition-all duration-150"
                                style={{ width: `${upState.progress}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      ) : opt.image_url ? (
                        <img src={opt.image_url} className="w-full h-full object-cover" alt={`Opt ${idx}`} />
                      ) : (
                        <label className="cursor-pointer flex flex-col items-center justify-center text-zinc-500 hover:text-white w-full h-full">
                          <UploadCloud className="w-6 h-6 mb-1" />
                          <span className="text-xs">Upload</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) handleOptionImageUpload(idx, f);
                            }}
                          />
                        </label>
                      )}
                      {options.length > 2 && !upState && (
                        <button type="button" onClick={() => removeOption(idx)} className="absolute top-1 right-1 bg-black/50 text-white p-1 rounded hover:bg-red-500">
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={opt.text}
                      onChange={(e) => updateOptionText(idx, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      className="w-full bg-transparent border-b border-white/15 px-1 py-1 text-sm text-white focus:outline-none focus:border-[#F35F03]"
                    />
                  </div>
                );
              })}
              {options.length < 4 && (
                <div className="border border-dashed border-white/15 rounded-lg flex items-center justify-center h-[140px] hover:bg-zinc-900 cursor-pointer transition-colors" onClick={addOption}>
                  <Plus className="w-8 h-8 text-zinc-600" />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-white/[0.08] shrink-0">
          {/* Post Type Selectors */}
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <input type="file" accept="image/*" multiple className="hidden" ref={fileInputRef} onChange={handleMainImageUpload} />
            
            {POST_TYPES.map((type) => {
              const Icon = type.icon;
              const isActive = postType === type.id;
              return (
                <button
                  key={type.id}
                  type="button"
                  onClick={() => {
                    if (type.id === 'image') {
                      fileInputRef.current.click();
                    } else {
                      setPostType(type.id);
                      if (options.length < 2) setOptions([{ text: '', image_url: '' }, { text: '', image_url: '' }]);
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors border ${
                    isActive 
                      ? 'bg-[#F35F03]/15 text-[#F35F03] border-[#F35F03]/45' 
                      : 'bg-zinc-900 text-zinc-400 border-white/10 hover:bg-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {type.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-end">
            <button
              onClick={handleSubmit}
              disabled={loading || uploadingImage || (postType === 'image' ? imageUrls.length === 0 && !text.trim() : postType === 'text' ? !text.trim() : false)}
              className="bg-[#F35F03] hover:bg-[#d95302] disabled:opacity-50 disabled:cursor-not-allowed text-white px-6 py-2 rounded-full font-bold shadow-lg shadow-[#F35F03]/25 transition-all flex items-center justify-center min-w-[100px]"
            >
              {loading || uploadingImage ? <Loader2 className="w-5 h-5 animate-spin" /> : "Post"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
