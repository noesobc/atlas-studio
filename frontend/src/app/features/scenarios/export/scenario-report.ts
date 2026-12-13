import {
  BudgetLine,
  budgetLines,
  buildDays,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  compactRange,
  destinationById,
  diffDays,
  endsOnLaterDay,
  ExchangeRates,
  ExpenseCategory,
  formatDate,
  formatMoney,
  formatTime,
  generalExpenseLabel,
  ID,
  isGeneralExpense,
  ISODate,
  ItineraryItem,
  plural,
  rangeLabel,
  Rental,
  rentalEventAsItem,
  rentalEvents,
  rentalEventTitle,
  Scenario,
  stayNights,
  summarize,
  t,
  today,
  Trip,
  viaLabel,
} from '@atlas/domain';
import { DM_SANS_WIDTHS } from './font-metrics';

/**
 * Everything the scenario summary PDF shows, already translated and formatted
 * in the active language. Built only from what can be shared with the people
 * you travel with: no notes, no discarded alternatives and no booking details
 * (provider, confirmation code, payments), only whether something is booked.
 */
export interface ScenarioReport {
  fileName: string;
  title: string;
  scenario: string;
  /** Header facts: dates, travelers and, with prices, the total. */
  facts: ReportFact[];
  route: ReportStop[];
  /** One row per day of the trip (plus any day outside it that has plans). */
  days: ReportDay[];
  /** General expenses (plans with no date: insurance, passes…), as one last row, if any. */
  undated?: ReportDay;
  stays: ReportStay[];
  /** Only when prices are included. */
  costs?: ReportCosts;
  labels: ReportLabels;
}

export interface ReportFact {
  label: string;
  value: string;
}

export interface ReportStop {
  name: string;
  /** "3 nights", "day trip" or ''. */
  detail: string;
}

export interface ReportPlan {
  /** "09:40 Flight Barcelona → Naples" for transport, the title otherwise. */
  text: string;
  booked: boolean;
}

export interface ReportDay {
  /** "1", "2"… ('' for the undated row). */
  number: string;
  /** "Wed, Sep 12" (or "General expenses"). */
  date: string;
  place: string;
  /** The main plans of the day, as many as fit on one line. */
  plans: ReportPlan[];
  /** "+3 more" when plans had to be left out, otherwise ''. */
  more: string;
  /** What the day costs (its plans, that night's stay and its share of a car rental), with prices only. */
  cost?: string;
}

export interface ReportStay {
  name: string;
  place: string;
  dates: string;
  nights: string;
  booked: boolean;
}

export interface ReportCostRow {
  category: ExpenseCategory;
  label: string;
  booked: string;
  notBooked: string;
  total: string;
}

export interface ReportCosts {
  rows: ReportCostRow[];
  booked: string;
  notBooked: string;
  total: string;
  perPerson: string;
  travelers: string;
  note: string;
}

export interface ReportLabels {
  eyebrow: string;
  route: string;
  days: string;
  day: string;
  date: string;
  place: string;
  plans: string;
  cost: string;
  freeDay: string;
  bookedNote: string;
  stays: string;
  noStays: string;
  costs: string;
  category: string;
  booked: string;
  notBooked: string;
  total: string;
  perPerson: string;
  bookedBadge: string;
  /** "Atlas Studio · 1 December 2026" */
  footer: string;
  /** Page label with the PAGE and PAGES markers still to fill in. */
  page: string;
}

export interface ReportOptions {
  includePrices: boolean;
}

const key = (k: string) => `scenarios.export.pdf.${k}`;

/** Filled in by the PDF footer, once the page count is known. */
export const PAGE = '%page%';
export const PAGES = '%pages%';

/** Layout of the day table, shared with scenario-pdf.ts: sizes in points on A4. */
export const DAY_TABLE = {
  pageWidth: 595.28,
  margin: 44,
  /** Space between columns: each cell has this padding on its inner sides. */
  gap: 6,
  fontSize: 8,
  columns: { number: 12, date: 54, place: 64, cost: 56 },
} as const;

/** Width left for the plans column. */
export function plansColumnWidth(withPrices: boolean): number {
  const { pageWidth, margin, gap, columns } = DAY_TABLE;
  const fixed = columns.number + columns.date + columns.place + (withPrices ? columns.cost : 0);
  const gaps = (withPrices ? 4 : 3) * 2 * gap; // between every two columns
  return pageWidth - 2 * margin - fixed - gaps;
}

/** Printed width of a text in the day table's font (DM Sans), in points. */
export function textWidth(text: string, bold = false): number {
  const { first, regular, bold: boldWidths, extra, fallback } = DM_SANS_WIDTHS;
  let units = 0;
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    const width = cp >= first && cp - first < regular.length ? (bold ? boldWidths : regular)[cp - first] : extra[cp]?.[bold ? 1 : 0];
    units += width || fallback;
  }
  return (units / 1000) * DAY_TABLE.fontSize;
}

/** Printed width of a day's plans line, as scenario-pdf.ts writes it. */
export function dayLineWidth(day: Pick<ReportDay, 'plans' | 'more'>): number {
  const plans = day.plans.reduce((w, p, i) => w + textWidth(p.text, p.booked) + (i ? textWidth(SEPARATOR) : 0), 0);
  return plans + (day.more ? textWidth(MORE_GAP + day.more) : 0);
}

export const SEPARATOR = ' · ';
export const MORE_GAP = '  ';
/** Kerning and rounding are not measured: keep a little room. */
const SAFETY = 0.97;

/** Days a rental's cost is spread over in the day table: from pick-up to the day before drop-off (the pick-up day alone for a same-day rental). */
function rentalSpan(r: Rental): number {
  return Math.max(1, diffDays(r.pickupDate, r.dropoffDate));
}

function rentalHeldOn(r: Rental, date: ISODate): boolean {
  return r.pickupDate === r.dropoffDate ? date === r.pickupDate : date >= r.pickupDate && date < r.dropoffDate;
}

/** Plan types that make the day's line: transport, activities and meals. */
const MAIN_TYPES: ReadonlySet<ItineraryItem['type']> = new Set(['transport', 'activity', 'food']);

export function buildScenarioReport(trip: Trip, scenario: Scenario, rates: ExchangeRates, options: ReportOptions): ScenarioReport {
  const { includePrices } = options;
  const lines = budgetLines(trip, scenario, rates);
  const lineFor = new Map<ID, BudgetLine>(lines.map((l) => [l.targetId, l]));
  const money = (amount: number) => formatMoney(amount, trip.currency);
  const booked = (id: ID) => (lineFor.get(id)?.status ?? 'estimated') !== 'estimated';
  const cost = (id: ID) => lineFor.get(id)?.totalBase ?? 0;
  const summary = summarize(trip, scenario, rates);
  const room = plansColumnWidth(includePrices) * SAFETY;

  const placeOf = (destinationId: ID | undefined) => destinationById(scenario, destinationId)?.name ?? '';

  /** How a plan reads on `date`: a journey over several days is "on the way" between its ends and "arrives" on the last. */
  const planOf = (item: ItineraryItem, date?: ISODate): ReportPlan => {
    const via = viaLabel(item);
    let text = item.type === 'transport' && item.startTime ? `${formatTime(item.startTime)} ${item.title}${via ? ` (${via})` : ''}` : item.title;
    if (date && item.date && item.date !== date) {
      text = item.endDate === date ? t('calendar.arrivesAt', { time: formatTime(item.endTime), title: item.title }) : t('calendar.onTheWay', { title: item.title });
    }
    return { text, booked: booked(item.id) };
  };

  const moreLabel = (count: number) => (count > 0 ? t(key('more'), { count }) : '');

  /** As many plans as fit on one line, measured in points; the rest become "+N more". */
  const fit = (items: ItineraryItem[], date?: ISODate, textOf = (item: ItineraryItem) => planOf(item, date)): Pick<ReportDay, 'plans' | 'more'> => {
    const plans: ReportPlan[] = [];
    let used = 0;
    for (const item of items) {
      const plan = textOf(item);
      const left = items.length - plans.length - 1;
      const reserve = left > 0 ? textWidth(MORE_GAP + moreLabel(left)) : 0;
      const width = textWidth(plan.text, plan.booked) + (plans.length ? textWidth(SEPARATOR) : 0);
      if (used + width + reserve > room) {
        // A first plan too long for the line on its own is shortened.
        if (!plans.length) plans.push({ ...plan, text: shorten(plan.text, plan.booked, room - reserve) });
        break;
      }
      plans.push(plan);
      used += width;
    }
    return { plans, more: moreLabel(items.length - plans.length) };
  };

  // Days of the trip, plus any day outside it that still has plans.
  const tripDays = buildDays(trip, scenario);
  const dates = new Set<ISODate>(tripDays.map((d) => d.date));
  for (const item of scenario.items) if (item.date) dates.add(item.date);
  const days: ReportDay[] = [...dates].sort().map((date, index) => {
    const day = tripDays.find((d) => d.date === date);
    const items = scenario.items.filter((i) => i.date === date);
    // Journeys over several days also show on the days they are under way and on their arrival day.
    const travelling = scenario.items.filter((i) => i.type === 'transport' && endsOnLaterDay(i) && i.date! < date && i.endDate! >= date);
    const at = (i: ItineraryItem) => (i.date === date ? i.startTime : i.endDate === date ? i.endTime : '') ?? '';
    // Picking up or dropping off a car is part of the day's line, at its time.
    const carEvents = rentalEvents(scenario, date);
    const main = [...travelling, ...items.filter((i) => MAIN_TYPES.has(i.type)), ...carEvents.map(rentalEventAsItem)].sort((a, b) => at(a).localeCompare(at(b)));
    const textOf = (item: ItineraryItem): ReportPlan => {
      const e = carEvents.find((x) => x.id === item.id);
      return e ? { text: `${formatTime(e.time)} ${rentalEventTitle(e)}`, booked: booked(e.rental.id) } : planOf(item, date);
    };
    // A stay costs its share per night, and a rental its share per day it is held, so the days add up to the total.
    const night = scenario.stays
      .filter((s) => date >= s.checkIn && date < s.checkOut)
      .reduce((sum, s) => sum + cost(s.id) / Math.max(1, stayNights(s)), 0);
    const car = (scenario.rentals ?? []).filter((r) => rentalHeldOn(r, date)).reduce((sum, r) => sum + cost(r.id) / rentalSpan(r), 0);
    const dayCost = items.reduce((sum, i) => sum + cost(i.id), night + car);
    return {
      number: String(index + 1),
      date: formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' }),
      place: day?.destinationName ?? placeOf(items.find((i) => i.destinationId)?.destinationId),
      ...fit(main, date, textOf),
      cost: includePrices && dayCost > 0 ? money(dayCost) : undefined,
    };
  });

  // General expenses: always their concept, with the category unless it is "Other" ("City tax (Stay)").
  const undatedItems = scenario.items.filter(isGeneralExpense);
  const generalPlan = (item: ItineraryItem): ReportPlan => ({ text: generalExpenseLabel(item), booked: booked(item.id) });
  const undatedCost = undatedItems.reduce((sum, i) => sum + cost(i.id), 0);
  const undated: ReportDay | undefined = undatedItems.length
    ? { number: '', date: t(key('generalExpenses')), place: '', ...fit(undatedItems, undefined, generalPlan), cost: includePrices && undatedCost > 0 ? money(undatedCost) : undefined }
    : undefined;

  const route: ReportStop[] = scenario.destinations.map((d) => {
    const nights = scenario.stays.filter((s) => s.destinationId === d.id).reduce((n, s) => n + stayNights(s), 0);
    // A stop without nights where something is done (not only arriving or leaving, like an
    // airport city) is visited from somewhere else: a day trip, even if it wasn't marked as one.
    const visited = scenario.items.some((i) => i.destinationId === d.id && i.date && i.type !== 'transport');
    const dayTrip = d.dayTrip || (!nights && visited);
    return { name: d.name, detail: dayTrip ? t(key('dayTrip')) : nights ? plural(nights, 'night') : '' };
  });

  const stays: ReportStay[] = [...scenario.stays]
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
    .map((s) => ({
      name: s.name,
      place: placeOf(s.destinationId),
      dates: compactRange(s.checkIn, s.checkOut),
      nights: plural(stayNights(s), 'night'),
      booked: booked(s.id),
    }));

  const tripDaysCount = diffDays(trip.startDate, trip.endDate) + 1;
  const facts: ReportFact[] = [
    // No-break spaces keep "8 days" / "20 de zile" on one line.
    { label: t(key('dates')), value: `${rangeLabel(trip.startDate, trip.endDate)} · ${plural(tripDaysCount, 'day').replace(/ /g, ' ')}` },
    { label: t(key('travelers')), value: plural(trip.travelers, 'traveler') },
  ];
  if (includePrices) {
    facts.push({ label: t(key('total')), value: money(summary.total) });
    facts.push({ label: t(key('perPerson')), value: money(summary.perPerson) });
  }

  let costs: ReportCosts | undefined;
  if (includePrices) {
    const sum = (list: BudgetLine[]) => list.reduce((s, l) => s + l.totalBase, 0);
    const rows = CATEGORY_ORDER.map((category) => {
      const inCategory = lines.filter((l) => l.category === category);
      const bookedLines = inCategory.filter((l) => l.status !== 'estimated');
      return { category, booked: sum(bookedLines), notBooked: sum(inCategory) - sum(bookedLines), total: summary.byCategory[category] };
    }).filter((r) => r.total > 0);
    const bookedTotal = rows.reduce((s, r) => s + r.booked, 0);
    costs = {
      rows: rows.map((r) => ({ category: r.category, label: CATEGORY_LABELS[r.category], booked: money(r.booked), notBooked: money(r.notBooked), total: money(r.total) })),
      booked: money(bookedTotal),
      notBooked: money(summary.total - bookedTotal),
      total: money(summary.total),
      perPerson: money(summary.perPerson),
      travelers: plural(trip.travelers, 'traveler'),
      note: t(key('currencyNote'), { currency: trip.currency }),
    };
  }

  const report: ScenarioReport = {
    fileName: `${slug(`${trip.name} ${scenario.name}`) || 'atlas-studio'}.pdf`,
    title: trip.name,
    scenario: t(key('scenario'), { name: scenario.name }),
    facts,
    route,
    days,
    undated,
    stays,
    costs,
    labels: {
      eyebrow: t(key('eyebrow')),
      route: t(key('route')),
      days: t(key('days')),
      day: t(key('columns.day')),
      date: t(key('columns.date')),
      place: t(key('columns.place')),
      plans: t(key('columns.plans')),
      cost: t(key('columns.cost')),
      freeDay: t(key('freeDay')),
      bookedNote: t(key('bookedNote')),
      stays: t(key('stays')),
      noStays: t(key('noStays')),
      costs: t(key('costs')),
      category: t(key('category')),
      booked: t(key('booked')),
      notBooked: t(key('notBooked')),
      total: t(key('total')),
      perPerson: t(key('perPerson')),
      bookedBadge: t(key('bookedBadge')),
      footer: t(key('footer'), { date: formatDate(today(), { day: 'numeric', month: 'long', year: 'numeric' }) }),
      page: t(key('page'), { page: PAGE, pages: PAGES }),
    },
  };
  return printable(report);
}

/** Cuts a text with "…" so it fits in `width` points. */
function shorten(text: string, bold: boolean, width: number): string {
  const chars = [...text];
  while (chars.length > 1 && textWidth(chars.join('') + '…', bold) > width) chars.pop();
  return chars.join('').trimEnd() + '…';
}

/** "Amalfi Coast · Main plan" → "amalfi-coast-main-plan" (safe on every file system). */
export function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Intl puts thin and narrow no-break spaces in some numbers and dates; the
 * app's fonts have no glyph for them, so they become ordinary no-break spaces.
 */
function printable<T>(value: T): T {
  if (typeof value === 'string') return value.replace(/[  ]/g, ' ') as T;
  if (Array.isArray(value)) return value.map(printable) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, printable(v)])) as T;
  return value;
}
