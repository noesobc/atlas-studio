import { signal } from '@angular/core';
import { translate } from '@jsverse/transloco';

/**
 * Languages the app ships with and the locale used to format numbers, money,
 * dates and times in each. Translations live in `assets/i18n/<lang>.json`.
 */
export const LANGUAGES = { en: 'en-US', es: 'es-ES', ro: 'ro-RO' } as const satisfies Record<string, string>;
export type Language = keyof typeof LANGUAGES;
export const DEFAULT_LANGUAGE: Language = 'en';

/** Endonyms: a language is always shown in itself, whatever the interface language. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', es: 'Español', ro: 'Română' };

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && value in LANGUAGES;
}

/**
 * Active language as a signal: everything that formats or translates reads it,
 * so computed values and templates refresh the moment the language changes.
 */
const language = signal<Language>(DEFAULT_LANGUAGE);

export function activeLanguage(): Language {
  return language();
}

/** BCP 47 locale of the active language: numbers, money, dates and times are formatted with it. */
export function activeLocale(): string {
  return LANGUAGES[language()];
}

/** Called once the language's translations are loaded (see LanguageService). */
export function setActiveLanguage(lang: Language): void {
  language.set(lang);
}

/** Translation for code outside templates (store, domain labels, toasts). */
export function t(key: string, params?: Record<string, unknown>): string {
  language(); // dependency: re-translate when the language changes
  return translate<string>(key, params);
}

/**
 * A label map whose values are translated each time they are read, e.g.
 * `CATEGORY_LABELS.stay` → t('shared.categories.stay'). Keeps `LABELS[key]`
 * usable in templates and code while following the active language.
 */
export function translatedLabels<K extends string>(prefix: string, keys: readonly K[]): Readonly<Record<K, string>> {
  const labels = {} as Record<K, string>;
  for (const key of keys) Object.defineProperty(labels, key, { enumerable: true, get: () => t(`${prefix}.${key}`) });
  return labels;
}
