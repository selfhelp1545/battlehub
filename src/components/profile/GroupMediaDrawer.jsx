import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { motion, AnimatePresence } from "framer-motion";
import { 
  ChevronLeft, 
  Image as ImageIcon, 
  Video, 
  FileText, 
  Loader2, 
  Link as LinkIcon, 
  X, 
  Play, 
  Download, 
  ExternalLink, 
  Copy, 
  Check, 
  RefreshCw 
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/lib/AuthContext";

function formatFileSize(bytes) {
  if (!bytes || isNaN(bytes)) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function formatDate(dateStr) {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return "";
  }
}

export default function GroupMediaDrawer({ group, isOpen, onClose }) {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState("media");
  const [mediaItems, setMediaItems] = useState([]);
  const [links, setLinks] = useState([]);
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mediaViewer, setMediaViewer] = useState(null);
  const [copiedLink, setCopiedLink] = useState(null);

  useEffect(() => {
    if (isOpen && group?.id) {
      loadMedia();
    }
  }, [isOpen, group?.id]);

  const loadMedia = async () => {
    if (!group?.id) return;
    setLoading(true);
    try {
      const { data: messages, error } = await supabase
        .from("group_chat_messages")
        .select("*")
        .eq("group_id", group.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Failed to load group messages", error);
        return;
      }

      const loadedMedia = [];
      const loadedLinks = [];
      const loadedDocs = [];

      const urlRegex = /((?:https?:\/\/|www\.)[^\s]+)/gi;
      const currentUserId = user?.id || user?.auth_id;

      const parseMediaString = (str) => {
        if (!str) return { url: "", name: "", size: 0 };
        const parts = str.split("::");
        return {
          url: parts[0] || "",
          name: parts[1] || "",
          size: parts[2] ? parseInt(parts[2], 10) : 0,
        };
      };

      (messages || []).forEach((data) => {
        if (data.is_deleted) return;

        // Skip messages cleared by this user
        if (data.cleared_by && Array.isArray(data.cleared_by) && currentUserId && data.cleared_by.includes(currentUserId)) {
          return;
        }

        const msgType = (data.message_type || "text").toLowerCase();
        const rawMsg = typeof data.message === "string" ? data.message : "";

        const isImage =
          msgType === "image" ||
          ((!msgType || msgType === "text") && /\.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(rawMsg));
        const isVideo =
          msgType === "video" ||
          ((!msgType || msgType === "text") && /\.(mp4|webm|mov|m4v)($|\?|::)/i.test(rawMsg));
        const isDoc =
          msgType === "document" ||
          msgType === "file" ||
          msgType === "pdf" ||
          ((!msgType || msgType === "text") && /\.(pdf|docx?|xlsx?|txt|zip|apk|rar)($|\?|::)/i.test(rawMsg));

        // 1. Process Media (Images & Videos)
        if (isImage || isVideo) {
          const parsed = parseMediaString(data.media_url || rawMsg);
          if (parsed.url && (parsed.url.startsWith("http://") || parsed.url.startsWith("https://"))) {
            loadedMedia.push({
              url: parsed.url,
              type: isVideo ? "video" : "image",
              name: data.file_name || parsed.name || (isVideo ? "Video" : "Image"),
              size: data.file_size || parsed.size,
              msgId: data.id,
              time: data.created_at || data.created_date,
              username: data.username || data.user_ign || "Member",
            });
          }
        }
        // 2. Process Documents
        else if (isDoc) {
          const parsed = parseMediaString(data.media_url || rawMsg);
          if (parsed.url && (parsed.url.startsWith("http://") || parsed.url.startsWith("https://"))) {
            let fallbackName = "Document";
            try {
              const urlParts = parsed.url.split("/");
              fallbackName = decodeURIComponent(urlParts[urlParts.length - 1].split("?")[0]) || "Document";
            } catch {}
            loadedDocs.push({
              url: parsed.url,
              type: "document",
              name: data.file_name || parsed.name || fallbackName,
              size: data.file_size || parsed.size || 0,
              msgId: data.id,
              time: data.created_at || data.created_date,
              username: data.username || data.user_ign || "Member",
            });
          }
        }

        // 3. Process Legacy or Structured Attachments
        if (data.attachments && Array.isArray(data.attachments)) {
          data.attachments.forEach((att) => {
            const attType = (att.type || "").toLowerCase();
            const attUrl = att.url || "";
            if (!attUrl) return;

            if (attType.startsWith("image") || attType.startsWith("video") || /\.(jpe?g|png|webp|gif|mp4|webm)($|\?)/i.test(attUrl)) {
              loadedMedia.push({
                url: attUrl,
                type: attType.startsWith("video") || /\.(mp4|webm)($|\?)/i.test(attUrl) ? "video" : "image",
                name: att.name || "Media",
                size: att.size || 0,
                msgId: data.id,
                time: data.created_at,
                username: data.username || data.user_ign || "Member",
              });
            } else {
              loadedDocs.push({
                url: attUrl,
                type: "document",
                name: att.name || "Document",
                size: att.size || 0,
                msgId: data.id,
                time: data.created_at,
                username: data.username || data.user_ign || "Member",
              });
            }
          });
        }

        // 4. Extract Web Links from regular text messages
        if (rawMsg && !isImage && !isVideo && !isDoc) {
          const matches = rawMsg.match(urlRegex);
          if (matches) {
            matches.forEach((m) => {
              let fullUrl = m.trim();
              if (!fullUrl.startsWith("http://") && !fullUrl.startsWith("https://")) {
                fullUrl = "https://" + fullUrl;
              }
              loadedLinks.push({
                url: fullUrl,
                displayUrl: m.trim(),
                msgId: data.id,
                time: data.created_at || data.created_date,
                username: data.username || data.user_ign || "Member",
              });
            });
          }
        }
      });

      setMediaItems(loadedMedia);
      setLinks(loadedLinks);
      setDocs(loadedDocs);
    } catch (e) {
      console.error("Failed to load media in GroupMediaDrawer", e);
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (url) => {
    navigator.clipboard?.writeText(url);
    setCopiedLink(url);
    setTimeout(() => {
      setCopiedLink(null);
    }, 2000);
  };

  return (
    <>
      <Sheet open={isOpen} onOpenChange={(val) => !val && onClose()}>
        <SheetContent
          side="right"
          hideClose
          overlayClassName="z-[640] bg-black/60 backdrop-blur-sm"
          className="fixed inset-y-0 right-0 z-[650] w-full sm:max-w-md bg-black border-l border-white/10 p-0 overflow-hidden flex flex-col shadow-2xl pointer-events-auto"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Media, Links, and Docs</SheetTitle>
          </SheetHeader>

          {/* Top Bar */}
          <div className="h-14 px-4 bg-zinc-950/95 backdrop-blur-md border-b border-white/10 sticky top-0 z-20 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="text-center">
              <h1 className="text-white font-bold text-base tracking-wide">Media, Links, and Docs</h1>
              <p className="text-[11px] text-zinc-400 truncate max-w-[200px]">{group?.name || "Group"}</p>
            </div>
            <button
              type="button"
              onClick={loadMedia}
              disabled={loading}
              title="Refresh"
              className="w-9 h-9 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 flex items-center justify-center transition-all active:scale-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-[#F35F03]" : ""}`} />
            </button>
          </div>

          {/* Tab Navigation */}
          <div className="flex bg-zinc-900/60 border-b border-white/10 shrink-0">
            <button
              type="button"
              className={`flex-1 py-3 text-xs font-bold border-b-2 transition-all uppercase tracking-wider ${
                activeTab === "media"
                  ? "border-[#F35F03] text-[#F35F03]"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
              onClick={() => setActiveTab("media")}
            >
              Media ({mediaItems.length})
            </button>
            <button
              type="button"
              className={`flex-1 py-3 text-xs font-bold border-b-2 transition-all uppercase tracking-wider ${
                activeTab === "links"
                  ? "border-[#F35F03] text-[#F35F03]"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
              onClick={() => setActiveTab("links")}
            >
              Links ({links.length})
            </button>
            <button
              type="button"
              className={`flex-1 py-3 text-xs font-bold border-b-2 transition-all uppercase tracking-wider ${
                activeTab === "docs"
                  ? "border-[#F35F03] text-[#F35F03]"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
              onClick={() => setActiveTab("docs")}
            >
              Docs ({docs.length})
            </button>
          </div>

          {/* Tab Contents */}
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
            {loading ? (
              <div className="h-full flex flex-col items-center justify-center py-20 gap-3">
                <Loader2 className="w-8 h-8 text-[#F35F03] animate-spin" />
                <span className="text-xs text-zinc-400">Loading files...</span>
              </div>
            ) : (
              <>
                {/* 1. MEDIA TAB */}
                {activeTab === "media" && (
                  <div>
                    {mediaItems.length === 0 ? (
                      <div className="text-center text-zinc-500 py-20 text-sm">
                        <ImageIcon className="w-12 h-12 mx-auto mb-3 opacity-20 text-zinc-400" />
                        <p className="font-medium text-zinc-400">No media shared yet</p>
                        <p className="text-xs text-zinc-600 mt-1">Photos and videos sent in this group will appear here.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        {mediaItems.map((item, idx) => (
                          <div
                            key={idx}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMediaViewer(item);
                            }}
                            className="aspect-square bg-zinc-900 rounded-xl overflow-hidden group relative cursor-pointer border border-white/5 hover:border-[#F35F03]/50 transition-all shadow-sm"
                          >
                            {item.type === "video" ? (
                              <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-950 relative">
                                <Video className="w-7 h-7 text-white/80" />
                                <span className="absolute bottom-1 right-1 bg-black/70 text-[10px] text-zinc-300 px-1 rounded">
                                  Video
                                </span>
                              </div>
                            ) : (
                              <img
                                src={item.url}
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                alt={item.name || "Media"}
                                loading="lazy"
                              />
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-1.5">
                              <span className="text-[10px] text-zinc-300 truncate w-full">{item.username}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 2. LINKS TAB */}
                {activeTab === "links" && (
                  <div className="space-y-2.5">
                    {links.length === 0 ? (
                      <div className="text-center text-zinc-500 py-20 text-sm">
                        <LinkIcon className="w-12 h-12 mx-auto mb-3 opacity-20 text-zinc-400" />
                        <p className="font-medium text-zinc-400">No links shared yet</p>
                        <p className="text-xs text-zinc-600 mt-1">Links sent in this group will appear here.</p>
                      </div>
                    ) : (
                      links.map((link, idx) => (
                        <div
                          key={idx}
                          className="bg-zinc-900/70 p-3 rounded-2xl border border-white/5 hover:border-white/15 flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="w-10 h-10 rounded-xl bg-zinc-800/80 border border-white/5 flex items-center justify-center shrink-0 text-[#F35F03]">
                            <LinkIcon className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm text-zinc-200 hover:text-[#F35F03] font-medium hover:underline truncate block"
                            >
                              {link.displayUrl || link.url}
                            </a>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-zinc-500">
                              <span>{link.username}</span>
                              {link.time && (
                                <>
                                  <span>•</span>
                                  <span>{formatDate(link.time)}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => copyToClipboard(link.url)}
                              title="Copy link"
                              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
                            >
                              {copiedLink === link.url ? (
                                <Check className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open link"
                              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* 3. DOCS TAB */}
                {activeTab === "docs" && (
                  <div className="space-y-2.5">
                    {docs.length === 0 ? (
                      <div className="text-center text-zinc-500 py-20 text-sm">
                        <FileText className="w-12 h-12 mx-auto mb-3 opacity-20 text-zinc-400" />
                        <p className="font-medium text-zinc-400">No documents shared yet</p>
                        <p className="text-xs text-zinc-600 mt-1">Files and documents sent in this group will appear here.</p>
                      </div>
                    ) : (
                      docs.map((doc, idx) => (
                        <div
                          key={idx}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMediaViewer(doc);
                          }}
                          className="bg-zinc-900/70 p-3.5 rounded-2xl border border-white/5 hover:border-white/15 flex items-center justify-between gap-3 group cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-3 overflow-hidden min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-zinc-800/80 border border-white/5 flex items-center justify-center shrink-0 text-[#F35F03]">
                              <FileText className="w-5 h-5" />
                            </div>
                            <div className="truncate">
                              <p className="text-sm font-semibold text-white truncate">{doc.name || "Document"}</p>
                              <div className="flex items-center gap-2 text-xs text-zinc-500 mt-0.5">
                                {doc.size ? <span>{formatFileSize(doc.size)}</span> : null}
                                <span>•</span>
                                <span>{doc.username}</span>
                                {doc.time && (
                                  <>
                                    <span>•</span>
                                    <span>{formatDate(doc.time)}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <a
                              href={doc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              download
                              onClick={(e) => e.stopPropagation()}
                              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
                              title="Download document"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            <a
                              href={doc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
                              title="Open in new tab"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Fullscreen Media Viewer */}
      {createPortal(
        <AnimatePresence>
          {mediaViewer && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[99999] bg-black/95 backdrop-blur-md flex items-center justify-center p-2 sm:p-6"
              onClick={() => setMediaViewer(null)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-4xl h-[92vh] bg-zinc-950 rounded-3xl overflow-hidden flex flex-col shadow-2xl border border-white/15 pointer-events-auto"
              >
                {/* Viewer Header */}
                <div className="p-3.5 px-5 border-b border-white/10 flex justify-between items-center bg-black/90 shrink-0">
                  <div className="truncate pr-4">
                    <h3 className="text-white font-bold text-sm tracking-wide truncate">
                      {mediaViewer.name ||
                        (mediaViewer.type === "video"
                          ? "Video Viewer"
                          : mediaViewer.type === "document"
                          ? "Document Viewer"
                          : "Image Viewer")}
                    </h3>
                    {mediaViewer.time && (
                      <p className="text-[11px] text-zinc-400">
                        {mediaViewer.username} • {formatDate(mediaViewer.time)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={mediaViewer.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      download
                      className="p-2 hover:bg-white/10 rounded-xl text-zinc-300 hover:text-white transition-colors"
                      title="Download file"
                    >
                      <Download className="w-4 h-4" />
                    </a>
                    <a
                      href={mediaViewer.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 hover:bg-white/10 rounded-xl text-zinc-300 hover:text-white transition-colors"
                      title="Open full resolution in new tab"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setMediaViewer(null)}
                      className="p-2 hover:bg-white/10 rounded-xl text-zinc-400 hover:text-white transition-colors"
                      title="Close"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Viewer Content */}
                <div className="w-full flex-1 bg-black flex items-center justify-center overflow-hidden relative">
                  {mediaViewer.type === "video" || /\.(mp4|webm|mov|m4v)($|\?)/i.test(mediaViewer.url) ? (
                    <video
                      src={mediaViewer.url}
                      controls
                      autoPlay
                      className="w-full h-full max-h-[80vh] object-contain"
                    />
                  ) : mediaViewer.type === "document" ||
                    /\.(pdf|docx?|xlsx?|txt|zip)($|\?)/i.test(mediaViewer.url) ? (
                    <iframe
                      src={
                        mediaViewer.url.toLowerCase().split("?")[0].endsWith(".pdf")
                          ? mediaViewer.url
                          : `https://docs.google.com/viewer?url=${encodeURIComponent(mediaViewer.url)}&embedded=true`
                      }
                      className="w-full h-full bg-white"
                      title="Document Viewer"
                    />
                  ) : (
                    <img
                      src={mediaViewer.url}
                      className="w-full h-full max-h-[80vh] object-contain select-none"
                      alt={mediaViewer.name || "Media"}
                    />
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
