import {
  BudgetLine,
  budgetLines,
  buildDays,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  destinationById,
  ExchangeRates,
  ExpenseCategory,
  formatDate,
  formatMoney,
  formatTime,
  ID,
  ISODate,
  ITEM_TYPE_LABELS,
  ItineraryItem,
  itemDuration,
  itemTimeLabel,
  itemZoneLabel,
  sentenceDayLabel,
  realMinutes,
  timeToMinutes,
  plural,
  rangeLabel,
  Scenario,
  stayEvents,
  stayNights,
  summarize,
  t,
  today,
  TRANSPORT_MODE_LABELS,
  Trip,
  diffDays,
} from '@atlas/domain';

/**
 * Everything the scenario PDF shows, already translated and formatted in the
 * active language. Built only from what can be shared with the people you
 * travel with: no notes, no discarded alternatives and no booking details
 * (provider, confirmation code, payments), only whether something is booked.
 */
export interface ScenarioReport {
  fileName: string;
  title: string;
  scenario: string;
  /** Header facts: dates, travelers and, with prices, the total. */
  facts: ReportFact[];
  route: ReportStop[];
  days: ReportDay[];
  /** Dated nowhere (insurance, passes…): only listed, after the days. */
  undated: ReportEntry[];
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

export interface ReportDay {
  heading: string;
  date: string;
  place: string;
  entries: ReportEntry[];
}

export interface ReportEntry {
  time: string;
  /** "Train", "Activity", "Check-in"… */
  kind: string;
  category: ExpenseCategory;
  title: string;
  details: string[];
  price?: string;
  booked: boolean;
}

export interface ReportStay {
  name: string;
  place: string;
  dates: string;
  /** "Check-in 15:00 · Check-out 11:00" when the times were set. */
  times: string;
  nights: string;
  address: string;
  price?: string;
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
  itinerary: string;
  freeDay: string;
  undated: string;
  stays: string;
  noStays: string;
  costs: string;
  category: string;
  booked: string;
  notBooked: string;
  total: string;
  perPerson: string;
  bookedBadge: string;
  dates: string;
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

export function buildScenarioReport(trip: Trip, scenario: Scenario, rates: ExchangeRates, options: ReportOptions): ScenarioReport {
  const { includePrices } = options;
  const lines = budgetLines(trip, scenario, rates);
  const lineFor = new Map<ID, BudgetLine>(lines.map((l) => [l.targetId, l]));
  const money = (amount: number) => formatMoney(amount, trip.currency);
  const price = (id: ID): string | undefined => {
    const line = lineFor.get(id);
    return includePrices && line && line.totalBase > 0 ? money(line.totalBase) : undefined;
  };
  const booked = (id: ID) => (lineFor.get(id)?.status ?? 'estimated') !== 'estimated';
  const summary = summarize(trip, scenario, rates);

  const placeOf = (destinationId: ID | undefined) => destinationById(scenario, destinationId)?.name ?? '';

  const itemEntry = (item: ItineraryItem): ReportEntry => {
    const details: string[] = [];
    let kind = ITEM_TYPE_LABELS[item.type];
    if (item.type === 'transport') {
      if (item.transportMode && item.transportMode !== 'other') kind = TRANSPORT_MODE_LABELS[item.transportMode];
      const arrival = item.location?.name ?? placeOf(item.destinationId);
      if (arrival || item.origin) details.push(item.origin ? [item.origin.name, arrival].filter(Boolean).join(' → ') : `→ ${arrival}`);
      // The duration is left out when the plan's own detail already says it ("Positano Jet · 40m").
      const duration = itemDuration(item);
      const repeated = !!duration && mentionsDuration(item.subtitle, planMinutes(item));
      let timing = itemZoneLabel(item) || duration;
      if (repeated) timing = timing === duration ? '' : timing.replace(` · ${duration}`, '');
      if (timing) details.push(timing);
    } else {
      const place = item.location?.name ?? placeOf(item.destinationId);
      if (place && place !== item.title) details.push(place);
    }
    if (item.subtitle) details.push(item.subtitle);
    return {
      time: item.date ? itemTimeLabel(item) : '',
      kind,
      category: item.type,
      title: item.title,
      details,
      price: price(item.id),
      booked: booked(item.id),
    };
  };

  // Days of the trip, plus any day outside it that still has plans.
  const tripDays = buildDays(trip, scenario);
  const dates = new Set<ISODate>(tripDays.map((d) => d.date));
  for (const item of scenario.items) if (item.date) dates.add(item.date);
  const days: ReportDay[] = [...dates].sort().map((date, index) => {
    const day = tripDays.find((d) => d.date === date);
    const items = scenario.items.filter((i) => i.date === date);
    const timed: { at: string; entry: ReportEntry }[] = items.map((item) => ({ at: item.startTime ?? '', entry: itemEntry(item) }));
    for (const e of stayEvents(scenario, date)) {
      // Without a time set, leaving is the first thing of the day and arriving the last:
      // the usual 11:00 / 15:00 would put them next to flights they don't belong to.
      timed.push({
        at: e.explicit ? e.time : e.moment === 'out' ? '' : '~',
        entry: {
          time: e.explicit ? formatTime(e.time) : '',
          kind: t(e.moment === 'in' ? 'shared.checkIn' : 'shared.checkOut'),
          category: 'stay',
          title: e.stay.name,
          details: [],
          booked: booked(e.stay.id),
        },
      });
    }
    // All-day plans first, then by time ('~' sorts after every "HH:mm").
    timed.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return {
      heading: t(key('day'), { number: index + 1 }),
      // As the language writes it mid-sentence: "Wednesday" in English, "miércoles" / "vineri" in Spanish and Romanian.
      date: sentenceDayLabel(date),
      place: day?.destinationName ?? placeOf(items.find((i) => i.destinationId)?.destinationId),
      entries: timed.map((x) => x.entry),
    };
  });

  const undated = scenario.items.filter((i) => !i.date).map(itemEntry);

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
      dates: rangeLabel(s.checkIn, s.checkOut),
      times: [s.checkInTime && `${t('shared.checkIn')} ${formatTime(s.checkInTime)}`, s.checkOutTime && `${t('shared.checkOut')} ${formatTime(s.checkOutTime)}`].filter(Boolean).join(' · '),
      nights: plural(stayNights(s), 'night'),
      address: s.address ?? '',
      price: price(s.id),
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
      itinerary: t(key('itinerary')),
      freeDay: t(key('freeDay')),
      undated: t(key('undated')),
      stays: t(key('stays')),
      noStays: t(key('noStays')),
      costs: t(key('costs')),
      category: t(key('category')),
      booked: t(key('booked')),
      notBooked: t(key('notBooked')),
      total: t(key('total')),
      perPerson: t(key('perPerson')),
      bookedBadge: t(key('bookedBadge')),
      dates: t(key('dates')),
      footer: t(key('footer'), { date: formatDate(today(), { day: 'numeric', month: 'long', year: 'numeric' }) }),
      page: t(key('page'), { page: PAGE, pages: PAGES }),
    },
  };
  return printable(report);
}

/** Minutes from departure to arrival (local times, across zones when both are known). */
function planMinutes(item: ItineraryItem): number | null {
  const real = realMinutes(item);
  if (real !== null && real > 0) return real;
  if (!item.date || !item.startTime || !item.endTime) return null;
  const minutes = diffDays(item.date, item.endDate ?? item.date) * 1440 + timeToMinutes(item.endTime) - timeToMinutes(item.startTime);
  return minutes > 0 ? minutes : null;
}

/** Whether a free text gives this duration: "1h 25m", "2h", "40m", "40 min"… */
export function mentionsDuration(text: string | undefined, minutes: number | null): boolean {
  if (!text || !minutes) return false;
  for (const m of text.matchAll(/(\d+)\s*h(?:\s*(\d+)\s*m(?:in)?\b)?|(\d+)\s*m(?:in)?\b/gi)) {
    const value = m[3] !== undefined ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] ?? 0);
    if (value === minutes) return true;
  }
  return false;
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
