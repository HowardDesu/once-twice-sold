import React from 'react';
import { ActionPrompt, formatPlayerTag } from '../shared/prompts';
import { ActiveTimer } from '../shared/types';
import { TimerBar } from './TimerBar';

interface ActionPromptBannerProps {
  prompt: ActionPrompt;
  activeTimer?: ActiveTimer | null;
  canSkipTimer?: boolean;
  onSkipTimer?: () => void;
}

export const ActionPromptBanner: React.FC<ActionPromptBannerProps> = ({
  prompt,
  activeTimer,
  canSkipTimer,
  onSkipTimer,
}) => {
  const stateClass =
    prompt.viewerBadge === 'YOUR ACTION'
      ? 'action-yours'
      : prompt.viewerBadge === 'HOST ACTION'
        ? 'action-host'
        : 'action-locked';

  const badgeClass =
    prompt.viewerBadge === 'YOUR ACTION'
      ? 'prompt-status-badge badge badge-ink'
      : prompt.viewerBadge === 'HOST ACTION'
        ? 'prompt-status-badge badge badge-accent'
        : 'prompt-status-badge badge';

  const statusLabel =
    prompt.viewerBadge === 'YOUR ACTION'
      ? 'YOUR ACTION'
      : prompt.viewerBadge === 'HOST ACTION'
        ? 'HOST ACTION'
        : prompt.pendingActors.length === 1
          ? `PENDING ${formatPlayerTag(prompt.pendingActors[0])}`
          : 'WAITING';

  return (
    <section
      className={`prompt-banner ${stateClass}`}
      style={prompt.accentColor ? { borderLeftColor: prompt.accentColor } : undefined}
      aria-live="polite"
    >
      <div className="prompt-top-min">
        <div className="prompt-headline">{prompt.headline}</div>
        <span className={badgeClass}>{statusLabel}</span>
      </div>

      {activeTimer && activeTimer.kind !== 'BEAT' && activeTimer.kind !== 'SEASON_SUMMARY' && (
        <TimerBar
          timer={activeTimer}
          canSkip={canSkipTimer}
          onSkip={onSkipTimer}
        />
      )}
    </section>
  );
};
