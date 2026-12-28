import React, { useEffect, useRef, useState } from 'react';
import { getLocalizedSfxModeLabel, getLocalizedSfxModeTitle, TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import {
  getLoadedSampleIds,
  getMasterVolume,
  playCueSpec,
  playFoleyPreview,
  playSfxCue,
  setMasterVolume,
  unlockAudio,
} from '../hooks/useChime';
import { useLoadedHeroAnimationIds, useLoadedTvClipIds } from '../hooks/useHeroAnimations';
import {
  CORE_HERO_ANIMATION_SLOTS,
  HeroAnimationSlotId,
  is3DShowpieceSlot,
} from '../shared/heroAnimations';
import {
  BLIND_REVEAL_DELAY_MS,
  resolveUrgentTickCue,
  ROOM_LOBBY_CUE_IDS,
  SFX_CUES,
  SfxCueId,
  SfxFoleyKind,
  SfxMode,
} from '../shared/sfxCues';
import { CoinBurstSvg } from './CoinBurstSvg';
import { GavelSvgProp } from './GavelSvgProp';
import { HeroAnimationSlot } from './HeroAnimationSlot';

interface SoundboardModalProps {
  open: boolean;
  onClose: () => void;
  sfxMode: SfxMode;
  defaultPrefer3D?: boolean;
  onCycleSfxMode: () => void;
}

const FOLEY_PADS: ReadonlyArray<SfxFoleyKind> = [
  'GAVEL_BANG',
  'CARD_SNAP',
  'COIN_CLINK',
  'BLIND_COUNTDOWN',
];

const FLOOR_FOLEY_CUES: readonly SfxCueId[] = [
  'CARD_PLAYED',
  'GAVEL_CALL',
  'BID_WINNER',
  'BLIND_REVEAL',
  'YOU_WON',
  'OTHER_WON',
  'NO_SALE',
  'SEASON_END',
];

const TURN_BIDDING_CUES: readonly SfxCueId[] = [
  'YOUR_TURN',
  'BID_PLACED',
  'FIXED_PRICE_SET',
  'OUTBID',
  'PASS',
  'BLIND_LOCKED',
  'TICK_URGENT',
  'TIMEOUT',
];

const STYLE_BEAT_CUES: readonly SfxCueId[] = [
  'AUCTION_OPEN',
  'AUCTION_HIDDEN',
  'AUCTION_ONCE_AROUND',
  'AUCTION_FIXED_PRICE',
  'AUCTION_DOUBLE',
  'SEASON_START',
  'PLAYER_SEQUENCE',
  'CURRENT_PLAYER',
  'NEXT_PLAYER',
  'SEASON_END_TRIGGER',
  'GAME_OVER',
];

const HERO_FX_CUES: Record<HeroAnimationSlotId, SfxCueId> = {
  GAVEL_SLAM: 'BID_WINNER',
  COIN_FOUNTAIN: 'SEASON_END',
  BLIND_ENVELOPE: 'BLIND_REVEAL',
  WINNER_TROPHY: 'GAME_OVER',
  GOING_ONCE: 'GAVEL_CALL',
  GOING_TWICE: 'GAVEL_CALL',
};

function renderHeroFallback(slotId: HeroAnimationSlotId): React.ReactNode {
  switch (slotId) {
    case 'GAVEL_SLAM':
      return <GavelSvgProp mode="SLAM" accentColor="#f5b942" size={112} />;
    case 'COIN_FOUNTAIN':
      return <CoinBurstSvg amount={40} accentColor="#f5b942" variant="SALE" />;
    case 'BLIND_ENVELOPE':
      return (
        <svg viewBox="0 0 64 48" width="76" height="58" className="stage-stinger-emblem" aria-hidden="true">
          <g className="stinger-envelope">
            <rect
              x="8"
              y="10"
              width="48"
              height="30"
              rx="4"
              fill="#fff7e6"
              stroke="#3b2618"
              strokeWidth="2.6"
            />
            <path
              d="M9 12 L32 28 L55 12"
              fill="#f3e1c2"
              stroke="#3b2618"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <circle cx="32" cy="27" r="7.5" fill="#dc2626" stroke="#7f1d1d" strokeWidth="2" />
            <circle cx="32" cy="27" r="4" fill="#ef4444" stroke="#fecaca" strokeWidth="1" />
          </g>
        </svg>
      );
    case 'WINNER_TROPHY':
      return (
        <span className="gameover-trophy-fallback" aria-hidden="true">
          🏆
        </span>
      );
    case 'GOING_ONCE':
      return <GavelSvgProp mode="ONCE" accentColor="#f5b942" size={104} />;
    case 'GOING_TWICE':
      return <GavelSvgProp mode="TWICE" accentColor="#ef4444" size={104} />;
  }
}

function getCueMeta(
  cueId: SfxCueId,
  loadedSamples: ReadonlySet<string>,
  tFn: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
  const spec = SFX_CUES[cueId];
  const scopeLabel =
    spec.scope === 'ROOM' ? tFn('soundboard.scopeRoom') : tFn('soundboard.scopePersonal');
  const hasSample = loadedSamples.has(cueId);
  const hasFoley = Boolean(spec.foley && spec.foley.length > 0);
  const base = hasFoley ? tFn('soundboard.metaFoley', { scope: scopeLabel }) : scopeLabel;
  return hasSample ? `${base} · ${tFn('soundboard.sampleTag')}` : base;
}

export const SoundboardModal: React.FC<SoundboardModalProps> = ({
  open,
  onClose,
  sfxMode,
  defaultPrefer3D = true,
  onCycleSfxMode,
}) => {
  const { locale, t } = useI18n();
  const [lastPlayedId, setLastPlayedId] = useState<string | null>(null);
  const [volume, setVolume] = useState<number>(() => getMasterVolume());
  const [loadedSamples, setLoadedSamples] = useState<Set<string>>(() => new Set());
  const loadedHeroIds = useLoadedHeroAnimationIds();
  const loadedClipIds = useLoadedTvClipIds();
  const [heroPreview3D, setHeroPreview3D] = useState<boolean>(() => defaultPrefer3D ?? true);
  const [heroPreview, setHeroPreview] = useState<{
    slotId: HeroAnimationSlotId;
    nonce: number;
  } | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const sequenceTimersRef = useRef<number[]>([]);
  const prevOpenRef = useRef(false);

  const clearTimers = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    for (const id of sequenceTimersRef.current) {
      window.clearTimeout(id);
    }
    sequenceTimersRef.current = [];
  };

  useEffect(() => {
    if (!open) {
      prevOpenRef.current = false;
      clearTimers();
      setLastPlayedId(null);
      setHeroPreview(null);
      return;
    }

    if (!prevOpenRef.current) {
      prevOpenRef.current = true;
      setHeroPreview3D(defaultPrefer3D ?? true);
    }

    setVolume(getMasterVolume());
    setLoadedSamples(new Set(getLoadedSampleIds()));
    const sampleRefresh = window.setTimeout(() => {
      setLoadedSamples(new Set(getLoadedSampleIds()));
    }, 600);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(sampleRefresh);
      window.removeEventListener('keydown', handleKeyDown);
      clearTimers();
    };
  }, [open, onClose]);

  if (!open) return null;

  const resetSequenceTimers = () => {
    for (const id of sequenceTimersRef.current) {
      window.clearTimeout(id);
    }
    sequenceTimersRef.current = [];
  };

  const flashPad = (id: string, durationMs = 450) => {
    setLastPlayedId(id);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setLastPlayedId((curr) => (curr === id ? null : curr));
      flashTimerRef.current = null;
    }, durationMs);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = setMasterVolume(Number(e.target.value) / 100);
    setVolume(next);
  };

  const triggerFoley = (kind: SfxFoleyKind) => {
    unlockAudio();
    playFoleyPreview(kind, 0.2);
    flashPad(`FOLEY:${kind}`);
  };

  const triggerUrgentCountdown = () => {
    unlockAudio();
    resetSequenceTimers();

    playCueSpec(resolveUrgentTickCue(3), 'ALL', {
      bypassCooldown: true,
      isPersonal: true,
    });
    const t2 = window.setTimeout(() => {
      playCueSpec(resolveUrgentTickCue(2), 'ALL', {
        bypassCooldown: true,
        isPersonal: true,
      });
    }, 380);
    const t1 = window.setTimeout(() => {
      playCueSpec(resolveUrgentTickCue(1), 'ALL', {
        bypassCooldown: true,
        isPersonal: true,
      });
    }, 760);
    sequenceTimersRef.current = [t2, t1];
    flashPad('CUE:TICK_URGENT', 1100);
  };

  const triggerRapidBidWar = () => {
    unlockAudio();
    resetSequenceTimers();
    const timers: number[] = [];
    for (let i = 0; i < 4; i++) {
      const tid = window.setTimeout(() => {
        playSfxCue('BID_PLACED', 'ALL', {
          bypassCooldown: true,
          isPersonal: true,
          pitchStep: i,
        });
      }, i * 320);
      timers.push(tid);
    }
    sequenceTimersRef.current = timers;
    flashPad('SEQ:RAPID_BIDS', 1400);
  };

  const triggerBlindRevealSold = () => {
    unlockAudio();
    resetSequenceTimers();
    playSfxCue('BLIND_REVEAL', 'ALL', { bypassCooldown: true, isPersonal: true });
    const tid = window.setTimeout(() => {
      playSfxCue('YOU_WON', 'ALL', { bypassCooldown: true, isPersonal: true });
    }, BLIND_REVEAL_DELAY_MS);
    sequenceTimersRef.current = [tid];
    flashPad('SEQ:BLIND_WIN', BLIND_REVEAL_DELAY_MS + 500);
  };

  const triggerGavelEscalation = () => {
    unlockAudio();
    resetSequenceTimers();
    playSfxCue('GAVEL_CALL', 'ALL', {
      bypassCooldown: true,
      isPersonal: true,
      pitchStep: 0,
    });
    const t2 = window.setTimeout(() => {
      playSfxCue('GAVEL_CALL', 'ALL', {
        bypassCooldown: true,
        isPersonal: true,
        pitchStep: 1,
      });
    }, 550);
    const t3 = window.setTimeout(() => {
      playSfxCue('BID_WINNER', 'ALL', { bypassCooldown: true, isPersonal: true });
    }, 1100);
    sequenceTimersRef.current = [t2, t3];
    flashPad('SEQ:GAVEL_ESC', 1600);
  };

  const triggerCue = (cueId: SfxCueId) => {
    if (cueId === 'TICK_URGENT') {
      triggerUrgentCountdown();
      return;
    }
    unlockAudio();
    playSfxCue(cueId, 'ALL', { bypassCooldown: true, isPersonal: true });
    flashPad(`CUE:${cueId}`);
  };

  const triggerHeroFx = (slotId: HeroAnimationSlotId) => {
    unlockAudio();
    const cueId = HERO_FX_CUES[slotId];
    playSfxCue(cueId, 'ALL', { bypassCooldown: true, isPersonal: true });
    setHeroPreview((prev) => ({ slotId, nonce: (prev?.nonce ?? 0) + 1 }));
    flashPad(`HERO:${slotId}`, 1200);
  };

  const loadedHeroSet = new Set<HeroAnimationSlotId>(loadedHeroIds);
  const loadedClipSet = new Set<HeroAnimationSlotId>(loadedClipIds);

  const renderCueSection = (title: string, cueIds: readonly SfxCueId[]) => (
    <section className="soundboard-section">
      <h3 className="soundboard-section-title">{title}</h3>
      <div className="soundboard-grid">
        {cueIds.map((cueId) => {
          const label =
            cueId === 'TICK_URGENT'
              ? t('soundboard.urgentTicks')
              : t(`sfxCue.${cueId}` as TranslationKey);
          const isPlaying = lastPlayedId === `CUE:${cueId}`;
          const meta = getCueMeta(cueId, loadedSamples, t);
          return (
            <button
              key={cueId}
              type="button"
              className={`soundboard-pad ${isPlaying ? 'is-playing' : ''}`}
              onClick={() => triggerCue(cueId)}
            >
              <span className="soundboard-pad-title">{label}</span>
              <span className="soundboard-pad-meta">{meta}</span>
            </button>
          );
        })}
      </div>
    </section>
  );

  const volumePct = Math.round(volume * 100);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('soundboard.aria')}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card soundboard-modal">
        <div className="soundboard-header">
          <h2 style={{ margin: 0, fontSize: 18 }}>{t('soundboard.title')}</h2>
          <div className="flex-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn-sm"
              onClick={onCycleSfxMode}
              aria-pressed={sfxMode !== 'OFF'}
              title={getLocalizedSfxModeTitle(sfxMode, locale)}
            >
              {getLocalizedSfxModeLabel(sfxMode, locale)}
            </button>
            <button type="button" className="btn-sm" onClick={onClose}>
              {t('app.close')}
            </button>
          </div>
        </div>

        <div className="soundboard-volume-bar">
          <label className="soundboard-volume-label" htmlFor="sfx-master-volume">
            🔊 {t('soundboard.volumeLabel')}
          </label>
          <input
            id="sfx-master-volume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volumePct}
            onChange={handleVolumeChange}
            className="soundboard-volume-slider"
          />
          <span className="badge badge-ink soundboard-volume-pct">{volumePct}%</span>
        </div>

        <p className="soundboard-note">
          {t('soundboard.note')}
        </p>

        <section className="soundboard-section">
          <h3 className="soundboard-section-title">{t('soundboard.sectionSequences')}</h3>
          <div className="soundboard-grid">
            <button
              type="button"
              className={`soundboard-pad ${lastPlayedId === 'SEQ:RAPID_BIDS' ? 'is-playing' : ''}`}
              onClick={triggerRapidBidWar}
            >
              <span className="soundboard-pad-title">{t('soundboard.seqRapidBids')}</span>
              <span className="soundboard-pad-meta">{t('soundboard.seqMeta')}</span>
            </button>
            <button
              type="button"
              className={`soundboard-pad ${lastPlayedId === 'SEQ:BLIND_WIN' ? 'is-playing' : ''}`}
              onClick={triggerBlindRevealSold}
            >
              <span className="soundboard-pad-title">{t('soundboard.seqBlindWin')}</span>
              <span className="soundboard-pad-meta">{t('soundboard.seqMeta')}</span>
            </button>
            <button
              type="button"
              className={`soundboard-pad ${lastPlayedId === 'SEQ:GAVEL_ESC' ? 'is-playing' : ''}`}
              onClick={triggerGavelEscalation}
            >
              <span className="soundboard-pad-title">{t('soundboard.seqGavelEscalation')}</span>
              <span className="soundboard-pad-meta">{t('soundboard.seqMeta')}</span>
            </button>
          </div>
        </section>

        <section className="soundboard-section">
          <h3 className="soundboard-section-title">{t('soundboard.sectionFoley')}</h3>
          <div className="soundboard-grid">
            {FOLEY_PADS.map((kind) => {
              const isPlaying = lastPlayedId === `FOLEY:${kind}`;
              const padLabel =
                kind === 'GAVEL_BANG'
                  ? t('soundboard.foleyGavel')
                  : kind === 'CARD_SNAP'
                    ? t('soundboard.foleyCard')
                    : kind === 'COIN_CLINK'
                      ? t('soundboard.foleyCoin')
                      : t('soundboard.foleyBlind');
              const meta = loadedSamples.has(kind)
                ? `${t('soundboard.foleyTag')} · ${t('soundboard.sampleTag')}`
                : t('soundboard.foleyTag');
              return (
                <button
                  key={kind}
                  type="button"
                  className={`soundboard-pad ${isPlaying ? 'is-playing' : ''}`}
                  onClick={() => triggerFoley(kind)}
                >
                  <span className="soundboard-pad-title">{padLabel}</span>
                  <span className="soundboard-pad-meta">{meta}</span>
                </button>
              );
            })}
          </div>
        </section>

        {renderCueSection(t('soundboard.sectionRoomLobby'), ROOM_LOBBY_CUE_IDS)}
        {renderCueSection(t('soundboard.sectionFloor'), FLOOR_FOLEY_CUES)}
        {renderCueSection(t('soundboard.sectionTurn'), TURN_BIDDING_CUES)}
        {renderCueSection(t('soundboard.sectionStyles'), STYLE_BEAT_CUES)}

        <section className="soundboard-section">
          <div className="soundboard-hero-header">
            <h3 className="soundboard-section-title">{t('soundboard.sectionHeroFx')}</h3>
            <div
              className="soundboard-mode-toggle"
              role="group"
              aria-label={t('soundboard.sectionHeroFx')}
            >
              <button
                type="button"
                className={`btn-sm ${heroPreview3D ? 'btn-primary' : ''}`}
                aria-pressed={heroPreview3D}
                onClick={() => setHeroPreview3D(true)}
              >
                {t('soundboard.mode3d')}
              </button>
              <button
                type="button"
                className={`btn-sm ${!heroPreview3D ? 'btn-primary' : ''}`}
                aria-pressed={!heroPreview3D}
                onClick={() => setHeroPreview3D(false)}
              >
                {t('soundboard.modeLottie')}
              </button>
            </div>
          </div>
          <div className="soundboard-hero-preview">
            {heroPreview ? (
              <HeroAnimationSlot
                key={`${heroPreview.slotId}:${heroPreview3D ? '3d' : 'lottie'}:${heroPreview.nonce}`}
                slotId={heroPreview.slotId}
                prefer3D={heroPreview3D}
                loop={heroPreview.slotId === 'WINNER_TROPHY' && heroPreview3D}
                width={heroPreview3D ? 196 : 148}
                height={heroPreview3D ? 148 : 112}
                fallback={renderHeroFallback(heroPreview.slotId)}
              />
            ) : (
              <span className="muted" style={{ fontSize: 12 }}>
                {t('soundboard.heroPreviewHint')}
              </span>
            )}
          </div>
          <div className="soundboard-grid">
            {CORE_HERO_ANIMATION_SLOTS.map((slotId) => {
              const isPlaying = lastPlayedId === `HERO:${slotId}`;
              const isClip = heroPreview3D && loadedClipSet.has(slotId);
              const is3d = heroPreview3D && !isClip && is3DShowpieceSlot(slotId);
              const isLottie = !isClip && !is3d && loadedHeroSet.has(slotId);
              const badgeLabel = isClip
                ? t('soundboard.tagClip')
                : is3d
                  ? t('soundboard.tag3d')
                  : isLottie
                    ? t('soundboard.lottieTag')
                    : t('soundboard.svgTag');
              const badgeClass = isClip
                ? 'is-clip'
                : is3d
                  ? 'is-3d'
                  : isLottie
                    ? 'is-lottie'
                    : 'is-svg';
              const cueId = HERO_FX_CUES[slotId];
              return (
                <button
                  key={slotId}
                  type="button"
                  className={`soundboard-pad ${isPlaying ? 'is-playing' : ''}`}
                  onClick={() => triggerHeroFx(slotId)}
                >
                  <span className="soundboard-pad-title">
                    {t(`heroFx.${slotId}` as TranslationKey)}
                  </span>
                  <span className="soundboard-pad-meta">
                    <span className={`soundboard-hero-badge ${badgeClass}`}>
                      {badgeLabel}
                    </span>{' '}
                    · {t(`sfxCue.${cueId}` as TranslationKey)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
