import React from 'react';

interface CrownlineLogoProps {
  size?: number;
}

export const CrownlineLogo: React.FC<CrownlineLogoProps> = ({ size = 38 }) => (
  <div
    style={{ width: size, height: size }}
    className="rounded-xl bg-[#F5A623] flex items-center justify-center shadow-sm shrink-0"
    aria-hidden="true"
  >
    <svg
      width={Math.round(size * 0.6)}
      height={Math.round(size * 0.6)}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M4 17.5L5.5 8.5L9.5 12L12 5.5L14.5 12L18.5 8.5L20 17.5H4Z"
        fill="#FFFFFF"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <rect x="4.5" y="19.2" width="15" height="2" rx="1" fill="#0F172A" />
    </svg>
  </div>
);
