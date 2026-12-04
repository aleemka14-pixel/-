import React, { memo, useEffect, useRef } from 'react';

interface MatrixStream {
  x: number;
  y: number;
  speed: number;
  length: number;
  chars: string[];
  opacity: number;
  highlightIdx: number;
  tickCounter: number;
}

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
}

const BINARY_MATRIX_BG_URL =
  '/assets/aistudio/matrix-style-binary-code-digital-background-with-falling-numbers_1017-25336_b8e12937.jpg';

/**
 * MatrixBackground (Matrix 3.0 Atmospheric Backdrop)
 * Visual balance:
 * - 75-85% deep uncluttered obsidian dark canvas (#030805)
 * - 10-15% slow, low-density falling 0/1 columns + precision perimeter circuit traces
 * - 5-10% soft neon-green ambient particles & edge luminance
 * Optimized for 60 FPS scroll performance with automatic pause on hidden tabs
 * and full respect for prefers-reduced-motion.
 */
export const MatrixBackground = memo(function MatrixBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let reducedMotion = Boolean(motionQuery?.matches);
    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let streams: MatrixStream[] = [];
    let particles: AmbientParticle[] = [];
    let lastFrameTime = 0;

    const makeChar = () => (Math.random() > 0.5 ? '1' : '0');

    const initScene = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      // Cap DPR at 1.5 so canvas fill remains light on high-density displays
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isMobile = width < 768;
      // Sparse column spacing so background stays calm and uncluttered
      const colSpacing = isMobile ? 54 : 46;
      const maxCols = isMobile ? 10 : 24;
      const totalPossible = Math.max(4, Math.floor(width / colSpacing));
      const count = Math.min(maxCols, totalPossible);

      streams = Array.from({ length: count }, (_, idx) => {
        // Prefer subtle framing along left/right and upper-mid zones rather than cluttering center text
        const slot = (idx + 0.5) / count;
        const x = slot * width + (Math.random() - 0.5) * 18;
        const length = 7 + Math.floor(Math.random() * 10);
        return {
          x,
          y: Math.random() * (height + 240) - 240,
          speed: 0.38 + Math.random() * 0.55,
          length,
          chars: Array.from({ length }, makeChar),
          opacity: 0.09 + Math.random() * 0.14,
          highlightIdx: 0,
          tickCounter: Math.floor(Math.random() * 20),
        };
      });

      const particleCount = isMobile ? 10 : 20;
      particles = Array.from({ length: particleCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -0.12 - Math.random() * 0.22,
        radius: 1.1 + Math.random() * 1.6,
        alpha: 0.12 + Math.random() * 0.24,
        phase: Math.random() * Math.PI * 2,
      }));
    };

    const drawStaticOrAnimatedFrame = (animate: boolean, timestamp: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.font = '500 12px "DM Mono", monospace';
      ctx.textBaseline = 'top';

      const charStep = 16;

      for (let i = 0; i < streams.length; i++) {
        const s = streams[i];
        // Center readability attenuation: soften streams near horizontal center band
        const normCenterDist = Math.abs(s.x / Math.max(1, width) - 0.5) * 2;
        const zoneWeight = 0.52 + normCenterDist * 0.48;

        for (let c = 0; c < s.length; c++) {
          const cy = s.y - c * charStep;
          if (cy < -20 || cy > height + 20) continue;

          const falloff = 1 - c / s.length;
          const isLead = c === 0;
          const alpha = (isLead ? s.opacity * 1.55 : s.opacity * falloff) * zoneWeight;

          if (alpha <= 0.015) continue;

          if (isLead) {
            ctx.fillStyle = `rgba(139, 255, 170, ${Math.min(0.32, alpha)})`;
          } else {
            ctx.fillStyle = `rgba(57, 255, 121, ${Math.min(0.22, alpha)})`;
          }
          ctx.fillText(s.chars[c], s.x, cy);
        }

        if (animate) {
          s.y += s.speed;
          s.tickCounter += 1;
          if (s.tickCounter % 18 === 0) {
            const swapIndex = Math.floor(Math.random() * s.chars.length);
            s.chars[swapIndex] = makeChar();
          }
          if (s.y - s.length * charStep > height + 30) {
            s.y = -40 - Math.random() * 160;
            s.speed = 0.38 + Math.random() * 0.55;
          }
        }
      }

      // Soft neon-green ambient light particles
      const tSec = timestamp * 0.001;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const pulse = animate ? 0.65 + 0.35 * Math.sin(tSec * 1.2 + p.phase) : 0.75;
        const a = p.alpha * pulse;

        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius * 5.5);
        grad.addColorStop(0, `rgba(139, 255, 170, ${a})`);
        grad.addColorStop(0.35, `rgba(57, 255, 121, ${a * 0.45})`);
        grad.addColorStop(1, 'rgba(57, 255, 121, 0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 5.5, 0, Math.PI * 2);
        ctx.fill();

        if (animate) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y < -20) {
            p.y = height + 20;
            p.x = Math.random() * width;
          }
          if (p.x < -20) p.x = width + 20;
          if (p.x > width + 20) p.x = -20;
        }
      }
    };

    const loop = (timestamp: number) => {
      if (document.hidden || reducedMotion) return;
      // Throttle draw cadence to ~32ms (~30 FPS) for ultra-low CPU & smooth 60 FPS UI
      if (timestamp - lastFrameTime >= 32) {
        lastFrameTime = timestamp;
        drawStaticOrAnimatedFrame(true, timestamp);
      }
      rafId = requestAnimationFrame(loop);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafId);
      } else if (!reducedMotion) {
        lastFrameTime = 0;
        rafId = requestAnimationFrame(loop);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      cancelAnimationFrame(rafId);
      if (reducedMotion) {
        drawStaticOrAnimatedFrame(false, 0);
      } else if (!document.hidden) {
        rafId = requestAnimationFrame(loop);
      }
    };

    initScene();
    if (reducedMotion) {
      drawStaticOrAnimatedFrame(false, 0);
    } else if (!document.hidden) {
      rafId = requestAnimationFrame(loop);
    }

    window.addEventListener('resize', initScene, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery?.addEventListener?.('change', handleMotionChange);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', initScene);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery?.removeEventListener?.('change', handleMotionChange);
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Layer 1: Calm obsidian radial depth */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 45% at 50% 0%, rgba(23, 77, 44, 0.14) 0%, rgba(3, 8, 5, 0) 65%), #030805',
        }}
      />

      {/* Layer 2: Faint, radially masked emerald binary ambient texture along viewport periphery */}
      <div
        className="absolute inset-0 opacity-[0.065]"
        style={{
          backgroundImage: `url(${BINARY_MATRIX_BG_URL})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          maskImage:
            'radial-gradient(ellipse 75% 65% at 50% 42%, transparent 25%, rgba(0, 0, 0, 0.55) 75%, rgba(0, 0, 0, 0.95) 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 75% 65% at 50% 42%, transparent 25%, rgba(0, 0, 0, 0.55) 75%, rgba(0, 0, 0, 0.95) 100%)',
        }}
      />

      {/* Layer 3: Precision SVG circuit-board trace geometry tucked quietly into outer viewport corners */}
      <svg
        className="hidden lg:block absolute top-16 right-0 w-[420px] h-[340px] opacity-[0.11] text-[#39FF79]"
        viewBox="0 0 420 340"
        fill="none"
      >
        <path
          d="M420 36H320L288 68H206L182 92H112"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.6"
        />
        <path
          d="M420 96H348L318 126H246"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.45"
        />
        <path
          d="M372 0V82L340 114V198L304 234"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.38"
        />
        <circle cx="112" cy="92" r="2.5" fill="currentColor" fillOpacity="0.7" />
        <circle cx="246" cy="126" r="2.5" fill="currentColor" fillOpacity="0.6" />
        <circle cx="304" cy="234" r="2.5" fill="currentColor" fillOpacity="0.5" />
      </svg>

      <svg
        className="hidden lg:block absolute bottom-12 left-0 w-[380px] h-[280px] opacity-[0.09] text-[#39FF79]"
        viewBox="0 0 380 280"
        fill="none"
      >
        <path
          d="M0 240H96L128 208H212L240 180H306"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.6"
        />
        <path
          d="M0 176H74L104 146H172"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.4"
        />
        <circle cx="306" cy="180" r="2.5" fill="currentColor" fillOpacity="0.7" />
        <circle cx="172" cy="146" r="2.5" fill="currentColor" fillOpacity="0.55" />
      </svg>

      {/* Layer 4: Slow binary 0/1 digital rain + soft ambient neon particles */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  );
});
