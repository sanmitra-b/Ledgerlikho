import React from 'react';
import ashaGraphicAvatarUrl from '../assets/images/asha_saree_avatar_1795849466242.jpg';

interface AshaIconProps {
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Clean, static flat-vector graphic avatar icon representing Asha Rao
 * across LedgerLikho's demo workspace.
 */
export const AshaIcon: React.FC<AshaIconProps> = ({ size = 'md', className = '' }) => {
  const dims = size === 'sm' ? 'w-10 h-10' : 'w-12 h-12';

  return (
    <div
      className={`${dims} rounded-full bg-[#FAF3E8] border border-[#E5D5BF] shadow-xs flex items-center justify-center shrink-0 overflow-hidden select-none ${className}`}
    >
      <img
        src={ashaGraphicAvatarUrl}
        alt="Asha Rao graphic icon"
        className="w-full h-full object-cover object-center scale-115"
      />
    </div>
  );
};
