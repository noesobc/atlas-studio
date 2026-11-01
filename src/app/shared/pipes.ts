import { Pipe, PipeTransform } from '@angular/core';
import { plural, PluralKey } from '../core/i18n/plural';
import { compactRange, formatDate, formatPercent, formatTime, longDayLabel, rangeLabel, sentenceDayLabel, shortDayLabel } from '../domain/dates';
import { CurrencyCode, ISODate } from '../domain/models';
import { formatMoney } from '../domain/money';

/**
 * Formatting pipes follow the active language (core/i18n/locale.ts), so they are
 * impure: a language switch re-renders them like the transloco pipe. They only
 * call cached Intl formatters.
 */

/** {{ n | plural: 'night' }} → "1 night" / "3 nights" (Intl.PluralRules, see core/i18n/plural.ts). */
@Pipe({ name: 'plural', pure: false })
export class PluralPipe implements PipeTransform {
  transform(count: number | null | undefined, key: PluralKey): string {
    return plural(count ?? 0, key);
  }
}

@Pipe({ name: 'money', pure: false })
export class MoneyPipe implements PipeTransform {
  transform(value: number | null | undefined, currency: CurrencyCode = 'EUR', decimals = false, sign = false): string {
    if (value === null || value === undefined || isNaN(value)) return '—';
    return formatMoney(value, currency, { decimals, sign });
  }
}

export type DateFormat = 'short' | 'medium' | 'long' | 'sentence' | 'day' | 'dayMonth' | 'full' | 'weekday' | 'month';

@Pipe({ name: 'day', pure: false })
export class DayPipe implements PipeTransform {
  transform(value: ISODate | null | undefined, format: DateFormat = 'dayMonth'): string {
    if (!value) return '';
    switch (format) {
      case 'short':
        return shortDayLabel(value);
      case 'medium':
        return formatDate(value, { weekday: 'short', day: 'numeric', month: 'short' });
      case 'long':
        return longDayLabel(value);
      case 'sentence':
        return sentenceDayLabel(value);
      case 'day':
        return String(Number(value.slice(8, 10)));
      case 'weekday':
        return formatDate(value, { weekday: 'long' });
      case 'month':
        return formatDate(value, { month: 'long', year: 'numeric' });
      case 'full':
        return formatDate(value, { day: 'numeric', month: 'long', year: 'numeric' });
      default:
        return formatDate(value, { day: 'numeric', month: 'short' });
    }
  }
}

@Pipe({ name: 'range', pure: false })
export class RangePipe implements PipeTransform {
  transform(start: ISODate | null | undefined, end: ISODate | null | undefined, compact = false): string {
    if (!start || !end) return '';
    return compact ? compactRange(start, end) : rangeLabel(start, end);
  }
}

/** {{ '9:05' | time }} → "09:05": the 24-hour clock in every language. */
@Pipe({ name: 'time', pure: false })
export class TimePipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return formatTime(value);
  }
}

/** {{ 0.836 | pct: 1 }} → "83.6%" / "83,6 %" in the active locale. */
@Pipe({ name: 'pct', pure: false })
export class PctPipe implements PipeTransform {
  transform(value: number | null | undefined, maxDecimals = 0): string {
    return value === null || value === undefined || isNaN(value) ? '—' : formatPercent(value, maxDecimals);
  }
}
