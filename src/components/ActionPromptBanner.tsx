import React from 'react';
import { ActionPrompt, formatPlayerTag } from '../shared/prompts';
import { ActiveTimer, GameAnnouncement } from '../shared/types';
import { TimerBar } from './TimerBar';

interface ActionPromptBannerProps {
  prompt: ActionPrompt;
  announcement?: GameAnnouncement | null;
  activeTimer?: ActiveTimer | null;
  canSkipTimer?: boolean;
  onSkipTimer?: () => void;
}

export const ActionPromptBanner: React.FC<ActionPromptBannerProps> = ({
  prompt,
  announcement,
  activeTimer,
  canSkipTimer,
  onSkipTimer,
}) => {
  const isBeat = Boolean(activeTimer?.kind === 'BEAT' && announcement);

  const stateClass = isBeat
    ? 'action-beat'
    : prompt.viewerBadge === 'YOUR ACTION'
      ? 'action-yours'
      : prompt.viewerBadge === 'HOST ACTION'
        ? 'action-host'
        : 'action-locked';

  const badgeClass = isBeat
    ? 'prompt-status-badge badge badge-accent'
    : prompt.viewerBadge === 'YOUR ACTION'
      ? 'prompt-status-badge badge badge-ink'
      : prompt.viewerBadge === 'HOST ACTION'
        ? 'prompt-status-badge badge badge-accent'
        : 'prompt-status-badge badge';

  const statusLabel = isBeat && announcement
    ? `SEASON ${announcement.season}`
    : prompt.viewerBadge === 'YOUR ACTION'
      ? 'YOUR ACTION'
      : prompt.viewerBadge === 'HOST ACTION'
        ? 'HOST ACTION'
        : prompt.pendingActors.length === 1
          ? `PENDING ${formatPlayerTag(prompt.pendingActors[0])}`
          : 'WAITING';

  const headline = isBeat && announcement ? announcement.title : prompt.headline;
  const accentColor = isBeat && announcement?.accentColor ? announcement.accentColor : prompt.accentColor;
  const showBeatSubtitle = Boolean(
    isBeat &&
      announcement?.subtitle &&
      (announcement.kind === 'PLAYER_SEQUENCE' || announcement.kind === 'BID_WINNER')
  );
  const showTimer = Boolean(activeTimer && activeTimer.kind !== 'SEASON_SUMMARY');

  return (
    <section
      className={`prompt-banner ${stateClass}`}
      style={accentColor ? { borderLeftColor: accentColor } : undefined}
      aria-live={isBeat ? 'assertive' : 'polite'}
    >
      <div className="prompt-top-min">
        <div className="prompt-headline">{headline}</div>
        <span className={badgeClass}>{statusLabel}</span>
      </div>

      {showBeatSubtitle && announcement?.subtitle && (
        <div className="prompt-detail">{announcement.subtitle}</div>
      )}

      {showTimer && activeTimer && (
        <TimerBar
          timer={activeTimer}
          labelOverride={isBeat ? 'NEXT' : undefined}
          canSkip={canSkipTimer}
          onSkip={onSkipTimer}
        />
      )}
    </section>
  );
};
