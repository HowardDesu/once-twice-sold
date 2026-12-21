import React from 'react';
import { LogEntry } from '../shared/types';

interface HistoryLogPanelProps {
  log: LogEntry[];
  hiddenOnMobile?: boolean;
}

export const HistoryLogPanel: React.FC<HistoryLogPanelProps> = ({ log, hiddenOnMobile }) => {
  const reversed = [...log].reverse();

  return (
    <section
      className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`}
      aria-label="History log"
    >
      <div className="panel-header">
        <span>Ledger / Log</span>
        <span className="badge">{log.length}</span>
      </div>
      <div className="log-list">
        {reversed.length === 0 ? (
          <div className="muted" style={{ fontSize: 11 }}>
            Waiting for first move...
          </div>
        ) : (
          reversed.map((entry) => (
            <div key={entry.id} className={`log-entry ${entry.kind}`}>
              <span className="muted">[R{entry.round}]</span> {entry.text}
            </div>
          ))
        )}
      </div>
    </section>
  );
};
