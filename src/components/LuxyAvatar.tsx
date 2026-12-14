import React from 'react';
import luxyFoxImg from '../assets/images/luxy_assistant_fox_1796656981507.jpg';

interface LuxyAvatarProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  badge?: boolean;
  alt?: string;
}

const SIZE_CLASSES: Record<NonNullable<LuxyAvatarProps['size']>, string> = {
  xs: 'h-7 w-7 rounded-lg',
  sm: 'h-9 w-9 rounded-xl',
  md: 'h-12 w-12 rounded-2xl',
  lg: 'h-16 w-16 rounded-2xl',
  xl: 'h-20 w-20 rounded-3xl',
};

export const LuxyAvatar: React.FC<LuxyAvatarProps> = ({
  size = 'md',
  className = '',
  badge = false,
  alt = 'Luxy, asistente comercial de El Negocio en el Bolsillo',
}) => {
  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      <div
        className={`${SIZE_CLASSES[size]} overflow-hidden bg-gradient-to-br from-blue-50 via-sky-50 to-white ring-2 ring-sky-200 shadow-xs`}
      >
        <img
          src={luxyFoxImg}
          alt={alt}
          className="h-full w-full object-cover object-top select-none"
          draggable={false}
        />
      </div>
      {badge && (
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white"
        />
      )}
    </div>
  );
};
