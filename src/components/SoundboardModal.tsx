import React, { useEffect, useRef, useState } from 'react';
import { getLocalizedSfxModeLabel, getLocalizedSfxModeTitle, TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import {
  playCueSpec,
  playFoleyPreview,
  playSfxCue,
  unlockAudio,
} from '../hooks/useChime';
import {
  resolveUrgentTickCue,
  SFX_CUES,
  SfxCueId,
  SfxFoleyKind,
  SfxMode,
} from '../shared/sfxCues';

interface SoundboardModalProps {
  open: boolean;
  onClose: () => void;
  sfxMode: SfxMode;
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

function getCueMeta(
  cueId: SfxCueId,
  tFn: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
  const spec = SFX_CUES[cueId];
  const scopeLabel =
    spec.scope === 'ROOM' ? tFn('soundboard.scopeRoom') : tFn('soundboard.scopePersonal');
  const hasFoley = Boolean(spec.foley && spec.foley.length > 0);
  return hasFoley ? tFn('soundboard.metaFoley', { scope: scopeLabel }) : scopeLabel;
}

export const SoundboardModal: React.FC<SoundboardModalProps> = ({
  open,
  onClose,
  sfxMode,
  onCycleSfxMode,
}) => {
  const { locale, t } = useI18n();
  const [lastPlayedId, setLastPlayedId] = useState<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const countdownTimersRef = useRef<number[]>([]);

  const clearTimers = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    for (const id of countdownTimersRef.current) {
      window.clearTimeout(id);
    }
    countdownTimersRef.current = [];
  };

  useEffect(() => {
    if (!open) {
      clearTimers();
      setLastPlayedId(null);
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearTimers();
    };
  }, [open, onClose]);

  if (!open) return null;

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

  const triggerFoley = (kind: SfxFoleyKind) => {
    unlockAudio();
    playFoleyPreview(kind, 0.2);
    flashPad(`FOLEY:${kind}`);
  };

  const triggerUrgentCountdown = () => {
    unlockAudio();
    for (const id of countdownTimersRef.current) {
      window.clearTimeout(id);
    }
    countdownTimersRef.current = [];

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
    countdownTimersRef.current = [t2, t1];
    flashPad('CUE:TICK_URGENT', 1100);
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
          const meta = getCueMeta(cueId, t);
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

        <p className="soundboard-note">
          {t('soundboard.note')}
        </p>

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
              return (
                <button
                  key={kind}
                  type="button"
                  className={`soundboard-pad ${isPlaying ? 'is-playing' : ''}`}
                  onClick={() => triggerFoley(kind)}
                >
                  <span className="soundboard-pad-title">{padLabel}</span>
                  <span className="soundboard-pad-meta">{t('soundboard.foleyTag')}</span>
                </button>
              );
            })}
          </div>
        </section>

        {renderCueSection(t('soundboard.sectionFloor'), FLOOR_FOLEY_CUES)}
        {renderCueSection(t('soundboard.sectionTurn'), TURN_BIDDING_CUES)}
        {renderCueSection(t('soundboard.sectionStyles'), STYLE_BEAT_CUES)}
      </div>
    </div>
  );
};
