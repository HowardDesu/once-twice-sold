export type LocaleId = 'en' | 'zh-CN' | 'ja';

export const LOCALE_STORAGE_KEY = 'once-twice-sold-locale';

export interface LocaleMeta {
  id: LocaleId;
  shortLabel: string;
  label: string;
  codeBadge: string;
  htmlLang: string;
}

export const LOCALES: readonly LocaleMeta[] = [
  { id: 'en', shortLabel: 'EN', label: 'English', codeBadge: 'EN', htmlLang: 'en' },
  { id: 'zh-CN', shortLabel: '中文', label: '简体中文', codeBadge: '中', htmlLang: 'zh-CN' },
  { id: 'ja', shortLabel: '日本語', label: '日本語', codeBadge: '日', htmlLang: 'ja' },
];
