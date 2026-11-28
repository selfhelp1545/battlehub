import React from 'react';

/**
 * BattleHub Pro Esports Gaming Headset Icon
 * Clean, bold, symmetrical gaming headset matching the aesthetic of
 * SquadIcon, ChatsIcon, and RecruitIcon:
 * - Robust curved headband with inner suspension cushion detail
 * - Solid ergonomic pill earcups that scale crisply on mobile screens
 * - 100% symmetrical, eliminate awkward looping wires (no '69' artifact)
 */
export default function PartyIcon({ 
  className = "w-6 h-6 sm:w-7 sm:h-7", 
  ...props 
}) {
  return (
    <svg 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round" 
      className={className}
      {...props}
    >
      {/* Outer Headband Arch */}
      <path d="M3 12a9 9 0 0 1 18 0" strokeWidth="2.2" />
      
      {/* Inner Suspension Cushion Band */}
      <path d="M6 10a7 7 0 0 1 12 0" strokeWidth="1.2" strokeDasharray="1 0" opacity="0.6" />

      {/* Left Earcup (Solid Ergonomic Cushion) */}
      <rect x="2" y="11" width="4.4" height="8" rx="2.2" fill="currentColor" stroke="none" />
      
      {/* Right Earcup (Solid Ergonomic Cushion) */}
      <rect x="17.6" y="11" width="4.4" height="8" rx="2.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export { PartyIcon };
