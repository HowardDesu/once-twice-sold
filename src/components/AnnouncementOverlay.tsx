import React, { useEffect, useRef, useState } from 'react';
import { playAnnouncementChime } from '../hooks/useChime';
import { useCountdown } from '../hooks/useCountdown';
import { ActiveTimer, GameAnnouncement } from '../shared/types';

interface AnnouncementOverlayProps {
  announcement: GameAnnouncement | null;
  activeTimer: ActiveTimer | null;
  beatQueueLength: number;
  isHost: boolean;
  sfxEnabled: boolean;
  onSkip: () => void;
}

export const AnnouncementOverlay: React.FC<AnnouncementOverlayProps> = ({
  announcement,
  activeTimer,
  beatQueueLength,
  isHost,
  sfxEnabled,
  onSkip,
}) => {
  const [visible, setVisible] = useState(false);
  const lastSeenSeq = useRef<number | null>(null);
  const sfxEnabledRef = useRef(sfxEnabled);
  sfxEnabledRef.current = sfxEnabled;

  const isTimedBeat = activeTimer?.kind === 'BEAT';
  const countdown = useCountdown(isTimedBeat ? activeTimer : null);

  useEffect(() => {
    if (!announcement) {
      lastSeenSeq.current = null;
      setVisible(false);
      return;
    }

    if (announcement.seq === lastSeenSeq.current) {
      return;
    }

    lastSeenSeq.current = announcement.seq;
    setVisible(true);
    playAnnouncementChime(announcement.kind, sfxEnabledRef.current);

    // When driven by an authoritative BEAT timer, visibility stays synced to activeTimer.
    if (isTimedBeat) return;

    const duration =
      announcement.kind === 'SEASON_END' || announcement.kind === 'GAME_OVER' ? 3400 : 2600;
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, duration);

    return () => window.clearTimeout(timer);
  }, [announcement, isTimedBeat]);

  const shouldShow = announcement !== null && (isTimedBeat || visible);
  if (!shouldShow || !announcement) {
    return null;
  }

  return (
    <div
      className={`announcement-overlay ${isTimedBeat ? 'is-timed-beat' : ''}`}
      role="status"
      aria-live="assertive"
    >
      <div
        className="announcement-card"
        onClick={() => {
          if (isTimedBeat) {
            if (isHost) onSkip();
          } else {
            setVisible(false);
          }
        }}
        style={{ cursor: isTimedBeat && !isHost ? 'default' : 'pointer' }}
      >
        <div
          className="announcement-accent-bar"
          style={{ background: announcement.accentColor ?? '#111111' }}
        />
        <div className="announcement-kicker">
          {announcement.kicker}
          {isTimedBeat && beatQueueLength > 0 ? ` · +${beatQueueLength} NEXT` : ''}
        </div>
        <div className="announcement-title">{announcement.title}</div>
        <div className="announcement-subtitle">{announcement.subtitle}</div>

        {isTimedBeat && countdown ? (
          <div className="announcement-timer-block">
            <div className="timer-bar-track">
              <div
                className="timer-bar-fill"
                style={{ width: `${Math.max(0, Math.min(100, countdown.progress * 100))}%` }}
              />
            </div>
            <div className="announcement-timer-meta">
              <span>{countdown.formatted}</span>
              {isHost ? (
                <button
                  type="button"
                  className="btn-sm timer-skip-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSkip();
                  }}
                >
                  Skip →
                </button>
              ) : (
                <span>WAIT FOR TIMER</span>
              )}
            </div>
          </div>
        ) : (
          <div className="announcement-dismiss">TAP TO DISMISS</div>
        )}
      </div>
    </div>
  );
};
