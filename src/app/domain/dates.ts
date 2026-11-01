import { activeLocale, t } from '../core/i18n/locale';
import { ISODate, TimeOfDay } from './models';

const DAY_MS = 86_400_000;

export function parseDate(date: ISODate): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function toISODate(date: Date): ISODate {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function today(): ISODate {
  return toISODate(new Date());
}

export function addDays(date: ISODate, days: number): ISODate {
  const d = parseDate(date);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

/** Whole days from `a` to `b` (b - a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / DAY_MS);
}

export function eachDay(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  const total = diffDays(start, end);
  for (let i = 0; i <= total; i++) out.push(addDays(start, i));
  return out;
}

export function isBetween(date: ISODate, start: ISODate, end: ISODate): boolean {
  return date >= start && date <= end;
}

/** Monday-based start of week. */
export function startOfWeek(date: ISODate): ISODate {
  const d = parseDate(date);
  const offset = (d.getDay() + 6) % 7;
  return addDays(date, -offset);
}

export function startOfMonth(date: ISODate): ISODate {
  return date.slice(0, 8) + '01';
}

export function addMonths(date: ISODate, months: number): ISODate {
  const d = parseDate(date);
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  return toISODate(d);
}

export function timeToMinutes(time: TimeOfDay): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function minutesToTime(minutes: number): TimeOfDay {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "2h 30m" between two times of the same day. */
export function durationLabel(start: TimeOfDay, end: TimeOfDay): string {
  const mins = timeToMinutes(end) - timeToMinutes(start);
  return mins > 0 ? formatDuration(mins) : '';
}

/** "11h 55m", "2h", "45m" in the active language. */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? t('shared.duration.hm', { h, m }) : h ? t('shared.duration.h', { h }) : t('shared.duration.m', { m });
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = activeLocale();
  const key = locale + JSON.stringify(options);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    fmtCache.set(key, f);
  }
  return f;
}

/** Formats a date with the active locale. */
export function formatDate(date: ISODate, options: Intl.DateTimeFormatOptions): string {
  return fmt(options).format(parseDate(date));
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "WED 12" */
export function shortDayLabel(date: ISODate): string {
  const wd = formatDate(date, { weekday: 'short' }).replace('.', '').toUpperCase();
  return `${wd} ${parseDate(date).getDate()}`;
}

/** "Wednesday, Sep 12, 2029" */
export function longDayLabel(date: ISODate): string {
  return capitalize(formatDate(date, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }));
}

/** "Sep 12 – 19, 2029" or "Sep 28 – Oct 3, 2029": the locale decides what repeats. */
export function rangeLabel(start: ISODate, end: ISODate): string {
  return fmt({ day: 'numeric', month: 'short', year: 'numeric' }).formatRange(parseDate(start), parseDate(end));
}

/** "Oct 4 – 8" compact range without the year. */
export function compactRange(start: ISODate, end: ISODate): string {
  return fmt({ day: 'numeric', month: 'short' }).formatRange(parseDate(start), parseDate(end));
}

/** Same as longDayLabel but as written mid-sentence (no forced capital): "viernes, 14 sept 2029". */
export function sentenceDayLabel(date: ISODate): string {
  return formatDate(date, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
}

/** "September 2029" */
export function monthLabel(date: ISODate): string {
  return capitalize(formatDate(date, { month: 'long', year: 'numeric' }));
}

/** Clock style per locale: en-US uses 12 h ("3:00 PM"), es-ES and ro-RO 24 h ("15:00"). */
function hour12(): boolean {
  return activeLocale() === 'en-US';
}

/** A stored "HH:mm" time shown in the active locale: "3:00 PM" or "15:00". */
export function formatTime(time: TimeOfDay | null | undefined): string {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h)) return time;
  const d = new Date(2000, 0, 1, h, m || 0);
  // 24 h clocks keep two-digit hours (09:05); 12 h ones don't (9:05 AM).
  return fmt({ hour: hour12() ? 'numeric' : '2-digit', minute: '2-digit', hour12: hour12() }).format(d);
}

/** Hour label for time grids: "7 AM" or "07:00". */
export function formatHour(hour: number): string {
  const d = new Date(2000, 0, 1, hour, 0);
  return hour12() ? fmt({ hour: 'numeric', hour12: true }).format(d) : fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/** A ratio (0.836) as a percentage in the active locale: "83.6%", "83,6 %". */
export function formatPercent(ratio: number, maxDecimals = 0): string {
  const locale = activeLocale();
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: maxDecimals, minimumFractionDigits: maxDecimals }).format(ratio);
}
