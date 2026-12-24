import React from 'react';
import { localizeLogText } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { LogEntry } from '../shared/types';
import { RichPlayerText } from './PlayerChip';

interface HistoryLogPanelProps {
  log: LogEntry[];
  players?: Array<{ joinOrder: number; name: string }>;
  hiddenOnMobile?: boolean;
}

export const HistoryLogPanel: React.FC<HistoryLogPanelProps> = ({
  log,
  players,
  hiddenOnMobile,
}) => {
  const { locale, t } = useI18n();
  const reversed = [...log].reverse();

  return (
    <section
      className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`}
      aria-label={t('log.aria')}
    >
      <div className="panel-header">
        <span>{t('log.title')}</span>
        <span className="badge">{log.length}</span>
      </div>
      <div className="log-list">
        {reversed.length === 0 ? (
          <div className="muted" style={{ fontSize: 11 }}>
            {t('log.empty')}
          </div>
        ) : (
          reversed.map((entry) => (
            <div key={entry.id} className={`log-entry ${entry.kind}`}>
              <span className="muted">{t('log.roundTag', { round: entry.round })}</span>{' '}
              <RichPlayerText text={localizeLogText(entry.text, locale)} players={players} />
            </div>
          ))
        )}
      </div>
    </section>
  );
};
