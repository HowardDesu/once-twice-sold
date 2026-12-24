import { AuctionType } from '../shared/types';
import { SfxMode } from '../shared/sfxCues';
import { EN_DICT, TranslationDict, TranslationKey } from './en';
import { JA_DICT } from './ja';
import { LOCALE_STORAGE_KEY, LocaleId } from './types';
import { ZH_CN_DICT } from './zh-CN';

export type { LocaleId, LocaleMeta } from './types';
export { LOCALES, LOCALE_STORAGE_KEY } from './types';
export type { TranslationDict, TranslationKey } from './en';
export {
  localizeAnnouncement,
  localizeLogText,
  localizeNotice,
  localizeSaleNote,
} from './dynamicText';

const DICTS: Record<LocaleId, TranslationDict> = {
  en: EN_DICT,
  'zh-CN': ZH_CN_DICT,
  ja: JA_DICT,
};

export function normalizeLocale(input: string | null | undefined): LocaleId {
  if (!input) return 'en';
  const raw = input.trim().toLowerCase();
  if (raw === 'zh' || raw.startsWith('zh-')) return 'zh-CN';
  if (raw === 'ja' || raw.startsWith('ja-')) return 'ja';
  return 'en';
}

export function detectInitialLocale(): LocaleId {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'en' || stored === 'zh-CN' || stored === 'ja') {
      return stored;
    }
  } catch {
    // Ignore storage access errors (private browsing)
  }
  if (typeof navigator !== 'undefined') {
    const candidates = navigator.languages?.length
      ? navigator.languages
      : [navigator.language];
    for (const lang of candidates) {
      const normalized = normalizeLocale(lang);
      if (normalized !== 'en' || lang.toLowerCase().startsWith('en')) {
        return normalized;
      }
    }
  }
  return 'en';
}

export function getDict(locale: LocaleId): TranslationDict {
  return DICTS[locale] ?? EN_DICT;
}

export function t(
  locale: LocaleId,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTS[locale] ?? EN_DICT;
  const template = dict[key] ?? EN_DICT[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value !== undefined ? String(value) : match;
  });
}

export function getLocalizedAuctionInfo(
  type: AuctionType,
  locale: LocaleId
): { name: string; loudTitle: string; short: string; symbol: string; hint: string } {
  const symbols: Record<AuctionType, string> = {
    OPEN: '▲',
    ONCE_AROUND: '↻',
    HIDDEN: '■',
    FIXED_PRICE: '$',
    DOUBLE: '⇄',
  };
  return {
    name: t(locale, `auction.${type}.name` as TranslationKey),
    loudTitle: t(locale, `auction.${type}.loud` as TranslationKey),
    short: t(locale, `auction.${type}.short` as TranslationKey),
    symbol: symbols[type],
    hint: t(locale, `auction.${type}.hint` as TranslationKey),
  };
}

export function getLocalizedSfxModeLabel(mode: SfxMode, locale: LocaleId): string {
  if (mode === 'ALL') return t(locale, 'sfx.modeAll');
  if (mode === 'MINE') return t(locale, 'sfx.modeMine');
  return t(locale, 'sfx.modeOff');
}

export function getLocalizedSfxModeTitle(mode: SfxMode, locale: LocaleId): string {
  if (mode === 'ALL') return t(locale, 'sfx.titleAll');
  if (mode === 'MINE') return t(locale, 'sfx.titleMine');
  return t(locale, 'sfx.titleOff');
}
