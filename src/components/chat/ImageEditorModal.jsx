import React, { useState, useRef, useEffect } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { 
  X, Check, RotateCw, RotateCcw, FlipHorizontal, Crop, Sliders, Sparkles, 
  Pencil, Undo2, Send, Loader2, RefreshCw 
} from "lucide-react";
import { toast } from "sonner";

const FILTER_PRESETS = [
  { id: "normal", name: "Original", filter: "none" },
  { id: "vivid", name: "Vivid", filter: "saturate(1.6) contrast(1.15)" },
  { id: "warm", name: "Warm", filter: "sepia(0.35) saturate(1.3) hue-rotate(-15deg)" },
  { id: "cool", name: "Cool", filter: "hue-rotate(30deg) saturate(1.15) brightness(1.05)" },
  { id: "bw", name: "B&W", filter: "grayscale(1) contrast(1.3)" },
  { id: "film", name: "Film", filter: "sepia(0.5) contrast(0.9) brightness(1.1) saturate(1.1)" },
  { id: "cyber", name: "Cyber", filter: "hue-rotate(180deg) saturate(1.4)" }
];

const ASPECT_RATIOS = [
  { id: "free", name: "Free", ratio: null },
  { id: "1:1", name: "1:1", ratio: 1 },
  { id: "4:5", name: "4:5", ratio: 4 / 5 },
  { id: "16:9", name: "16:9", ratio: 16 / 9 }
];

const DOODLE_COLORS = [
  "#FFFFFF", "#F35F03", "#EF4444", "#EAB308", "#10B981", "#06B6D4", "#A855F7", "#EC4899"
];

const getDirectMediaUrl = (url) => {
  if (!url) return url;
  if (url.includes('d3chx8gzg76fvd.cloudfront.net')) {
    return url.replace('https://d3chx8gzg76fvd.cloudfront.net', 'https://battlehub-media-1784210469.s3.us-east-1.amazonaws.com');
  }
  return url;
};

export default function ImageEditorModal({
  isOpen,
  onClose,
  imageUrl,
  onSave
}) {
  const [activeTab, setActiveTab] = useState("crop"); // 'crop' | 'filter' | 'adjust' | 'draw'
  const [rotation, setRotation] = useState(0); // Monotonically increasing / decreasing degrees
  const [flipH, setFlipH] = useState(false);
  const [selectedAspect, setSelectedAspect] = useState("free");
  const [selectedFilter, setSelectedFilter] = useState("normal");
  const [brightness, setBrightness] = useState(0); // -50 to 50
  const [contrast, setContrast] = useState(0); // -50 to 50
  const [saturation, setSaturation] = useState(0); // -50 to 50
  const [saving, setSaving] = useState(false);

  // Crop Box state: { x: %, y: %, width: %, height: % }
  const [cropArea, setCropArea] = useState({ x: 0, y: 0, width: 100, height: 100 });
  const isDraggingCrop = useRef(null); // 'center' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w' | null
  const dragStartPos = useRef({ x: 0, y: 0, cropArea: null });

  // Drawing state
  const [doodleColor, setDoodleColor] = useState("#F35F03");
  const [brushSize, setBrushSize] = useState(6);
  const [drawingHistory, setDrawingHistory] = useState([]); // array of strokes

  const [displaySrc, setDisplaySrc] = useState(() => getDirectMediaUrl(imageUrl));
  const [imageLoading, setImageLoading] = useState(true);
  const [canvasDimensions, setCanvasDimensions] = useState({ width: 500, height: 500 });
  const activeBlobUrlRef = useRef(null);

  const imageContainerRef = useRef(null);
  const imageRef = useRef(null);
  const canvasRef = useRef(null);
  const isPointerDownDraw = useRef(false);
  const currentStroke = useRef([]);

  useEffect(() => {
    if (!isOpen || !imageUrl) return;
    handleReset();
    setImageLoading(true);

    let isMounted = true;
    const directUrl = getDirectMediaUrl(imageUrl);

    // If it's already a blob or data URL, use directly
    if (directUrl.startsWith('blob:') || directUrl.startsWith('data:')) {
      setDisplaySrc(directUrl);
      setImageLoading(false);
      return;
    }

    // Pre-fetch image as a Blob so all canvas operations and displays are 100% immune to CORS
    fetch(directUrl)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then(blob => {
        if (!isMounted) return;
        if (activeBlobUrlRef.current) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        }
        const bUrl = URL.createObjectURL(blob);
        activeBlobUrlRef.current = bUrl;
        setDisplaySrc(bUrl);
      })
      .catch(err => {
        console.warn("Direct blob fetch failed, falling back to direct URL:", err);
        if (isMounted) {
          setDisplaySrc(directUrl);
        }
      });

    return () => {
      isMounted = false;
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
    };
  }, [isOpen, imageUrl]);

  const handleImageLoad = () => {
    setImageLoading(false);
    if (imageRef.current) {
      const w = imageRef.current.clientWidth;
      const h = imageRef.current.clientHeight;
      if (w > 0 && h > 0) {
        setCanvasDimensions({ width: w, height: h });
      }
    }
  };

  const handleImageError = () => {
    setImageLoading(false);
    const fallback = getDirectMediaUrl(imageUrl);
    if (displaySrc !== fallback && displaySrc !== imageUrl) {
      setDisplaySrc(fallback || imageUrl);
    }
  };

  const handleReset = () => {
    setRotation(0);
    setFlipH(false);
    setSelectedAspect("free");
    setCropArea({ x: 0, y: 0, width: 100, height: 100 });
    setSelectedFilter("normal");
    setBrightness(0);
    setContrast(0);
    setSaturation(0);
    setDrawingHistory([]);
    currentStroke.current = [];
  };

  // Compute CSS filter string as single-line string without newlines
  const currentPreset = FILTER_PRESETS.find(f => f.id === selectedFilter) || FILTER_PRESETS[0];
  const filterParts = [];
  if (currentPreset.filter && currentPreset.filter !== 'none') {
    filterParts.push(currentPreset.filter);
  }
  if (brightness !== 0) {
    filterParts.push(`brightness(${1 + brightness / 100})`);
  }
  if (contrast !== 0) {
    filterParts.push(`contrast(${1 + contrast / 100})`);
  }
  if (saturation !== 0) {
    filterParts.push(`saturate(${1 + saturation / 100})`);
  }
  const filterStyle = filterParts.length > 0 ? filterParts.join(' ') : 'none';

  // Handle Aspect Ratio Click
  const handleSelectAspect = (aspectId) => {
    setSelectedAspect(aspectId);
    if (aspectId === "free") {
      return;
    }
    const preset = ASPECT_RATIOS.find(a => a.id === aspectId);
    if (!preset || !preset.ratio) return;
    const targetRatio = preset.ratio;

    const imgEl = imageRef.current;
    const imgW = imgEl?.clientWidth || 300;
    const imgH = imgEl?.clientHeight || 300;
    const currentImgRatio = imgW / imgH;

    let newWidth = 100;
    let newHeight = 100;
    if (currentImgRatio > targetRatio) {
      newHeight = 100;
      newWidth = (targetRatio / currentImgRatio) * 100;
    } else {
      newWidth = 100;
      newHeight = (currentImgRatio / targetRatio) * 100;
    }

    setCropArea({
      x: Math.max(0, (100 - newWidth) / 2),
      y: Math.max(0, (100 - newHeight) / 2),
      width: Math.min(100, newWidth),
      height: Math.min(100, newHeight)
    });
  };

  // Interactive Crop Drag Handlers
  const handleCropPointerDown = (handleType, e) => {
    e.stopPropagation();
    e.preventDefault();
    isDraggingCrop.current = handleType;
    dragStartPos.current = {
      x: e.clientX || e.touches?.[0]?.clientX || 0,
      y: e.clientY || e.touches?.[0]?.clientY || 0,
      cropArea: { ...cropArea }
    };
  };

  const handleContainerPointerMove = (e) => {
    if (activeTab === "draw") {
      handleDrawPointerMove(e);
      return;
    }

    if (!isDraggingCrop.current) return;
    const clientX = e.clientX || e.touches?.[0]?.clientX || 0;
    const clientY = e.clientY || e.touches?.[0]?.clientY || 0;
    const rect = imageContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const deltaXPercent = ((clientX - dragStartPos.current.x) / rect.width) * 100;
    const deltaYPercent = ((clientY - dragStartPos.current.y) / rect.height) * 100;
    const init = dragStartPos.current.cropArea;

    let { x, y, width, height } = init;
    const handle = isDraggingCrop.current;

    if (handle === "center") {
      x = Math.max(0, Math.min(100 - width, init.x + deltaXPercent));
      y = Math.max(0, Math.min(100 - height, init.y + deltaYPercent));
    } else {
      if (handle.includes("w")) {
        const newX = Math.max(0, Math.min(init.x + init.width - 10, init.x + deltaXPercent));
        width = init.width - (newX - init.x);
        x = newX;
      }
      if (handle.includes("e")) {
        width = Math.max(10, Math.min(100 - init.x, init.width + deltaXPercent));
      }
      if (handle.includes("n")) {
        const newY = Math.max(0, Math.min(init.y + init.height - 10, init.y + deltaYPercent));
        height = init.height - (newY - init.y);
        y = newY;
      }
      if (handle.includes("s")) {
        height = Math.max(10, Math.min(100 - init.y, init.height + deltaYPercent));
      }
    }

    setCropArea({ x, y, width, height });
  };

  const handleContainerPointerUp = () => {
    if (activeTab === "draw") {
      handleDrawPointerUp();
    }
    isDraggingCrop.current = null;
  };

  // Freehand Drawing Canvas
  const handleDrawPointerDown = (e) => {
    if (activeTab !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX || e.touches?.[0]?.clientX || 0;
    const clientY = e.clientY || e.touches?.[0]?.clientY || 0;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    isPointerDownDraw.current = true;
    currentStroke.current = [{ x, y, color: doodleColor, size: brushSize }];
    drawStroke(currentStroke.current);
  };

  const handleDrawPointerMove = (e) => {
    if (!isPointerDownDraw.current || activeTab !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX || e.touches?.[0]?.clientX || 0;
    const clientY = e.clientY || e.touches?.[0]?.clientY || 0;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const pt = { x, y, color: doodleColor, size: brushSize };
    currentStroke.current.push(pt);
    drawStroke(currentStroke.current);
  };

  const handleDrawPointerUp = () => {
    if (!isPointerDownDraw.current) return;
    isPointerDownDraw.current = false;
    if (currentStroke.current.length > 0) {
      setDrawingHistory(prev => [...prev, [...currentStroke.current]]);
      currentStroke.current = [];
    }
  };

  const drawStroke = (pts) => {
    const canvas = canvasRef.current;
    if (!canvas || pts.length < 2) return;
    const ctx = canvas.getContext("2d");
    ctx.strokeStyle = pts[0].color;
    ctx.lineWidth = pts[0].size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(pts[pts.length - 2].x, pts[pts.length - 2].y);
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
  };

  const redrawAllDoodles = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    drawingHistory.forEach(stroke => {
      if (stroke.length < 2) return;
      ctx.strokeStyle = stroke[0].color;
      ctx.lineWidth = stroke[0].size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) {
        ctx.lineTo(stroke[i].x, stroke[i].y);
      }
      ctx.stroke();
    });
  };

  useEffect(() => {
    redrawAllDoodles();
  }, [drawingHistory]);

  const handleUndoDoodle = () => {
    setDrawingHistory(prev => prev.slice(0, -1));
  };

  // Render & Export Final Edited Image
  const handleDoneAndSend = async () => {
    if (saving) return;
    setSaving(true);
    let tempBlobUrl = null;
    try {
      let sourceUrl = displaySrc || getDirectMediaUrl(imageUrl);

      // If not already a blob/data URL, try to fetch as blob to avoid canvas tainting
      if (!sourceUrl.startsWith('blob:') && !sourceUrl.startsWith('data:')) {
        try {
          const resp = await fetch(sourceUrl);
          if (resp.ok) {
            const b = await resp.blob();
            tempBlobUrl = URL.createObjectURL(b);
            sourceUrl = tempBlobUrl;
          }
        } catch (fetchErr) {
          console.warn("Could not pre-fetch image as blob for export:", fetchErr);
        }
      }

      const img = new Image();
      if (!sourceUrl.startsWith('blob:') && !sourceUrl.startsWith('data:')) {
        img.crossOrigin = "anonymous";
      }
      img.src = sourceUrl;

      if (!img.complete || img.naturalWidth === 0) {
        await new Promise((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => {
            if (imageRef.current && imageRef.current.naturalWidth > 0) {
              resolve();
            } else {
              reject(new Error("Image failed to load for export"));
            }
          };
        });
      }

      const loadedImg = (img.naturalWidth > 0) ? img : imageRef.current;
      const naturalW = loadedImg.naturalWidth || 1080;
      const naturalH = loadedImg.naturalHeight || 1080;

      // 2. Intermediate canvas for full rotation & filters
      const normRot = ((rotation % 360) + 360) % 360;
      const is90or270 = normRot === 90 || normRot === 270;
      const rotW = is90or270 ? naturalH : naturalW;
      const rotH = is90or270 ? naturalW : naturalH;

      const rotCanvas = document.createElement("canvas");
      rotCanvas.width = rotW;
      rotCanvas.height = rotH;
      const rotCtx = rotCanvas.getContext("2d");

      // Apply Filter
      if (filterStyle && filterStyle !== 'none') {
        rotCtx.filter = filterStyle;
      }

      rotCtx.translate(rotW / 2, rotH / 2);
      rotCtx.rotate((normRot * Math.PI) / 180);
      if (flipH) rotCtx.scale(-1, 1);
      rotCtx.drawImage(loadedImg, -naturalW / 2, -naturalH / 2, naturalW, naturalH);

      // Reset transform to draw overlay doodles at canvas scale
      rotCtx.setTransform(1, 0, 0, 1, 0, 0);

      // Draw overlay doodles if any
      const overlayCanvas = canvasRef.current;
      if (overlayCanvas && drawingHistory.length > 0) {
        rotCtx.drawImage(overlayCanvas, 0, 0, rotW, rotH);
      }

      // 3. Apply Crop
      const cropX = Math.max(0, Math.round((cropArea.x / 100) * rotW));
      const cropY = Math.max(0, Math.round((cropArea.y / 100) * rotH));
      const cropW = Math.max(10, Math.min(rotW - cropX, Math.round((cropArea.width / 100) * rotW)));
      const cropH = Math.max(10, Math.min(rotH - cropY, Math.round((cropArea.height / 100) * rotH)));

      const finalCanvas = document.createElement("canvas");
      finalCanvas.width = cropW;
      finalCanvas.height = cropH;
      const finalCtx = finalCanvas.getContext("2d");
      finalCtx.drawImage(rotCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

      const finalDataUrl = finalCanvas.toDataURL("image/jpeg", 0.95);
      if (onSave) {
        await onSave(finalDataUrl);
      }
    } catch (e) {
      console.error("Export error:", e);
      toast.error("Failed to export edited image");
    } finally {
      if (tempBlobUrl) {
        URL.revokeObjectURL(tempBlobUrl);
      }
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="] bg-[#090a0f] border-none text-white max-w-none w-screen h-[100dvh] m-0 p-0 rounded-none overflow-hidden [&>button]:hidden flex flex-col select-none">
        
        {/* Top Header Bar (No "Edit & Send" text) */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#11131a]/90 backdrop-blur-md border-b border-white/10 shrink-0 z-30">
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Empty Center Space */}
          <div className="flex-1" />

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-semibold text-gray-400 hover:text-white px-2.5 py-1.5 rounded-full hover:bg-white/10 transition-colors cursor-pointer"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={handleDoneAndSend}
              disabled={saving}
              className="h-9 px-4 rounded-full bg-[#F35F03] hover:bg-[#F35F03]/90 active:scale-95 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all shadow-lg shadow-orange-950/60 cursor-pointer disabled:opacity-50"
              title="Done"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[3]" /> Done
                </>
              )}
            </button>
          </div>
        </div>

        {/* Center Preview Stage */}
        <div 
          className="flex-1 relative overflow-hidden flex items-center justify-center p-3 sm:p-6 bg-black"
          onPointerMove={handleContainerPointerMove}
          onPointerUp={handleContainerPointerUp}
          onTouchMove={handleContainerPointerMove}
          onTouchEnd={handleContainerPointerUp}
        >
          <div 
            ref={imageContainerRef}
            className="relative max-w-full max-h-[62vh] flex items-center justify-center select-none"
          >
            {/* The image: original aspect ratio, strictly sharp uncropped corners */}
            <img
              ref={imageRef}
              src={displaySrc}
              alt="Edit Preview"
              onLoad={handleImageLoad}
              onError={handleImageError}
              style={{
                transform: `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1})`,
                filter: filterStyle,
                transition: "transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), filter 0.15s ease-out"
              }}
              className={`max-w-full max-h-[62vh] object-contain rounded-none select-none pointer-events-none shadow-2xl block ${imageLoading ? 'opacity-0' : 'opacity-100'}`}
            />

            {/* Spinner while loading */}
            {imageLoading && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <Loader2 className="w-8 h-8 text-[#F35F03] animate-spin" />
              </div>
            )}

            {/* Drawing overlay canvas */}
            <canvas
              ref={canvasRef}
              width={canvasDimensions.width}
              height={canvasDimensions.height}
              onPointerDown={handleDrawPointerDown}
              className={`absolute inset-0 w-full h-full pointer-events-${activeTab === "draw" ? "auto" : "none"} rounded-none`}
            />

            {/* Interactive Crop Box Overlay (when Crop tab is active) */}
            {activeTab === "crop" && (
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <div
                  style={{
                    left: `${cropArea.x}%`,
                    top: `${cropArea.y}%`,
                    width: `${cropArea.width}%`,
                    height: `${cropArea.height}%`,
                    boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.65)"
                  }}
                  className="absolute border border-white/90 pointer-events-auto touch-none cursor-move select-none"
                  onPointerDown={(e) => handleCropPointerDown("center", e)}
                  onTouchStart={(e) => handleCropPointerDown("center", e)}
                >
                  {/* Rule of Thirds Grid Lines */}
                  <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
                    <div className="border-r border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div />
                  </div>

                  {/* Top-Left Corner Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("nw", e)}
                    onTouchStart={(e) => handleCropPointerDown("nw", e)}
                    className="absolute -top-1 -left-1 w-5 h-5 border-t-3 border-l-3 border-white cursor-nwse-resize z-20"
                  />
                  {/* Top-Right Corner Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("ne", e)}
                    onTouchStart={(e) => handleCropPointerDown("ne", e)}
                    className="absolute -top-1 -right-1 w-5 h-5 border-t-3 border-r-3 border-white cursor-nesw-resize z-20"
                  />
                  {/* Bottom-Left Corner Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("sw", e)}
                    onTouchStart={(e) => handleCropPointerDown("sw", e)}
                    className="absolute -bottom-1 -left-1 w-5 h-5 border-b-3 border-l-3 border-white cursor-nesw-resize z-20"
                  />
                  {/* Bottom-Right Corner Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("se", e)}
                    onTouchStart={(e) => handleCropPointerDown("se", e)}
                    className="absolute -bottom-1 -right-1 w-5 h-5 border-b-3 border-r-3 border-white cursor-nwse-resize z-20"
                  />

                  {/* Top Edge Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("n", e)}
                    onTouchStart={(e) => handleCropPointerDown("n", e)}
                    className="absolute -top-1 left-1/2 -translate-x-1/2 w-8 h-2 border-t-3 border-white cursor-ns-resize z-20"
                  />
                  {/* Bottom Edge Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("s", e)}
                    onTouchStart={(e) => handleCropPointerDown("s", e)}
                    className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-8 h-2 border-b-3 border-white cursor-ns-resize z-20"
                  />
                  {/* Left Edge Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("w", e)}
                    onTouchStart={(e) => handleCropPointerDown("w", e)}
                    className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-8 border-l-3 border-white cursor-ew-resize z-20"
                  />
                  {/* Right Edge Handle */}
                  <div
                    onPointerDown={(e) => handleCropPointerDown("e", e)}
                    onTouchStart={(e) => handleCropPointerDown("e", e)}
                    className="absolute top-1/2 -right-1 -translate-y-1/2 w-2 h-8 border-r-3 border-white cursor-ew-resize z-20"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Editing Tool Bar & Controls */}
        <div className="bg-[#11131a] border-t border-white/10 p-3 pb-safe shrink-0 flex flex-col gap-3 z-30 shadow-2xl">
          
          {/* Active Tool Sub-Controls */}
          <div className="min-h-[68px] flex items-center justify-center">
            {activeTab === "crop" && (
              <div className="flex flex-col gap-2.5 max-w-md mx-auto w-full animate-in fade-in duration-200">
                <div className="flex items-center justify-center gap-2 sm:gap-3">
                  {/* Left Rotate (-90°) */}
                  <button
                    type="button"
                    onClick={() => setRotation(r => r - 90)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-xs text-white transition-all cursor-pointer"
                    title="Rotate -90°"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> -90°
                  </button>

                  {/* Right Rotate (+90° without reverse spin bug) */}
                  <button
                    type="button"
                    onClick={() => setRotation(r => r + 90)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-xs text-white transition-all cursor-pointer"
                    title="Rotate +90°"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> +90°
                  </button>

                  {/* Flip Horizontal */}
                  <button
                    type="button"
                    onClick={() => setFlipH(f => !f)}
                    className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs transition-all cursor-pointer ${
                      flipH ? 'bg-orange-500/20 border border-orange-500/40 text-orange-400' : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    <FlipHorizontal className="w-3.5 h-3.5" /> Flip
                  </button>
                </div>

                {/* Aspect Ratio Pills (Only "Free", "1:1", "4:5", "16:9") */}
                <div className="flex items-center justify-center gap-1.5 sm:gap-2 overflow-x-auto py-0.5">
                  {ASPECT_RATIOS.map(ar => (
                    <button
                      key={ar.id}
                      type="button"
                      onClick={() => handleSelectAspect(ar.id)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                        selectedAspect === ar.id 
                          ? 'bg-[#F35F03] text-white shadow-md' 
                          : 'bg-white/5 text-gray-400 hover:text-white'
                      }`}
                    >
                      {ar.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "filter" && (
              <div className="flex items-center justify-start sm:justify-center gap-2.5 overflow-x-auto py-1 max-w-xl mx-auto w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden animate-in fade-in duration-200">
                {FILTER_PRESETS.map(fp => (
                  <button
                    key={fp.id}
                    type="button"
                    onClick={() => setSelectedFilter(fp.id)}
                    className={`flex flex-col items-center gap-1 p-1 rounded-xl shrink-0 transition-all cursor-pointer ${
                      selectedFilter === fp.id ? 'ring-2 ring-[#F35F03] bg-orange-500/15' : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-lg overflow-hidden border border-white/20">
                      <img 
                        src={imageUrl} 
                        alt={fp.name} 
                        style={{ filter: fp.filter }} 
                        className="w-full h-full object-cover" 
                      />
                    </div>
                    <span className="text-[10px] font-medium text-gray-200">{fp.name}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Adjust Tab with White Progress Line and Orange Dot */}
            {activeTab === "adjust" && (
              <div className="flex flex-col gap-2 max-w-sm mx-auto w-full animate-in fade-in duration-200 px-2">
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[11px] text-gray-400 font-medium">
                    <span>Brightness</span>
                    <span className="font-mono text-orange-400">{brightness > 0 ? `+${brightness}` : brightness}</span>
                  </div>
                  <Slider 
                    min={-50} 
                    max={50} 
                    step={1} 
                    value={[brightness]} 
                    onValueChange={([val]) => setBrightness(val)}
                    className="[&_[data-radix-slider-track]]:bg-white/20 [&_[data-radix-slider-range]]:bg-white [&_[role=slider]]:bg-[#F35F03] [&_[role=slider]]:border-white"
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[11px] text-gray-400 font-medium">
                    <span>Contrast</span>
                    <span className="font-mono text-orange-400">{contrast > 0 ? `+${contrast}` : contrast}</span>
                  </div>
                  <Slider 
                    min={-50} 
                    max={50} 
                    step={1} 
                    value={[contrast]} 
                    onValueChange={([val]) => setContrast(val)}
                    className="[&_[data-radix-slider-track]]:bg-white/20 [&_[data-radix-slider-range]]:bg-white [&_[role=slider]]:bg-[#F35F03] [&_[role=slider]]:border-white"
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[11px] text-gray-400 font-medium">
                    <span>Saturation</span>
                    <span className="font-mono text-orange-400">{saturation > 0 ? `+${saturation}` : saturation}</span>
                  </div>
                  <Slider 
                    min={-50} 
                    max={50} 
                    step={1} 
                    value={[saturation]} 
                    onValueChange={([val]) => setSaturation(val)}
                    className="[&_[data-radix-slider-track]]:bg-white/20 [&_[data-radix-slider-range]]:bg-white [&_[role=slider]]:bg-[#F35F03] [&_[role=slider]]:border-white"
                  />
                </div>
              </div>
            )}

            {/* Draw Tab with Brush Size Slider */}
            {activeTab === "draw" && (
              <div className="flex flex-col gap-2.5 max-w-md mx-auto w-full animate-in fade-in duration-200 px-2">
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-medium text-gray-300 shrink-0">Brush Size:</span>
                  <Slider 
                    min={2} 
                    max={36} 
                    step={1} 
                    value={[brushSize]} 
                    onValueChange={([val]) => setBrushSize(val)}
                    className="flex-1 [&_[data-radix-slider-track]]:bg-white/20 [&_[data-radix-slider-range]]:bg-white [&_[role=slider]]:bg-[#F35F03] [&_[role=slider]]:border-white"
                  />
                  <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center shrink-0 border border-white/15">
                    <div 
                      className="rounded-full transition-all"
                      style={{
                        width: `${Math.min(Math.max(brushSize, 3), 20)}px`,
                        height: `${Math.min(Math.max(brushSize, 3), 20)}px`,
                        backgroundColor: doodleColor
                      }}
                    />
                  </div>
                  {drawingHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={handleUndoDoodle}
                      className="flex items-center gap-1 text-xs text-gray-300 hover:text-white px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 transition-colors cursor-pointer shrink-0"
                    >
                      <Undo2 className="w-3.5 h-3.5" /> Undo
                    </button>
                  )}
                </div>

                {/* Color Palette */}
                <div className="flex items-center justify-center gap-2.5 overflow-x-auto py-0.5">
                  {DOODLE_COLORS.map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDoodleColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-6 h-6 rounded-full transition-transform cursor-pointer shrink-0 ${
                        doodleColor === c ? 'scale-125 ring-2 ring-white ring-offset-2 ring-offset-black' : 'hover:scale-110'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Tabs Navigation */}
          <div className="flex items-center justify-around border-t border-white/5 pt-2 max-w-md mx-auto w-full">
            <button
              type="button"
              onClick={() => setActiveTab("crop")}
              className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all cursor-pointer ${
                activeTab === "crop" ? "text-orange-400 font-bold scale-105" : "text-gray-400 hover:text-white"
              }`}
            >
              <Crop className="w-5 h-5" />
              <span className="text-[10.5px]">Crop & Rotate</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("filter")}
              className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all cursor-pointer ${
                activeTab === "filter" ? "text-orange-400 font-bold scale-105" : "text-gray-400 hover:text-white"
              }`}
            >
              <Sparkles className="w-5 h-5" />
              <span className="text-[10.5px]">Filters</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("adjust")}
              className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all cursor-pointer ${
                activeTab === "adjust" ? "text-orange-400 font-bold scale-105" : "text-gray-400 hover:text-white"
              }`}
            >
              <Sliders className="w-5 h-5" />
              <span className="text-[10.5px]">Adjust</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("draw")}
              className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all cursor-pointer ${
                activeTab === "draw" ? "text-orange-400 font-bold scale-105" : "text-gray-400 hover:text-white"
              }`}
            >
              <Pencil className="w-5 h-5" />
              <span className="text-[10.5px]">Draw</span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
