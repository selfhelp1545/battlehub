import React, { useEffect, useRef, useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Flashlight, FlashlightOff, RefreshCw, AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const CustomScanner = forwardRef(function CustomScanner(
  { onScan, onError, onTorchChange, onCameraReady, showInternalControls = false },
  ref
) {
  const [qrcodeRegionId] = useState(() => `html5qr_${Math.random().toString(36).slice(2, 9)}`);
  const scannerRef = useRef(null);
  const scannedRef = useRef(false);
  
  const [isTorchOn, setIsTorchOn] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [currentCameraIndex, setCurrentCameraIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState(null);

  // Audio feedback & haptic vibration on successful QR detection
  const triggerScanFeedback = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0.18, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      }
    } catch (_) {}
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([40, 30, 40]);
      }
    } catch (_) {}
  };

  const handleScanSuccess = useCallback((decodedText) => {
    if (scannedRef.current) return;
    scannedRef.current = true;
    triggerScanFeedback();
    if (onScan) {
      onScan([{ rawValue: decodedText }]);
    }
  }, [onScan]);

  const toggleTorch = useCallback(async () => {
    try {
      const video = document.querySelector(`#${qrcodeRegionId} video`);
      const track = video?.srcObject?.getVideoTracks()?.[0];
      const nextState = !isTorchOn;

      if (track && track.applyConstraints) {
        await track.applyConstraints({
          advanced: [{ torch: nextState }]
        });
        setIsTorchOn(nextState);
        onTorchChange?.(nextState);
      } else if (scannerRef.current?.applyVideoConstraints) {
        await scannerRef.current.applyVideoConstraints({
          advanced: [{ torch: nextState }]
        });
        setIsTorchOn(nextState);
        onTorchChange?.(nextState);
      } else {
        toast.error("Flashlight not supported on this camera");
      }
    } catch (err) {
      console.warn("Torch failed:", err);
      toast.error("Flashlight unavailable or not supported");
    }
  }, [qrcodeRegionId, isTorchOn, onTorchChange]);

  const flipCamera = useCallback(async () => {
    if (!scannerRef.current || cameras.length <= 1) return;
    try {
      setIsLoading(true);
      if (scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
      const nextIdx = (currentCameraIndex + 1) % cameras.length;
      setCurrentCameraIndex(nextIdx);

      const scanConfig = {
        fps: 20,
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true
        }
      };

      await scannerRef.current.start(
        cameras[nextIdx].id,
        scanConfig,
        (decodedText) => handleScanSuccess(decodedText),
        () => {}
      );
      setIsLoading(false);
    } catch (err) {
      console.error("Flip camera failed:", err);
      setIsLoading(false);
    }
  }, [cameras, currentCameraIndex, handleScanSuccess]);

  useImperativeHandle(ref, () => ({
    toggleTorch,
    flipCamera,
    isTorchOn,
    camerasCount: cameras.length
  }), [toggleTorch, flipCamera, isTorchOn, cameras.length]);

  const startCamera = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    scannedRef.current = false;

    await new Promise(r => setTimeout(r, 100));
    const container = document.getElementById(qrcodeRegionId);
    if (!container) {
      setIsLoading(false);
      setErrorMessage("Scanner container not ready");
      return;
    }

    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch (_) {}
    }

    let html5QrCode = null;
    try {
      html5QrCode = new Html5Qrcode(qrcodeRegionId, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true
        },
        verbose: false
      });
      scannerRef.current = html5QrCode;
    } catch (initErr) {
      console.error("Html5Qrcode init error:", initErr);
      setIsLoading(false);
      setErrorMessage("Failed to initialize QR engine");
      return;
    }

    const scanConfig = {
      fps: 20,
      experimentalFeatures: {
        useBarCodeDetectorIfSupported: true
      }
    };

    try {
      let cameraList = [];
      try {
        cameraList = await Html5Qrcode.getCameras();
      } catch (e) {
        console.warn("Could not list hardware cameras:", e);
      }
      setCameras(cameraList || []);
      onCameraReady?.({ camerasCount: (cameraList || []).length });

      const backCam = cameraList.find(c => c.label && /back|rear|environment/i.test(c.label));
      let started = false;

      // 1. Try rear/back camera by device label first
      if (backCam) {
        try {
          await html5QrCode.start(
            backCam.id,
            scanConfig,
            (decodedText) => handleScanSuccess(decodedText),
            () => {}
          );
          started = true;
          setCurrentCameraIndex(cameraList.indexOf(backCam));
        } catch (e) {
          console.warn("Back camera by ID failed, falling back to facingMode:", e);
        }
      }

      // 2. Try facingMode: "environment" (standard mobile rear camera)
      if (!started) {
        try {
          await html5QrCode.start(
            { facingMode: "environment" },
            scanConfig,
            (decodedText) => handleScanSuccess(decodedText),
            () => {}
          );
          started = true;
        } catch (e) {
          console.warn("Environment facingMode failed, falling back to user facingMode:", e);
        }
      }

      // 3. Try facingMode: "user" (webcam or front camera)
      if (!started) {
        try {
          await html5QrCode.start(
            { facingMode: "user" },
            scanConfig,
            (decodedText) => handleScanSuccess(decodedText),
            () => {}
          );
          started = true;
        } catch (e) {
          console.warn("User facingMode failed:", e);
        }
      }

      // 4. Try first camera from enumerated camera list
      if (!started && cameraList.length > 0) {
        await html5QrCode.start(
          cameraList[0].id,
          scanConfig,
          (decodedText) => handleScanSuccess(decodedText),
          () => {}
        );
        started = true;
        setCurrentCameraIndex(0);
      }

      if (started) {
        setIsLoading(false);
        try {
          const video = document.querySelector(`#${qrcodeRegionId} video`);
          const track = video?.srcObject?.getVideoTracks()?.[0];
          if (track && track.applyConstraints) {
            track.applyConstraints({
              advanced: [
                { focusMode: 'continuous' },
                { exposureMode: 'continuous' }
              ]
            }).catch(() => {});
          }
        } catch (_) {}
      } else {
        throw new Error("Unable to start any camera stream");
      }
    } catch (finalErr) {
      console.error("Camera start failed:", finalErr);
      setIsLoading(false);
      setErrorMessage("Camera access denied or no camera found. Please allow camera permissions.");
      if (onError) onError(finalErr);
    }
  }, [qrcodeRegionId, handleScanSuccess, onError, onCameraReady]);

  useEffect(() => {
    startCamera();

    return () => {
      if (scannerRef.current) {
        try {
          if (scannerRef.current.isScanning) {
            scannerRef.current.stop().then(() => {
              scannerRef.current.clear();
            }).catch(() => {});
          } else {
            scannerRef.current.clear();
          }
        } catch (_) {}
      }
    };
  }, [startCamera]);

  return (
    <div className="w-full h-full relative bg-[#09090b] flex items-center justify-center overflow-hidden select-none">
      <div id={qrcodeRegionId} className="w-full h-full relative overflow-hidden" />

      {/* Loading State Overlay */}
      {isLoading && (
        <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center z-20 gap-2">
          <Loader2 className="w-7 h-7 text-[#F35F03] animate-spin" />
          <span className="text-[11px] text-zinc-300 font-medium tracking-wide">Starting Camera...</span>
        </div>
      )}

      {/* Error / Permission Blocked Overlay */}
      {errorMessage && !isLoading && (
        <div className="absolute inset-0 bg-black/95 flex flex-col items-center justify-center z-20 p-5 text-center gap-3">
          <AlertCircle className="w-8 h-8 text-amber-500" />
          <p className="text-xs text-zinc-300 leading-relaxed max-w-[240px]">{errorMessage}</p>
          <button
            type="button"
            onClick={startCamera}
            className="px-4 py-2 bg-[#F35F03] hover:bg-[#d95302] text-white rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Optional internal controls (hidden by default for ultra-clean UI) */}
      {showInternalControls && (
        <div className="absolute bottom-3 left-0 right-0 z-30 flex items-center justify-center gap-2 pointer-events-auto px-2">
          <button
            type="button"
            onClick={toggleTorch}
            className={`p-2.5 rounded-full transition-all active:scale-95 cursor-pointer ${
              isTorchOn 
                ? 'bg-[#F35F03] text-white shadow-lg' 
                : 'bg-black/70 hover:bg-black text-zinc-300 border border-white/20'
            }`}
            title="Torch"
          >
            {isTorchOn ? <FlashlightOff className="w-4 h-4" /> : <Flashlight className="w-4 h-4" />}
          </button>

          {cameras.length > 1 && (
            <button
              type="button"
              onClick={flipCamera}
              className="p-2.5 rounded-full bg-black/70 hover:bg-black text-zinc-300 border border-white/20 active:scale-95 cursor-pointer"
              title="Flip"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      <style>{`
        #${qrcodeRegionId},
        #${qrcodeRegionId}__scan_region,
        #${qrcodeRegionId} > div {
          width: 100% !important;
          height: 100% !important;
          position: absolute !important;
          inset: 0 !important;
          overflow: hidden !important;
          border-radius: 1.5rem !important;
        }
        #${qrcodeRegionId} video {
          object-fit: cover !important;
          width: 100% !important;
          height: 100% !important;
          border-radius: 1.5rem !important;
          display: block !important;
        }
        #${qrcodeRegionId} #qr-shaded-region {
          display: none !important;
        }
        #${qrcodeRegionId}__header_message {
          display: none !important;
        }
        #${qrcodeRegionId} img {
          display: none !important;
        }
      `}</style>
    </div>
  );
});

export default CustomScanner;
