import React from 'react';

export const AarogyaLogo: React.FC<{ className?: string; brandText?: string }> = ({
  className = '',
  brandText = 'Aarogya',
}) => (
  <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
    <svg
      width="28"
      height="28"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" fill="#2457D6" />
      <path
        d="M16 7V25M7 16H25"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity="0.28"
      />
      <path
        d="M6.5 16.5H11L13.5 11.5L16.5 21L19 14L20.8 16.5H25.5"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
    <span className="text-[19px] font-bold tracking-tight text-[#101114]">{brandText}</span>
  </span>
);
