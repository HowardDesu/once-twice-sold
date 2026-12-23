import React from 'react';
import { ActionPrompt } from '../shared/prompts';
import { ActiveTimer, GameAnnouncement } from '../shared/types';
import { PlayerSup, RichPlayerText } from './PlayerChip';
import { TimerBar } from './TimerBar';

interface ActionPromptBannerProps {
  prompt: ActionPrompt;
  players?: Array<{ joinOrder: number; name: string }>;
  announcement?: GameAnnouncement | null;
  activeTimer?: ActiveTimer | null;
  canSkipTimer?: boolean;
  onSkipTimer?: () => void;
}

export const ActionPromptBanner: React.FC<ActionPromptBannerProps> = ({
  prompt,
  players,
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

  const statusContent: React.ReactNode =
    isBeat && announcement
      ? announcement.kind === 'BID_WINNER'
        ? announcement.title.startsWith('NO SALE')
          ? 'NO SALE'
          : '🔨 SOLD'
        : `SEASON ${announcement.season}`
      : prompt.viewerBadge === 'YOUR ACTION'
        ? 'YOUR ACTION'
        : prompt.viewerBadge === 'HOST ACTION'
          ? 'HOST ACTION'
          : prompt.pendingActors.length === 1
            ? (
                <>
                  PENDING{' '}
                  <PlayerSup
                    joinOrder={prompt.pendingActors[0].joinOrder}
                    name={prompt.pendingActors[0].name}
                  />
                </>
              )
            : 'WAITING';

  const headline = isBeat && announcement ? announcement.title : prompt.headline;
  const accentColor = isBeat && announcement?.accentColor ? announcement.accentColor : prompt.accentColor;
  const showBeatSubtitle = Boolean(
    isBeat &&
      announcement?.subtitle &&
      (announcement.kind === 'PLAYER_SEQUENCE' || announcement.kind === 'BID_WINNER')
  );
  const showTimer = Boolean(
    activeTimer && activeTimer.kind !== 'SEASON_SUMMARY' && !activeTimer.manualOnly
  );

  return (
    <section
      className={`prompt-banner ${stateClass}`}
      style={accentColor ? { borderLeftColor: accentColor } : undefined}
      aria-live={isBeat ? 'assertive' : 'polite'}
    >
      <div className="prompt-top-min">
        <div className="prompt-headline">
          <RichPlayerText text={headline} players={players} />
        </div>
        <span className={badgeClass}>{statusContent}</span>
      </div>

      {showBeatSubtitle && announcement?.subtitle && (
        <div className="prompt-detail">
          <RichPlayerText text={announcement.subtitle} players={players} />
        </div>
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
