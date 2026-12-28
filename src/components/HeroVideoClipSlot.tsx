import React, { useEffect, useRef } from 'react';
import type { TvClipEntry } from '../shared/heroAnimations';

export interface HeroVideoClipSlotProps {
  clip: TvClipEntry;
  width?: number;
  height?: number;
  loop?: boolean;
  onError: () => void;
  className?: string;
}

interface ClipSource {
  src: string;
  type: string;
}

export const HeroVideoClipSlot: React.FC<HeroVideoClipSlotProps> = ({
  clip,
  width,
  height,
  loop = false,
  onError,
  className,
}) => {
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const sources: ClipSource[] = [];
  if (clip.mov) {
    sources.push({ src: clip.mov, type: 'video/quicktime' });
  }
  if (clip.webm) {
    sources.push({ src: clip.webm, type: 'video/webm' });
  }
  if (clip.mp4) {
    sources.push({ src: clip.mp4, type: 'video/mp4' });
  }

  const hasVideo = sources.length > 0;
  const hasImage = !hasVideo && Boolean(clip.fallbackImage);

  useEffect(() => {
    if (!hasVideo && !hasImage) {
      onErrorRef.current();
    }
  }, [hasVideo, hasImage, clip.mov, clip.webm, clip.mp4, clip.fallbackImage]);

  if (!hasVideo && !hasImage) {
    return null;
  }

  const style: React.CSSProperties = {
    width,
    height,
    pointerEvents: 'none',
    objectFit: 'contain',
    display: 'block',
  };

  const mediaClassName = ['hero-clip-media', className].filter(Boolean).join(' ');

  if (hasVideo) {
    const videoKey = sources.map((s) => s.src).join('|');
    return (
      <video
        key={videoKey}
        className={mediaClassName}
        style={style}
        autoPlay
        muted
        playsInline
        loop={Boolean(loop)}
        aria-hidden="true"
        onError={() => onErrorRef.current()}
      >
        {sources.map((source, index) => (
          <source
            key={source.src}
            src={source.src}
            type={source.type}
            onError={
              index === sources.length - 1 ? () => onErrorRef.current() : undefined
            }
          />
        ))}
      </video>
    );
  }

  return (
    <img
      className={mediaClassName}
      style={style}
      src={clip.fallbackImage}
      alt=""
      aria-hidden="true"
      onError={() => onErrorRef.current()}
    />
  );
};
