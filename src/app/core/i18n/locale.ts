import { translate } from '@jsverse/transloco';

/**
 * Languages the app ships with. To add one, drop `assets/i18n/<lang>.json`
 * next to en.json and list it here with its locale (e.g. es: 'es-ES', ro: 'ro-RO').
 */
export const LANGUAGES = { en: 'en-US' } as const satisfies Record<string, string>;
export type Language = keyof typeof LANGUAGES;
export const DEFAULT_LANGUAGE: Language = 'en';

let locale: string = LANGUAGES[DEFAULT_LANGUAGE];

/** BCP 47 locale of the active language: numbers, money and dates are formatted with it. */
export function activeLocale(): string {
  return locale;
}

export function setActiveLocale(lang: string): void {
  locale = (LANGUAGES as Record<string, string>)[lang] ?? lang;
}

/** Translation for code outside templates (store, domain labels, toasts). */
export function t(key: string, params?: Record<string, unknown>): string {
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
