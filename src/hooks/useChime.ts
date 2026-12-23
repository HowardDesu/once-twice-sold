import {
  computeEffectiveGain,
  MAX_SAFE_GAIN,
  resolveAnnouncementCue,
  resolveUrgentTickCue,
  SFX_CUES,
  SfxCueId,
  SfxCueSpec,
  SfxFoleyKind,
  SfxFoleyLayer,
  SfxMode,
  shouldPlayCue,
} from '../shared/sfxCues';
import { AnnouncementKind, AuctionType } from '../shared/types';

export type { SfxCueId, SfxFoleyKind, SfxMode };

let sharedAudioCtx: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;
let silentPrimed = false;
const lastPlayedAt = new Map<SfxCueId, number>();

function getAudioContext(createIfMissing = true): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    if (!createIfMissing) return null;
    sharedAudioCtx = new Ctor();
    sharedNoiseBuffer = null;
    silentPrimed = false;
  }
  return sharedAudioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuffer && sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.25));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  sharedNoiseBuffer = buffer;
  return buffer;
}

function scheduleNoiseBurst(
  ctx: AudioContext,
  startSec: number,
  durationSec: number,
  filterFreq: number,
  filterQ: number,
  peakGain: number
): void {
  if (peakGain <= 0.0001) return;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(filterFreq, startSec);
  filter.Q.setValueAtTime(filterQ, startSec);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.exponentialRampToValueAtTime(peakGain, startSec + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, startSec + durationSec);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  src.start(startSec);
  src.stop(startSec + durationSec + 0.01);
}

function schedulePitchDrop(
  ctx: AudioContext,
  startSec: number,
  durationSec: number,
  startFreq: number,
  endFreq: number,
  peakGain: number,
  wave: OscillatorType = 'triangle'
): void {
  if (peakGain <= 0.0001) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(startFreq, startSec);
  osc.frequency.exponentialRampToValueAtTime(endFreq, startSec + durationSec);

  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.exponentialRampToValueAtTime(peakGain, startSec + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startSec + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startSec);
  osc.stop(startSec + durationSec + 0.01);
}

function scheduleFoley(
  ctx: AudioContext,
  layer: SfxFoleyLayer,
  effectiveGain: number
): void {
  if (effectiveGain <= 0.0001) return;
  const base = ctx.currentTime + layer.offsetMs / 1000;

  switch (layer.kind) {
    case 'GAVEL_BANG': {
      // Soft knock + heavy crisp wooden strike
      scheduleNoiseBurst(ctx, base, 0.026, 1050, 2.4, effectiveGain * 0.65);
      schedulePitchDrop(ctx, base, 0.05, 290, 115, effectiveGain * 0.55);

      const strike = base + 0.095;
      scheduleNoiseBurst(ctx, strike, 0.032, 1050, 2.4, effectiveGain);
      schedulePitchDrop(ctx, strike, 0.058, 310, 110, effectiveGain * 0.9);
      return;
    }
    case 'CARD_SNAP': {
      scheduleNoiseBurst(ctx, base, 0.024, 2400, 1.4, effectiveGain);
      schedulePitchDrop(ctx, base, 0.028, 190, 95, effectiveGain * 0.45);
      return;
    }
    case 'COIN_CLINK': {
      const partials: Array<[number, number, number]> = [
        [2630, 0, 0.12],
        [3870, 0.055, 0.10],
        [4950, 0.125, 0.13],
        [3120, 0.21, 0.14],
      ];
      const coinGain = effectiveGain * 0.55;
      for (const [freq, delay, dur] of partials) {
        const start = base + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(coinGain, start + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.015);
      }
      return;
    }
    case 'BLIND_COUNTDOWN': {
      // Three dry wood-tick clicks + quick paper reveal snap
      scheduleNoiseBurst(ctx, base, 0.018, 1800, 4.0, effectiveGain * 0.78);
      scheduleNoiseBurst(ctx, base + 0.11, 0.018, 1800, 4.0, effectiveGain * 0.88);
      scheduleNoiseBurst(ctx, base + 0.22, 0.018, 1800, 4.0, effectiveGain);
      scheduleNoiseBurst(ctx, base + 0.33, 0.024, 2400, 1.4, effectiveGain * 0.85);
      return;
    }
  }
}

/**
 * Unlocks/resumes the shared AudioContext on user gesture (required by mobile Safari/Chrome).
 * Handles iOS Safari's 'interrupted' state after backgrounding or phone calls.
 */
export function unlockAudio(): void {
  try {
    const ctx = getAudioContext(true);
    if (!ctx) return;

    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      void ctx.resume().catch(() => {});
    }

    if (!silentPrimed) {
      silentPrimed = true;
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch {
    // Ignore blocked autoplay or missing Web Audio support
  }
}

export function isAudioLocked(): boolean {
  const ctx = getAudioContext(false);
  if (!ctx) return true;
  return ctx.state !== 'running';
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  offsetMs: number,
  durationMs: number,
  wave: OscillatorType,
  peakGain: number,
  attackMs = 10
): void {
  if (peakGain <= 0.0001 || freq <= 0 || durationMs <= 0) return;

  const start = ctx.currentTime + offsetMs / 1000;
  const duration = Math.max(0.025, durationMs / 1000);
  const attack = Math.min(duration * 0.45, Math.max(0.006, attackMs / 1000));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peakGain, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export interface PlayCueOptions {
  isPersonal?: boolean;
  bypassCooldown?: boolean;
}

export function playCueSpec(
  cue: SfxCueSpec,
  mode: SfxMode,
  options?: PlayCueOptions
): boolean {
  if (!shouldPlayCue(cue, mode, options)) return false;

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!options?.bypassCooldown && cue.cooldownMs > 0) {
    const prev = lastPlayedAt.get(cue.id);
    if (prev !== undefined && now - prev < cue.cooldownMs) {
      return false;
    }
  }

  try {
    const ctx = getAudioContext(true);
    if (!ctx) return false;

    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      void ctx.resume().catch(() => {});
    }

    for (const tone of cue.tones) {
      const effectiveGain = computeEffectiveGain(cue, tone.peakGain, mode, options);
      scheduleTone(
        ctx,
        tone.freq,
        tone.offsetMs,
        tone.durationMs,
        tone.wave,
        effectiveGain,
        tone.attackMs
      );
    }
    if (cue.foley) {
      for (const layer of cue.foley) {
        const effectiveGain = computeEffectiveGain(cue, layer.peakGain, mode, options);
        scheduleFoley(ctx, layer, effectiveGain);
      }
    }
    lastPlayedAt.set(cue.id, now);
    return true;
  } catch {
    return false;
  }
}

export function playSfxCue(
  cueId: SfxCueId,
  mode: SfxMode,
  options?: PlayCueOptions
): boolean {
  const cue = SFX_CUES[cueId];
  return playCueSpec(cue, mode, options);
}

export function playUrgentTick(secondsLeft: number, mode: SfxMode): boolean {
  return playCueSpec(resolveUrgentTickCue(secondsLeft), mode, { isPersonal: true });
}

export function playAnnouncementChime(
  kind: AnnouncementKind,
  enabledOrMode: boolean | SfxMode,
  auctionType?: AuctionType
): boolean {
  const mode: SfxMode =
    typeof enabledOrMode === 'boolean' ? (enabledOrMode ? 'ALL' : 'OFF') : enabledOrMode;
  const cue = resolveAnnouncementCue(kind, auctionType);
  return playCueSpec(cue, mode);
}

export function playFoleyPreview(kind: SfxFoleyKind, peakGain = 0.2): boolean {
  try {
    unlockAudio();
    const ctx = getAudioContext(true);
    if (!ctx) return false;

    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      void ctx.resume().catch(() => {});
    }

    const clamped = Math.max(0, Math.min(MAX_SAFE_GAIN, peakGain));
    if (clamped <= 0.0001) return false;

    scheduleFoley(ctx, { kind, offsetMs: 0, peakGain: clamped }, clamped);
    return true;
  } catch {
    return false;
  }
}

export function playModeConfirmPing(mode: SfxMode): void {
  if (mode === 'OFF') return;
  unlockAudio();
  playCueSpec(SFX_CUES.MODE_CONFIRM, mode, { isPersonal: true, bypassCooldown: true });
}
