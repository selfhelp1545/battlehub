import React, { useState } from 'react';
import { 
  Sheet, 
  SheetContent, 
  SheetHeader, 
  SheetTitle, 
  SheetTrigger,
  SheetClose
} from "@/components/ui/sheet";
import { User as UserIcon, Image as ImageIcon, MapPin, Hash, Quote, Save, Link2, Upload, Loader2, Shield, ChevronLeft, Gamepad2 } from 'lucide-react';
import { User, Squad } from '@/api/entities';
import { UploadFile } from '@/integrations/Core';

export default function ProfileSettingsDrawer({ children, user, open: controlledOpen, onOpenChange }) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (val) => {
    if (controlledOpen === undefined) setInternalOpen(val);
    onOpenChange?.(val);
  };
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);

  const PRESET_GAMES = ['FF', 'BGMI', 'Valorant'];
  const isCustomInitial = user?.game && !PRESET_GAMES.includes(user.game);
  const [selectedGameType, setSelectedGameType] = useState(isCustomInitial ? 'Other' : (user?.game || 'FF'));
  const [customGameName, setCustomGameName] = useState(isCustomInitial ? user.game : '');

  const [formData, setFormData] = useState({
    full_name: user?.full_name || '',
    avatar_url: user?.avatar_url || '',
    banner_url: user?.banner_url || '',
    ign: user?.ign || user?.full_name || '',
    game: user?.game || 'FF',
    game_id: user?.game_id || '',
    phone: user?.phone || '',
    bio: user?.bio || '',
    is_private: user?.is_private || false
  });

  // Always reset form to the latest user data when the drawer opens
  React.useEffect(() => {
    if (open && user) {
      const isCustom = user.game && !PRESET_GAMES.includes(user.game);
      setSelectedGameType(isCustom ? 'Other' : (user.game || 'FF'));
      setCustomGameName(isCustom ? user.game : '');
      setFormData({
        full_name: user.full_name || '',
        avatar_url: user.avatar_url || '',
        banner_url: user.banner_url || '',
        ign: user.ign || user.full_name || '',
        game: user.game || 'FF',
        game_id: user.game_id || '',
        phone: user.phone || '',
        bio: user.bio || '',
        social_link_1: user.social_link_1 || user.instagram_url || '',
        social_link_2: user.social_link_2 || user.youtube_url || '',
        is_private: user.is_private || false
      });
    }
  }, [open, user]);

  const handleGameTypeChange = (e) => {
    const val = e.target.value;
    setSelectedGameType(val);
    if (val === 'Other') {
      setFormData(prev => ({ ...prev, game: customGameName.trim() || 'Other' }));
    } else {
      setFormData(prev => ({ ...prev, game: val }));
    }
  };

  const handleCustomGameNameChange = (e) => {
    const val = e.target.value;
    setCustomGameName(val);
    setFormData(prev => ({ ...prev, game: val.trim() || 'Other' }));
  };

  const gameDisplayLabel = selectedGameType === 'Other'
    ? (customGameName.trim() || 'Game')
    : (selectedGameType === 'FF' ? 'FF' : selectedGameType);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleFileUpload = async (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (field === 'avatar_url') setUploadingAvatar(true);
    if (field === 'banner_url') setUploadingBanner(true);

    try {
      const { file_url } = await UploadFile({ file });
      setFormData(prev => ({ ...prev, [field]: file_url }));
    } catch (err) {
      alert("Upload failed. Please try again.");
    } finally {
      if (field === 'avatar_url') setUploadingAvatar(false);
      if (field === 'banner_url') setUploadingBanner(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const finalGame = selectedGameType === 'Other' 
        ? (customGameName.trim() || 'Other') 
        : selectedGameType;

      const dataToSave = {
        ...formData,
        game: finalGame
      };

      await User.updateMyUserData(dataToSave);
      if (dataToSave.banner_url) {
        try {
          const uId = user?.id || "me";
          localStorage.setItem(`bh_banner_${uId}`, dataToSave.banner_url);
          localStorage.setItem("bh_banner_me", dataToSave.banner_url);
          localStorage.setItem("bh_banner_current", dataToSave.banner_url);
          const c = localStorage.getItem("bh_cached_profile_v2");
          if (c) {
            const p = JSON.parse(c);
            p.banner_url = dataToSave.banner_url;
            localStorage.setItem("bh_cached_profile_v2", JSON.stringify(p));
          }
        } catch(e) {}
      }
      
      // If user is in a squad, sync the IGN/GameID in the Squad document's members array
      if (user?.squad_id) {
        try {
          const squadData = await Squad.getById(user.squad_id);
          if (squadData && squadData.members) {
            const updatedMembers = squadData.members.map(m => {
              if (m.uid === user.unique_id || m.uid === user.game_id || (user.id && m.id === user.id)) {
                return { ...m, ign: formData.ign };
              }
              return m;
            });
            await Squad.update(user.squad_id, { members: updatedMembers });
          }
        } catch (err) {
          console.error("Failed to sync squad IGN:", err);
        }
      }

      setOpen(false);
      // Reload page to reflect changes everywhere
      window.location.reload();
    } catch (error) {
      console.error("Save error:", error);
      alert("Failed to save changes.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {children}
      </SheetTrigger>
      
      <SheetContent 
        side="right" 
        className="w-full sm:w-[460px] sm:max-w-md bg-black border-l border-white/10 p-0 flex flex-col h-full overflow-hidden [&>button]:hidden shadow-2xl z-[600]"
      >
        {/* Standard Header Bar */}
        <div className="h-14 bg-black px-4 flex items-center gap-3 shrink-0 border-b border-white/10 select-none">
          <SheetClose asChild>
            <button 
              type="button"
              className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          </SheetClose>
          <SheetTitle className="text-base sm:text-lg font-black tracking-wider text-white uppercase truncate">
            Edit Profile
          </SheetTitle>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-zinc-800 [&::-webkit-scrollbar-thumb]:rounded-full">
          
          {/* Visuals Section */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-4 rounded-full bg-[#F35F03]" />
              <h4 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                <ImageIcon className="w-3.5 h-3.5 text-[#F35F03]" /> Visuals
              </h4>
            </div>
            
            <div className="space-y-6 pt-1">
              {/* Profile Picture (Centered Circle with Orange Upload Button) */}
              <div className="flex flex-col items-center justify-center py-2">
                <label 
                  htmlFor="profile-photo-upload"
                  className="relative group cursor-pointer block"
                >
                  <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-zinc-900 border-2 border-white/15 overflow-hidden flex items-center justify-center shadow-xl group-hover:border-[#F35F03] transition-all relative">
                    {formData.avatar_url ? (
                      <img 
                        src={formData.avatar_url} 
                        alt="Profile Picture" 
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" 
                      />
                    ) : (
                      <UserIcon className="w-12 h-12 text-zinc-600" />
                    )}

                    {uploadingAvatar && (
                      <div className="absolute inset-0 bg-black/75 flex items-center justify-center z-10 backdrop-blur-xs">
                        <Loader2 className="w-7 h-7 text-[#F35F03] animate-spin" />
                      </div>
                    )}
                  </div>

                  {/* Floating Orange Upload Button on bottom-right of circle */}
                  <div 
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#F35F03] group-hover:bg-[#ff761f] text-white flex items-center justify-center shadow-lg border-2 border-black transition-all group-active:scale-90 group-hover:scale-105 z-20 pointer-events-none"
                    title="Change Profile Picture"
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-white" />
                    )}
                  </div>

                  <input 
                    id="profile-photo-upload"
                    type="file" 
                    accept="image/*" 
                    className="hidden" 
                    onChange={(e) => handleFileUpload(e, 'avatar_url')} 
                  />
                </label>

                <span className="text-xs font-bold text-white uppercase tracking-wider mt-3">
                  Profile Picture
                </span>
                <span className="text-[10px] text-zinc-500 font-medium">
                  Tap to change photo
                </span>
              </div>

              {/* Banner Image */}
              <div className="space-y-2">
                <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">Banner Image</label>
                <div className="flex gap-3 items-center">
                  <div className="flex-1 h-20 bg-zinc-900 border border-white/10 rounded-2xl overflow-hidden flex items-center justify-center relative shadow-inner">
                    <img 
                      src={formData.banner_url || "https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=2070&auto=format&fit=crop"} 
                      alt="Banner" 
                      className="w-full h-full object-cover" 
                    />
                    {uploadingBanner && (
                      <div className="absolute inset-0 bg-black/75 flex items-center justify-center z-10 backdrop-blur-xs">
                        <Loader2 className="w-6 h-6 text-[#F35F03] animate-spin" />
                      </div>
                    )}
                  </div>
                  <label className="cursor-pointer shrink-0 w-11 h-11 bg-zinc-900 hover:bg-zinc-800 border border-white/10 hover:border-[#F35F03]/50 text-white rounded-xl transition-all flex items-center justify-center active:scale-95 shadow-md">
                    {uploadingBanner ? <Loader2 className="w-5 h-5 animate-spin text-[#F35F03]" /> : <Upload className="w-5 h-5" />}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFileUpload(e, 'banner_url')} />
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Basic Info Section */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-4 rounded-full bg-[#F35F03]" />
              <h4 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                <UserIcon className="w-3.5 h-3.5 text-[#F35F03]" /> Basic Info
              </h4>
            </div>
            
            <div className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">Your Name</label>
                <input 
                  type="text" 
                  name="full_name"
                  value={formData.full_name}
                  onChange={handleChange}
                  placeholder="Enter your real name"
                  className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">Game Name (IGN)</label>
                <input 
                  type="text" 
                  name="ign"
                  value={formData.ign}
                  onChange={handleChange}
                  placeholder="Enter your in-game name"
                  className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all"
                />
              </div>

              {/* Game & Dynamic Game ID Section */}
              <div className="space-y-3">
                <div className="flex gap-3">
                  <div className="space-y-1.5 flex-[0.7]">
                    <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider flex items-center gap-1">Game</label>
                    <select 
                      name="game"
                      value={selectedGameType}
                      onChange={handleGameTypeChange}
                      className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-[#F35F03] transition-all cursor-pointer"
                    >
                      <option value="FF" className="bg-zinc-900 text-white">Free Fire</option>
                      <option value="BGMI" className="bg-zinc-900 text-white">BGMI</option>
                      <option value="Valorant" className="bg-zinc-900 text-white">Valorant</option>
                      <option value="Other" className="bg-zinc-900 text-white">Other</option>
                    </select>
                  </div>

                  {/* If Standard Game: Game ID right next to it */}
                  {selectedGameType !== 'Other' && (
                    <div className="space-y-1.5 flex-1 animate-in fade-in duration-200">
                      <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider flex items-center gap-1 truncate">
                        <Hash className="w-3 h-3 text-[#F35F03] shrink-0" /> {gameDisplayLabel} ID
                      </label>
                      <input 
                        type="text" 
                        name="game_id"
                        value={formData.game_id}
                        onChange={handleChange}
                        placeholder={`Enter ${gameDisplayLabel} ID`}
                        className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all"
                      />
                    </div>
                  )}

                  {/* If Other: Game Name input right next to it */}
                  {selectedGameType === 'Other' && (
                    <div className="space-y-1.5 flex-1 animate-in fade-in duration-200">
                      <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider flex items-center gap-1">
                        <Gamepad2 className="w-3 h-3 text-[#F35F03] shrink-0" /> Game Name
                      </label>
                      <input 
                        type="text" 
                        value={customGameName}
                        onChange={handleCustomGameNameChange}
                        placeholder="e.g. CODM, Apex..."
                        className="w-full bg-zinc-900/90 border border-[#F35F03]/50 focus:border-[#F35F03] rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none transition-all shadow-sm"
                        autoFocus
                      />
                    </div>
                  )}
                </div>

                {/* If Other: Game ID takes full width underneath and dynamically displays the typed game name in label and placeholder */}
                {selectedGameType === 'Other' && (
                  <div className="space-y-1.5 animate-in fade-in duration-200">
                    <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider flex items-center gap-1">
                      <Hash className="w-3 h-3 text-[#F35F03] shrink-0" /> {gameDisplayLabel} ID
                    </label>
                    <input 
                      type="text" 
                      name="game_id"
                      value={formData.game_id}
                      onChange={handleChange}
                      placeholder={`Enter ${gameDisplayLabel} ID`}
                      className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">Phone Number</label>
                <input 
                  type="tel" 
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="+91"
                  className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all"
                />
              </div>
            </div>
          </div>

          {/* Bio & Social Section */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-4 rounded-full bg-[#F35F03]" />
              <h4 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Quote className="w-3.5 h-3.5 text-[#F35F03]" /> Personalization
              </h4>
            </div>
            
            <div className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">Bio / Status</label>
                <textarea 
                  name="bio"
                  value={formData.bio}
                  onChange={handleChange}
                  rows={3}
                  placeholder="Tell others about yourself..."
                  className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">Instagram / Social Link 1</label>
                <input 
                  type="url" 
                  name="social_link_1"
                  value={formData.social_link_1 || ''}
                  onChange={handleChange}
                  placeholder="https://instagram.com/username"
                  className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">YouTube / Social Link 2</label>
                <input 
                  type="url" 
                  name="social_link_2"
                  value={formData.social_link_2 || ''}
                  onChange={handleChange}
                  placeholder="https://youtube.com/@channel"
                  className="w-full bg-zinc-900/90 border border-white/10 hover:border-white/20 rounded-xl px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F35F03] transition-all"
                />
              </div>
            </div>
          </div>

          {/* Privacy & Account Section */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-4 rounded-full bg-[#F35F03]" />
              <h4 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-[#F35F03]" /> Privacy Settings
              </h4>
            </div>
            
            <div className="bg-zinc-950/80 border border-white/10 rounded-2xl p-4 flex items-center justify-between shadow-md">
              <div className="space-y-1 pr-4">
                <label className="text-sm text-white font-bold uppercase tracking-wider">Private Account</label>
                <p className="text-xs text-zinc-400">Hide your friends, followers, and following list from other users.</p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({ ...prev, is_private: !prev.is_private }))}
                className={`w-12 h-6 rounded-full transition-colors relative flex items-center shrink-0 cursor-pointer ${formData.is_private ? 'bg-[#F35F03]' : 'bg-zinc-800 border border-white/10'}`}
              >
                <span className={`w-4 h-4 bg-white rounded-full absolute transition-transform ${formData.is_private ? 'translate-x-7' : 'translate-x-1'}`} />
              </button>
            </div>
          </div>

        </div>

        {/* Action Footer */}
        <div className="p-4 sm:p-5 border-t border-white/10 bg-black flex gap-3 shrink-0">
          <button 
            type="button"
            onClick={() => setOpen(false)}
            className="flex-1 py-3 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-xl text-zinc-300 hover:text-white font-bold text-sm transition-all active:scale-95 cursor-pointer"
          >
            Cancel
          </button>
          <button 
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex-1 py-3 bg-[#F35F03] hover:bg-[#ff761f] disabled:opacity-50 disabled:cursor-not-allowed rounded-xl text-white font-black text-sm flex items-center justify-center gap-2 transition-all shadow-[0_4px_20px_rgba(243,95,3,0.35)] active:scale-95 cursor-pointer"
          >
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />} 
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
        
      </SheetContent>
    </Sheet>
  );
}
