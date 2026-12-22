import {
  BudgetLine,
  budgetLines,
  buildDays,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  compactRange,
  Destination,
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
  rentalEvents,
  rentalEventTitle,
  Scenario,
  stayEventAsItem,
  stayEvents,
  Stay,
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
 *
 * Day by day is the trip's logistics and what is booked: journeys (with their
 * stops), check-ins and check-outs, a car's pick-up and drop-off, and only the
 * activities, meals and other plans that are booked, unless the export asks
 * for the ones still to book too. Days with nothing to show are left out.
 */
export interface ScenarioReport {
  fileName: string;
  title: string;
  scenario: string;
  /** Header facts: dates, travelers and, with prices, the total. */
  facts: ReportFact[];
  route: ReportStop[];
  /** One row per day with something to show (days of the trip, or outside it with plans). */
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
  /** The day of the trip: "1", "2"… ('' for the undated row and days outside the trip). */
  number: string;
  /** "Wed, Sep 12" (or "General expenses"). */
  date: string;
  place: string;
  /** The day's lines, one per journey, check-in, pick-up or plan, in time order. */
  plans: ReportPlan[];
}

export interface ReportStay {
  name: string;
  place: string;
  dates: string;
  nights: string;
  booked: boolean;
  /** Its total as the budget counts it (per night × nights × rooms, or the whole stay), with prices only. */
  price?: string;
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
  /** Also the activities, meals and other plans not booked yet (off by default). */
  includeUnbooked?: boolean;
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
  columns: { number: 12, date: 54, place: 64 },
} as const;

/** Width left for the plans column. */
export function plansColumnWidth(): number {
  const { pageWidth, margin, gap, columns } = DAY_TABLE;
  const fixed = columns.number + columns.date + columns.place;
  const gaps = 3 * 2 * gap; // between every two columns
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

/** Kerning and rounding are not measured: keep a little room. */
const SAFETY = 0.97;

export function buildScenarioReport(trip: Trip, scenario: Scenario, rates: ExchangeRates, options: ReportOptions): ScenarioReport {
  const { includePrices, includeUnbooked = false } = options;
  const lines = budgetLines(trip, scenario, rates);
  const lineFor = new Map<ID, BudgetLine>(lines.map((l) => [l.targetId, l]));
  const money = (amount: number) => formatMoney(amount, trip.currency);
  const booked = (id: ID) => (lineFor.get(id)?.status ?? 'estimated') !== 'estimated';
  const cost = (id: ID) => lineFor.get(id)?.totalBase ?? 0;
  const summary = summarize(trip, scenario, rates);
  const room = plansColumnWidth() * SAFETY;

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

  /** One line each, measured in points: a line longer than the column is shortened rather than wrapped. */
  const fit = (plan: ReportPlan): ReportPlan => (textWidth(plan.text, plan.booked) > room ? { ...plan, text: shorten(plan.text, plan.booked, room) } : plan);
  /** Activities, meals and other plans show when booked, or with "Include plans not booked yet". */
  const shown = (item: ItineraryItem) => item.type === 'transport' || includeUnbooked || booked(item.id);

  // Days of the trip, plus any day outside it that still has something to show.
  const tripDays = buildDays(trip, scenario);
  const dates = new Set<ISODate>(tripDays.map((d) => d.date));
  for (const item of scenario.items) if (item.date) dates.add(item.date);
  // A check-out or a drop-off can fall the morning after the last day.
  for (const stay of scenario.stays) dates.add(stay.checkIn).add(stay.checkOut);
  for (const rental of scenario.rentals ?? []) dates.add(rental.pickupDate).add(rental.dropoffDate);
  const days: ReportDay[] = [...dates].sort().flatMap((date): ReportDay[] => {
    const day = tripDays.find((d) => d.date === date);
    const items = scenario.items.filter((i) => i.date === date);
    // Journeys over several days also show on the days they are under way and on their arrival day.
    const travelling = scenario.items.filter((i) => i.type === 'transport' && endsOnLaterDay(i) && i.date! < date && i.endDate! >= date);
    const at = (i: ItineraryItem) => (i.date === date ? i.startTime : i.endDate === date ? i.endTime : '') ?? '';
    const lines: { time: string; plan: ReportPlan }[] = [
      // A plan without a time goes after the timed ones; a journey on the way all day, first.
      ...[...travelling, ...items.filter(shown)].map((i) => ({ time: at(i) || (i.type === 'transport' ? '' : '99'), plan: planOf(i, date) })),
      // "15:00 Check-in · Central Apartment", "10:00 Pick-up · Compact car": always, at their time.
      ...stayEvents(scenario, date).map((e) => ({ time: e.time, plan: { text: `${formatTime(e.time)} ${stayEventAsItem(e).title}`, booked: booked(e.stay.id) } })),
      ...rentalEvents(scenario, date).map((e) => ({ time: e.time, plan: { text: `${formatTime(e.time)} ${rentalEventTitle(e)}`, booked: booked(e.rental.id) } })),
    ];
    if (!lines.length) return [];
    lines.sort((a, b) => a.time.localeCompare(b.time));
    const inTrip = date >= trip.startDate && date <= trip.endDate;
    return [
      {
        number: inTrip ? String(diffDays(trip.startDate, date) + 1) : '',
        date: formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' }),
        place: day?.destinationName ?? placeOf(items.find((i) => i.destinationId)?.destinationId),
        plans: lines.map((l) => fit(l.plan)),
      },
    ];
  });

  // General expenses: always their concept, with the category unless it is "Other" ("City tax (Stay)").
  // Not logistics, whatever their type (a metro pass): only the booked ones unless the export asks for all.
  const undatedItems = scenario.items.filter(isGeneralExpense).filter((i) => includeUnbooked || booked(i.id));
  const undated: ReportDay | undefined = undatedItems.length
    ? { number: '', date: t(key('generalExpenses')), place: '', plans: undatedItems.map((i) => fit({ text: generalExpenseLabel(i), booked: booked(i.id) })) }
    : undefined;

  const route = routeStops(scenario).map(({ destination: d, stays: visit }): ReportStop => {
    const nights = visit.reduce((n, s) => n + stayNights(s), 0);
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
      ...(includePrices ? { price: money(cost(s.id)) } : {}),
    }));

  const tripDaysCount = diffDays(trip.startDate, trip.endDate) + 1;
  const facts: ReportFact[] = [
    // The dates, and the days on a line of their own: no "·" left hanging at a line end.
    // No-break spaces keep "8 days" / "20 de zile" together.
    { label: t(key('dates')), value: `${rangeLabel(trip.startDate, trip.endDate)}\n${plural(tripDaysCount, 'day').replace(/ /g, ' ')}` },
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

/**
 * The route as it is travelled: each visit on its own ("Bucharest (1 night) →
 * Brașov (4 nights) → Bucharest (2 nights)"). A destination whose stays are
 * split by another destination's (the same city twice, saved as one stop) is
 * one visit per run of stays. Visits go in date order; a stop with no stays
 * keeps its place after the stop before it in the route.
 */
function routeStops(scenario: Scenario): { destination: Destination; stays: Stay[] }[] {
  const all = [...scenario.stays].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const visits: { destination: Destination; stays: Stay[]; start?: ISODate; order: number }[] = [];
  scenario.destinations.forEach((destination, order) => {
    const own = all.filter((s) => s.destinationId === destination.id);
    if (!own.length) {
      const dated = scenario.items.filter((i) => i.destinationId === destination.id && i.date).map((i) => i.date!).sort();
      visits.push({ destination, stays: [], start: dated[0], order });
      return;
    }
    let run: Stay[] = [];
    for (const stay of own) {
      const last = run.at(-1);
      // Another destination's stay in between ends the run: that is another visit.
      const between = last && all.some((o) => o.destinationId !== destination.id && o.checkIn >= last.checkOut && o.checkIn < stay.checkIn);
      if (between) {
        visits.push({ destination, stays: run, start: run[0].checkIn, order });
        run = [];
      }
      run.push(stay);
    }
    visits.push({ destination, stays: run, start: run[0].checkIn, order });
  });
  // A visit with no date goes right after the one before it in the route.
  let previous: ISODate | undefined;
  for (const v of visits) {
    v.start ??= previous;
    previous = v.start;
  }
  return visits
    .map((v, i) => ({ ...v, i }))
    .sort((a, b) => (a.start && b.start ? a.start.localeCompare(b.start) : 0) || a.order - b.order || a.i - b.i)
    .map(({ destination, stays }) => ({ destination, stays }));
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
