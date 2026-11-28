import React from 'react';

/**
 * BattleHub Verified Badge (Orange Rosette with White Checkmark)
 * Matches the official Twitter/X & Instagram 12-lobed scalloped badge aesthetic.
 *
 * @param {string} className - Tailwind sizing/spacing classes (e.g. "w-4 h-4", "w-5 h-5")
 * @param {string} color - Hex/Tailwind fill color for the rosette (defaults to BattleHub Orange #F35F03)
 * @param {string} checkColor - Color of the checkmark (defaults to white #FFFFFF)
 * @param {string} title - Accessible tooltip text (defaults to "Verified Player")
 */
export default function VerifiedBadge({ 
  className = "w-4 h-4", 
  color = "#F35F03", 
  checkColor = "#FFFFFF",
  title = "Verified Player",
  ...props 
}) {
  return (
    <svg 
      viewBox="0 0 24 24" 
      fill="none" 
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block shrink-0 select-none ${className}`}
      aria-label={title}
      title={title}
      {...props}
    >
      {/* 12-lobed Scalloped Rosette Badge */}
      <path 
        d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" 
        fill={color} 
      />
      {/* Crisp White Rounded Checkmark */}
      <polyline 
        points="7.8 12.2 10.4 14.8 16.2 9.2" 
        fill="none" 
        stroke={checkColor} 
        strokeWidth="2.3" 
        strokeLinecap="round" 
        strokeLinejoin="round" 
      />
    </svg>
  );
}

export { VerifiedBadge };
