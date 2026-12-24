import React from 'react';
import { LOCALES, LocaleId } from '../i18n';
import { useI18n } from '../i18n/I18nContext';

interface LanguagePickerProps {
  compact?: boolean;
}

export const LanguagePicker: React.FC<LanguagePickerProps> = ({ compact = false }) => {
  const { locale, setLocale, t } = useI18n();

  return (
    <label className={`lang-picker ${compact ? 'is-compact' : ''}`} title={t('app.language')}>
      <span className="lang-picker-icon" aria-hidden="true">
        🌐
      </span>
      <select
        className="lang-picker-select"
        aria-label={t('app.language')}
        value={locale}
        onChange={(e) => setLocale(e.target.value as LocaleId)}
      >
        {LOCALES.map((item) => (
          <option key={item.id} value={item.id}>
            {compact ? item.shortLabel : item.label}
          </option>
        ))}
      </select>
    </label>
  );
};
