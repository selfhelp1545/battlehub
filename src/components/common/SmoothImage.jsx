import React, { useState, useEffect, useRef } from "react";
import { optimizeImageUrl, DEFAULT_FALLBACK_BANNER } from "@/lib/imageOptimizer";

// In-memory decoded URL cache: repeat renders/tab switches paint at opacity-100 in 0ms
const _decodedUrls = new Set();

export default function SmoothImage({
  src,
  alt = "",
  className = "",
  wrapperClassName = "w-full h-full",
  width = 640,
  quality = 75,
  fallback = DEFAULT_FALLBACK_BANNER,
  priority = false,
  loading = "eager",
  draggable = false,
  onError,
}) {
  const initialSrc = optimizeImageUrl(src, { width, quality, fallback });
  const [resolvedSrc, setResolvedSrc] = useState(initialSrc);
  const [loaded, setLoaded] = useState(() => Boolean(initialSrc && _decodedUrls.has(initialSrc)));
  const imgRef = useRef(null);

  useEffect(() => {
    const next = optimizeImageUrl(src, { width, quality, fallback });
    setResolvedSrc(next);
    setLoaded(Boolean(next && _decodedUrls.has(next)));
  }, [src, width, quality, fallback]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && resolvedSrc) {
      _decodedUrls.add(resolvedSrc);
      setLoaded(true);
    }
  }, [resolvedSrc]);

  const handleLoad = () => {
    if (resolvedSrc) _decodedUrls.add(resolvedSrc);
    setLoaded(true);
  };

  const handleError = (e) => {
    if (fallback && resolvedSrc !== fallback) {
      setResolvedSrc(fallback);
      setLoaded(Boolean(_decodedUrls.has(fallback)));
    } else {
      setLoaded(true);
    }
    if (typeof onError === "function") onError(e);
  };

  return (
    <div className={`relative overflow-hidden ${wrapperClassName}`}>
      {!loaded && <div aria-hidden="true" className="absolute inset-0 bh-shimmer pointer-events-none" />}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        draggable={draggable}
        loading={priority ? "eager" : loading}
        decoding="async"
        fetchPriority={priority ? "high" : undefined}
        onLoad={handleLoad}
        onError={handleError}
        className={`${className} transition-opacity duration-200 ease-out ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}
