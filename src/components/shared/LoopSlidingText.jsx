import React, { useRef, useState, useEffect } from "react";

/**
 * LoopSlidingText
 * Smoothly auto-scrolls / marquees overflowing text in a seamless continuous loop.
 * If text fits within container, it renders statically without any animations.
 */
export default function LoopSlidingText({
  text = "",
  className = "",
  containerClassName = "",
  separator = "•",
  duration,
}) {
  const containerRef = useRef(null);
  const measureRef = useRef(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    if (!text) {
      setIsOverflowing(false);
      return;
    }

    const checkOverflow = () => {
      if (containerRef.current && measureRef.current) {
        const textWidth = Math.max(
          measureRef.current.getBoundingClientRect().width || 0,
          measureRef.current.scrollWidth || 0
        );
        const containerWidth =
          containerRef.current.clientWidth ||
          containerRef.current.getBoundingClientRect().width ||
          0;

        // Text overflows if its natural width exceeds the container width
        const hasOverflow = containerWidth > 0 && textWidth > containerWidth + 1;
        setIsOverflowing(hasOverflow);
      }
    };

    // Run check on mount and next frame
    checkOverflow();
    const rafId = requestAnimationFrame(checkOverflow);

    // Watch for size changes (responsive layout shifts, flex adjustments)
    let observer;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      observer = new ResizeObserver(() => {
        checkOverflow();
      });
      observer.observe(containerRef.current);
    }

    window.addEventListener("resize", checkOverflow);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", checkOverflow);
      if (observer) observer.disconnect();
    };
  }, [text]);

  if (!text) return null;

  // Compute loop duration proportional to text length for comfortable reading speed
  const textStr = String(text);
  const animDuration =
    duration || `${Math.max(5, Math.min(12, (textStr.length || 15) * 0.32))}s`;

  return (
    <div
      ref={containerRef}
      className={`overflow-hidden relative whitespace-nowrap select-none ${containerClassName}`}
      style={
        isOverflowing
          ? {
              maskImage:
                "linear-gradient(to right, black calc(100% - 10px), transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to right, black calc(100% - 10px), transparent 100%)",
            }
          : undefined
      }
    >
      {/* Hidden offscreen span with identical styling to measure natural text width */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className={`absolute left-0 top-0 inline-block w-max opacity-0 pointer-events-none -z-50 whitespace-nowrap select-none ${className}`}
      >
        {text}
      </span>

      {!isOverflowing ? (
        <span className={`inline-block truncate ${className}`}>{text}</span>
      ) : (
        <div
          className="inline-flex whitespace-nowrap animate-loop-scroll will-change-transform"
          style={{
            animation: `loop-scroll ${animDuration} linear infinite`,
            animationDuration: animDuration,
            animationTimingFunction: "linear",
            animationIterationCount: "infinite",
          }}
        >
          <span className={`inline-block shrink-0 ${className}`}>{text}</span>
          <span className="inline-block shrink-0 mx-2 text-orange-500/80 text-[9px] select-none font-bold align-middle">
            {separator}
          </span>
          <span className={`inline-block shrink-0 ${className}`}>{text}</span>
          <span className="inline-block shrink-0 mx-2 text-orange-500/80 text-[9px] select-none font-bold align-middle">
            {separator}
          </span>
        </div>
      )}
    </div>
  );
}
