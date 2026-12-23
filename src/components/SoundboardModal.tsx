import React, { useEffect, useRef, useState } from 'react';
import {
  playCueSpec,
  playFoleyPreview,
  playSfxCue,
  unlockAudio,
} from '../hooks/useChime';
import {
  formatSfxModeLabel,
  getSfxModeTitle,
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

const FOLEY_PADS: ReadonlyArray<{ kind: SfxFoleyKind; label: string }> = [
  { kind: 'GAVEL_BANG', label: '🔨 Wooden Gavel' },
  { kind: 'CARD_SNAP', label: '🃏 Card Snap' },
  { kind: 'COIN_CLINK', label: '🪙 Coin Clink' },
  { kind: 'BLIND_COUNTDOWN', label: '✊ Blind Countdown' },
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

function getCueMeta(cueId: SfxCueId): string {
  const spec = SFX_CUES[cueId];
  const hasFoley = Boolean(spec.foley && spec.foley.length > 0);
  return hasFoley ? `${spec.scope} + FOLEY` : spec.scope;
}

export const SoundboardModal: React.FC<SoundboardModalProps> = ({
  open,
  onClose,
  sfxMode,
  onCycleSfxMode,
}) => {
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
          const spec = SFX_CUES[cueId];
          const label = cueId === 'TICK_URGENT' ? 'Urgent 3-2-1 Ticks' : spec.label;
          const isPlaying = lastPlayedId === `CUE:${cueId}`;
          return (
            <button
              key={cueId}
              type="button"
              className={`soundboard-pad ${isPlaying ? 'is-playing' : ''}`}
              onClick={() => triggerCue(cueId)}
            >
              <span className="soundboard-pad-title">{label}</span>
              <span className="soundboard-pad-meta">{getCueMeta(cueId)}</span>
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
      aria-label="SFX Soundboard"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card soundboard-modal">
        <div className="soundboard-header">
          <h2 style={{ margin: 0, fontSize: 18 }}>🔊 SFX SOUNDBOARD</h2>
          <div className="flex-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn-sm"
              onClick={onCycleSfxMode}
              aria-pressed={sfxMode !== 'OFF'}
              title={getSfxModeTitle(sfxMode)}
            >
              {formatSfxModeLabel(sfxMode)}
            </button>
            <button type="button" className="btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <p className="soundboard-note">
          Cues are synthesized live via the Web Audio API (no .mp3/.wav files yet).
          Previews play at full volume regardless of your current SFX mode.
        </p>

        <section className="soundboard-section">
          <h3 className="soundboard-section-title">Tabletop Foley (Isolated)</h3>
          <div className="soundboard-grid">
            {FOLEY_PADS.map((pad) => {
              const isPlaying = lastPlayedId === `FOLEY:${pad.kind}`;
              return (
                <button
                  key={pad.kind}
                  type="button"
                  className={`soundboard-pad ${isPlaying ? 'is-playing' : ''}`}
                  onClick={() => triggerFoley(pad.kind)}
                >
                  <span className="soundboard-pad-title">{pad.label}</span>
                  <span className="soundboard-pad-meta">FOLEY</span>
                </button>
              );
            })}
          </div>
        </section>

        {renderCueSection('Auction Floor & Foley Cues', FLOOR_FOLEY_CUES)}
        {renderCueSection('Turn & Bidding Cues', TURN_BIDDING_CUES)}
        {renderCueSection('Auction Styles & Room Beats', STYLE_BEAT_CUES)}
      </div>
    </div>
  );
};
