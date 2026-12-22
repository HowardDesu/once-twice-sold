import {
  computeEffectiveGain,
  resolveAnnouncementCue,
  resolveUrgentTickCue,
  SFX_CUES,
  SfxCueId,
  SfxCueSpec,
  SfxMode,
  shouldPlayCue,
} from '../shared/sfxCues';
import { AnnouncementKind, AuctionType } from '../shared/types';

export type { SfxCueId, SfxMode };

let sharedAudioCtx: AudioContext | null = null;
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
    silentPrimed = false;
  }
  return sharedAudioCtx;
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

export function playModeConfirmPing(mode: SfxMode): void {
  if (mode === 'OFF') return;
  unlockAudio();
  playCueSpec(SFX_CUES.MODE_CONFIRM, mode, { isPersonal: true, bypassCooldown: true });
}
