import { describe, expect, it } from 'vitest';
import {
  ALL_ANNOUNCEMENT_KINDS,
  ALL_AUCTION_TYPES,
  ANNOUNCEMENT_TO_CUE,
  AUCTION_TYPE_TO_CUE,
  BLIND_REVEAL_DELAY_MS,
  buildAuctionResultKey,
  clampMasterVolume,
  computeEffectiveGain,
  computePitchMultiplier,
  cycleSfxMode,
  DEFAULT_SFX_VOLUME,
  FOLEY_CUE_IDS,
  formatSfxModeLabel,
  GAMEPLAY_CUE_IDS,
  getAuctionStyleCueIdForPhase,
  getDefaultSfxMode,
  getSfxModeTitle,
  isTimeoutLogText,
  MAX_SAFE_GAIN,
  resolveAnnouncementCue,
  resolveUrgentTickCue,
  ROOM_LOBBY_CUE_IDS,
  ROOM_MODE_GAIN_SCALE,
  SFX_CUES,
  SfxCueId,
  SfxCueSpec,
  shouldFireRoomEnter,
  shouldPlayCue,
} from '../sfxCues';
import { AnnouncementKind, AuctionResult, AuctionType } from '../types';

function cueSignature(cue: SfxCueSpec): string {
  return cue.tones
    .map((t) => `${t.wave}:${t.freq}@${t.offsetMs}+${t.durationMs}`)
    .join('|');
}

function cueTotalDurationMs(cue: SfxCueSpec): number {
  return Math.max(...cue.tones.map((t) => t.offsetMs + t.durationMs));
}

function maxSimultaneousGain(cue: SfxCueSpec): number {
  const byOffset = new Map<number, number>();
  for (const tone of cue.tones) {
    byOffset.set(tone.offsetMs, (byOffset.get(tone.offsetMs) ?? 0) + tone.peakGain);
  }
  return Math.max(...byOffset.values());
}

describe('SFX Cue Catalog & Safety', () => {
  it('defines a distinct, non-silent SFX cue for every AnnouncementKind (all 9)', () => {
    const expectedKinds: AnnouncementKind[] = [
      'SEASON_START',
      'PLAYER_SEQUENCE',
      'CURRENT_PLAYER',
      'AUCTION_STYLE',
      'BID_WINNER',
      'NEXT_PLAYER',
      'SEASON_END_TRIGGER',
      'SEASON_END',
      'GAME_OVER',
    ];
    expect(ALL_ANNOUNCEMENT_KINDS).toHaveLength(9);
    expect([...ALL_ANNOUNCEMENT_KINDS].sort()).toEqual([...expectedKinds].sort());

    const seenIds = new Set<string>();
    const seenSignatures = new Set<string>();

    for (const kind of expectedKinds) {
      const mappedId = ANNOUNCEMENT_TO_CUE[kind];
      expect(mappedId, `missing mapping for ${kind}`).toBeDefined();
      const cue = resolveAnnouncementCue(kind);
      expect(cue, `missing cue spec for ${kind}`).toBeDefined();
      expect(cue.tones.length, `silent cue for ${kind}`).toBeGreaterThan(0);

      expect(seenIds.has(cue.id), `duplicate cue id ${cue.id} for ${kind}`).toBe(false);
      seenIds.add(cue.id);

      const sig = cueSignature(cue);
      expect(seenSignatures.has(sig), `duplicate tonal signature for ${kind}`).toBe(false);
      seenSignatures.add(sig);
    }
  });

  it('maps every AuctionType (all 5) to a distinct auction-style cue', () => {
    const expectedTypes: AuctionType[] = [
      'OPEN',
      'HIDDEN',
      'ONCE_AROUND',
      'FIXED_PRICE',
      'DOUBLE',
    ];
    expect(ALL_AUCTION_TYPES).toHaveLength(5);
    expect([...ALL_AUCTION_TYPES].sort()).toEqual([...expectedTypes].sort());

    const fallbackCue = resolveAnnouncementCue('AUCTION_STYLE');
    const seenIds = new Set<string>([fallbackCue.id]);
    const seenSignatures = new Set<string>([cueSignature(fallbackCue)]);

    for (const auctionType of expectedTypes) {
      const mappedId = AUCTION_TYPE_TO_CUE[auctionType];
      expect(mappedId, `missing auction cue mapping for ${auctionType}`).toBeDefined();

      const cue = resolveAnnouncementCue('AUCTION_STYLE', auctionType);
      expect(cue.id).toBe(mappedId);
      expect(cue.tones.length, `silent cue for auction type ${auctionType}`).toBeGreaterThan(0);

      expect(seenIds.has(cue.id), `duplicate cue id ${cue.id} for ${auctionType}`).toBe(false);
      seenIds.add(cue.id);

      const sig = cueSignature(cue);
      expect(
        seenSignatures.has(sig),
        `duplicate tonal signature for auction type ${auctionType}`
      ).toBe(false);
      seenSignatures.add(sig);
    }
  });

  it('defines all required gameplay cues with valid frequencies and safe gains <= 0.25', () => {
    const requiredGameplayCues: SfxCueId[] = [
      'YOUR_TURN',
      'YOU_WON',
      'OTHER_WON',
      'NO_SALE',
      'BID_PLACED',
      'OUTBID',
      'PASS',
      'BLIND_LOCKED',
      'TICK_URGENT',
      'TIMEOUT',
    ];
    expect(GAMEPLAY_CUE_IDS).toHaveLength(10);
    expect([...GAMEPLAY_CUE_IDS].sort()).toEqual([...requiredGameplayCues].sort());

    for (const cueId of requiredGameplayCues) {
      const cue = SFX_CUES[cueId];
      expect(cue, `missing gameplay cue ${cueId}`).toBeDefined();
      expect(cue.tones.length, `silent gameplay cue ${cueId}`).toBeGreaterThan(0);
      expect(cue.cooldownMs).toBeGreaterThanOrEqual(0);

      for (const tone of cue.tones) {
        expect(tone.freq, `${cueId} freq must be positive`).toBeGreaterThan(0);
        expect(tone.durationMs, `${cueId} duration must be positive`).toBeGreaterThan(0);
        expect(tone.offsetMs, `${cueId} offset must be non-negative`).toBeGreaterThanOrEqual(0);
        expect(['sine', 'triangle']).toContain(tone.wave);
        expect(tone.peakGain, `${cueId} gain must be positive`).toBeGreaterThan(0);
        expect(tone.peakGain, `${cueId} gain exceeds safe ceiling`).toBeLessThanOrEqual(
          MAX_SAFE_GAIN
        );
      }

      expect(maxSimultaneousGain(cue), `${cueId} stacked gain exceeds safe ceiling`).toBeLessThanOrEqual(
        MAX_SAFE_GAIN
      );
    }
  });

  it('keeps every cue in SFX_CUES within safe gain, phone-friendly pitch, and valid tone specs', () => {
    expect(MAX_SAFE_GAIN).toBe(0.25);
    const allCues = Object.values(SFX_CUES);
    expect(allCues.length).toBeGreaterThan(0);

    for (const cue of allCues) {
      expect(cue.tones.length).toBeGreaterThan(0);
      for (const tone of cue.tones) {
        expect(tone.freq).toBeGreaterThanOrEqual(250);
        expect(tone.freq).toBeLessThanOrEqual(2000);
        expect(tone.durationMs).toBeGreaterThan(0);
        expect(tone.peakGain).toBeGreaterThan(0);
        expect(tone.peakGain).toBeLessThanOrEqual(MAX_SAFE_GAIN);
        expect(['sine', 'triangle']).toContain(tone.wave);
      }
      expect(maxSimultaneousGain(cue)).toBeLessThanOrEqual(MAX_SAFE_GAIN);
      if (cue.foley) {
        for (const layer of cue.foley) {
          expect(layer.offsetMs).toBeGreaterThanOrEqual(0);
          expect(layer.peakGain).toBeGreaterThan(0);
          expect(layer.peakGain).toBeLessThanOrEqual(MAX_SAFE_GAIN);
        }
      }
    }
  });

  it('defines tabletop foley cues and layers safely', () => {
    expect(FOLEY_CUE_IDS).toEqual(['CARD_PLAYED', 'BLIND_REVEAL', 'GAVEL_CALL']);
    for (const cueId of FOLEY_CUE_IDS) {
      const cue = SFX_CUES[cueId];
      expect(cue.scope).toBe('ROOM');
      expect(shouldPlayCue(cue, 'MINE')).toBe(false);
      expect(shouldPlayCue(cue, 'ALL')).toBe(true);
      expect(cue.foley && cue.foley.length > 0).toBe(true);
    }
    expect(SFX_CUES.BID_WINNER.foley?.map((f) => f.kind)).toContain('GAVEL_BANG');
    expect(SFX_CUES.YOU_WON.foley?.map((f) => f.kind)).toContain('GAVEL_BANG');
    expect(SFX_CUES.OTHER_WON.foley?.map((f) => f.kind)).toContain('GAVEL_BANG');
    expect(SFX_CUES.GAVEL_CALL.foley?.map((f) => f.kind)).toContain('GAVEL_BANG');
    expect(SFX_CUES.CARD_PLAYED.foley?.map((f) => f.kind)).toContain('CARD_SNAP');
    expect(SFX_CUES.SEASON_END.foley?.map((f) => f.kind)).toContain('COIN_CLINK');
    expect(SFX_CUES.BLIND_REVEAL.foley?.map((f) => f.kind)).toContain('BLIND_COUNTDOWN');
  });

  it('defines Room & Lobby cues and FIXED_PRICE_SET with safe gains, cooldowns, and distinct signatures', () => {
    expect(ROOM_LOBBY_CUE_IDS).toEqual(['ROOM_ENTER', 'PLAYER_JOIN', 'EASTER_EGG_UNLOCK']);

    expect(SFX_CUES.ROOM_ENTER.scope).toBe('PERSONAL');
    expect(SFX_CUES.ROOM_ENTER.cooldownMs).toBeGreaterThanOrEqual(400);
    expect(SFX_CUES.ROOM_ENTER.tones).toHaveLength(2);

    expect(SFX_CUES.PLAYER_JOIN.scope).toBe('ROOM');
    expect(SFX_CUES.PLAYER_JOIN.cooldownMs).toBeGreaterThanOrEqual(400);

    expect(SFX_CUES.EASTER_EGG_UNLOCK.scope).toBe('ROOM');
    expect(SFX_CUES.EASTER_EGG_UNLOCK.cooldownMs).toBeGreaterThanOrEqual(800);
    expect(SFX_CUES.EASTER_EGG_UNLOCK.tones).toHaveLength(3);

    expect(SFX_CUES.FIXED_PRICE_SET.scope).toBe('ROOM');
    expect(SFX_CUES.FIXED_PRICE_SET.cooldownMs).toBeGreaterThanOrEqual(300);

    // Distinct from BID_PLACED and AUCTION_FIXED_PRICE
    expect(cueSignature(SFX_CUES.FIXED_PRICE_SET)).not.toBe(cueSignature(SFX_CUES.BID_PLACED));
    expect(cueSignature(SFX_CUES.FIXED_PRICE_SET)).not.toBe(
      cueSignature(SFX_CUES.AUCTION_FIXED_PRICE)
    );

    const newCueIds: SfxCueId[] = [...ROOM_LOBBY_CUE_IDS, 'FIXED_PRICE_SET'];
    const seen = new Set<string>();
    for (const cueId of newCueIds) {
      const cue = SFX_CUES[cueId];
      const sig = cueSignature(cue);
      expect(seen.has(sig), `duplicate signature for ${cueId}`).toBe(false);
      seen.add(sig);
      expect(maxSimultaneousGain(cue)).toBeLessThanOrEqual(MAX_SAFE_GAIN);
    }
  });

  it('keeps rapid beat and auction-style cues within FAST mode 500ms floor', () => {
    const fastSafeCues: SfxCueSpec[] = [
      SFX_CUES.CURRENT_PLAYER,
      SFX_CUES.NEXT_PLAYER,
      SFX_CUES.AUCTION_STYLE,
      ...ALL_AUCTION_TYPES.map((t) => resolveAnnouncementCue('AUCTION_STYLE', t)),
    ];
    for (const cue of fastSafeCues) {
      expect(cueTotalDurationMs(cue), `${cue.id} too long for FAST mode`).toBeLessThanOrEqual(450);
    }
  });

  it('escalates urgent countdown ticks (3-2-1) with safe gains', () => {
    const tick3 = resolveUrgentTickCue(3);
    const tick2 = resolveUrgentTickCue(2);
    const tick1 = resolveUrgentTickCue(1);

    expect(tick3.tones[0].freq).toBeLessThan(tick2.tones[0].freq);
    expect(tick2.tones[0].freq).toBeLessThan(tick1.tones[0].freq);

    expect(tick3.tones[0].peakGain).toBeLessThan(tick2.tones[0].peakGain);
    expect(tick2.tones[0].peakGain).toBeLessThan(tick1.tones[0].peakGain);

    for (const tick of [tick3, tick2, tick1]) {
      expect(tick.scope).toBe('PERSONAL');
      expect(tick.tones[0].peakGain).toBeLessThanOrEqual(MAX_SAFE_GAIN);
      expect(tick.tones[0].freq).toBeGreaterThan(0);
    }
  });
});

describe('SFX Mode Filtering & Gain Scaling', () => {
  it('mutes all cues when mode is OFF', () => {
    for (const cue of Object.values(SFX_CUES)) {
      expect(shouldPlayCue(cue, 'OFF')).toBe(false);
      expect(shouldPlayCue(cue, 'OFF', { isPersonal: true })).toBe(false);
      expect(computeEffectiveGain(cue, 0.12, 'OFF')).toBe(0);
    }
  });

  it('plays all cues when mode is ALL and scales shared room cues down', () => {
    for (const cue of Object.values(SFX_CUES)) {
      expect(shouldPlayCue(cue, 'ALL')).toBe(true);
      expect(shouldPlayCue(cue, 'ALL', { isPersonal: false })).toBe(true);
    }

    expect(computeEffectiveGain(SFX_CUES.SEASON_START, 0.1, 'ALL')).toBeCloseTo(
      0.1 * ROOM_MODE_GAIN_SCALE
    );
    expect(computeEffectiveGain(SFX_CUES.YOUR_TURN, 0.1, 'ALL')).toBeCloseTo(0.1);
    expect(computeEffectiveGain(SFX_CUES.BID_PLACED, 0.1, 'ALL', { isPersonal: false })).toBeCloseTo(
      0.1 * ROOM_MODE_GAIN_SCALE
    );
    expect(computeEffectiveGain(SFX_CUES.BID_PLACED, 0.1, 'ALL', { isPersonal: true })).toBeCloseTo(
      0.1
    );
    expect(computeEffectiveGain(SFX_CUES.YOUR_TURN, 0.9, 'ALL')).toBe(MAX_SAFE_GAIN);
  });

  it('restricts shared cues in MINE mode while keeping personal cues audible', () => {
    // Shared/room cues muted in MINE
    const roomCues: SfxCueId[] = [
      'SEASON_START',
      'PLAYER_SEQUENCE',
      'CURRENT_PLAYER',
      'AUCTION_STYLE',
      'AUCTION_OPEN',
      'AUCTION_HIDDEN',
      'AUCTION_ONCE_AROUND',
      'AUCTION_FIXED_PRICE',
      'AUCTION_DOUBLE',
      'BID_WINNER',
      'NEXT_PLAYER',
      'SEASON_END_TRIGGER',
      'SEASON_END',
      'GAME_OVER',
      'OTHER_WON',
      'NO_SALE',
      'TIMEOUT',
      'PLAYER_JOIN',
      'EASTER_EGG_UNLOCK',
      'FIXED_PRICE_SET',
    ];
    for (const cueId of roomCues) {
      expect(shouldPlayCue(SFX_CUES[cueId], 'MINE'), `${cueId} should be muted in MINE`).toBe(
        false
      );
    }

    // Personal cues stay audible in MINE
    const personalCues: SfxCueId[] = [
      'YOUR_TURN',
      'YOU_WON',
      'OUTBID',
      'BLIND_LOCKED',
      'TICK_URGENT',
      'BID_PLACED',
      'PASS',
      'MODE_CONFIRM',
      'ROOM_ENTER',
    ];
    for (const cueId of personalCues) {
      expect(shouldPlayCue(SFX_CUES[cueId], 'MINE'), `${cueId} should play in MINE`).toBe(true);
    }

    // Explicit isPersonal override works for shared-vs-own actions (e.g. another player's bid/pass vs own timeout)
    expect(shouldPlayCue(SFX_CUES.BID_PLACED, 'MINE', { isPersonal: false })).toBe(false);
    expect(shouldPlayCue(SFX_CUES.PASS, 'MINE', { isPersonal: false })).toBe(false);
    expect(shouldPlayCue(SFX_CUES.FIXED_PRICE_SET, 'MINE', { isPersonal: true })).toBe(true);
    expect(shouldPlayCue(SFX_CUES.FIXED_PRICE_SET, 'MINE', { isPersonal: false })).toBe(false);
    expect(shouldPlayCue(SFX_CUES.TIMEOUT, 'MINE', { isPersonal: true })).toBe(true);
    expect(shouldPlayCue(SFX_CUES.TIMEOUT, 'MINE', { isPersonal: false })).toBe(false);
  });

  it('cycles modes and provides sensible defaults and labels', () => {
    expect(cycleSfxMode('ALL')).toBe('MINE');
    expect(cycleSfxMode('MINE')).toBe('OFF');
    expect(cycleSfxMode('OFF')).toBe('ALL');

    expect(getDefaultSfxMode(true, false)).toBe('ALL');
    expect(getDefaultSfxMode(false, true)).toBe('ALL');
    expect(getDefaultSfxMode(false, false)).toBe('MINE');

    expect(formatSfxModeLabel('ALL')).toBe('SFX: ALL');
    expect(formatSfxModeLabel('MINE')).toBe('SFX: MINE');
    expect(formatSfxModeLabel('OFF')).toBe('SFX: OFF');

    expect(getSfxModeTitle('ALL').length).toBeGreaterThan(0);
    expect(getSfxModeTitle('MINE').length).toBeGreaterThan(0);
    expect(getSfxModeTitle('OFF').length).toBeGreaterThan(0);
  });
});

describe('Audio Transition Helpers', () => {
  it('detects timeout log messages accurately', () => {
    expect(isTimeoutLogText('Howard timed out — auto-picked a painting.')).toBe(true);
    expect(isTimeoutLogText('Time up for Alex; passed.')).toBe(true);
    expect(isTimeoutLogText('Clock expired — sold to James for $18.')).toBe(true);
    expect(isTimeoutLogText('Alex bid $18.')).toBe(false);
    expect(isTimeoutLogText('Season 2 begins!')).toBe(false);
  });

  it('builds stable, distinct composite keys for auction results', () => {
    const base: AuctionResult = {
      round: 1,
      auctionType: 'OPEN',
      auctioneerId: 'p1',
      winnerId: 'p2',
      price: 18,
      paidToBank: false,
      lotCards: [
        { id: 'c1', artist: 'yoko', auctionType: 'OPEN', title: 'Art 1', artSeed: 1 },
      ],
    };
    const key1 = buildAuctionResultKey(base);
    const key2 = buildAuctionResultKey({ ...base });
    const key3 = buildAuctionResultKey({ ...base, price: 20 });
    const key4 = buildAuctionResultKey({
      ...base,
      lotCards: [
        ...base.lotCards,
        { id: 'c2', artist: 'yoko', auctionType: 'DOUBLE', title: 'Art 2', artSeed: 2 },
      ],
    });

    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
    expect(key1).not.toBe(key4);
  });

  it('clamps master volume and applies it to effective gain safely', () => {
    expect(clampMasterVolume(0.5)).toBe(0.5);
    expect(clampMasterVolume(-0.3)).toBe(0);
    expect(clampMasterVolume(2.5)).toBe(1);
    expect(clampMasterVolume(Number.NaN)).toBe(DEFAULT_SFX_VOLUME);
    expect(clampMasterVolume(Number.POSITIVE_INFINITY)).toBe(DEFAULT_SFX_VOLUME);

    expect(computeEffectiveGain(SFX_CUES.YOUR_TURN, 0.1, 'ALL', { masterVolume: 0.5 })).toBeCloseTo(
      0.05
    );
    expect(computeEffectiveGain(SFX_CUES.YOUR_TURN, 0.1, 'ALL', { masterVolume: 0 })).toBe(0);
    expect(
      computeEffectiveGain(SFX_CUES.SEASON_START, 0.1, 'ALL', { masterVolume: 0.5 })
    ).toBeCloseTo(0.1 * ROOM_MODE_GAIN_SCALE * 0.5);
    expect(BLIND_REVEAL_DELAY_MS).toBeGreaterThanOrEqual(750);
  });

  it('computes bounded anti-repetition pitch multipliers accurately', () => {
    // BID_PLACED climbs gently with streak and caps safely
    const b0 = computePitchMultiplier('BID_PLACED', 0, 0);
    const b3 = computePitchMultiplier('BID_PLACED', 3, 0);
    const b6 = computePitchMultiplier('BID_PLACED', 6, 0);
    const b20 = computePitchMultiplier('BID_PLACED', 20, 0);
    expect(b0).toBeCloseTo(1.0);
    expect(b3).toBeGreaterThan(b0);
    expect(b6).toBeGreaterThan(b3);
    expect(b20).toBeCloseTo(b6);
    expect(computePitchMultiplier('BID_PLACED', 6, 1)).toBeLessThanOrEqual(1.18);
    expect(computePitchMultiplier('BID_PLACED', 0, -1)).toBeGreaterThanOrEqual(0.95);

    // CARD_PLAYED & PASS add subtle organic jitter
    expect(computePitchMultiplier('CARD_PLAYED', 0, -1)).toBeCloseTo(0.96);
    expect(computePitchMultiplier('CARD_PLAYED', 0, 1)).toBeCloseTo(1.04);
    expect(computePitchMultiplier('PASS', 0, 1)).toBeCloseTo(1.04);

    // GAVEL_CALL escalates on Going Twice!
    expect(computePitchMultiplier('GAVEL_CALL', 0, 0)).toBeCloseTo(1.0);
    expect(computePitchMultiplier('GAVEL_CALL', 1, 0)).toBeCloseTo(1.07);

    // Musical motifs and alerts stay pure at 1.0
    expect(computePitchMultiplier('YOUR_TURN', 5, 1)).toBe(1.0);
    expect(computePitchMultiplier('YOU_WON', 5, -1)).toBe(1.0);
    expect(computePitchMultiplier('SEASON_END', 3, 1)).toBe(1.0);
  });

  it('resolves auction-style fallback cues for all 5 auction phases', () => {
    expect(getAuctionStyleCueIdForPhase('AUCTION_OPEN')).toBe('AUCTION_OPEN');
    expect(getAuctionStyleCueIdForPhase('AUCTION_HIDDEN')).toBe('AUCTION_HIDDEN');
    expect(getAuctionStyleCueIdForPhase('AUCTION_ONCE_AROUND')).toBe('AUCTION_ONCE_AROUND');
    expect(getAuctionStyleCueIdForPhase('AUCTION_FIXED_PRICE')).toBe('AUCTION_FIXED_PRICE');
    expect(getAuctionStyleCueIdForPhase('AUCTION_DOUBLE_OFFER')).toBe('AUCTION_DOUBLE');
    expect(getAuctionStyleCueIdForPhase('LOBBY')).toBeNull();
    expect(getAuctionStyleCueIdForPhase('AWAITING_CARD_PLAY')).toBeNull();
    expect(getAuctionStyleCueIdForPhase('ROUND_SUMMARY')).toBeNull();
    expect(getAuctionStyleCueIdForPhase('GAME_OVER')).toBeNull();
  });

  it('detects room entry transitions cleanly without phantom triggers', () => {
    // Gateway → Room
    expect(shouldFireRoomEnter(null, 'ONLINE', 'K7MP', 'ONLINE')).toBe(true);
    expect(shouldFireRoomEnter('', 'ONLINE', 'K7MP', 'ONLINE')).toBe(true);
    // Online → Offline sandbox
    expect(shouldFireRoomEnter(null, 'ONLINE', null, 'OFFLINE')).toBe(true);
    expect(shouldFireRoomEnter('K7MP', 'ONLINE', null, 'OFFLINE')).toBe(true);
    // Direct switch to a different room
    expect(shouldFireRoomEnter('K7MP', 'ONLINE', 'WXYZ', 'ONLINE')).toBe(true);
    // Same room, returning to Gateway, or optional props omitted
    expect(shouldFireRoomEnter('K7MP', 'ONLINE', 'K7MP', 'ONLINE')).toBe(false);
    expect(shouldFireRoomEnter('K7MP', 'ONLINE', null, 'ONLINE')).toBe(false);
    expect(shouldFireRoomEnter(null, 'OFFLINE', null, 'OFFLINE')).toBe(false);
    expect(shouldFireRoomEnter(undefined, undefined, undefined, undefined)).toBe(false);
  });
});
