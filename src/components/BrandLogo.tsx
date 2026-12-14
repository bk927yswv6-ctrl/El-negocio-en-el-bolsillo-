import React from 'react';

export const APP_LOGO_SRC = '/assets/aistudio/4BDA15ED-589F-43A4-84B6-21528EBBF446_f3b132ec.png';

interface BrandLogoProps {
  variant?: 'mark' | 'full';
  className?: string;
  alt?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'mark',
  className = '',
  alt = 'El Negocio en el Bolsillo',
}) => {
  if (variant === 'full') {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-slate-200/80 overflow-hidden ${className}`}
      >
        <img
          src={APP_LOGO_SRC}
          alt={alt}
          className="h-full w-full object-contain select-none"
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl bg-white ring-1 ring-slate-200/90 shadow-xs overflow-hidden flex items-center justify-center shrink-0 ${className}`}
    >
      <img
        src={APP_LOGO_SRC}
        alt={alt}
        className="h-full w-full object-contain p-0.5 select-none"
        draggable={false}
      />
    </div>
  );
};
