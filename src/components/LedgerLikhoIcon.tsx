import React from 'react';

interface LedgerLikhoIconProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'indigo' | 'light';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-7 h-7',
  md: 'w-9 h-9',
  lg: 'w-12 h-12',
};

/**
 * Custom geometric brand mark for LedgerLikho:
 * Combines a bound ledger sheet with a precision fountain-pen nib & check stroke.
 */
export const LedgerLikhoIcon: React.FC<LedgerLikhoIconProps> = ({
  size = 'sm',
  variant = 'indigo',
  className = '',
}) => {
  const isLight = variant === 'light';

  return (
    <span
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} inline-flex items-center justify-center shrink-0 select-none ${className}`}
    >
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
      >
        {/* Rounded Square Ledger Seal */}
        <rect
          x="1"
          y="1"
          width="34"
          height="34"
          rx="9"
          fill={isLight ? '#FFFFFF' : '#4338CA'}
          stroke={isLight ? '#C7D2FE' : '#312E81'}
          strokeWidth="1.25"
        />

        {/* Crisp Bound Ledger Page Outline */}
        <path
          d="M9.5 9.5H20.5C21.6 9.5 22.5 10.4 22.5 11.5V25.5C22.5 26.05 22.05 26.5 21.5 26.5H10.5C9.95 26.5 9.5 26.05 9.5 25.5V9.5Z"
          fill={isLight ? '#EEF2FF' : '#312E81'}
          stroke={isLight ? '#4338CA' : '#E0E7FF'}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />

        {/* Ledger Horizontal Entry Lines */}
        <path
          d="M12.5 14H19.2M12.5 18H17.5M12.5 22H16"
          stroke={isLight ? '#4338CA' : '#C7D2FE'}
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Fountain Pen Nib ("Likho" — write/verify) angled cleanly on bottom-right */}
        <path
          d="M27.6 10.6L21.2 19.6L19.6 25.2L25.1 22.9L28.5 15.2C29 14.1 28.6 11.4 27.6 10.6Z"
          fill={isLight ? '#4338CA' : '#FDE68A'}
          stroke={isLight ? '#312E81' : '#1E1B4B'}
          strokeWidth="1.15"
          strokeLinejoin="round"
        />
        <circle
          cx="23.9"
          cy="19.1"
          r="1.1"
          fill={isLight ? '#FFFFFF' : '#312E81'}
        />
      </svg>
    </span>
  );
};
