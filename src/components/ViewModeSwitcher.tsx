import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { ViewMode } from '../shared/viewMode';

interface ViewModeSwitcherProps {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
  compact?: boolean;
}

export const ViewModeSwitcher: React.FC<ViewModeSwitcherProps> = ({
  viewMode,
  onChange,
  compact = false,
}) => {
  const { t } = useI18n();
  const options: ReadonlyArray<{
    mode: ViewMode;
    icon: string;
    label: string;
    title: string;
  }> = [
    { mode: 'STANDARD', icon: '🖥', label: t('view.full'), title: t('view.fullTitle') },
    { mode: 'CONTROLLER', icon: '📱', label: t('view.pad'), title: t('view.padTitle') },
    { mode: 'TV', icon: '📺', label: t('view.tv'), title: t('view.tvTitle') },
  ];

  return (
    <div
      className={`view-mode-switcher ${compact ? 'is-compact' : ''}`}
      role="group"
      aria-label={t('view.ariaLabel')}
    >
      {options.map((opt) => {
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
