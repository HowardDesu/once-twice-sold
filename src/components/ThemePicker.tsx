import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { getUiThemeMeta, UI_THEMES, UiThemeId } from '../hooks/useUiTheme';

interface ThemePickerProps {
  theme: UiThemeId;
  onSelectTheme: (theme: UiThemeId) => void;
}

interface PopoverPos {
  top?: number;
  bottom?: number;
  right: number;
  maxHeight: number;
}

const VIEWPORT_PAD = 12;

export const ThemePicker: React.FC<ThemePickerProps> = ({ theme, onSelectTheme }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const current = getUiThemeMeta(theme);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
    const maxPopWidth = Math.min(theme === 'pixel' ? 320 : 272, vw - VIEWPORT_PAD * 2);
    const popWidth = Math.min(popoverRef.current?.offsetWidth || maxPopWidth, maxPopWidth);
    const maxRight = Math.max(VIEWPORT_PAD, vw - VIEWPORT_PAD - popWidth);

    // Anchor right edge flush with trigger button, clamped so left edge never exits viewport
    const right = Math.min(Math.max(VIEWPORT_PAD, vw - rect.right), maxRight);
    const spaceBelow = vh - rect.bottom - VIEWPORT_PAD;
    const spaceAbove = rect.top - VIEWPORT_PAD;
    const flipUp = spaceBelow < 200 && spaceAbove > spaceBelow;

    if (flipUp) {
      const bottom = Math.max(VIEWPORT_PAD, vh - rect.top + 8);
      setPos({ bottom, right, maxHeight: Math.max(160, spaceAbove - 8) });
    } else {
      const top = Math.min(rect.bottom + 8, Math.max(VIEWPORT_PAD, vh - 160));
      setPos({ top, right, maxHeight: Math.max(160, vh - top - VIEWPORT_PAD) });
    }
  }, [theme]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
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
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  return (
    <div className="theme-picker" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="btn-sm theme-picker-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('theme.chooseTitle')}
      >
        <span aria-hidden="true">{current.icon}</span>
        <span>{t(`theme.${current.id}.short` as TranslationKey)}</span>
        <span className="theme-picker-caret" aria-hidden="true">▾</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="theme-popover"
            role="menu"
            aria-label={t('theme.ariaLabel')}
            style={
              pos
                ? {
                    position: 'fixed',
                    top: pos.top,
                    bottom: pos.bottom,
                    right: pos.right,
                    left: 'auto',
                    maxHeight: pos.maxHeight,
                  }
                : {
                    position: 'fixed',
                    top: 64,
                    right: VIEWPORT_PAD,
                    left: 'auto',
                    visibility: 'hidden',
                  }
            }
          >
            <div className="theme-popover-title">{t('theme.tableStyle')}</div>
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
                        {item.icon} {t(`theme.${item.id}.label` as TranslationKey)}
                      </span>
                      <span className="theme-option-tagline">
                        {t(`theme.${item.id}.tagline` as TranslationKey)}
                      </span>
                    </span>
                    {selected && (
                      <span className="theme-option-check" aria-hidden="true">✓</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
