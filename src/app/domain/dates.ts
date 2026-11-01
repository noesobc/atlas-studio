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

export function durationLabel(start: TimeOfDay, end: TimeOfDay): string {
  const mins = timeToMinutes(end) - timeToMinutes(start);
  if (mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('es-ES', options);
    fmtCache.set(key, f);
  }
  return f;
}

export function formatDate(date: ISODate, options: Intl.DateTimeFormatOptions): string {
  return fmt(options).format(parseDate(date));
}

/** "MIÉ 12" */
export function shortDayLabel(date: ISODate): string {
  const wd = formatDate(date, { weekday: 'short' }).replace('.', '').toUpperCase();
  return `${wd} ${parseDate(date).getDate()}`;
}

/** "Miércoles, 12 sep. 2029" */
export function longDayLabel(date: ISODate): string {
  const s = formatDate(date, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "12–19 de septiembre de 2029" or "28 sep – 3 oct 2029" */
export function rangeLabel(start: ISODate, end: ISODate): string {
  const a = parseDate(start);
  const b = parseDate(end);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${a.getDate()}–${b.getDate()} de ${formatDate(end, { month: 'long' })} de ${b.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${formatDate(start, { day: 'numeric', month: 'short' })} – ${formatDate(end, { day: 'numeric', month: 'short' })} ${b.getFullYear()}`;
  }
  return `${formatDate(start, { day: 'numeric', month: 'short', year: 'numeric' })} – ${formatDate(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** "4–8 oct" style compact range */
export function compactRange(start: ISODate, end: ISODate): string {
  const a = parseDate(start);
  const b = parseDate(end);
  if (a.getMonth() === b.getMonth()) {
    return `${a.getDate()}–${b.getDate()} ${formatDate(end, { month: 'short' }).replace('.', '')}`;
  }
  return `${formatDate(start, { day: 'numeric', month: 'short' }).replace('.', '')} – ${formatDate(end, { day: 'numeric', month: 'short' }).replace('.', '')}`;
}
