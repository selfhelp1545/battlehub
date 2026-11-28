import React, { useState, useEffect, useRef } from "react";
import { User } from "@/api/entities";
import { UploadFile } from "@/integrations/Core";
import { toast } from "react-hot-toast";
import {
  Save, Upload, Loader2, Camera, X, Image as ImageIcon,
  User as UserIcon, FileText, Link2, Phone, Mail, Globe,
  MessageCircle, CheckCircle2, AlertCircle, Hash, Play
} from "lucide-react";

const FIELD_SECTIONS = [
  {
    title: "Organiser Identity",
    fields: [
      { key: "organiser_name", label: "Organiser / Brand Name", placeholder: "e.g. BattleHub Esports", icon: UserIcon, type: "text", maxLength: 40 },
      { key: "organiser_bio", label: "Bio / Tagline", placeholder: "Short description about your org...", icon: FileText, type: "textarea", maxLength: 200 },
    ]
  },
  {
    title: "Contact & Social",
    fields: [
      { key: "organiser_phone", label: "WhatsApp / Phone", placeholder: "+91 98765 43210", icon: Phone, type: "tel" },
      { key: "organiser_email", label: "Contact Email", placeholder: "contact@example.com", icon: Mail, type: "email" },
      { key: "organiser_website", label: "Website", placeholder: "https://yoursite.com", icon: Globe, type: "url" },
      { key: "organiser_instagram", label: "Instagram", placeholder: "https://instagram.com/yourpage", icon: Hash, type: "url" },
      { key: "organiser_youtube", label: "YouTube", placeholder: "https://youtube.com/@yourchannel", icon: Play, type: "url" },
      { key: "organiser_discord", label: "Discord / Telegram", placeholder: "https://discord.gg/invite", icon: MessageCircle, type: "url" },
    ]
  }
];

export default function OrganiserSettings({ currentUser, refreshData }) {
  const [formData, setFormData] = useState({});
  const [originalData, setOriginalData] = useState({});
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const logoInputRef = useRef(null);
  const bannerInputRef = useRef(null);

  useEffect(() => {
    if (currentUser) {
      const initial = {
        organiser_name: currentUser.organiser_name || currentUser.full_name || "",
        organiser_bio: currentUser.organiser_bio || "",
        organiser_logo: currentUser.organiser_logo || currentUser.avatar_url || "",
        organiser_banner: currentUser.organiser_banner || "",
        organiser_phone: currentUser.organiser_phone || currentUser.phone || "",
        organiser_email: currentUser.organiser_email || currentUser.email || "",
        organiser_website: currentUser.organiser_website || "",
        organiser_instagram: currentUser.organiser_instagram || "",
        organiser_youtube: currentUser.organiser_youtube || "",
        organiser_discord: currentUser.organiser_discord || "",
      };
      setFormData(initial);
      setOriginalData(initial);
    }
  }, [currentUser]);

  const hasChanges = JSON.stringify(formData) !== JSON.stringify(originalData);

  const handleChange = (key, value) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  const handleFileUpload = async (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith("image/")) {
      toast.error("Only image files are allowed");
      return;
    }

    // Validate size (5MB max)
    if (file.size > 5 * 1024 * 1024) {
      toast.error("File size must be under 5MB");
      return;
    }

    const setUploading = field === "organiser_logo" ? setUploadingLogo : setUploadingBanner;
    setUploading(true);

    try {
      const { file_url } = await UploadFile({ file });
      setFormData(prev => ({ ...prev, [field]: file_url }));
      toast.success(field === "organiser_logo" ? "Logo uploaded!" : "Banner uploaded!");
    } catch (err) {
      console.error("Upload error:", err);
      toast.error("Upload failed. Try again.");
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = (field) => {
    setFormData(prev => ({ ...prev, [field]: "" }));
  };

  const handleSave = async () => {
    if (!hasChanges) return;

    // Basic validation
    if (!formData.organiser_name?.trim()) {
      toast.error("Organiser name is required");
      return;
    }

    setSaving(true);
    try {
      await User.updateMyUserData(formData);
      setOriginalData({ ...formData });
      toast.success("Settings saved successfully!");
      if (refreshData) refreshData();
    } catch (err) {
      console.error("Save error:", err);
      toast.error("Failed to save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const isUploading = uploadingLogo || uploadingBanner;

  return (
    <div className="w-full max-w-2xl mx-auto space-y-6">

      {/* Banner Section */}
      <div className="relative rounded-2xl overflow-hidden bg-slate-800/50 border border-slate-700/50">
        {/* Banner Image */}
        <div
          className="relative w-full h-36 sm:h-48 bg-gradient-to-br from-slate-800 via-slate-700 to-slate-800 cursor-pointer group"
          onClick={() => bannerInputRef.current?.click()}
        >
          {formData.organiser_banner ? (
            <img
              src={formData.organiser_banner}
              alt="Banner"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-500">
              <ImageIcon className="w-8 h-8" />
              <span className="text-xs">Tap to add banner (1200×400 recommended)</span>
            </div>
          )}

          {/* Upload overlay */}
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            {uploadingBanner ? (
              <Loader2 className="w-8 h-8 text-white animate-spin" />
            ) : (
              <div className="flex flex-col items-center gap-1 text-white">
                <Camera className="w-6 h-6" />
                <span className="text-xs font-medium">Change Banner</span>
              </div>
            )}
          </div>

          {/* Remove banner button */}
          {formData.organiser_banner && !uploadingBanner && (
            <button
              onClick={(e) => { e.stopPropagation(); handleRemoveImage("organiser_banner"); }}
              className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 hover:bg-red-600/80 text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          <input
            ref={bannerInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFileUpload(e, "organiser_banner")}
          />
        </div>

        {/* Logo overlapping banner */}
        <div className="relative px-4 pb-4 -mt-12 sm:-mt-14 flex items-end gap-4">
          <div
            className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-xl border-4 border-slate-900 bg-slate-800 cursor-pointer group overflow-hidden shrink-0"
            onClick={() => logoInputRef.current?.click()}
          >
            {formData.organiser_logo ? (
              <img
                src={formData.organiser_logo}
                alt="Logo"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-slate-500">
                <UserIcon className="w-8 h-8" />
              </div>
            )}

            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              {uploadingLogo ? (
                <Loader2 className="w-5 h-5 text-white animate-spin" />
              ) : (
                <Camera className="w-5 h-5 text-white" />
              )}
            </div>

            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileUpload(e, "organiser_logo")}
            />
          </div>

          <div className="flex-1 min-w-0 pb-1">
            <p className="text-sm font-bold text-white truncate">
              {formData.organiser_name || "Your Organiser Name"}
            </p>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {formData.organiser_bio || "Add a tagline..."}
            </p>
          </div>
        </div>
      </div>

      {/* Form Sections */}
      {FIELD_SECTIONS.map((section) => (
        <div key={section.title}>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 px-1">
            {section.title}
          </h3>
          <div className="space-y-2">
            {section.fields.map((field) => {
              const Icon = field.icon;
              return (
                <div key={field.key} className="relative">
                  {field.type === "textarea" ? (
                    <div className="relative">
                      <div className="absolute top-3 left-3 text-slate-500">
                        <Icon className="w-4 h-4" />
                      </div>
                      <textarea
                        value={formData[field.key] || ""}
                        onChange={(e) => handleChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        maxLength={field.maxLength}
                        rows={3}
                        className="w-full bg-slate-800/60 border border-slate-700/50 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-orange-500/50 focus:ring-1 focus:ring-orange-500/20 resize-none transition-colors"
                      />
                      {field.maxLength && (
                        <span className="absolute bottom-2 right-3 text-[10px] text-slate-600">
                          {(formData[field.key] || "").length}/{field.maxLength}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="relative flex items-center">
                      <div className="absolute left-3 text-slate-500">
                        <Icon className="w-4 h-4" />
                      </div>
                      <input
                        type={field.type}
                        value={formData[field.key] || ""}
                        onChange={(e) => handleChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        maxLength={field.maxLength}
                        className="w-full bg-slate-800/60 border border-slate-700/50 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-orange-500/50 focus:ring-1 focus:ring-orange-500/20 transition-colors"
                      />
                      {field.maxLength && (
                        <span className="absolute right-3 text-[10px] text-slate-600">
                          {(formData[field.key] || "").length}/{field.maxLength}
                        </span>
                      )}
                    </div>
                  )}
                  <label className="absolute -top-2 left-8 text-[10px] font-semibold text-slate-500 bg-slate-900 px-1.5">
                    {field.label}
                  </label>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* Preview Card */}
      {formData.organiser_name && (
        <div>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 px-1">
            Preview — How players see you
          </h3>
          <div className="bg-slate-800/40 border border-slate-700/30 rounded-xl overflow-hidden">
            {formData.organiser_banner && (
              <div className="h-20 w-full">
                <img src={formData.organiser_banner} alt="" className="w-full h-full object-cover" />
              </div>
            )}
            <div className={`flex items-center gap-3 p-3 ${formData.organiser_banner ? "-mt-5 px-3" : ""}`}>
              <div className={`w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-slate-700 ${formData.organiser_banner ? "border-2 border-slate-800" : ""}`}>
                {formData.organiser_logo ? (
                  <img src={formData.organiser_logo} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-500">
                    <UserIcon className="w-5 h-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">{formData.organiser_name}</p>
                {formData.organiser_bio && (
                  <p className="text-[11px] text-slate-400 truncate">{formData.organiser_bio}</p>
                )}
              </div>
            </div>
            {(formData.organiser_instagram || formData.organiser_youtube || formData.organiser_discord) && (
              <div className="flex items-center gap-2 px-3 pb-3">
                {formData.organiser_instagram && (
                  <span className="text-[10px] text-pink-400 bg-pink-400/10 px-2 py-0.5 rounded-full">Instagram</span>
                )}
                {formData.organiser_youtube && (
                  <span className="text-[10px] text-red-400 bg-red-400/10 px-2 py-0.5 rounded-full">YouTube</span>
                )}
                {formData.organiser_discord && (
                  <span className="text-[10px] text-indigo-400 bg-indigo-400/10 px-2 py-0.5 rounded-full">Discord</span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Save Button */}
      <div className="sticky bottom-0 pt-3 pb-6 bg-gradient-to-t from-slate-950 via-slate-950/95 to-transparent -mx-4 px-4 sm:-mx-8 sm:px-8">
        <button
          onClick={handleSave}
          disabled={!hasChanges || saving || isUploading}
          className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl font-semibold text-sm transition-all ${
            hasChanges && !saving && !isUploading
              ? "bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white shadow-lg shadow-orange-600/20"
              : "bg-slate-800 text-slate-500 cursor-not-allowed"
          }`}
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Saving...
            </>
          ) : isUploading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Uploading...
            </>
          ) : hasChanges ? (
            <>
              <Save className="w-4 h-4" />
              Save Changes
            </>
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4" />
              All Saved
            </>
          )}
        </button>
      </div>
    </div>
  );
}
