import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { localizeAnnouncement } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { BANNER_SLIDE, SPRINGS } from '../shared/motion';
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
  const { locale, t } = useI18n();
  const isBeat = Boolean(activeTimer?.kind === 'BEAT' && announcement);
  const localizedBeat =
    isBeat && announcement ? localizeAnnouncement(announcement, locale) : null;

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
    isBeat && announcement && localizedBeat
      ? announcement.kind === 'BID_WINNER'
        ? localizedBeat.isNoSale
          ? t('badge.noSale')
          : t('badge.soldHammer')
        : t('badge.seasonNum', { season: announcement.season })
      : prompt.viewerBadge === 'YOUR ACTION'
        ? t('badge.yourAction')
        : prompt.viewerBadge === 'HOST ACTION'
          ? t('badge.hostAction')
          : prompt.pendingActors.length === 1
            ? (
                <>
                  {t('badge.pending')}{' '}
                  <PlayerSup
                    joinOrder={prompt.pendingActors[0].joinOrder}
                    name={prompt.pendingActors[0].name}
                  />
                </>
              )
            : t('badge.waiting');

  const headline = localizedBeat ? localizedBeat.title : prompt.headline;
  const accentColor = isBeat && announcement?.accentColor ? announcement.accentColor : prompt.accentColor;
  const showBeatSubtitle = Boolean(
    isBeat &&
      announcement &&
      localizedBeat?.subtitle &&
      (announcement.kind === 'PLAYER_SEQUENCE' || announcement.kind === 'BID_WINNER')
  );
  const showTimer = Boolean(
    activeTimer && activeTimer.kind !== 'SEASON_SUMMARY' && !activeTimer.manualOnly
  );
  const contentKey =
    isBeat && announcement
      ? `beat-${announcement.seq}`
      : `stage-${prompt.stage}-${prompt.viewerBadge}`;
  const isEmphatic = Boolean(
    (!isBeat && prompt.viewerBadge === 'YOUR ACTION') ||
      (isBeat && announcement?.kind === 'BID_WINNER' && !localizedBeat?.isNoSale) ||
      (isBeat && announcement?.kind === 'SEASON_START')
  );

  return (
    <section
      className={`prompt-banner ${stateClass}`}
      style={accentColor ? { borderLeftColor: accentColor } : undefined}
      aria-live={isBeat ? 'assertive' : 'polite'}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={contentKey}
          variants={BANNER_SLIDE}
          initial={isEmphatic ? { opacity: 0, y: -8, scale: 0.92 } : 'hidden'}
          animate={
            isEmphatic
              ? { opacity: 1, y: 0, scale: 1, transition: SPRINGS.gavel }
              : 'visible'
          }
          exit="exit"
        >
          <div className="prompt-top-min">
            <div className="prompt-headline">
              <RichPlayerText text={headline} players={players} />
            </div>
            <motion.span
              className={badgeClass}
              initial={isEmphatic ? { opacity: 0, scale: 0.72 } : false}
              animate={{ opacity: 1, scale: 1 }}
              transition={SPRINGS.gavel}
            >
              {statusContent}
            </motion.span>
          </div>

          {showBeatSubtitle && localizedBeat?.subtitle && (
            <div className="prompt-detail">
              <RichPlayerText text={localizedBeat.subtitle} players={players} />
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {showTimer && activeTimer && (
        <TimerBar
          timer={activeTimer}
          labelOverride={isBeat ? t('app.nextBeatLabel') : undefined}
          canSkip={canSkipTimer}
          onSkip={onSkipTimer}
        />
      )}
    </section>
  );
};
