import React, { useId, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Infers pixel size from Tailwind width/height/size classes so "auto" mode
 * cleanly uses crisp vector SVG for small inline icons (<= 28px) and the
 * high-detail transparent raster cutout for larger showcase surfaces (> 28px).
 */
function inferPxSize(className = "") {
  const bracketMatch = className.match(/\b(?:w|h|size)-\[(\d+(?:\.\d+)?)px\]/);
  if (bracketMatch) return parseFloat(bracketMatch[1]);
  const twMatch = className.match(/\b(?:w|h|size)-(\d+(?:\.\d+)?)\b/);
  if (twMatch) return parseFloat(twMatch[1]) * 4;
  return 20;
}

function CoinSvgDefs({ uid }) {
  return (
    <defs>
      {/* Outer beveled gold-amber metallic ring */}
      <linearGradient id={`${uid}-rim`} x1="12" y1="8" x2="88" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFE066" />
        <stop offset="28%" stopColor="#FFA91B" />
        <stop offset="55%" stopColor="#F35F03" />
        <stop offset="82%" stopColor="#FFB703" />
        <stop offset="100%" stopColor="#9A3412" />
      </linearGradient>

      {/* Inner matte BattleHub orange coin face */}
      <radialGradient id={`${uid}-face`} cx="45%" cy="35%" r="68%">
        <stop offset="0%" stopColor="#FA7A14" />
        <stop offset="55%" stopColor="#E65A02" />
        <stop offset="100%" stopColor="#B83F00" />
      </radialGradient>

      {/* Beveled gold-orange gradient for folded BH monogram */}
      <linearGradient id={`${uid}-bh`} x1="28" y1="28" x2="72" y2="70" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFE57F" />
        <stop offset="35%" stopColor="#FFB01F" />
        <stop offset="70%" stopColor="#F97316" />
        <stop offset="100%" stopColor="#FBBF24" />
      </linearGradient>

      <linearGradient id={`${uid}-bh-hi`} x1="30" y1="28" x2="68" y2="62" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFF3B0" />
        <stop offset="50%" stopColor="#FDBA74" />
        <stop offset="100%" stopColor="#F59E0B" />
      </linearGradient>
    </defs>
  );
}

function SingleCoinFace({ uid, showMonogram = true }) {
  return (
    <g>
      {/* Outer edge dark outline + beveled metallic rim */}
      <circle cx="50" cy="50" r="47.5" fill={`url(#${uid}-rim)`} stroke="#7C2D12" strokeWidth="1.5" />

      {/* Faceted diagonal sheen highlights on beveled ring */}
      <path
        d="M 11 26 A 46 46 0 0 1 32 7 L 36 16 A 36 36 0 0 0 19 32 Z"
        fill="#FFF3B0"
        opacity="0.55"
      />
      <path
        d="M 65 93 A 46 46 0 0 0 88 73 L 79 67 A 36 36 0 0 1 60 84 Z"
        fill="#FDBA74"
        opacity="0.4"
      />

      {/* Recessed groove & matte orange coin face */}
      <circle cx="50" cy="50" r="37.5" fill={`url(#${uid}-face)`} stroke="#7C2D12" strokeWidth="2.4" />
      <circle cx="50" cy="50" r="36" fill="none" stroke="#FB923C" strokeWidth="0.9" opacity="0.4" />

      {showMonogram && (
        <>
          {/* Drop shadow behind folded BH monogram */}
          <g transform="translate(0, 1.8)" fill="#6C2200" opacity="0.82">
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M 31 29 H 47.5 L 50 31.5 V 48 L 54.5 52.5 H 64 V 40 L 67 39 L 70 42 V 66.5 C 70 67.6 69.1 68.5 68 68.5 H 65.5 C 64.4 68.5 63.5 67.6 63.5 66.5 V 58.5 H 50 V 66.5 C 50 67.6 49.1 68.5 48 68.5 H 45.5 C 44.4 68.5 43.5 67.6 43.5 66.5 V 56.5 H 31 C 29.8 56.5 29 55.7 29 54.5 V 31 C 29 29.8 29.8 29 31 29 Z M 35 34.5 V 40 H 44 V 34.5 H 35 Z M 35 45.5 V 51 H 44 V 45.5 H 35 Z"
            />
          </g>

          {/* Folded geometric BH monogram */}
          <g>
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              fill={`url(#${uid}-bh)`}
              stroke="#9A3412"
              strokeWidth="0.7"
              strokeLinejoin="round"
              d="M 31 28 H 47.5 L 50 30.5 V 47 L 54.5 51.5 H 64 V 39 L 67 38 L 70 41 V 65.5 C 70 66.6 69.1 67.5 68 67.5 H 65.5 C 64.4 67.5 63.5 66.6 63.5 65.5 V 57.5 H 50 V 65.5 C 50 66.6 49.1 67.5 48 67.5 H 45.5 C 44.4 67.5 43.5 66.6 43.5 65.5 V 55.5 H 31 C 29.8 55.5 29 54.7 29 53.5 V 30 C 29 28.8 29.8 28 31 28 Z M 35 33.5 V 39 H 44 V 33.5 H 35 Z M 35 44.5 V 50 H 44 V 44.5 H 35 Z"
            />

            {/* Origami fold highlights & crisp creases matching logo */}
            <path d="M 30 28.5 H 47 L 50 31.5 L 44 33.5 H 35 Z" fill={`url(#${uid}-bh-hi)`} opacity="0.85" />
            <path d="M 29.5 44 L 35 39 H 44 L 50 44.5 H 35 Z" fill={`url(#${uid}-bh-hi)`} opacity="0.7" />
            <path d="M 44 44.5 L 50 47 L 55 52 L 64 52 L 70 57.5 H 50 L 43.5 55.5 Z" fill={`url(#${uid}-bh-hi)`} opacity="0.75" />
            <path d="M 64 39 L 70 41 V 55 L 64 49 Z" fill={`url(#${uid}-bh-hi)`} opacity="0.65" />

            {/* Subtle fold crease lines */}
            <path
              d="M 29.5 28.5 L 35 33.5 M 29.5 44.5 L 35 39 M 44 44.5 L 54.5 51.5 M 64 51.5 L 70 57.5 M 43.5 55.5 L 50 57.5"
              stroke="#7C2D12"
              strokeWidth="0.9"
              strokeLinecap="round"
              opacity="0.55"
            />
          </g>
        </>
      )}
    </g>
  );
}

/**
 * Official BattleHub Coin icon component (Hybrid: SVG vector for micro UI icons,
 * transparent 3D-textured PNG cutout for large hero/wallet surfaces).
 */
export function BHCoinIcon({
  className = "w-5 h-5",
  variant = "auto",
  alt = "BH Coin",
  ...props
}) {
  const uid = useId().replace(/:/g, "");
  const [imgFailed, setImgFailed] = useState(false);

  const pxSize = inferPxSize(className);
  const useRaster =
    !imgFailed &&
    (variant === "image" ||
      variant === "3d" ||
      (variant === "auto" && pxSize > 28));

  if (useRaster) {
    return (
      <img
        src="/bh-coin.png"
        alt={alt}
        draggable={false}
        onError={() => setImgFailed(true)}
        className={cn("inline-block select-none object-contain shrink-0", className)}
        {...props}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={alt}
      className={cn("inline-block select-none shrink-0", className)}
      {...props}
    >
      <CoinSvgDefs uid={uid} />
      <SingleCoinFace uid={uid} />
    </svg>
  );
}

/**
 * Stacked 3-coin cluster (front BH coin with two coins tucked behind it)
 * ideal for compact balance badges like the Header Wallet Pill.
 */
export function BHCoinStackIcon({
  className = "w-[27px] h-[20px]",
  alt = "BH Coins",
  ...props
}) {
  const uid = useId().replace(/:/g, "");

  return (
    <svg
      viewBox="0 0 138 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={alt}
      className={cn("inline-block select-none shrink-0", className)}
      {...props}
    >
      <CoinSvgDefs uid={uid} />

      {/* Back coin #2 */}
      <g transform="translate(36, 0)" opacity="0.68">
        <SingleCoinFace uid={uid} showMonogram={false} />
      </g>

      {/* Dark separation shadow before back coin #1 */}
      <circle cx="68" cy="50" r="50.5" fill="#09090B" opacity="0.88" />

      {/* Back coin #1 */}
      <g transform="translate(18, 0)" opacity="0.86">
        <SingleCoinFace uid={uid} showMonogram={false} />
      </g>

      {/* Dark separation shadow before front coin */}
      <circle cx="50" cy="50" r="50.5" fill="#09090B" opacity="0.92" />

      {/* Front full BH coin */}
      <SingleCoinFace uid={uid} showMonogram={true} />
    </svg>
  );
}

export default BHCoinIcon;
