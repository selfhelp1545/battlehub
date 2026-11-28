import React from 'react';

/**
 * BattleHub Recruit / Scout Icon
 * 1:1 Vector match of the uploaded reference graphic:
 * - Magnifying glass over person's head & collar
 * - Head and collar inside the lens
 * - Torso and arms extending below the lens (no side people, no legs)
 * - Thick pill handle angled down-right
 */
export default function RecruitIcon({ 
  className = "w-6 h-6 sm:w-7 sm:h-7", 
  ...props 
}) {
  return (
    <svg 
      viewBox="3.8 1.2 17.5 19.2" 
      fill="none" 
      className={className}
      {...props}
    >
      {/* 1. Head INSIDE the Lens */}
      <circle 
        cx="10.5" 
        cy="7.2" 
        r="1.8" 
        fill="currentColor" 
      />

      {/* 2. Upper Collar / Shoulders INSIDE the Lens */}
      <path 
        d="M7.4 10.7 C8.2 9.4 12.8 9.4 13.6 10.7 C12.8 11.4 11.7 11.8 10.5 11.8 C9.3 11.8 8.2 11.4 7.4 10.7 Z" 
        fill="currentColor" 
      />

      {/* 3. Magnifying Glass Lens Rim */}
      <circle 
        cx="10.5" 
        cy="7.6" 
        r="5.2" 
        stroke="currentColor" 
        strokeWidth="1.8" 
      />

      {/* 4. Left Arm (Below lens, rounded bottom) */}
      <rect 
        x="6.8" 
        y="13.2" 
        width="1.2" 
        height="4.8" 
        rx="0.6" 
        fill="currentColor" 
      />

      {/* 5. Center Torso (Below lens, flat bottom) */}
      <rect 
        x="8.5" 
        y="13.2" 
        width="4.0" 
        height="6.2" 
        fill="currentColor" 
      />

      {/* 6. Right Arm (Below lens, rounded bottom) */}
      <rect 
        x="13.0" 
        y="13.2" 
        width="1.2" 
        height="4.8" 
        rx="0.6" 
        fill="currentColor" 
      />

      {/* 7. Magnifying Glass Handle (Narrow neck + Thick pill handle) */}
      <line 
        x1="14.2" 
        y1="11.3" 
        x2="15.8" 
        y2="12.9" 
        stroke="currentColor" 
        strokeWidth="1.5" 
        strokeLinecap="round" 
      />
      <line 
        x1="15.6" 
        y1="12.7" 
        x2="19.8" 
        y2="16.9" 
        stroke="currentColor" 
        strokeWidth="2.8" 
        strokeLinecap="round" 
      />
    </svg>
  );
}

export { RecruitIcon };
