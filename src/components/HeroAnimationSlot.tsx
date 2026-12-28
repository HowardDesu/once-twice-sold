import React, { useEffect, useRef, useState } from 'react';
import type { AnimationItem, LottiePlayer } from 'lottie-web';
import { useHeroAnimationData } from '../hooks/useHeroAnimations';
import { HeroAnimationSlotId } from '../shared/heroAnimations';
import { prefersReducedMotion } from '../shared/motion';

export interface HeroAnimationSlotProps {
  slotId: HeroAnimationSlotId;
  width?: number;
  height?: number;
  loop?: boolean;
  speed?: number;
  className?: string;
  fallback: React.ReactNode;
}

let lottieLightPromise: Promise<LottiePlayer | null> | null = null;

function loadLottieLight(): Promise<LottiePlayer | null> {
  if (!lottieLightPromise) {
    lottieLightPromise = import('lottie-web/build/player/lottie_light')
      .then((mod) => {
        const raw = mod as unknown as { default?: LottiePlayer } & Partial<LottiePlayer>;
        const player = raw.default ?? (raw as LottiePlayer);
        return typeof player?.loadAnimation === 'function' ? player : null;
      })
      .catch(() => null);
  }
  return lottieLightPromise;
}

export const HeroAnimationSlot: React.FC<HeroAnimationSlotProps> = ({
  slotId,
  width,
  height,
  loop = false,
  speed,
  className,
  fallback,
}) => {
  const data = useHeroAnimationData(slotId);
  const reducedMotion = prefersReducedMotion();
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const [mountState, setMountState] = useState<'IDLE' | 'MOUNTED' | 'FAILED'>('IDLE');

  useEffect(() => {
    setMountState('IDLE');

    if (reducedMotion || !data) {
      return;
    }

    let cancelled = false;
    let anim: AnimationItem | null = null;

    void loadLottieLight().then((lottie) => {
      if (cancelled) return;
      const container = containerRef.current;
      if (!lottie || !container) {
        setMountState('FAILED');
        return;
      }

      try {
        container.innerHTML = '';
        anim = lottie.loadAnimation({
          container,
          renderer: 'svg',
          loop: Boolean(loop),
          autoplay: true,
          animationData: structuredClone(data),
        });
        if (typeof speed === 'number' && Number.isFinite(speed) && speed > 0) {
          anim.setSpeed(speed);
        }
        setMountState('MOUNTED');
      } catch {
        anim?.destroy();
        anim = null;
        if (!cancelled) {
          setMountState('FAILED');
        }
      }
    });

    return () => {
      cancelled = true;
      if (anim) {
        try {
          anim.destroy();
        } catch {
          // Ignore teardown errors on already-detached containers.
        }
        anim = null;
      }
    };
  }, [slotId, data, reducedMotion, loop, speed]);

  if (reducedMotion || !data || mountState === 'FAILED') {
    return <>{fallback}</>;
  }

  const slotStyle: React.CSSProperties = {
    width,
    height,
    pointerEvents: 'none',
  };

  return (
    <span
      className={['hero-lottie-slot', className].filter(Boolean).join(' ')}
      style={slotStyle}
      aria-hidden="true"
    >
      <span
        ref={containerRef}
        className="hero-lottie-slot-canvas"
        style={{ width: '100%', height: '100%', pointerEvents: 'none' }}
      />
      {mountState !== 'MOUNTED' && (
        <span className="hero-lottie-slot-fallback">{fallback}</span>
      )}
    </span>
  );
};
