import { translate, translateObject } from '@jsverse/transloco';
import { activeLocale } from './locale';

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
  const forms = translateObject<Record<string, string>>(`shared.plural.${key}`) ?? {};
  const category = cached(rulesCache, locale, () => new Intl.PluralRules(locale)).select(count);
  const form = category in forms ? category : 'other';
  return translate(`shared.plural.${key}.${form}`, { count: cached(numberCache, locale, () => new Intl.NumberFormat(locale)).format(count) });
}
