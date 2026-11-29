import { activeLocale } from '../core/i18n/locale';
import { CurrencyCode, Money } from './models';

/** Supported currencies; their names are translated under `shared.currencies.<code>`. */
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

/** Units of each currency per 1 EUR. Editable by the user and persisted. */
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

export function convert(money: Money, to: CurrencyCode, rates: ExchangeRates): number {
  if (money.currency === to) return money.amount;
  const inEur = money.amount / (rates[money.currency] || 1);
  return inEur * (rates[to] || 1);
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Money in the active locale, e.g. "$4,270", "€2,800", "¥21,000" in en-US. */
export function formatMoney(amount: number, currency: CurrencyCode = 'EUR', opts: { decimals?: boolean; sign?: boolean } = {}): string {
  // Decimals only when they carry information (never for yen).
  const digits = opts.decimals && currency !== 'JPY' && !Number.isInteger(Math.round(amount * 100) / 100) ? 2 : 0;
  const locale = activeLocale();
  const key = `${locale}|${currency}|${digits}|${!!opts.sign}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      signDisplay: opts.sign ? 'exceptZero' : 'auto',
    });
    formatters.set(key, f);
  }
  return f.format(amount);
}
