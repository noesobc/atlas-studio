import { activeLocale } from './i18n';
import { CurrencyCode, Money, Trip } from './models';

/**
 * Currencies always available, with their names translated under
 * `shared.currencies.<code>`. Users can add any other ISO 4217 currency, with
 * its exchange rate; its name and symbol come from Intl (`currencyName`,
 * `currencySymbol`).
 */
export const CURRENCIES: { code: CurrencyCode; symbol: string }[] = [
  { code: 'EUR', symbol: '€' },
  { code: 'USD', symbol: '$' },
  { code: 'GBP', symbol: '£' },
  { code: 'JPY', symbol: '¥' },
  { code: 'CHF', symbol: 'CHF' },
  { code: 'DKK', symbol: 'kr' },
  { code: 'MXN', symbol: 'MX$' },
  { code: 'MDL', symbol: 'lei' },
];

export function isBuiltInCurrency(code: CurrencyCode): boolean {
  return CURRENCIES.some((c) => c.code === code);
}

/** Units of each currency per 1 EUR. Editable by the user and persisted; added currencies have their own entry. */
export type ExchangeRates = Record<CurrencyCode, number>;

export const DEFAULT_RATES: ExchangeRates = {
  EUR: 1,
  USD: 1.08,
  GBP: 0.85,
  JPY: 162,
  CHF: 0.95,
  DKK: 7.46,
  MXN: 19.6,
  MDL: 19.5,
};

let isoCodes: ReadonlySet<string> | null | undefined;

/** The ISO 4217 codes this runtime knows (Node and current browsers), or null where Intl cannot list them. */
function knownCodes(): ReadonlySet<string> | null {
  if (isoCodes === undefined) {
    const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    isoCodes = typeof supported === 'function' ? new Set(supported('currency')) : null;
  }
  return isoCodes;
}

/**
 * A valid ISO 4217 currency code: three capital letters naming a currency, e.g.
 * "RON". Checked against Intl's list of currencies where the runtime has it, so
 * "ABC" is refused; elsewhere only the shape is checked.
 */
export function isCurrencyCode(value: unknown): value is CurrencyCode {
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) return false;
  return knownCodes()?.has(value) ?? true;
}

/** Name of a currency in the active language ("Romanian leu", "leu rumano"), or its code if Intl has none. */
export function currencyName(code: CurrencyCode, locale = activeLocale()): string {
  try {
    return new Intl.DisplayNames(locale, { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Short symbol of a currency in the active language ("lei", "$"), or its code. */
export function currencySymbol(code: CurrencyCode, locale = activeLocale()): string {
  try {
    const parts = new Intl.NumberFormat(locale, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value ?? code;
  } catch {
    return code;
  }
}

/** Every currency a trip uses: its own, and those of its plans, stays, options, bookings and payments. */
export function currenciesInUse(trips: readonly Trip[]): Set<CurrencyCode> {
  const used = new Set<CurrencyCode>();
  for (const trip of trips) {
    used.add(trip.currency);
    for (const s of trip.scenarios) {
      s.items.forEach((i) => used.add(i.cost.currency));
      s.stays.forEach((x) => used.add(x.nightlyRate.currency));
      s.alternativeGroups.forEach((g) => g.alternatives.forEach((a) => used.add(a.price.currency)));
    }
    trip.reservations.forEach((r) => used.add(r.amount.currency));
    trip.payments.forEach((p) => used.add(p.amount.currency));
  }
  return used;
}

export function convert(money: Money, to: CurrencyCode, rates: ExchangeRates): number {
  if (money.currency === to) return money.amount;
  const inEur = money.amount / (rates[money.currency] || 1);
  return inEur * (rates[to] || 1);
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Money in the active locale, e.g. "$4,270", "€2,800", "¥21,000" in en-US. */
export function formatMoney(amount: number, currency: CurrencyCode = 'EUR', opts: { decimals?: boolean; sign?: boolean } = {}): string {
  const locale = activeLocale();
  // Decimals only when they carry information, and never for currencies without minor units (yen, won…).
  const minor = formatter(locale, currency, 0, false, true).resolvedOptions().maximumFractionDigits ?? 2;
  const digits = opts.decimals && minor > 0 && !Number.isInteger(Math.round(amount * 100) / 100) ? 2 : 0;
  return formatter(locale, currency, digits, !!opts.sign).format(amount);
}

function formatter(locale: string, currency: CurrencyCode, digits: number, sign: boolean, defaults = false): Intl.NumberFormat {
  const key = `${locale}|${currency}|${defaults ? 'default' : digits}|${sign}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      ...(defaults ? {} : { minimumFractionDigits: digits, maximumFractionDigits: digits }),
      signDisplay: sign ? 'exceptZero' : 'auto',
    });
    formatters.set(key, f);
  }
  return f;
}
