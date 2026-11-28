import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Save, Camera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabaseClient';
import { UploadFile } from '@/api/integrations';
import { Notification } from '@/api/entities';
import { cacheInvalidateAll } from '@/lib/cache';
import { toast } from 'sonner';

export default function EditChannelModal({ channel, onClose, onSave }) {
  const [name, setName] = useState(channel?.name || '');
  const [handle, setHandle] = useState(channel?.handle || '');
  const [description, setDescription] = useState(channel?.description || '');
  const [logoPreview, setLogoPreview] = useState(channel?.logo_url || '');
  const [bannerPreview, setBannerPreview] = useState(channel?.banner_url || '');
  const [logoFile, setLogoFile] = useState(null);
  const [bannerFile, setBannerFile] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  const logoInputRef = useRef(null);
  const bannerInputRef = useRef(null);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setLogoFile(file);
      setLogoPreview(URL.createObjectURL(file));
    }
    if (e.target) e.target.value = '';
  };

  const handleBannerUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setBannerFile(file);
      setBannerPreview(URL.createObjectURL(file));
    }
    if (e.target) e.target.value = '';
  };

  const handleSave = async () => {
    if (!name.trim() || !handle.trim()) {
      toast.error("Required Fields Missing", {
        description: "Please enter a Channel Name and Handle."
      });
      return;
    }

    setIsSaving(true);
    try {
      let cleanHandle = handle.trim().toLowerCase().replace(/[^a-z0-9_@]/g, '');
      if (!cleanHandle.startsWith('@')) cleanHandle = '@' + cleanHandle;

      const [logoUpload, bannerUpload] = await Promise.all([
        logoFile ? UploadFile({ file: logoFile }) : Promise.resolve(null),
        bannerFile ? UploadFile({ file: bannerFile }) : Promise.resolve(null),
      ]);

      const resolvedLogoUrl = logoUpload?.file_url || channel?.logo_url || '';
      const resolvedBannerUrl = bannerUpload?.file_url || channel?.banner_url || '';
      const ownerId = channel?.owner_id || channel?.user_id;

      const updatedData = {
        name: name.trim(),
        handle: cleanHandle,
        description: description.trim(),
        logo_url: resolvedLogoUrl,
        banner_url: resolvedBannerUrl,
        updated_date: new Date().toISOString(),
      };

      let savedRow = { ...channel, ...updatedData };
      if (channel?.id) {
        const { data: updated, error: upErr } = await supabase
          .from('channels')
          .update(updatedData)
          .eq('id', channel.id)
          .select()
          .maybeSingle();

        if (upErr) {
          if (upErr.code === '23505' || String(upErr.message || '').toLowerCase().includes('handle')) {
            toast.error("Handle Already Taken", {
              description: `${cleanHandle} is already in use by another creator. Try a different handle.`
            });
            setIsSaving(false);
            return;
          }
          throw upErr;
        }
        if (updated) savedRow = updated;
      }

      // Keep author metadata synced on creator's published videos
      if (ownerId) {
        supabase
          .from('media_posts')
          .update({ author_name: updatedData.name, author_avatar: updatedData.logo_url })
          .or(`user_id.eq.${ownerId},author_id.eq.${ownerId}`)
          .then(() => {}, () => {});

        Notification.create({
          recipient_id: ownerId,
          title: "Channel Updated",
          message: "Your channel details have been saved.",
          type: "system",
          read: false
        }).catch(() => {});
      }

      cacheInvalidateAll();
      toast.success("Channel Updated", { description: "Changes synced across BattleHub." });
      onSave(savedRow);
    } catch (err) {
      console.error("Error updating channel:", err);
      toast.error("Update Failed", {
        description: err.message || "Failed to update channel. Try again."
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div 
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: "spring", damping: 25, stiffness: 200 }}
        className="fixed inset-0 z-[1200] bg-black flex flex-col overflow-hidden text-white"
      >
        <div className="flex items-center justify-between px-4 h-14 border-b border-white/10 bg-black/95 backdrop-blur-md shrink-0">
          <h2 className="text-sm font-black uppercase tracking-wider text-white">Edit Channel Profile</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-all cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pb-20">
          {/* Banner Edit */}
          <div 
            className="relative h-36 sm:h-48 bg-zinc-900 group cursor-pointer border-b border-white/10 overflow-hidden"
            onClick={() => bannerInputRef.current?.click()}
          >
            <img src={bannerPreview || 'https://images.unsplash.com/photo-1614680376593-902f74cf0d41?q=80&w=1000'} alt="Banner" className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white backdrop-blur-sm">
              <Camera className="w-6 h-6 mb-1 text-[#F35F03]" />
              <span className="text-xs font-bold uppercase tracking-wider">Change Banner</span>
            </div>
            <input type="file" ref={bannerInputRef} className="hidden" accept="image/*" onChange={handleBannerUpload} />
          </div>

          <div className="max-w-xl mx-auto px-4 sm:px-6 relative">
            {/* Logo Edit */}
            <div className="relative -mt-12 sm:-mt-14 mb-6 w-24 h-24">
              <div 
                className="w-full h-full bg-zinc-900 rounded-full border-4 border-black overflow-hidden relative group cursor-pointer ring-2 ring-white/10 hover:ring-[#F35F03] transition-all"
                onClick={() => logoInputRef.current?.click()}
              >
                <img src={logoPreview || 'https://api.dicebear.com/7.x/avataaars/svg?seed=creator'} alt="Logo" className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white">
                  <Camera className="w-5 h-5 text-white" />
                </div>
              </div>
              <input type="file" ref={logoInputRef} className="hidden" accept="image/*" onChange={handleLogoUpload} />
            </div>

            {/* Form Fields */}
            <div className="space-y-5 bg-zinc-950/80 border border-white/10 rounded-2xl p-5">
              <div>
                <Label className="text-zinc-400 text-[10px] font-black uppercase tracking-wider mb-2 block">Channel Name</Label>
                <Input 
                  value={name} 
                  onChange={(e) => setName(e.target.value)} 
                  className="bg-black/60 border-white/10 text-white focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 h-11 text-sm font-semibold rounded-xl"
                  placeholder="Your gaming alias"
                />
              </div>

              <div>
                <Label className="text-zinc-400 text-[10px] font-black uppercase tracking-wider mb-2 block">Channel Handle</Label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-black text-[#F35F03]">@</span>
                  <Input 
                    value={handle.replace(/^@/, '')} 
                    onChange={(e) => setHandle(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())} 
                    className="bg-black/60 border-white/10 text-white focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 h-11 pl-8 text-sm font-semibold rounded-xl"
                    placeholder="handle"
                  />
                </div>
              </div>

              <div>
                <Label className="text-zinc-400 text-[10px] font-black uppercase tracking-wider mb-2 block">Description / Bio</Label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-black/60 border border-white/10 rounded-xl text-white focus:outline-none focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 p-3 text-sm min-h-[100px] resize-none"
                  placeholder="Tell your viewers what your channel is about..."
                />
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-white/10 bg-black flex justify-end gap-3 shrink-0">
          <Button variant="ghost" onClick={onClose} className="text-zinc-400 hover:text-white cursor-pointer" disabled={isSaving}>Cancel</Button>
          <Button 
            onClick={handleSave} 
            disabled={isSaving}
            className="bg-[#F35F03] hover:bg-[#ff6e1a] text-black font-black uppercase text-xs tracking-wider px-6 h-11 rounded-xl shadow-[0_0_15px_rgba(243,95,3,0.25)] cursor-pointer"
          >
            {isSaving ? "Saving..." : <span className="flex items-center gap-1.5"><Save className="w-4 h-4 stroke-[2.5]" /> Save Channel</span>}
          </Button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
