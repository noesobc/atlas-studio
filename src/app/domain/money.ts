import { CurrencyCode, Money } from './models';

export const CURRENCIES: { code: CurrencyCode; label: string; symbol: string }[] = [
  { code: 'EUR', label: 'Euro', symbol: '€' },
  { code: 'USD', label: 'Dólar estadounidense', symbol: '$' },
  { code: 'GBP', label: 'Libra esterlina', symbol: '£' },
  { code: 'JPY', label: 'Yen japonés', symbol: '¥' },
  { code: 'CHF', label: 'Franco suizo', symbol: 'CHF' },
  { code: 'DKK', label: 'Corona danesa', symbol: 'kr' },
  { code: 'MXN', label: 'Peso mexicano', symbol: 'MX$' },
  { code: 'MDL', label: 'Leu moldavo', symbol: 'lei' },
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

const formatters = new Map<number, Intl.NumberFormat>();
const SYMBOLS = Object.fromEntries(CURRENCIES.map((c) => [c.code, c.symbol])) as Record<CurrencyCode, string>;

/** Formats like the design: symbol first and Spanish grouping, e.g. "€2.800", "¥21.000". */
export function formatMoney(amount: number, currency: CurrencyCode = 'EUR', opts: { decimals?: boolean; sign?: boolean } = {}): string {
  // Decimals only when they carry information (never for yen).
  const digits = opts.decimals && currency !== 'JPY' && !Number.isInteger(Math.round(amount * 100) / 100) ? 2 : 0;
  let f = formatters.get(digits);
  if (!f) {
    // es-ES skips grouping for 4-digit numbers unless useGrouping is "always".
    f = new Intl.NumberFormat('es-ES', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: 'always',
    } as unknown as Intl.NumberFormatOptions);
    formatters.set(digits, f);
  }
  const symbol = SYMBOLS[currency] ?? currency;
  const number = f.format(Math.abs(amount));
  const abs = symbol.length > 1 && symbol !== 'MX$' ? `${number} ${symbol}` : `${symbol}${number}`;
  if (amount < 0) return `−${abs}`;
  if (opts.sign && amount > 0) return `+${abs}`;
  return abs;
}
