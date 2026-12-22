import { GameAnnouncement } from '../shared/types';

export type AnnouncementKind = GameAnnouncement['kind'];

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  wave: OscillatorType,
  peakGain: number
): void {
  const start = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/**
 * Plays a lightweight lo-fi Web Audio chime for major auction & season announcements.
 * Safely no-ops if disabled or if browser audio playback is unavailable/blocked.
 */
export function playAnnouncementChime(kind: AnnouncementKind, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (kind) {
      case 'AUCTION_STYLE':
        // Crisp 2-note gavel ping (triangle wave)
        scheduleTone(ctx, 783.99, 0, 0.07, 'triangle', 0.14);
        scheduleTone(ctx, 1046.5, 0.08, 0.15, 'triangle', 0.16);
        break;
      case 'SEASON_START':
        // Rising 2-note chime
        scheduleTone(ctx, 523.25, 0, 0.1, 'triangle', 0.14);
        scheduleTone(ctx, 783.99, 0.11, 0.2, 'triangle', 0.16);
        break;
      case 'SEASON_END':
        // 3-note resolving triad
        scheduleTone(ctx, 659.25, 0, 0.1, 'triangle', 0.13);
        scheduleTone(ctx, 783.99, 0.1, 0.1, 'triangle', 0.14);
        scheduleTone(ctx, 1046.5, 0.2, 0.26, 'triangle', 0.16);
        break;
      case 'GAME_OVER':
        // 4-note fanfare
        scheduleTone(ctx, 523.25, 0, 0.1, 'triangle', 0.13);
        scheduleTone(ctx, 659.25, 0.1, 0.1, 'triangle', 0.13);
        scheduleTone(ctx, 783.99, 0.2, 0.1, 'triangle', 0.14);
        scheduleTone(ctx, 1046.5, 0.31, 0.36, 'triangle', 0.17);
        break;
    }
  } catch {
    // Ignore blocked autoplay or missing Web Audio support
  }
}
