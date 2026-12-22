import type { ISODate, TimeOfDay } from '@atlas/domain';
import type { Language } from '../core/i18n/locale';

/**
 * How the date and time fields write and read their value, by the app's
 * language (not the browser's): Spanish and Romanian dd/mm/yyyy, English
 * mm/dd/yyyy; times in 24 hours everywhere, like the rest of the app.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** Day first, or month first (English). */
function monthFirst(lang: Language): boolean {
  return lang === 'en';
}

/** "14/05/2027" (es, ro) or "05/14/2027" (en); '' for no date. */
export function formatDateInput(iso: ISODate | '' | null | undefined, lang: Language): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return monthFirst(lang) ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
}

function isRealDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || y < 1000 || y > 9999) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * A typed date in the language's order, with any separator ("14/5/2027",
 * "14.05.27", "14-05-2027"), or ISO ("2027-05-14"). Two-digit years are
 * 20xx. Null when it is not a real date.
 */
export function parseDateInput(text: string, lang: Language): ISODate | null {
  const parts = text.trim().split(/[^0-9]+/).filter(Boolean).map(Number);
  if (parts.length !== 3) return null;
  let [a, b, c] = parts;
  let y: number, m: number, d: number;
  if (String(a).length === 4) [y, m, d] = [a, b, c];
  else {
    if (c < 100) c += 2000;
    [y, m, d] = monthFirst(lang) ? [c, a, b] : [c, b, a];
  }
  return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** "14:05" for a value, '' for none (24 hours in every language). */
export function formatTimeInput(time: TimeOfDay | '' | null | undefined): string {
  return time ? time.slice(0, 5) : '';
}

/**
 * A typed time: "9:30", "09.30", "930", "0930", "21h15", or just the hour
 * ("9" is 09:00). Null when it is not a time of day.
 */
export function parseTimeInput(text: string): TimeOfDay | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  let h: number, m: number;
  const split = t.match(/^(\d{1,2})\s*[:.h\s]\s*(\d{1,2})$/);
  if (split) [h, m] = [Number(split[1]), Number(split[2])];
  else if (/^\d{1,4}$/.test(t)) {
    // Just the hour ("9", "21"), or hours and minutes ("930", "2115").
    if (t.length <= 2) [h, m] = [Number(t), 0];
    else {
      const digits = t.padStart(4, '0');
      [h, m] = [Number(digits.slice(0, 2)), Number(digits.slice(2))];
    }
  } else return null;
  return h < 24 && m < 60 ? `${pad(h)}:${pad(m)}` : null;
}

/** The days of a month as a grid of weeks (null outside the month), weeks starting on Sunday in English, Monday otherwise. */
export function monthGrid(year: number, month: number, lang: Language): (ISODate | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const start = lang === 'en' ? 0 : 1;
  const lead = (first.getUTCDay() - start + 7) % 7;
  const cells: (ISODate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** Weekday names for the grid's header, in its order: [short, long]. */
export function weekdayNames(lang: Language, locale: string): [string, string][] {
  const start = lang === 'en' ? 0 : 1;
  // 2027-01-03 is a Sunday.
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.UTC(2027, 0, 3 + start + i));
    const short = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }).format(date);
    const long = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(date);
    return [short, long];
  });
}

/** Moves a date by days (keyboard navigation of the calendar). */
export function shiftDate(iso: ISODate, days: number): ISODate {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** The same day a month away, kept inside the month ("31 Jan" + 1 month is "28 Feb"). */
export function shiftMonth(iso: ISODate, months: number): ISODate {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}
