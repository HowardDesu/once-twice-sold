import React from 'react';
import { useCountdown } from '../hooks/useCountdown';
import { TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { ActiveTimer } from '../shared/types';

interface TimerBarProps {
  timer: ActiveTimer | null;
  labelOverride?: string;
  canSkip?: boolean;
  onSkip?: () => void;
  compact?: boolean;
}

export const TimerBar: React.FC<TimerBarProps> = ({
  timer,
  labelOverride,
  canSkip,
  onSkip,
  compact,
}) => {
  const { t } = useI18n();
  const countdown = useCountdown(timer);
  if (!timer || !countdown) return null;

  const localizedLabel =
    labelOverride ??
    (timer.label === 'TIE REBID CLOCK'
      ? t('timer.TIE_REBID')
      : t(`timer.${timer.kind}` as TranslationKey));

  return (
    <div
      className={`timer-bar-wrap ${countdown.urgent ? 'is-urgent' : ''} ${compact ? 'is-compact' : ''}`}
      aria-live="off"
    >
      <div className="timer-bar-head">
        <span className="timer-bar-label">
          {localizedLabel}
          {countdown.paused ? t('app.pausedSuffix') : ''}
        </span>
        <div className="flex-row" style={{ gap: 6 }}>
          <span className={`timer-bar-time ${countdown.urgent ? 'is-urgent' : ''}`}>
            {countdown.formatted}
          </span>
          {canSkip && onSkip && (
            <button
              type="button"
              className="btn-sm timer-skip-btn"
              onClick={onSkip}
              title={t('app.skipTimerTitle')}
            >
              {t('app.skipTimer')}
            </button>
          )}
        </div>
      </div>
      <div className="timer-bar-track">
        <div
          className={`timer-bar-fill ${countdown.urgent ? 'is-urgent' : ''}`}
          style={{ width: `${Math.max(0, Math.min(100, countdown.progress * 100))}%` }}
        />
      </div>
    </div>
  );
};
