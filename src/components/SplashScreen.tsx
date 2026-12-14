import React from 'react';
import { motion } from 'motion/react';
import { BrandLogo } from './BrandLogo';

interface SplashScreenProps {
  stageLabel: string;
  progressPct: number;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ stageLabel, progressPct }) => {
  const clamped = Math.max(8, Math.min(100, Math.round(progressPct)));

  return (
    <div
      data-testid="app-splash-screen"
      className="min-h-screen w-full bg-gradient-to-br from-[#1E3A8A] via-[#2563EB] to-[#0284C7] text-white flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Ambient light accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full bg-[#38BDF8]/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-[#1E3A8A]/45 blur-3xl"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="relative z-10 flex flex-col items-center text-center max-w-sm w-full"
      >
        <motion.div
          initial={{ scale: 0.9 }}
          animate={{ scale: 1 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="rounded-3xl bg-white p-2 shadow-2xl ring-4 ring-white/25 overflow-hidden"
        >
          <BrandLogo
            variant="full"
            className="h-28 w-28 sm:h-32 sm:w-32 shadow-none ring-0 border-0 rounded-2xl p-1"
          />
        </motion.div>

        <h1 className="mt-6 text-2xl sm:text-3xl font-extrabold tracking-tight text-white drop-shadow-xs">
          El Negocio en el Bolsillo
        </h1>
        <p className="mt-1.5 text-sm font-medium text-sky-100">
          Tu comercio organizado en tiempo real
        </p>

        {/* Genuine progress indicator tied to real app initialization phases */}
        <div className="mt-7 w-full max-w-xs space-y-2.5">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={clamped}
            aria-label={stageLabel}
            className="h-2 w-full rounded-full bg-white/25 overflow-hidden backdrop-blur-xs"
          >
            <div
              className="h-full rounded-full bg-white transition-all duration-300 ease-out"
              style={{ width: `${clamped}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-sky-100 tabular-nums">
            <span>{stageLabel}</span>
            <span>{clamped}%</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
