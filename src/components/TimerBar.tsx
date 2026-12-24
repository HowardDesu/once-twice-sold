import React from 'react';
import { useCountdown } from '../hooks/useCountdown';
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

  return (
    <div
      className={`timer-bar-wrap ${countdown.urgent ? 'is-urgent' : ''} ${compact ? 'is-compact' : ''}`}
      aria-live="off"
    >
      <div className="timer-bar-head">
        <span className="timer-bar-label">
          {labelOverride ?? timer.label}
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
