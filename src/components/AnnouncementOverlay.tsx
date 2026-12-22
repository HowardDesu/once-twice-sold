import React, { useEffect, useRef, useState } from 'react';
import { playAnnouncementChime } from '../hooks/useChime';
import { GameAnnouncement } from '../shared/types';

interface AnnouncementOverlayProps {
  announcement: GameAnnouncement | null;
  sfxEnabled: boolean;
}

export const AnnouncementOverlay: React.FC<AnnouncementOverlayProps> = ({
  announcement,
  sfxEnabled,
}) => {
  const [visible, setVisible] = useState(false);
  const lastSeenSeq = useRef<number | null>(null);
  const sfxEnabledRef = useRef(sfxEnabled);
  sfxEnabledRef.current = sfxEnabled;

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

    const duration =
      announcement.kind === 'SEASON_END' || announcement.kind === 'GAME_OVER' ? 3400 : 2600;
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, duration);

    return () => window.clearTimeout(timer);
  }, [announcement]);

  if (!visible || !announcement) {
    return null;
  }

  return (
    <div className="announcement-overlay" role="status" aria-live="assertive">
      <button
        type="button"
        className="announcement-card"
        onClick={() => setVisible(false)}
      >
        <div
          className="announcement-accent-bar"
          style={{ background: announcement.accentColor ?? '#111111' }}
        />
        <div className="announcement-kicker">{announcement.kicker}</div>
        <div className="announcement-title">{announcement.title}</div>
        <div className="announcement-subtitle">{announcement.subtitle}</div>
        <div className="announcement-dismiss">TAP TO DISMISS</div>
      </button>
    </div>
  );
};
