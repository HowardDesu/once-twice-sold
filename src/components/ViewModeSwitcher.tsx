import React from 'react';
import { ViewMode } from '../shared/viewMode';

interface ViewModeSwitcherProps {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
  compact?: boolean;
}

const OPTIONS: ReadonlyArray<{
  mode: ViewMode;
  icon: string;
  label: string;
  title: string;
}> = [
  {
    mode: 'STANDARD',
    icon: '🖥',
    label: 'Full',
    title: 'Standard view — everyone sees the full board and controls',
  },
  {
    mode: 'CONTROLLER',
    icon: '📱',
    label: 'Pad',
    title: 'Phone Controller mode — clean hand & bidding controls paired with a TV',
  },
  {
    mode: 'TV',
    icon: '📺',
    label: 'TV',
    title: 'TV Big Screen mode — spectator stage showing no private hands or cash',
  },
];

export const ViewModeSwitcher: React.FC<ViewModeSwitcherProps> = ({
  viewMode,
  onChange,
  compact = false,
}) => {
  return (
    <div
      className={`view-mode-switcher ${compact ? 'is-compact' : ''}`}
      role="group"
      aria-label="Display mode"
    >
      {OPTIONS.map((opt) => {
        const active = viewMode === opt.mode;
        return (
          <button
            key={opt.mode}
            type="button"
            className={`view-mode-btn ${active ? 'active' : ''}`}
            aria-pressed={active}
            title={opt.title}
            onClick={() => onChange(opt.mode)}
          >
            <span aria-hidden="true">{opt.icon}</span>
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};
