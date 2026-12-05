import { EN, type MessageKey, type Messages } from './en';
import { LT, LT_STAGE_DESCRIPTIONS } from './lt';

export type { MessageKey } from './en';

export type Lang = 'en' | 'lt';

export const LANGS: readonly Lang[] = ['en', 'lt'];

const LANG_STORAGE_KEY = 'zemaiciu_kauliukai_lang_v1';

const DICTIONARIES: Record<Lang, Messages> = { en: EN, lt: LT };

function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'lt';
}

/** Saved choice first, then the browser language (Lithuanian for any `lt*`), else English. */
function detectLang(): Lang {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // No storage (tests, private mode): fall through to the browser language.
  }
  const preferred = typeof navigator !== 'undefined' ? (navigator.languages ?? [navigator.language]) : [];
  return preferred.some((l) => l?.toLowerCase().startsWith('lt')) ? 'lt' : 'en';
}

let currentLang: Lang = detectLang();
const listeners = new Set<(lang: Lang) => void>();

export function getLang(): Lang {
  return currentLang;
}

/** BCP 47 locale for dates and numbers; undefined keeps the browser default for English. */
export function getLocale(): string | undefined {
  return currentLang === 'lt' ? 'lt-LT' : undefined;
}

export function setLang(lang: Lang): void {
  if (lang === currentLang) return;
  currentLang = lang;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Not persisted; the choice still applies for this visit.
  }
  for (const fn of listeners) fn(lang);
}

export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Translates `key` in the current (or given) language, filling `{name}` placeholders from `params`. */
export function t(key: MessageKey, params?: Record<string, string | number>, lang: Lang = currentLang): string {
  const template = DICTIONARIES[lang][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match
  );
}

/** Display name of a stage or skin: its Lithuanian `balticName` in Lithuanian, else its English name. */
export function localName(item: { name: string; balticName: string }): string {
  return currentLang === 'lt' ? item.balticName : item.name;
}

export function stageDescription(stage: { id: string; description: string }): string {
  return currentLang === 'lt' ? (LT_STAGE_DESCRIPTIONS[stage.id] ?? stage.description) : stage.description;
}
