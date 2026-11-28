export const DEFAULT_FALLBACK_BANNER =
  "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=900&q=75";

const _prewarmedUrls = new Set();

export function isBrokenLegacyImageUrl(url) {
  if (!url || typeof url !== "string") return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  // base44.app legacy file proxy hangs/times out; old Supabase project URLs are defunct
  if (trimmed.includes("base44.app/api/apps/")) return true;
  if (trimmed.includes("disnbfcxycwanprgcjer")) return true;
  return false;
}

/**
 * Rewrites supported CDN URLs (Unsplash, Cloudinary) to an appropriate card/banner width
 * and immediately substitutes known-dead legacy URLs with a fast fallback banner.
 */
export function optimizeImageUrl(url, { width = 640, quality = 75, fallback = DEFAULT_FALLBACK_BANNER } = {}) {
  if (isBrokenLegacyImageUrl(url)) return fallback;
  const raw = url.trim();

  if (raw.includes("images.unsplash.com/")) {
    try {
      const parsed = new URL(raw);
      parsed.searchParams.set("auto", "format");
      parsed.searchParams.set("fit", "crop");
      parsed.searchParams.set("w", String(width));
      parsed.searchParams.set("q", String(quality));
      return parsed.toString();
    } catch {
      return raw;
    }
  }

  if (raw.includes("res.cloudinary.com/") && raw.includes("/upload/") && !raw.includes("/upload/f_auto")) {
    return raw.replace("/upload/", `/upload/f_auto,q_auto,w_${width}/`);
  }

  return raw;
}

export function prewarmImages(urls, { width = 640, limit = 6 } = {}) {
  if (typeof window === "undefined" || !window.Image || !Array.isArray(urls)) return;
  let count = 0;
  for (const raw of urls) {
    if (count >= limit) break;
    if (!raw || typeof raw !== "string") continue;
    const optimized = optimizeImageUrl(raw, { width, fallback: "" });
    if (!optimized || _prewarmedUrls.has(optimized)) continue;
    _prewarmedUrls.add(optimized);
    count++;
    try {
      const img = new window.Image();
      img.decoding = "async";
      img.src = optimized;
    } catch {}
  }
}
