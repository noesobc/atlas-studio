import { compactRange, Day, Destination, diffDays, distanceKm, ID, ISODate, Scenario } from '@atlas/domain';

/**
 * A city can be visited more than once on a trip (Bucharest 11–12 July, then
 * again 16–18 July): each visit is a destination of its own, with its own
 * dates. These helpers tell the visits of one place apart by date.
 */

/** First and last day of a visit. */
export interface VisitRange {
  start: ISODate;
  end: ISODate;
}

/** Two destinations are visits of the same place: same name, or within 5 km. */
export function samePlace(a: Destination, b: Destination): boolean {
  return a.name.trim().toLocaleLowerCase() === b.name.trim().toLocaleLowerCase() || distanceKm(a, b) < 5;
}

/** The other visits of a destination's place, itself included, in route order. */
export function visitsOf(scenario: Scenario, destination: Destination): Destination[] {
  return scenario.destinations.filter((d) => d.id === destination.id || samePlace(d, destination));
}

/**
 * Dates of each destination: its stays, else the days the trip spends there.
 * A visit with neither (a new "another visit") takes the gap its place in the
 * route leaves: from the end of the stop before to the start of the one after.
 */
export function visitRanges(scenario: Scenario, days: Pick<Day, 'date' | 'destinationId'>[]): Map<ID, VisitRange> {
  const ranges = new Map<ID, VisitRange>();
  for (const d of scenario.destinations) {
    const stays = scenario.stays.filter((s) => s.destinationId === d.id);
    const dates = stays.length ? stays.flatMap((s) => [s.checkIn, s.checkOut]) : days.filter((x) => x.destinationId === d.id).map((x) => x.date);
    if (!dates.length) continue;
    const sorted = [...dates].sort();
    ranges.set(d.id, { start: sorted[0], end: sorted.at(-1)! });
  }
  scenario.destinations.forEach((d, i) => {
    if (ranges.has(d.id)) return;
    const before = scenario.destinations.slice(0, i).map((x) => ranges.get(x.id)).filter((r): r is VisitRange => !!r).at(-1);
    const after = scenario.destinations.slice(i + 1).map((x) => ranges.get(x.id)).find((r): r is VisitRange => !!r);
    if (before || after) ranges.set(d.id, { start: before?.end ?? after!.start, end: after?.start ?? before!.end });
  });
  return ranges;
}

/** Days from a date to a range (0 inside it). */
function distanceToRange(date: ISODate, range: VisitRange): number {
  if (date < range.start) return diffDays(date, range.start);
  if (date > range.end) return diffDays(range.end, date);
  return 0;
}

/**
 * The visit a record dated `date` belongs to, when it points at a destination
 * whose place is visited more than once: the visit whose dates cover the day,
 * else the nearest one in time. Any other destination is kept as it is.
 */
export function visitForDate(scenario: Scenario, ranges: Map<ID, VisitRange>, destinationId: ID | undefined, date: ISODate | undefined): ID | undefined {
  const destination = destinationId ? scenario.destinations.find((d) => d.id === destinationId) : undefined;
  if (!destination || !date) return destinationId;
  const visits = visitsOf(scenario, destination);
  if (visits.length < 2) return destinationId;
  const dated = visits.filter((v) => ranges.has(v.id));
  if (!dated.length) return destinationId;
  return [...dated].sort((a, b) => distanceToRange(date, ranges.get(a.id)!) - distanceToRange(date, ranges.get(b.id)!))[0].id;
}

/**
 * How each destination reads in a list: its name, and for a place visited more
 * than once also its dates ("Bucharest · 16–18 Jul"), or its visit number
 * while it has none yet ("Bucharest (2)").
 */
export function destinationLabels(scenario: Scenario, days: Pick<Day, 'date' | 'destinationId'>[]): Map<ID, string> {
  const ranges = visitRanges(scenario, days);
  const labels = new Map<ID, string>();
  for (const d of scenario.destinations) {
    const visits = visitsOf(scenario, d);
    if (visits.length < 2) {
      labels.set(d.id, d.name);
      continue;
    }
    const own = scenario.stays.some((s) => s.destinationId === d.id) || days.some((x) => x.destinationId === d.id);
    const range = own ? ranges.get(d.id) : undefined;
    labels.set(d.id, range ? `${d.name} · ${compactRange(range.start, range.end)}` : `${d.name} (${visits.indexOf(d) + 1})`);
  }
  return labels;
}

/**
 * The destination a dated record goes to: the visit of its own destination that
 * covers its date, else the destination of its day, else the first one.
 */
export function destinationForDate(scenario: Scenario, days: Pick<Day, 'date' | 'destinationId'>[], destinationId: ID | undefined, date: ISODate | undefined): ID {
  return (
    visitForDate(scenario, visitRanges(scenario, days), destinationId, date) ??
    days.find((d) => d.date === date)?.destinationId ??
    scenario.destinations[0]?.id ??
    ''
  );
}
