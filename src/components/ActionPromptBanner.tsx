import React from 'react';
import { ActionPrompt } from '../shared/prompts';

interface ActionPromptBannerProps {
  prompt: ActionPrompt;
}

export const ActionPromptBanner: React.FC<ActionPromptBannerProps> = ({ prompt }) => {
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
      <div className="prompt-detail">{prompt.detail}</div>

      {!prompt.canViewerAct && prompt.lockReason && (
        <div className="prompt-lock-line">[LOCKED] {prompt.lockReason}</div>
      )}
    </section>
  );
};
