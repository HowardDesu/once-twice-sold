import React from 'react';
import { ActionPrompt } from '../shared/prompts';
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
      ? 'badge badge-ink'
      : prompt.viewerBadge === 'HOST ACTION'
        ? 'badge badge-accent'
        : 'badge';

  return (
    <section
      className={`prompt-banner ${stateClass}`}
      style={prompt.accentColor ? { borderLeftColor: prompt.accentColor } : undefined}
      aria-live="polite"
    >
      <div className="prompt-banner-top">
        <div className="flex-row" style={{ gap: 6 }}>
          <span className="prompt-kicker">{prompt.kicker}</span>
          {prompt.loudStyleLabel && (
            <span className="badge badge-ink">{prompt.loudStyleLabel}</span>
          )}
        </div>
        <span className={badgeClass}>{prompt.viewerBadge}</span>
      </div>

      <div className="prompt-headline">{prompt.headline}</div>
      {prompt.detail && <div className="prompt-detail">{prompt.detail}</div>}

      {(prompt.pendingActors.length > 0 || prompt.hostOnly) && (
        <div className="pending-strip">
          <span className="pending-label">
            {prompt.pendingActors.length > 0
              ? `WAITING ON (${prompt.pendingActors.length})`
              : 'WAITING ON'}
          </span>
          <div className="pending-chips">
            {prompt.pendingActors.length > 0 ? (
              prompt.pendingActors.map((a) => (
                <span key={a.id} className={`pending-chip ${a.isViewer ? 'is-you' : ''}`}>
                  <span className="pending-dot" />
                  <span className="pending-chip-num">[{a.joinOrder}]</span> {a.name}
                  {a.isViewer ? ' · YOU' : ''}
                </span>
              ))
            ) : (
              <span className="pending-chip">
                <span className="pending-dot" />
                [HOST]
              </span>
            )}
          </div>
        </div>
      )}

      {!prompt.canViewerAct && prompt.lockReason && (
        <div className="prompt-lock-line">[LOCKED] {prompt.lockReason}</div>
      )}

      {activeTimer && activeTimer.kind !== 'BEAT' && activeTimer.kind !== 'SEASON_SUMMARY' && (
        <TimerBar
          timer={activeTimer}
          canSkip={canSkipTimer}
          onSkip={onSkipTimer}
        />
      )}

      {prompt.nextUp && <div className="next-up-strip">{prompt.nextUp}</div>}
    </section>
  );
};
