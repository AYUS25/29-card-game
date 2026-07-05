import React from 'react';

interface SixScoreCardProps {
  team: 'NS' | 'EW';
  score: number;
  label: string;
  isMyTeam?: boolean;
}

export const SixScoreCard: React.FC<SixScoreCardProps> = ({ team, score, label, isMyTeam }) => {
  // User: "if scores... are in negative... highlighted in black and while score is increasing from that neutral state it should represent in red"
  const isNegative = score < 0;
  const isZero = score === 0;

  const suitSymbol = isNegative ? '♠' : '♥';
  // Positive = Red, Negative = Black
  const suitColor = isNegative ? 'text-neutral-950 dark:text-neutral-100' : 'text-rose-600';
  const activePipColor = isNegative 
    ? 'bg-neutral-950 shadow-[0_0_8px_rgba(0,0,0,0.6)]' 
    : 'bg-rose-600 shadow-[0_0_8px_rgba(225,29,72,0.6)]';
  
  const inactivePipColor = 'bg-neutral-800/25 dark:bg-neutral-200/10 border border-amber-500/10';

  const absScore = Math.abs(score);
  const pips = Array.from({ length: 6 });

  return (
    <div className={`flex flex-col items-center gap-1 select-none transition-all duration-500 ${isMyTeam ? 'scale-105' : ''}`} id={`six-card-${team}`}>
      <div className="flex items-center gap-1">
        <span className={`text-[8px] sm:text-[9px] font-serif font-bold tracking-widest uppercase leading-none ${isMyTeam ? 'text-amber-400' : 'text-slate-400'}`}>
          {label}
        </span>
        {isMyTeam && (
          <span className="text-[7px] bg-amber-500 text-slate-950 px-1 rounded-sm font-black animate-pulse">YOU</span>
        )}
      </div>
      
      {/* Premium 6-Card visual */}
      <div className={`relative w-10 h-14 sm:w-12 sm:h-16 rounded-md sm:rounded-lg border-2 bg-gradient-to-b from-[#fffefc] via-[#fbf9f4] to-[#f6f2e8] p-0.5 shadow-md flex flex-col justify-between overflow-hidden group transition-all duration-500 ${
        isMyTeam ? 'border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.3)]' : 'border-amber-500/40'
      }`}>
        {/* Inner gold security print border */}
        <div className="absolute inset-0.5 border border-amber-500/10 rounded-[4px] sm:rounded-[6px] pointer-events-none"></div>

        {/* Top-left Index */}
        <div className="flex flex-col items-start leading-none z-10 pl-0.5 pt-0.5">
          <span className="font-serif font-extrabold text-[8px] sm:text-[10px] text-neutral-900 leading-none">6</span>
          {!isZero && <span className={`text-[6px] sm:text-[8px] leading-none ${suitColor}`}>{suitSymbol}</span>}
        </div>

        {/* 6 Pips grid in center */}
        <div className="grid grid-cols-2 gap-x-1 sm:gap-x-1.5 gap-y-0.5 sm:gap-y-1 justify-center items-center my-auto px-1 z-10">
          {pips.map((_, index) => {
            const isActive = index < absScore;
            return (
              <div
                key={index}
                className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full flex items-center justify-center transition-all duration-500 ${
                  isActive ? activePipColor : inactivePipColor
                }`}
              >
              </div>
            );
          })}
        </div>

        {/* Bottom-right Index */}
        <div className="flex flex-col items-end leading-none self-end z-10 pr-0.5 pb-0.5">
          {!isZero && <span className={`text-[6px] sm:text-[8px] leading-none ${suitColor}`}>{suitSymbol}</span>}
          <span className="font-serif font-extrabold text-[8px] sm:text-[10px] text-neutral-900 leading-none">6</span>
        </div>

        {/* Premium Brand Banner Overlay (Watermark) */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-5 z-0">
          <span className="text-[8px] sm:text-[10px] font-serif font-black tracking-widest text-amber-700">RYL</span>
        </div>
      </div>

      {/* Numeric Indicator for quick scan */}
      <span className={`text-[9px] sm:text-[10px] font-bold leading-none ${isMyTeam ? 'text-amber-400' : 'text-slate-200'}`}>
        {score}/6
      </span>
    </div>
  );
};

