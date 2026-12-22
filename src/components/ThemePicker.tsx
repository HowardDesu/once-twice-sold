import React, { useEffect, useRef, useState } from 'react';
import { getUiThemeMeta, UI_THEMES, UiThemeId } from '../hooks/useUiTheme';

interface ThemePickerProps {
  theme: UiThemeId;
  onSelectTheme: (theme: UiThemeId) => void;
}

export const ThemePicker: React.FC<ThemePickerProps> = ({ theme, onSelectTheme }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const current = getUiThemeMeta(theme);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="theme-picker" ref={rootRef}>
      <button
        type="button"
        className="btn-sm theme-picker-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Choose boardgame UI style"
      >
        <span aria-hidden="true">{current.icon}</span>
        <span>{current.shortLabel}</span>
        <span className="theme-picker-caret" aria-hidden="true">▾</span>
      </button>

      {open && (
        <div className="theme-popover" role="menu" aria-label="UI Style">
          <div className="theme-popover-title">Table Style</div>
          <div className="theme-option-list">
            {UI_THEMES.map((item) => {
              const selected = item.id === theme;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={`theme-option ${selected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onSelectTheme(item.id);
                    setOpen(false);
                  }}
                >
                  <span
                    className="theme-swatch"
                    style={{
                      background: item.swatchTable,
                      borderColor: item.swatchInk,
                    }}
                    aria-hidden="true"
                  >
                    <span
                      className="theme-swatch-card"
                      style={{
                        background: item.swatchCard,
                        borderColor: item.swatchInk,
                      }}
                    >
                      <span
                        className="theme-swatch-dot"
                        style={{ background: item.swatchAccent }}
                      />
                    </span>
                  </span>
                  <span className="theme-option-text">
                    <span className="theme-option-name">
                      {item.icon} {item.label}
                    </span>
                    <span className="theme-option-tagline">{item.tagline}</span>
                  </span>
                  {selected && (
                    <span className="theme-option-check" aria-hidden="true">✓</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
