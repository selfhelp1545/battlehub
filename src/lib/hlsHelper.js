import Hls from 'hls.js';

/**
 * Shared bandwidth-aware video source & HLS (.m3u8) attachment helper.
 * Ensures Bunny Stream HLS plays seamlessly across Chrome, Edge, Android WebView & iOS Safari,
 * caps resolution to player dimensions, and keeps forward buffer lean to save CDN bandwidth.
 */
export function attachVideoSource(videoEl, src, {
  isReel = false,
  isPreload = false,
  autoPlay = false,
  onLevelsReady = null,
  onError = null,
} = {}) {
  if (!videoEl || !src || typeof src !== 'string') {
    return { destroy: () => {}, setQuality: () => {}, setPreloadMode: () => {} };
  }

  let hls = null;
  let destroyed = false;
  const isHlsSource = src.includes('.m3u8');

  const safePlay = () => {
    if (!destroyed && autoPlay) {
      videoEl.play().catch(() => {});
    }
  };

  if (isHlsSource && Hls.isSupported()) {
    hls = new Hls({
      startLevel: -1, // Automatic bandwidth estimation
      capLevelToPlayerSize: true,
      maxBufferLength: isPreload ? 5 : (isReel ? 12 : 18),
      maxMaxBufferLength: isPreload ? 10 : (isReel ? 22 : 36),
      maxBufferSize: isPreload ? 6 * 1000 * 1000 : (isReel ? 20 * 1000 * 1000 : 40 * 1000 * 1000),
      enableWorker: true,
      lowLatencyMode: false,
      backBufferLength: isReel ? 5 : 15,
    });

    hls.loadSource(src);
    hls.attachMedia(videoEl);

    hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
      if (destroyed) return;
      if (typeof onLevelsReady === 'function' && Array.isArray(data?.levels)) {
        const heights = Array.from(
          new Set(data.levels.map(l => Number(l.height)).filter(Boolean))
        ).sort((a, b) => b - a);
        onLevelsReady(heights, hls.levels);
      }
      safePlay();
    });

    hls.on(Hls.Events.ERROR, (_evt, data) => {
      if (destroyed || !data?.fatal) return;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        try { hls.startLoad(); return; } catch (_) {}
      } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        try { hls.recoverMediaError(); return; } catch (_) {}
      }
      if (typeof onError === 'function') onError(data);
    });
  } else if (isHlsSource && videoEl.canPlayType('application/vnd.apple.mpegurl')) {
    videoEl.src = src;
    if (isPreload) {
      videoEl.preload = 'auto';
      try { videoEl.load(); } catch (_) {}
    }
    const onMeta = () => safePlay();
    videoEl.addEventListener('loadedmetadata', onMeta, { once: true });
  } else {
    videoEl.src = src;
    if (isPreload) {
      videoEl.preload = 'auto';
      try { videoEl.load(); } catch (_) {}
    }
    safePlay();
  }

  return {
    setPreloadMode: (preloadOnly) => {
      if (destroyed) return;
      if (hls?.config) {
        hls.config.maxBufferLength = preloadOnly ? 5 : (isReel ? 12 : 18);
        hls.config.maxMaxBufferLength = preloadOnly ? 10 : (isReel ? 22 : 36);
        hls.config.maxBufferSize = preloadOnly ? 6 * 1000 * 1000 : (isReel ? 20 * 1000 * 1000 : 40 * 1000 * 1000);
      }
    },
    setQuality: (qualityLabel) => {
      if (!hls) return;
      if (!qualityLabel || qualityLabel === 'Auto') {
        hls.currentLevel = -1;
        return;
      }
      const targetHeight = parseInt(String(qualityLabel).replace(/\D/g, ''), 10);
      if (!targetHeight || !Array.isArray(hls.levels)) return;
      let bestIdx = -1;
      let minDiff = Infinity;
      hls.levels.forEach((lvl, idx) => {
        const diff = Math.abs((lvl.height || 0) - targetHeight);
        if (diff < minDiff) {
          minDiff = diff;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) {
        hls.currentLevel = bestIdx;
      }
    },
    destroy: () => {
      destroyed = true;
      if (hls) {
        try { hls.destroy(); } catch (_) {}
        hls = null;
      }
    },
  };
}
