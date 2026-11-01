import { inject, LOCALE_ID, Pipe, PipeTransform } from '@angular/core';
import { plural, PluralKey } from '../core/i18n/plural';
import { compactRange, formatDate, longDayLabel, rangeLabel, shortDayLabel } from '../domain/dates';
import { CurrencyCode, ISODate } from '../domain/models';
import { formatMoney } from '../domain/money';

/** {{ n | plural: 'night' }} → "1 noche" / "3 noches" (Intl.PluralRules, see core/i18n/plural.ts). */
@Pipe({ name: 'plural' })
export class PluralPipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);
  transform(count: number | null | undefined, key: PluralKey): string {
    return plural(count ?? 0, key, this.locale);
  }
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(value: number | null | undefined, currency: CurrencyCode = 'EUR', decimals = false, sign = false): string {
    if (value === null || value === undefined || isNaN(value)) return '—';
    return formatMoney(value, currency, { decimals, sign });
  }
}

export type DateFormat = 'short' | 'long' | 'day' | 'dayMonth' | 'full' | 'weekday' | 'month';

@Pipe({ name: 'day' })
export class DayPipe implements PipeTransform {
  transform(value: ISODate | null | undefined, format: DateFormat = 'dayMonth'): string {
    if (!value) return '';
    switch (format) {
      case 'short':
        return shortDayLabel(value);
      case 'long':
        return longDayLabel(value);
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

@Pipe({ name: 'range' })
export class RangePipe implements PipeTransform {
  transform(start: ISODate | null | undefined, end: ISODate | null | undefined, compact = false): string {
    if (!start || !end) return '';
    return compact ? compactRange(start, end) : rangeLabel(start, end);
  }
}
