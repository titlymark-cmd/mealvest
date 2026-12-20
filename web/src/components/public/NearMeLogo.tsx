import React from "react";

export function NearMeLogo({ size = 54, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="NearMe logo" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M32 58S10 38.7 10 23.8C10 11.8 19.8 2 32 2s22 9.8 22 21.8C54 38.7 32 58 32 58Z" fill="#FFF6EC" />
      <path d="M23 40V20L41 40V20" stroke="#FF7A1A" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M43 12.5C47.1 15.2 49.5 19.6 49.5 24.5M47 6.5C53.2 10.5 57 17.1 57 24.5" stroke="#FFF6EC" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
