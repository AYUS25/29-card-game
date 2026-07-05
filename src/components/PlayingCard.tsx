import React from 'react';
import { Card, SUIT_SYMBOLS, Suit } from '../types';

interface PlayingCardProps {
  card: Card;
  hidden?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  playable?: boolean;
  selected?: boolean;
}

const suitColorMap: Record<Suit, string> = {
  H: 'text-rose-600 font-serif',
  D: 'text-amber-600 font-serif', // Premium gold-orange diamonds
  C: 'text-neutral-950 font-serif',
  S: 'text-neutral-950 font-serif',
  JK: 'text-amber-500 font-serif',
};

// Rich ivory/linen casino felt look
const cardBgStyle = 'bg-linear-to-b from-[#fffefc] via-[#fbf9f4] to-[#f6f2e8] border-amber-700/30 hover:border-amber-600';

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  hidden = false,
  onClick,
  disabled = false,
  playable = true,
  selected = false,
}) => {
  if (hidden) {
    return (
      <div
        className="w-[38px] h-[54px] sm:w-[50px] sm:h-[72px] rounded-xl border-2 border-amber-500/60 bg-gradient-to-br from-[#7f1d1d] via-[#450a0a] to-[#7f1d1d] shadow-xl flex items-center justify-center relative select-none transform transition-all duration-300 hover:-translate-y-2 hover:scale-105 active:scale-95"
        style={{ contentVisibility: 'auto' }}
      >
        {/* Intricate royal symmetrical gold pattern back */}
        <div className="absolute inset-1 border border-amber-500/40 rounded-lg p-0.5 flex items-center justify-center">
          <div className="absolute inset-0.5 border border-dashed border-amber-500/20 rounded-md"></div>
          <div className="w-full h-full opacity-70 bg-[radial-gradient(#f59e0b_1px,transparent_1px)] [background-size:5px_5px] flex flex-col items-center justify-center">
            {/* Center Royal Gold Crest */}
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full border border-amber-500/40 bg-[#450a0a] flex items-center justify-center shadow-lg">
              <span className="text-amber-400 text-[10px] sm:text-xs font-serif font-bold tracking-tight">29</span>
            </div>
            <span className="text-amber-400/60 text-[9px] sm:text-[11px] font-serif mt-1">👑</span>
          </div>
        </div>
      </div>
    );
  }

  const { suit, rank, points } = card;
  const suitSymbol = SUIT_SYMBOLS[suit];

  return (
    <button
      onClick={() => {
        if (!disabled && playable && onClick) {
          onClick();
        }
      }}
      disabled={disabled || !playable}
      className={`
        w-[38px] h-[54px] sm:w-[50px] sm:h-[72px] rounded-xl border-2 shadow-md relative flex flex-col justify-between p-1 sm:p-1.5 select-none transition-all duration-300 text-left ${cardBgStyle}
        ${playable ? 'cursor-pointer hover:-translate-y-2.5 hover:shadow-[0_8px_20px_rgba(245,158,11,0.25)]' : ''}
        ${playable && !disabled ? 'ring-2 ring-emerald-500/60 border-emerald-500/80 shadow-[0_0_10px_rgba(16,185,129,0.2)]' : 'border-amber-700/20'}
        ${selected ? '-translate-y-4 shadow-xl ring-3 ring-amber-500 border-amber-500' : ''}
        ${!playable && !disabled ? 'opacity-40 cursor-not-allowed' : ''}
        ${!playable && disabled ? 'opacity-100 scale-105 border-amber-400 shadow-[0_10px_25px_rgba(0,0,0,0.6)]' : ''}
      `}
    >
      {/* Inner thin gold border frame */}
      <div className="absolute inset-0.5 border border-amber-500/15 rounded-[10px] pointer-events-none"></div>

      {/* Top Left pip */}
      <div className="flex flex-col items-start leading-none z-10">
        <span className="font-serif font-extrabold text-xs sm:text-base text-neutral-900 leading-none">{rank}</span>
        <span className={`text-[10px] sm:text-xs leading-none ${suitColorMap[suit]}`}>{suitSymbol}</span>
      </div>

      {/* Center Big Vintage Icon */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
        <div className="flex flex-col items-center">
          <span className={`text-lg sm:text-4xl font-serif font-extrabold opacity-30 ${suitColorMap[suit]}`}>
            {suitSymbol}
          </span>
        </div>
      </div>

      {/* Bottom Right pip */}
      <div className="flex flex-col items-end leading-none self-end z-10">
        <span className="text-[7px] sm:text-[8px] font-serif text-amber-700/95 font-bold select-none leading-none mb-0.5">
          {points > 0 ? `${points} pt${points > 1 ? 's' : ''}` : ''}
        </span>
        <span className="font-serif font-extrabold text-xs sm:text-base text-neutral-900 leading-none">
          {rank}
        </span>
      </div>
    </button>
  );
};
