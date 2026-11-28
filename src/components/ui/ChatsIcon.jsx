import React from 'react';

/**
 * BattleHub Double Chat Bubbles Icon
 * Custom vector icon matching the double speech bubble with 3 typing dots.
 */
export default function ChatsIcon({ className = "w-6 h-6", strokeWidth = 2.2, ...props }) {
  return (
    <svg 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth={strokeWidth} 
      strokeLinecap="round" 
      strokeLinejoin="round" 
      className={className}
      {...props}
    >
      {/* Front Speech Bubble */}
      <path 
        d="M4.5 15.2L4 19.5L8.8 15.5H15.2C16.5 15.5 17.5 14.5 17.5 13.2V5.8C17.5 4.5 16.5 3.5 15.2 3.5H4.8C3.5 3.5 2.5 4.5 2.5 5.8V13.2C2.5 14.1 3 14.9 3.8 15.3 Z" 
      />
      
      {/* 3 Typing Dots in Front Bubble */}
      <circle cx="6.5" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="9.5" r="1.1" fill="currentColor" stroke="none" />

      {/* Back Speech Bubble */}
      <path 
        d="M18.2 6.5C19.8 6.9 21 8.2 21 9.8V14.2C21 15 20.6 15.8 20 16.3L18.8 20.8L14.8 17.5H10.5" 
      />
    </svg>
  );
}

export { ChatsIcon };
