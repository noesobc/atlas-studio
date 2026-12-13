import { activeLocale } from './i18n';
import { CurrencyCode, ItineraryItem, Money, OriginalPrice, Rental, Scenario, Stay, Trip } from './models';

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

/** Every currency a trip uses: its own, and those of its plans, stays and rentals (as saved and as entered), options, bookings and payments. */
export function currenciesInUse(trips: readonly Trip[]): Set<CurrencyCode> {
  const used = new Set<CurrencyCode>();
  for (const trip of trips) {
    used.add(trip.currency);
    for (const s of trip.scenarios) {
      // Prices entered in another currency keep it in use: it is needed to convert them again.
      s.items.forEach((i) => [i.cost, i.costOriginal].forEach((m) => m && used.add(m.currency)));
      s.stays.forEach((x) => [x.nightlyRate, x.nightlyRateOriginal].forEach((m) => m && used.add(m.currency)));
      (s.rentals ?? []).forEach((x) => [x.price, x.priceOriginal].forEach((m) => m && used.add(m.currency)));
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

/** Units of `to` per unit of `from` with the given rates (1 for the same currency). */
export function rateBetween(from: CurrencyCode, to: CurrencyCode, rates: ExchangeRates): number {
  return from === to ? 1 : convert({ amount: 1, currency: from }, to, rates);
}

/** Decimal places a currency uses (2 for the euro, 0 for the yen). */
export function minorDigits(currency: CurrencyCode): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** An amount rounded to what the currency can show (cents, or whole yen). */
export function roundMoney(amount: number, currency: CurrencyCode): number {
  const factor = 10 ** Math.min(2, minorDigits(currency));
  return Math.round(amount * factor) / factor;
}

/**
 * A price entered in any currency, as a plan or stay keeps it: the price in
 * the trip's currency (converted with today's rates) and, when it was entered
 * in another currency, the original with the rate used.
 */
export function priceInTripCurrency(entered: Money, tripCurrency: CurrencyCode, rates: ExchangeRates): { price: Money; original?: OriginalPrice } {
  if (entered.currency === tripCurrency) return { price: { amount: entered.amount, currency: tripCurrency } };
  const rate = rateBetween(entered.currency, tripCurrency, rates);
  return {
    price: { amount: roundMoney(entered.amount * rate, tripCurrency), currency: tripCurrency },
    original: { amount: entered.amount, currency: entered.currency, rate },
  };
}

/** The price as the user entered it: the original if it was converted, else the price itself. */
export function enteredPrice(price: Money, original?: OriginalPrice): Money {
  return original ? { amount: original.amount, currency: original.currency } : price;
}

const samePrice = (a: Money, b: Money) => a.currency === b.currency && Math.abs(a.amount - b.amount) < 0.005;

/**
 * The cost a plan keeps when saved, from the price it was given. Already in the
 * trip's currency with its original, and unchanged: kept as it is (a move, a copy). The same
 * entered price as before: the earlier conversion stays (same rate). Otherwise
 * it is converted again with today's rates.
 */
export function savedPrice(
  given: Money,
  givenOriginal: OriginalPrice | undefined,
  previous: { price: Money; original?: OriginalPrice } | undefined,
  tripCurrency: CurrencyCode,
  rates: ExchangeRates,
): { price: Money; original?: OriginalPrice } {
  // Already converted and unchanged (a move, a copy): kept with its original. A new amount
  // in the trip's currency replaces what was entered, so the old original no longer applies.
  if (givenOriginal && given.currency === tripCurrency && (!previous || samePrice(given, previous.price))) return { price: given, original: givenOriginal };
  if (previous && previous.price.currency === tripCurrency && samePrice(enteredPrice(previous.price, previous.original), given)) return previous;
  return priceInTripCurrency(given, tripCurrency, rates);
}

/** A plan with its cost converted to the trip's currency (see savedPrice). */
export function itemInTripCurrency(item: ItineraryItem, previous: ItineraryItem | undefined, tripCurrency: CurrencyCode, rates: ExchangeRates): ItineraryItem {
  const { price, original } = savedPrice(item.cost, item.costOriginal, previous && { price: previous.cost, original: previous.costOriginal }, tripCurrency, rates);
  const { costOriginal: _drop, ...rest } = item;
  return original ? { ...rest, cost: price, costOriginal: original } : { ...rest, cost: price };
}

/** A stay with its price per night converted to the trip's currency (see savedPrice). */
export function stayInTripCurrency(stay: Stay, previous: Stay | undefined, tripCurrency: CurrencyCode, rates: ExchangeRates): Stay {
  const { price, original } = savedPrice(stay.nightlyRate, stay.nightlyRateOriginal, previous && { price: previous.nightlyRate, original: previous.nightlyRateOriginal }, tripCurrency, rates);
  const { nightlyRateOriginal: _drop, ...rest } = stay;
  return original ? { ...rest, nightlyRate: price, nightlyRateOriginal: original } : { ...rest, nightlyRate: price };
}

/** A rental with its price converted to the trip's currency (see savedPrice). */
export function rentalInTripCurrency(rental: Rental, previous: Rental | undefined, tripCurrency: CurrencyCode, rates: ExchangeRates): Rental {
  const { price, original } = savedPrice(rental.price, rental.priceOriginal, previous && { price: previous.price, original: previous.priceOriginal }, tripCurrency, rates);
  const { priceOriginal: _drop, ...rest } = rental;
  return original ? { ...rest, price, priceOriginal: original } : { ...rest, price };
}

/**
 * Every plan, stay and rental of a scenario priced again for a new trip currency, from
 * what was entered (the original when there is one), with today's rates.
 */
export function repriceScenario(scenario: Scenario, tripCurrency: CurrencyCode, rates: ExchangeRates): Scenario {
  return {
    ...scenario,
    items: scenario.items.map((i) => itemInTripCurrency({ ...i, cost: enteredPrice(i.cost, i.costOriginal), costOriginal: undefined }, undefined, tripCurrency, rates)),
    stays: scenario.stays.map((s) => stayInTripCurrency({ ...s, nightlyRate: enteredPrice(s.nightlyRate, s.nightlyRateOriginal), nightlyRateOriginal: undefined }, undefined, tripCurrency, rates)),
    rentals: (scenario.rentals ?? []).map((r) => rentalInTripCurrency({ ...r, price: enteredPrice(r.price, r.priceOriginal), priceOriginal: undefined }, undefined, tripCurrency, rates)),
  };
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
