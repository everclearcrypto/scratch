import { useId } from 'react';

/** Scratch mark: a gradient squircle with a single loose scribble. */
export function Logo({ size = 20 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--a1)" />
          <stop offset="0.55" stopColor="var(--a2)" />
          <stop offset="1" stopColor="var(--a3)" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill={`url(#${id}g)`} />
      <rect x="1" y="1" width="30" height="30" rx="9" fill={`url(#${id}s)`} />
      <path
        d="M8.5 20.5c2.2-5.6 5.4-9.4 7.2-8.2 1.9 1.3-3.6 7.4-1.8 8.6 1.7 1.1 4.4-3.3 6.4-5.1 1.6-1.4 2.6-.6 1.6 1.3"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
