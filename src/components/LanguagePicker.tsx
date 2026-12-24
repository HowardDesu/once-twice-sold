import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LOCALES, LocaleId, TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';

interface LanguagePickerProps {
  compact?: boolean;
}

interface PopoverPos {
  top?: number;
  bottom?: number;
  right: number;
  maxHeight: number;
}

const VIEWPORT_PAD = 12;

export const LanguagePicker: React.FC<LanguagePickerProps> = ({ compact = false }) => {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const current = LOCALES.find((item) => item.id === locale) ?? LOCALES[0];

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
    const maxPopWidth = Math.min(232, vw - VIEWPORT_PAD * 2);
    const popWidth = Math.min(popoverRef.current?.offsetWidth || maxPopWidth, maxPopWidth);
    const maxRight = Math.max(VIEWPORT_PAD, vw - VIEWPORT_PAD - popWidth);
    const right = Math.min(Math.max(VIEWPORT_PAD, vw - rect.right), maxRight);

    const spaceBelow = vh - rect.bottom - VIEWPORT_PAD;
    const spaceAbove = rect.top - VIEWPORT_PAD;
    const flipUp = spaceBelow < 180 && spaceAbove > spaceBelow;

    if (flipUp) {
      const bottom = Math.max(VIEWPORT_PAD, vh - rect.top + 8);
      setPos({ bottom, right, maxHeight: Math.max(140, spaceAbove - 8) });
    } else {
      const top = Math.min(rect.bottom + 8, Math.max(VIEWPORT_PAD, vh - 160));
      setPos({ top, right, maxHeight: Math.max(140, vh - top - VIEWPORT_PAD) });
    }
  }, []);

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
        title={t('lang.chooseTitle')}
      >
        <span aria-hidden="true">🌐</span>
        <span>{compact ? current.shortLabel : current.label}</span>
        <span className="theme-picker-caret" aria-hidden="true">▾</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="theme-popover theme-popover--lang"
            role="menu"
            aria-label={t('app.language')}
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
            <div className="theme-popover-title">{t('app.language')}</div>
            <div className="theme-option-list">
              {LOCALES.map((item) => {
                const selected = item.id === locale;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={`theme-option ${selected ? 'is-selected' : ''}`}
                    onClick={() => {
                      setLocale(item.id as LocaleId);
                      setOpen(false);
                    }}
                  >
                    <span className="lang-code-badge" aria-hidden="true">
                      {item.codeBadge}
                    </span>
                    <span className="theme-option-text">
                      <span className="theme-option-name">{item.label}</span>
                      <span className="theme-option-tagline">
                        {t(`lang.${item.id}.sub` as TranslationKey)}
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
