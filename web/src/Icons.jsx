// Simple inline icons (no icon font, nothing downloaded).
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
export const MicIcon = ({ size = 56 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...P}>
    <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7" />
  </svg>
);
export const SpeakerIcon = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...P}>
    <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
    <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
  </svg>
);
export const BankIcon = ({ size = 32 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...P}>
    <path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />
  </svg>
);
export const BackIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...P}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const EraseIcon = ({ size = 30 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...P}>
    <path d="M9 5h11v14H9l-6-7 6-7zM12.5 9.5l5 5M17.5 9.5l-5 5" />
  </svg>
);
export const UserIcon = ({ size = 32 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...P}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" />
  </svg>
);
