import React from 'react';
import heroMatrixPlanet from '../../assets/images/hero_matrix_planet_1795967781534.jpg';
import marketCryptoBtc from '../../assets/images/market_crypto_btc_1795967779709.jpg';
import marketSpaceLaunch from '../../assets/images/market_space_launch_1795967779758.jpg';
import marketFinanceMacro from '../../assets/images/market_finance_macro_1795967779564.jpg';
import marketTechAi from '../../assets/images/market_tech_ai_1795967779622.jpg';
import marketSportsArena from '../../assets/images/market_sports_arena_1795967780705.jpg';
import type { MatrixMarket } from '../../types/matrix';

export const HERO_PLANET_IMAGE = heroMatrixPlanet;

export function getMarketVisual(market: Pick<MatrixMarket, 'id' | 'category' | 'title'>): {
  src: string;
  alt: string;
  fallbackGradient: string;
} {
  const id = (market.id || '').toLowerCase();
  const cat = (market.category || '').toLowerCase();
  const title = (market.title || '').toLowerCase();

  if (id.includes('orbital') || id.includes('space') || title.includes('mars') || title.includes('rocket') || title.includes('orbital')) {
    return {
      src: marketSpaceLaunch,
      alt: market.title,
      fallbackGradient: 'from-[#0B2216] via-[#07110B] to-[#030805]',
    };
  }
  if (cat === 'crypto' || title.includes('bitcoin') || title.includes('ethereum') || title.includes('btc')) {
    return {
      src: marketCryptoBtc,
      alt: market.title,
      fallbackGradient: 'from-[#0D2719] via-[#07110B] to-[#030805]',
    };
  }
  if (cat === 'sports' || title.includes('champions') || title.includes('cup')) {
    return {
      src: marketSportsArena,
      alt: market.title,
      fallbackGradient: 'from-[#0B1F14] via-[#07110B] to-[#030805]',
    };
  }
  if (cat === 'technology' || title.includes('ai') || title.includes('quantum')) {
    return {
      src: marketTechAi,
      alt: market.title,
      fallbackGradient: 'from-[#0E281A] via-[#07110B] to-[#030805]',
    };
  }
  if (cat === 'finance' || cat === 'economics' || cat === 'business' || title.includes('rate') || title.includes('s&p') || title.includes('cpi')) {
    return {
      src: marketFinanceMacro,
      alt: market.title,
      fallbackGradient: 'from-[#0A1E13] via-[#07110B] to-[#030805]',
    };
  }
  return {
    src: heroMatrixPlanet,
    alt: market.title,
    fallbackGradient: 'from-[#0B2216] via-[#07110B] to-[#030805]',
  };
}

export const MATRIX_LOGO_URL = '/assets/aistudio/b4eb3e08-bfba-46cd-bb67-afa4dcdc890c_eedfbf25.png';

export function MatrixLogoMark({
  height = 38,
  framed = false,
  className = '',
}: {
  size?: number;
  height?: number;
  framed?: boolean;
  className?: string;
}) {
  // Source asset is 1254x1254 (bg #0A151C). Lettering spans x: 3.6%..95.7%, y: 30.3%..62.8% (center 46.55%).
  const width = Math.round(height * 2.75);
  return (
    <span
      className={`relative inline-block overflow-hidden shrink-0 select-none ${
        framed ? 'rounded-xl bg-[#0A151C] px-2' : ''
      } ${className}`}
      style={{
        height: `${height}px`,
        width: `${framed ? width + 16 : width}px`,
      }}
    >
      <img
        src={MATRIX_LOGO_URL}
        alt="Matrix"
        referrerPolicy="no-referrer"
        style={{
          width: framed ? `${width}px` : '100%',
          height: 'auto',
          position: 'absolute',
          left: framed ? '8px' : '0px',
          top: '50%',
          transform: 'translateY(-46.55%)',
        }}
        className="max-w-none block pointer-events-none select-none"
      />
    </span>
  );
}
