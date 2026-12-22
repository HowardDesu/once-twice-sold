import React, { useEffect, useRef, useState } from 'react';
import { useCountdown } from '../hooks/useCountdown';
import { BASE_BEAT_DURATIONS_MS } from '../shared/timers';
import { ActiveTimer, GameAnnouncement } from '../shared/types';

interface AnnouncementOverlayProps {
  announcement: GameAnnouncement | null;
  activeTimer: ActiveTimer | null;
  beatQueueLength: number;
  isHost: boolean;
  onSkip: () => void;
}

export const AnnouncementOverlay: React.FC<AnnouncementOverlayProps> = ({
  announcement,
  activeTimer,
  beatQueueLength: _beatQueueLength,
  isHost,
  onSkip,
}) => {
  const [visible, setVisible] = useState(false);
  const lastSeenSeq = useRef<number | null>(null);
  const wasTimedBeatRef = useRef(false);

  const isTimedBeat = activeTimer?.kind === 'BEAT';
  const countdown = useCountdown(isTimedBeat ? activeTimer : null);

  useEffect(() => {
    if (!announcement) {
      lastSeenSeq.current = null;
      wasTimedBeatRef.current = false;
      setVisible(false);
      return;
    }

    if (announcement.seq === lastSeenSeq.current) {
      // Immediately hide when an authoritative BEAT timer completes.
      if (!isTimedBeat && wasTimedBeatRef.current) {
        wasTimedBeatRef.current = false;
        setVisible(false);
      } else {
        wasTimedBeatRef.current = isTimedBeat;
      }
      return;
    }

    lastSeenSeq.current = announcement.seq;
    wasTimedBeatRef.current = isTimedBeat;
    setVisible(true);

    // Authoritative BEAT timers handle dismissal automatically when they end.
    if (isTimedBeat) return;

    const duration = announcement.durationMs ?? BASE_BEAT_DURATIONS_MS[announcement.kind] ?? 1600;
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, duration);

    return () => window.clearTimeout(timer);
  }, [announcement, isTimedBeat]);

  const shouldShow = announcement !== null && (isTimedBeat || visible);
  if (!shouldShow || !announcement) {
    return null;
  }

  // Only show the extra line when it carries essential turn-order info.
  const showEssentialLine = announcement.kind === 'PLAYER_SEQUENCE';

  return (
    <div className="announcement-overlay" role="status" aria-live="assertive">
      <div className="announcement-card">
        <div
          className="announcement-accent-bar"
          style={{ background: announcement.accentColor ?? '#111111' }}
        />
        <div className="announcement-kicker">
          SEASON {announcement.season}
        </div>
        <div className="announcement-title">{announcement.title}</div>
        {showEssentialLine && (
          <div className="announcement-subtitle">{announcement.subtitle}</div>
        )}

        {isTimedBeat && countdown && (
          <div className="announcement-timer-block">
            <div className="timer-bar-track timer-bar-thin">
              <div
                className="timer-bar-fill"
                style={{ width: `${Math.max(0, Math.min(100, countdown.progress * 100))}%` }}
              />
            </div>
            <div className="announcement-timer-meta">
              <span>{countdown.formatted}</span>
              {isHost && (
                <button
                  type="button"
                  className="btn-sm timer-skip-btn"
                  onClick={onSkip}
                >
                  Skip →
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
