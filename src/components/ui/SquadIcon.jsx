import React from 'react';

/**
 * BattleHub Bold Esports 5-Player Squad Silhouette
 * Refined solid silhouette with athletic proportions, broad leader shoulders,
 * and crisp negative-space cutouts that scale with high precision on mobile screens.
 */
export default function SquadIcon({ 
  className = "w-6 h-6", 
  ...props 
}) {
  return (
    <svg 
      viewBox="0 0 24 24" 
      fill="currentColor" 
      className={className}
      {...props}
    >
      {/* Far-Left Teammate (Outer Flank) */}
      <circle cx="2.6" cy="10.5" r="1.5" />
      <path d="M0.8 17.8c0-1.8 1-3.2 2.3-3.2.3 0 .6.1.9.2-.3.9-.4 1.9-.4 2.9v.1z" />

      {/* Far-Right Teammate (Outer Flank) */}
      <circle cx="21.4" cy="10.5" r="1.5" />
      <path d="M20.4 17.8v-.1c0-1-.1-2-.4-2.9.3-.1.6-.2.9-.2 1.3 0 2.3 1.4 2.3 3.2z" />

      {/* Mid-Left Teammate (Inner Flank) */}
      <circle cx="6.8" cy="9" r="2.1" />
      <path d="M3.6 18.2c0-2.6 1.7-4.5 3.7-4.5.3 0 .7.1 1 .2-.6 1.1-.9 2.5-.9 3.8v.5z" />

      {/* Mid-Right Teammate (Inner Flank) */}
      <circle cx="17.2" cy="9" r="2.1" />
      <path d="M16.6 18.2v-.5c0-1.3-.3-2.7-.9-3.8.3-.1.7-.2 1-.2 2 0 3.7 1.9 3.7 4.5z" />

      {/* Center Captain (Foreground Leader - Bold & Broad) */}
      <circle cx="12" cy="7.2" r="2.8" />
      <path d="M6.8 19c0-3.4 2.3-5.6 5.2-5.6s5.2 2.2 5.2 5.6z" />
    </svg>
  );
}

export { SquadIcon };
