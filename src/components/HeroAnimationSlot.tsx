import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { AnimationItem, LottiePlayer } from 'lottie-web';
import { useHeroAnimationData, useHeroTvClip } from '../hooks/useHeroAnimations';
import { HeroAnimationSlotId, is3DShowpieceSlot } from '../shared/heroAnimations';
import { prefersReducedMotion } from '../shared/motion';
import { HeroVideoClipSlot } from './HeroVideoClipSlot';

export interface HeroAnimationSlotProps {
  slotId: HeroAnimationSlotId;
  width?: number;
  height?: number;
  loop?: boolean;
  speed?: number;
  prefer3D?: boolean;
  accentColor?: string;
  className?: string;
  fallback: React.ReactNode;
}

const LazyThreeShowpiece = React.lazy(() => import('./ThreeShowpiece'));

interface ShowpieceErrorBoundaryProps {
  resetKey: string;
  onError: () => void;
  fallback: React.ReactNode;
  children: React.ReactNode;
}

interface ShowpieceErrorBoundaryState {
  hasError: boolean;
}

class ShowpieceErrorBoundary extends React.Component<
  ShowpieceErrorBoundaryProps,
  ShowpieceErrorBoundaryState
> {
  state: ShowpieceErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ShowpieceErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    this.props.onError();
  }

  componentDidUpdate(prevProps: ShowpieceErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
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
  prefer3D = false,
  accentColor,
  className,
  fallback,
}) => {
  const reducedMotion = prefersReducedMotion();
  const data = useHeroAnimationData(slotId);
  const tvClip = useHeroTvClip(slotId);
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const [mountState, setMountState] = useState<'IDLE' | 'MOUNTED' | 'FAILED'>('IDLE');
  const [clipFailed, setClipFailed] = useState(false);
  const [threeFailed, setThreeFailed] = useState(false);

  const tvClipKey = tvClip
    ? `${tvClip.webm ?? ''}|${tvClip.mov ?? ''}|${tvClip.mp4 ?? ''}|${tvClip.fallbackImage ?? ''}`
    : '';

  useEffect(() => {
    setClipFailed(false);
  }, [slotId, tvClipKey]);

  useEffect(() => {
    setThreeFailed(false);
  }, [slotId]);

  const handleClipError = useCallback(() => {
    setClipFailed(true);
  }, []);

  const handleThreeError = useCallback(() => {
    setThreeFailed(true);
  }, []);

  const useClipTier = !reducedMotion && Boolean(prefer3D) && Boolean(tvClip) && !clipFailed;
  const useThreeTier =
    !reducedMotion &&
    Boolean(prefer3D) &&
    !useClipTier &&
    is3DShowpieceSlot(slotId) &&
    !threeFailed;

  useEffect(() => {
    setMountState('IDLE');

    if (reducedMotion || useClipTier || useThreeTier || !data) {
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
  }, [slotId, data, reducedMotion, useClipTier, useThreeTier, loop, speed]);

  if (reducedMotion) {
    return <>{fallback}</>;
  }

  const slotStyle: React.CSSProperties = {
    width,
    height,
    pointerEvents: 'none',
  };

  const slotClassName = ['hero-lottie-slot', className].filter(Boolean).join(' ');

  // Tier 1: Custom transparent video/image clip (Spline / Jitter)
  if (useClipTier && tvClip) {
    return (
      <span className={slotClassName} style={slotStyle} aria-hidden="true">
        <HeroVideoClipSlot
          clip={tvClip}
          width={width}
          height={height}
          loop={loop}
          onError={handleClipError}
        />
      </span>
    );
  }

  // Tier 2: Built-in real-time WebGL 3D showpiece (code-split, TV & Desktop only)
  if (useThreeTier && is3DShowpieceSlot(slotId)) {
    return (
      <span className={slotClassName} style={slotStyle} aria-hidden="true">
        <ShowpieceErrorBoundary
          resetKey={slotId}
          onError={handleThreeError}
          fallback={<span className="hero-lottie-slot-fallback">{fallback}</span>}
        >
          <Suspense fallback={<span className="hero-lottie-slot-fallback">{fallback}</span>}>
            <LazyThreeShowpiece
              slotId={slotId}
              width={width}
              height={height}
              accentColor={accentColor}
              loop={loop}
              onError={handleThreeError}
            />
          </Suspense>
        </ShowpieceErrorBoundary>
      </span>
    );
  }

  // Tier 4 fallback when Lottie is unavailable or failed to mount
  if (!data || mountState === 'FAILED') {
    return <>{fallback}</>;
  }

  // Tier 3: Phase 2 Lottie JSON (lottie_light)
  return (
    <span className={slotClassName} style={slotStyle} aria-hidden="true">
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
