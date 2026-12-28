import {
  clampMasterVolume,
  computeEffectiveGain,
  computePitchMultiplier,
  DEFAULT_SFX_VOLUME,
  MAX_SAFE_GAIN,
  resolveAnnouncementCue,
  resolveUrgentTickCue,
  ROOM_LOBBY_CUE_IDS,
  SFX_CUES,
  SFX_VOLUME_STORAGE_KEY,
  SfxCueId,
  SfxCueSpec,
  SfxFoleyKind,
  SfxFoleyLayer,
  SfxMode,
  shouldPlayCue,
} from '../shared/sfxCues';
import { AnnouncementKind, AuctionType } from '../shared/types';

export type { SfxCueId, SfxFoleyKind, SfxMode };
export { ROOM_LOBBY_CUE_IDS };

const BID_STREAK_WINDOW_MS = 4000;

let sharedAudioCtx: AudioContext | null = null;
let sharedMasterGain: GainNode | null = null;
let sharedLimiter: DynamicsCompressorNode | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;
let silentPrimed = false;
let currentMasterVolume: number | null = null;
let bidStreakCount = 0;
let lastBidAtMs = 0;
let manifestLoadStarted = false;

const lastPlayedAt = new Map<SfxCueId, number>();
const loadedSamples = new Map<string, AudioBuffer>();

function readStoredSfxVolume(): number {
  if (typeof window === 'undefined') return DEFAULT_SFX_VOLUME;
  try {
    const raw = window.localStorage.getItem(SFX_VOLUME_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        return clampMasterVolume(parsed);
      }
    }
  } catch {
    // Ignore storage access errors (private browsing)
  }
  return DEFAULT_SFX_VOLUME;
}

export function getMasterVolume(): number {
  if (currentMasterVolume === null) {
    currentMasterVolume = readStoredSfxVolume();
  }
  return currentMasterVolume;
}

export function setMasterVolume(vol: number): number {
  const clamped = clampMasterVolume(vol);
  currentMasterVolume = clamped;
  try {
    window.localStorage.setItem(SFX_VOLUME_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage access errors
  }
  if (sharedMasterGain && sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    sharedMasterGain.gain.setTargetAtTime(clamped, sharedAudioCtx.currentTime, 0.015);
  }
  return clamped;
}

export function getLoadedSampleIds(): string[] {
  return Array.from(loadedSamples.keys());
}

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
    sharedMasterGain = null;
    sharedLimiter = null;
    silentPrimed = false;
  }
  return sharedAudioCtx;
}

function getMasterOutput(ctx: AudioContext): AudioNode {
  if (!sharedMasterGain || !sharedLimiter) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(getMasterVolume(), ctx.currentTime);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-12, ctx.currentTime);
    limiter.knee.setValueAtTime(18, ctx.currentTime);
    limiter.ratio.setValueAtTime(6, ctx.currentTime);
    limiter.attack.setValueAtTime(0.003, ctx.currentTime);
    limiter.release.setValueAtTime(0.12, ctx.currentTime);

    gain.connect(limiter);
    limiter.connect(ctx.destination);

    sharedMasterGain = gain;
    sharedLimiter = limiter;
  }
  return sharedMasterGain;
}

function ensureSampleManifestLoaded(): void {
  if (manifestLoadStarted || typeof window === 'undefined' || typeof fetch !== 'function') {
    return;
  }
  manifestLoadStarted = true;
  void fetch('/sfx/manifest.json')
    .then((res) => (res.ok ? res.json() : null))
    .then(async (data: { files?: Record<string, string> } | null) => {
      const files = data?.files;
      if (!files || typeof files !== 'object') return;
      const entries = Object.entries(files).filter(
        ([, url]) => typeof url === 'string' && url.trim().length > 0
      );
      if (entries.length === 0) return;

      const ctx = getAudioContext(true);
      if (!ctx) return;

      await Promise.all(
        entries.map(async ([id, url]) => {
          try {
            const resp = await fetch(url);
            if (!resp.ok) return;
            const buf = await resp.arrayBuffer();
            const decoded = await ctx.decodeAudioData(buf);
            loadedSamples.set(id, decoded);
          } catch {
            // Silently fall back to Web Audio synth on missing/corrupt samples
          }
        })
      );
    })
    .catch(() => {
      // Offline or no manifest present — synth fallback stays active
    });
}

function playSampleBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  offsetMs: number,
  gainValue: number,
  playbackRate = 1
): void {
  if (gainValue <= 0.0001) return;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.setValueAtTime(Math.max(0.5, Math.min(2, playbackRate)), ctx.currentTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0, Math.min(1, gainValue)), ctx.currentTime);

  src.connect(gain);
  gain.connect(getMasterOutput(ctx));
  src.start(ctx.currentTime + offsetMs / 1000);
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
  gain.connect(getMasterOutput(ctx));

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
  gain.connect(getMasterOutput(ctx));

  osc.start(startSec);
  osc.stop(startSec + durationSec + 0.01);
}

function scheduleFoley(
  ctx: AudioContext,
  layer: SfxFoleyLayer,
  effectiveGain: number,
  pitchMult = 1
): void {
  if (effectiveGain <= 0.0001) return;

  const sample = loadedSamples.get(layer.kind);
  if (sample) {
    playSampleBuffer(ctx, sample, layer.offsetMs, Math.min(1, effectiveGain * 4), pitchMult);
    return;
  }

  const base = ctx.currentTime + layer.offsetMs / 1000;

  switch (layer.kind) {
    case 'GAVEL_BANG': {
      // Soft lead knock
      scheduleNoiseBurst(ctx, base, 0.022, 1100 * pitchMult, 2.6, effectiveGain * 0.5);
      schedulePitchDrop(ctx, base, 0.045, 290 * pitchMult, 118 * pitchMult, effectiveGain * 0.48, 'triangle');

      // Heavy layered hardwood strike (body resonance + wood block + mallet click)
      const strike = base + 0.09;
      schedulePitchDrop(ctx, strike, 0.072, 165 * pitchMult, 72 * pitchMult, effectiveGain * 0.85, 'sine');
      schedulePitchDrop(ctx, strike, 0.056, 320 * pitchMult, 120 * pitchMult, effectiveGain * 0.72, 'triangle');
      scheduleNoiseBurst(ctx, strike, 0.024, 1250 * pitchMult, 2.5, effectiveGain * 0.95);
      return;
    }
    case 'CARD_SNAP': {
      // Crisp cardstock flick + soft felt landing thud
      scheduleNoiseBurst(ctx, base, 0.016, 2800 * pitchMult, 1.5, effectiveGain);
      schedulePitchDrop(ctx, base + 0.006, 0.022, 150 * pitchMult, 78 * pitchMult, effectiveGain * 0.42, 'sine');
      return;
    }
    case 'COIN_CLINK': {
      // Warm staggered brass coin partials with subtle micro-detune
      const partials: Array<[number, number, number, number]> = [
        [2480, 0, 0.13, 0.55],
        [3310, 0.052, 0.11, 0.48],
        [4180, 0.118, 0.14, 0.42],
        [5120, 0.195, 0.15, 0.36],
      ];
      for (const [freq, delay, dur, scale] of partials) {
        const start = base + delay;
        const detuned = freq * (1 + (Math.random() * 2 - 1) * 0.006) * pitchMult;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(detuned, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(effectiveGain * scale, start + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(getMasterOutput(ctx));
        osc.start(start);
        osc.stop(start + dur + 0.015);
      }
      return;
    }
    case 'BLIND_COUNTDOWN': {
      // Three dry wood-knocks synced to BlindRevealModal's 850ms shake → open flip
      scheduleNoiseBurst(ctx, base, 0.018, 1650 * pitchMult, 4.0, effectiveGain * 0.72);
      scheduleNoiseBurst(ctx, base + 0.26, 0.018, 1780 * pitchMult, 4.0, effectiveGain * 0.85);
      scheduleNoiseBurst(ctx, base + 0.52, 0.018, 1920 * pitchMult, 4.0, effectiveGain);
      // Crisp paper-open snap right before reveal flip
      scheduleNoiseBurst(ctx, base + 0.8, 0.024, 2600 * pitchMult, 1.5, effectiveGain * 0.88);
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

    getMasterOutput(ctx);
    ensureSampleManifestLoaded();

    if (!silentPrimed) {
      silentPrimed = true;
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(getMasterOutput(ctx));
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
  gain.connect(getMasterOutput(ctx));

  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export interface PlayCueOptions {
  isPersonal?: boolean;
  bypassCooldown?: boolean;
  pitchStep?: number;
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

  let streak = options?.pitchStep ?? 0;
  if (cue.id === 'BID_PLACED' && options?.pitchStep === undefined) {
    if (now - lastBidAtMs <= BID_STREAK_WINDOW_MS) {
      bidStreakCount = Math.min(6, bidStreakCount + 1);
    } else {
      bidStreakCount = 0;
    }
    lastBidAtMs = now;
    streak = bidStreakCount;
  }

  const pitchMult = computePitchMultiplier(cue.id, streak, Math.random() * 2 - 1);

  try {
    const ctx = getAudioContext(true);
    if (!ctx) return false;

    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      void ctx.resume().catch(() => {});
    }

    getMasterOutput(ctx);
    ensureSampleManifestLoaded();

    const cueSample = loadedSamples.get(cue.id);
    if (cueSample) {
      const sampleGain = computeEffectiveGain(cue, 0.22, mode, options) * 4;
      playSampleBuffer(ctx, cueSample, 0, sampleGain, pitchMult);
      lastPlayedAt.set(cue.id, now);
      return true;
    }

    for (const tone of cue.tones) {
      const effectiveGain = computeEffectiveGain(cue, tone.peakGain, mode, options);
      scheduleTone(
        ctx,
        tone.freq * pitchMult,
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
        scheduleFoley(ctx, layer, effectiveGain, pitchMult);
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

    const jitter = Math.random() * 2 - 1;
    const pitchMult = kind === 'CARD_SNAP' ? 1 + jitter * 0.04 : 1;
    scheduleFoley(ctx, { kind, offsetMs: 0, peakGain: clamped }, clamped, pitchMult);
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
