/**
 * Translation and locale for the domain rules (labels, dates, money, counted
 * messages). The domain does not know where texts come from: each app plugs
 * in its own source with `configureDomainI18n` (the frontend uses Transloco
 * and its active-language signal). Without one, texts are their keys and
 * formatting uses en-US, which is enough for the server.
 */
export interface DomainI18n {
  /** BCP 47 locale used to format numbers, money, dates and times. */
  locale(): string;
  /** Text for a key, with `{{param}}` placeholders filled in. */
  translate(key: string, params?: Record<string, unknown>): string;
  /** Every text under a key prefix (the plural forms of a message). */
  translateObject(key: string): Record<string, string> | undefined;
}

const keysOnly: DomainI18n = {
  locale: () => 'en-US',
  translate: (key) => key,
  translateObject: () => undefined,
};

let i18n: DomainI18n = keysOnly;

export function configureDomainI18n(source: DomainI18n): void {
  i18n = source;
}

/** BCP 47 locale of the active language. */
export function activeLocale(): string {
  return i18n.locale();
}

/** Translation for code outside templates (store, domain labels, toasts). */
export function t(key: string, params?: Record<string, unknown>): string {
  return i18n.translate(key, params);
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

/**
 * Counted messages. The forms live in the translation files under
 * `shared.plural.<key>.<category>`, where the category is the one
 * Intl.PluralRules picks for the active locale (en: one/other; ro adds few).
 * `{{count}}` is replaced by the formatted number.
 */
export type PluralKey =
  | 'scenario'
  | 'trip'
  | 'savedTrip'
  | 'night'
  | 'room'
  | 'nightAssigned'
  | 'day'
  | 'dayWord'
  | 'traveler'
  | 'person'
  | 'destination'
  | 'plan'
  | 'activity'
  | 'option'
  | 'expense'
  | 'payment'
  | 'pendingPayment'
  | 'booking'
  | 'confirmedBooking'
  | 'bookingRecord'
  | 'bookedStays'
  | 'pendingDecision'
  | 'result'
  | 'remainsUndated'
  | 'more';

const rulesCache = new Map<string, Intl.PluralRules>();
const numberCache = new Map<string, Intl.NumberFormat>();

function cached<T>(cache: Map<string, T>, locale: string, make: () => T): T {
  let value = cache.get(locale);
  if (!value) cache.set(locale, (value = make()));
  return value;
}

/** "1 night", "3 nights"… in the active language. */
export function plural(count: number, key: PluralKey): string {
  const locale = activeLocale();
  const forms = i18n.translateObject(`shared.plural.${key}`) ?? {};
  const category = cached(rulesCache, locale, () => new Intl.PluralRules(locale)).select(count);
  const form = category in forms ? category : 'other';
  return t(`shared.plural.${key}.${form}`, { count: cached(numberCache, locale, () => new Intl.NumberFormat(locale)).format(count) });
}
