import { signal } from '@angular/core';
import { translate, translateObject } from '@jsverse/transloco';
import { configureDomainI18n } from '@atlas/domain';

export { t, translatedLabels } from '@atlas/domain';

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

/**
 * The domain rules (labels, dates, money, counted messages) translate through
 * Transloco and read the language signal, so computed values and templates
 * refresh the moment the language changes.
 */
configureDomainI18n({
  locale: activeLocale,
  translate: (key, params) => {
    language(); // dependency: re-translate when the language changes
    return translate<string>(key, params);
  },
  translateObject: (key) => {
    language();
    const forms = translateObject<Record<string, string>>(key);
    return Array.isArray(forms) ? forms[0] : forms;
  },
});
