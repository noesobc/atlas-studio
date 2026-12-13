import { activeLocale, plural, t } from './i18n';
import { addDays, diffDays, durationLabel, eachDay, formatTime, minutesToTime, timeToMinutes, weekdayDayLabel } from './dates';
import { uid } from './ids';
import { arrivalFor, distanceKm, formatMinutes, realMinutes, toInstant, zoneShortName } from './timezones';
import { Day, Destination, ID, ISODate, ItineraryItem, Scenario, Stay, TimeOfDay, Trip } from './models';
import { busyIntervals, hasStops, shiftSegmentDays, shiftSegments, withSegments } from './segments';

export function emptyScenario(name: string, description = ''): Scenario {
  return {
    id: uid('sc'),
    name,
    description,
    destinations: [],
    stays: [],
    rentals: [],
    items: [],
    alternativeGroups: [],
    createdAt: new Date().toISOString(),
  };
}

/**
 * Deep-copies a scenario with fresh ids. Reservations and payments are stored on
 * the trip and keyed by scenario id, so the copy starts with no bookings: every
 * line in the duplicate is "estimated" until it is booked on its own.
 */
export function duplicateScenario(source: Scenario, name: string): Scenario {
  const ids = new Map<ID, ID>();
  const remap = (id: ID, prefix: string): ID => {
    if (!ids.has(id)) ids.set(id, uid(prefix));
    return ids.get(id)!;
  };
  const ref = (id: ID | undefined): ID | undefined => (id ? (ids.get(id) ?? id) : undefined);

  const destinations = source.destinations.map((d) => ({ ...d, id: remap(d.id, 'dst') }));
  const stays = source.stays.map((s) => ({
    ...structuredClone(s),
    id: remap(s.id, 'sty'),
    destinationId: ref(s.destinationId)!,
  }));
  const rentals = (source.rentals ?? []).map((r) => ({
    ...structuredClone(r),
    id: remap(r.id, 'rnt'),
    destinationId: ref(r.destinationId),
  }));
  const items = source.items.map((i) => ({
    ...structuredClone(i),
    id: remap(i.id, 'itm'),
    destinationId: ref(i.destinationId),
  }));
  const alternativeGroups = source.alternativeGroups.map((g) => {
    const alternatives = g.alternatives.map((a) => ({ ...structuredClone(a), id: remap(a.id, 'alt') }));
    return {
      ...g,
      id: uid('grp'),
      targetId: ref(g.targetId)!,
      selectedAlternativeId: ref(g.selectedAlternativeId)!,
      alternatives,
    };
  });

  return {
    id: uid('sc'),
    name,
    description: source.description,
    sourceScenarioId: source.id,
    destinations,
    stays,
    rentals,
    items,
    alternativeGroups,
    createdAt: new Date().toISOString(),
  };
}

export function stayForDate(scenario: Scenario, date: ISODate): Stay | undefined {
  return scenario.stays.find((s) => date >= s.checkIn && date < s.checkOut);
}

export function destinationById(scenario: Scenario, id: ID | undefined): Destination | undefined {
  return id ? scenario.destinations.find((d) => d.id === id) : undefined;
}

export function buildDays(trip: Trip, scenario: Scenario): Day[] {
  return eachDay(trip.startDate, trip.endDate).map((date, index) => {
    const stay = stayForDate(scenario, date) ?? scenario.stays.find((s) => s.checkOut === date);
    let destinationId = stay?.destinationId;
    if (!destinationId) {
      destinationId = itemsForDate(scenario, date).find((i) => i.destinationId)?.destinationId;
    }
    if (!destinationId && index === 0) destinationId = scenario.destinations[0]?.id;
    return {
      index,
      date,
      stayId: stay?.id,
      destinationId,
      destinationName: destinationById(scenario, destinationId)?.name,
    };
  });
}

export function itemsForDate(scenario: Scenario, date: ISODate): ItineraryItem[] {
  return scenario.items
    .filter((i) => i.date === date)
    .sort((a, b) => (a.startTime ?? '99').localeCompare(b.startTime ?? '99'));
}

export interface Conflict {
  date: ISODate;
  first: ItineraryItem;
  second: ItineraryItem;
}

/** True when the item finishes on a later day than it starts (e.g. an overnight flight). */
export function endsOnLaterDay(item: Pick<ItineraryItem, 'date' | 'endDate'>): boolean {
  return !!item.date && !!item.endDate && item.endDate > item.date;
}

/**
 * Minutes occupied on the item's start day (wall clock), for rearranging a day;
 * overnight items run until midnight. A plan without an end time, or whose end
 * is not after its start, takes no time: there is no hidden minimum length.
 */
function span(item: ItineraryItem): [number, number] | null {
  if (!item.startTime) return null;
  const start = timeToMinutes(item.startTime);
  if (endsOnLaterDay(item)) return [start, 24 * 60];
  const end = item.endTime ? timeToMinutes(item.endTime) : start;
  return [start, Math.max(end, start)];
}

/** Real length in minutes: across days and, when known, across time zones. */
function totalMinutes(item: ItineraryItem): number {
  if (!item.startTime) return 60;
  const real = realMinutes(item);
  if (real !== null && real > 0) return real;
  const days = endsOnLaterDay(item) ? diffDays(item.date!, item.endDate!) : 0;
  const end = item.endTime ? timeToMinutes(item.endTime) : timeToMinutes(item.startTime) + 60;
  return days * 24 * 60 + end - timeToMinutes(item.startTime);
}

export const DEFAULT_CHECK_IN = '15:00';
export const DEFAULT_CHECK_OUT = '11:00';
/** Length of the check-in / check-out block in the agenda and calendar. */
export const STAY_EVENT_MINUTES = 30;

/** Check-in or check-out of a stay, placed in time like any other plan. */
export interface StayEvent {
  /** `<stayId>:in` or `<stayId>:out` */
  id: string;
  stay: Stay;
  moment: 'in' | 'out';
  date: ISODate;
  time: TimeOfDay;
  /** The user set this time (otherwise it is the usual one, shown as a reference). */
  explicit: boolean;
}

export function stayEvents(scenario: Scenario, date?: ISODate): StayEvent[] {
  const events: StayEvent[] = [];
  for (const stay of scenario.stays) {
    events.push({ id: `${stay.id}:in`, stay, moment: 'in', date: stay.checkIn, time: stay.checkInTime ?? DEFAULT_CHECK_IN, explicit: !!stay.checkInTime });
    events.push({ id: `${stay.id}:out`, stay, moment: 'out', date: stay.checkOut, time: stay.checkOutTime ?? DEFAULT_CHECK_OUT, explicit: !!stay.checkOutTime });
  }
  return date ? events.filter((e) => e.date === date) : events;
}

/** A stay event shaped as an itinerary item, so layout and overlap checks treat it the same way. */
export function stayEventAsItem(e: StayEvent): ItineraryItem {
  return {
    id: e.id,
    type: 'other',
    title: `${t(e.moment === 'in' ? 'shared.checkIn' : 'shared.checkOut')} · ${e.stay.name}`,
    date: e.date,
    startTime: e.time,
    endTime: minutesToTime(timeToMinutes(e.time) + STAY_EVENT_MINUTES),
    destinationId: e.stay.destinationId,
    cost: { amount: 0, currency: e.stay.nightlyRate.currency },
    quantity: 1,
  };
}

/** A timed plan as an interval, both as real instants and as wall-clock minutes. */
interface TimedInterval {
  item: ItineraryItem;
  /** Real instants (epoch minutes), from each end's time zone. */
  start: number;
  end: number;
  /** The same plan in wall-clock minutes, ignoring zones. */
  wallStart: number;
  wallEnd: number;
  /** Both ends have a known zone, so the real instants are meaningful. */
  zoned: boolean;
}

const epochMinutes = (date: ISODate, time: TimeOfDay, zone?: string) => toInstant(date, time, zone).toMillis() / 60_000;

/**
 * The plan's interval. A plan without an end time, or whose end is not after
 * its start on the same day, is a single instant: it only clashes with plans
 * running at that moment. A journey over several days covers all of it.
 */
function timedInterval(item: ItineraryItem, zone?: string): TimedInterval | null {
  if (!item.date || !item.startTime) return null;
  const startZone = item.startZone ?? zone;
  const endZone = item.endZone ?? startZone;
  const endDate = item.endDate ?? item.date;
  const start = epochMinutes(item.date, item.startTime, startZone);
  const wallStart = epochMinutes(item.date, item.startTime);
  let end = item.endTime ? epochMinutes(endDate, item.endTime, endZone) : start;
  let wallEnd = item.endTime ? epochMinutes(endDate, item.endTime) : wallStart;
  if (end < start) end = start;
  if (wallEnd < wallStart) wallEnd = wallStart;
  return { item, start, end, wallStart, wallEnd, zoned: !!startZone && !!endZone };
}

/**
 * Two plans clash when one starts before the other has finished. Starting
 * exactly when the other ends is fine. Plans in time zones (a train from
 * Bucharest, a visit in Zurich) are compared as real instants; if either has no
 * zone, both are compared by their wall-clock times.
 */
function overlaps(a: TimedInterval, b: TimedInterval): boolean {
  const [as, ae, bs, be] = a.zoned && b.zoned ? [a.start, a.end, b.start, b.end] : [a.wallStart, a.wallEnd, b.wallStart, b.wallEnd];
  if (as === bs) return true;
  return as < bs ? bs < ae : as < be;
}

/**
 * Plans that overlap. Check-in and check-out are markers, not plans: arriving
 * at the hotel never clashes with a flight or a visit, so they are left out.
 * A journey with stops counts by its busy parts: a free layover ("I leave the
 * airport") clashes with nothing.
 */
export function findConflicts(scenario: Scenario): Conflict[] {
  const zoneOf = (destinationId?: ID) => scenario.destinations.find((d) => d.id === destinationId)?.timeZone;
  const intervals = scenario.items
    .flatMap((item) => busyIntervals(item))
    .map((item) => ({ item, zone: zoneOf(item.destinationId) }))
    .map(({ item, zone }) => timedInterval(item, zone))
    .filter((x): x is TimedInterval => !!x)
    .sort((a, b) => a.wallStart - b.wallStart || a.item.startTime!.localeCompare(b.item.startTime!));

  const conflicts: Conflict[] = [];
  for (let i = 0; i < intervals.length; i++) {
    for (let j = i + 1; j < intervals.length; j++) {
      const [a, b] = [intervals[i], intervals[j]];
      if (a.item.id === b.item.id || !overlaps(a, b)) continue;
      // Listed on the day the later plan starts, earlier plan first.
      const [first, second] = b.start < a.start && a.zoned && b.zoned ? [b, a] : [a, b];
      conflicts.push({ date: second.item.date!, first: first.item, second: second.item });
    }
  }
  return conflicts.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The text of a conflict: "“Flight” ends at 23:40 and “Dinner” starts at 20:00",
 * naming the day it ends when that is not the day of the conflict ("ends on
 * Sun 11 at 01:05").
 */
export function conflictMessage(conflict: Conflict): string {
  const { first, second, date } = conflict;
  const endDate = first.endDate ?? first.date;
  const params = { first: first.title, end: formatTime(first.endTime ?? first.startTime), second: second.title, start: formatTime(second.startTime) };
  return endDate && endDate !== date ? t('calendar.conflict.messageOtherDay', { ...params, endDay: weekdayDayLabel(endDate) }) : t('calendar.conflict.message', params);
}

/** What "Adjust times" did on a day. */
export interface ResolvedDay {
  /** Every item, with the moved ones at their new times. */
  items: ItineraryItem[];
  /** Plans moved to a free slot. */
  moved: ID[];
  /** Plans left where they were: no free slot fits them before midnight. */
  unplaced: ID[];
}

/**
 * Pushes later items so that nothing overlaps on the given date, preserving
 * durations. Items in `locked` (e.g. booked ones) never move; the others are
 * placed in the first free slot at or after their original start. A plan that
 * would end after midnight is not moved: it stays where it is and is reported
 * in `unplaced` (never squeezed to 23:59). Journeys that left on an earlier
 * day take this day too, until their arrival or all of it.
 */
export function resolveConflicts(
  items: ItineraryItem[],
  date: ISODate,
  locked: ReadonlySet<ID> = new Set(),
  /** Other fixed blocks that day. */
  extraBusy: [number, number][] = [],
): ResolvedDay {
  const sameDay = items
    .filter((i) => i.date === date && i.startTime)
    .sort((a, b) => a.startTime!.localeCompare(b.startTime!));
  // Overnight items and journeys with stops are fixed too: shifting them would also have to move their arrival.
  const fixed = (i: ItineraryItem) => locked.has(i.id) || endsOnLaterDay(i) || hasStops(i);
  // What fixed plans and journeys from earlier days take of this day; a free layover takes nothing.
  const taken = items.filter((i) => i.date && i.startTime && (i.date < date || (i.date === date && fixed(i)))).flatMap((i) => daySpans(i, date));
  const busy: [number, number][] = [...extraBusy, ...taken];
  const patched = new Map<ID, ItineraryItem>();
  const moved: ID[] = [];
  const unplaced: ID[] = [];
  for (const item of sameDay) {
    if (fixed(item)) continue;
    const [start, end] = span(item)!;
    const duration = end - start;
    let newStart = start;
    // Jump past any occupied interval until the item fits.
    for (let jumped = true; jumped; ) {
      jumped = false;
      for (const [bs, be] of busy) {
        if (newStart < be && newStart + duration > bs) {
          newStart = be;
          jumped = true;
        }
      }
    }
    if (newStart + duration > 24 * 60) {
      // No free slot left that day: the plan stays put, and still takes its time.
      unplaced.push(item.id);
      busy.push([start, end]);
      continue;
    }
    busy.push([newStart, newStart + duration]);
    if (newStart !== start) {
      moved.push(item.id);
      patched.set(item.id, {
        ...item,
        startTime: minutesToTime(newStart),
        // A plan without an end time keeps having none.
        ...(item.endTime ? { endTime: minutesToTime(newStart + duration) } : {}),
      });
    }
  }
  return { items: items.map((i) => patched.get(i.id) ?? i), moved, unplaced };
}

/**
 * Minutes a plan takes of a day (wall clock), part by part: a journey from an
 * earlier day takes the day until it arrives, or all of it.
 */
function daySpans(item: ItineraryItem, date: ISODate): [number, number][] {
  return busyIntervals(item).flatMap((part): [number, number][] => {
    const first = part.date!;
    const last = part.endDate ?? first;
    if (!part.startTime || date < first || date > last) return [];
    const start = first === date ? timeToMinutes(part.startTime) : 0;
    const end = last === date ? (part.endTime ? timeToMinutes(part.endTime) : start) : 24 * 60;
    return [[start, Math.max(start, end)]];
  });
}

/**
 * Moves an item to another date/time keeping its duration (an overnight arrival
 * moves with it, and so does every leg of a journey with stops).
 */
export function moveItem(item: ItineraryItem, date: ISODate, startTime?: string): ItineraryItem {
  const shift = item.date ? diffDays(item.date, date) : 0;
  if (hasStops(item)) {
    if (!startTime || !item.startTime) return withSegments({ ...item, segments: shiftSegmentDays(item.segments, shift) });
    const minutes = toInstant(date, startTime, item.startZone).diff(toInstant(item.date!, item.startTime, item.startZone), 'minutes').minutes;
    return withSegments({ ...item, segments: shiftSegments(item.segments, Math.round(minutes)) });
  }
  if (!startTime || !item.startTime) {
    return { ...item, date, endDate: item.endDate ? addDays(item.endDate, shift) : undefined };
  }
  // Keep the real duration; the arrival lands in its own zone (it may change day).
  const arrival = arrivalFor(date, startTime, Math.max(15, totalMinutes(item)), item.startZone, item.endZone ?? item.startZone);
  return {
    ...item,
    date,
    startTime,
    endTime: arrival.time,
    endDate: arrival.date > date ? arrival.date : undefined,
  };
}

/**
 * Applies the chosen alternative to its target item, stay or rental so that the
 * itinerary, calendar, map and budget all reflect the selection.
 */
export function applyAlternative(scenario: Scenario, groupId: ID, alternativeId: ID): Scenario {
  const group = scenario.alternativeGroups.find((g) => g.id === groupId);
  const alt = group?.alternatives.find((a) => a.id === alternativeId);
  if (!group || !alt) return scenario;

  const next: Scenario = {
    ...scenario,
    alternativeGroups: scenario.alternativeGroups.map((g) =>
      g.id === groupId ? { ...g, selectedAlternativeId: alternativeId } : g,
    ),
  };

  if (group.kind === 'transport') {
    next.items = scenario.items.map((item) =>
      item.id === group.targetId
        ? {
            ...item,
            cost: { ...alt.price },
            // The option's price replaces what was entered for the plan.
            costOriginal: undefined,
            // A journey with stops keeps its legs' times: an option only changes its price and provider.
            startTime: hasStops(item) ? item.startTime : (alt.startTime ?? item.startTime),
            endTime: hasStops(item) ? item.endTime : (alt.endTime ?? item.endTime),
            subtitle: alt.title ? `${alt.title}${alt.provider ? ' · ' + alt.provider : ''}` : item.subtitle,
          }
        : item,
    );
  } else if (group.kind === 'activity') {
    // For activities the option *is* the plan: it renames the itinerary item.
    next.items = scenario.items.map((item) =>
      item.id === group.targetId
        ? {
            ...item,
            title: alt.title || item.title,
            subtitle: [alt.provider, alt.details].filter(Boolean).join(' · ') || item.subtitle,
            cost: { ...alt.price },
            costOriginal: undefined,
            startTime: alt.startTime ?? item.startTime,
            endTime: alt.endTime ?? item.endTime,
            location: alt.location ? { ...alt.location, name: item.location?.name ?? alt.title } : item.location,
          }
        : item,
    );
  } else if (group.kind === 'rental') {
    // A rental option is another car or company: its name, provider and price per day.
    next.rentals = (scenario.rentals ?? []).map((rental) =>
      rental.id === group.targetId
        ? { ...rental, name: alt.title || rental.name, provider: alt.provider || rental.provider, price: { ...alt.price }, priceOriginal: undefined, priceMode: 'day' }
        : rental,
    );
  } else {
    next.stays = scenario.stays.map((stay) =>
      stay.id === group.targetId
        ? { ...stay, name: alt.title, nightlyRate: { ...alt.price }, nightlyRateOriginal: undefined, priceMode: 'night', location: alt.location ?? stay.location }
        : stay,
    );
  }
  return next;
}

/** Removes a destination together with its stays; items and rentals keep existing but lose the link. */
export function removeDestination(scenario: Scenario, destinationId: ID): Scenario {
  const removedStays = new Set(scenario.stays.filter((s) => s.destinationId === destinationId).map((s) => s.id));
  return {
    ...scenario,
    destinations: scenario.destinations.filter((d) => d.id !== destinationId),
    stays: scenario.stays.filter((s) => !removedStays.has(s.id)),
    items: scenario.items.map((i) => (i.destinationId === destinationId ? { ...i, destinationId: undefined } : i)),
    rentals: (scenario.rentals ?? []).map((r) => (r.destinationId === destinationId ? { ...r, destinationId: undefined } : r)),
    alternativeGroups: scenario.alternativeGroups.filter((g) => !removedStays.has(g.targetId)),
  };
}

export function totalNights(scenario: Scenario): number {
  return scenario.stays.reduce((n, s) => n + Math.max(0, diffDays(s.checkIn, s.checkOut)), 0);
}

export function itemTimeLabel(item: ItineraryItem): string {
  if (!item.startTime) return t('shared.allDay');
  if (endsOnLaterDay(item)) {
    const days = diffDays(item.date!, item.endDate!);
    return `${formatTime(item.startTime)} → ${item.endTime ? formatTime(item.endTime) : '?'} (+${plural(days, 'day')})`;
  }
  return item.endTime ? `${formatTime(item.startTime)} – ${formatTime(item.endTime)}` : formatTime(item.startTime);
}

/** Real duration, accounting for time zones when both ends have one. */
export function itemDuration(item: ItineraryItem): string {
  if (!item.startTime || !item.endTime) return '';
  const real = realMinutes(item);
  if (real !== null && real > 0) return formatMinutes(real);
  return endsOnLaterDay(item) ? formatMinutes(totalMinutes(item)) : durationLabel(item.startTime, item.endTime);
}

/** True when departure and arrival are in different zones (worth showing the zone names). */
export function crossesZones(item: Pick<ItineraryItem, 'startZone' | 'endZone' | 'date' | 'startTime'>): boolean {
  if (!item.startZone || !item.endZone || item.startZone === item.endZone || !item.date) return false;
  const t = item.startTime ?? '12:00';
  return zoneShortName(item.startZone, item.date, t) !== zoneShortName(item.endZone, item.date, t);
}

/** "GMT-6 → GMT+2 · 11h 55m" for a trip across zones, otherwise ''. */
export function itemZoneLabel(item: ItineraryItem): string {
  if (!crossesZones(item)) return '';
  const from = zoneShortName(item.startZone, item.date!, item.startTime ?? '12:00');
  const to = zoneShortName(item.endZone, item.endDate ?? item.date!, item.endTime ?? '12:00');
  const duration = itemDuration(item);
  return duration ? `${from} → ${to} · ${duration}` : `${from} → ${to}`;
}

/** Shifts all dated content of a scenario by `days` (used when trip start date moves). */
export function shiftScenario(scenario: Scenario, days: number): Scenario {
  if (!days) return scenario;
  return {
    ...scenario,
    stays: scenario.stays.map((s) => ({ ...s, checkIn: addDays(s.checkIn, days), checkOut: addDays(s.checkOut, days) })),
    rentals: (scenario.rentals ?? []).map((r) => ({ ...r, pickupDate: addDays(r.pickupDate, days), dropoffDate: addDays(r.dropoffDate, days) })),
    // The arrival day and every leg of a journey move with it.
    items: scenario.items.map((i) =>
      i.date
        ? { ...i, date: addDays(i.date, days), endDate: i.endDate ? addDays(i.endDate, days) : undefined, segments: hasStops(i) ? shiftSegmentDays(i.segments, days) : i.segments }
        : i,
    ),
  };
}

/**
 * Countries the trip passes through, in route order ("Suiza, Francia"), taken
 * from the active scenario's destinations. Destinations without a country are
 * assumed to be in the trip's own country.
 */
export function tripCountries(trip: Trip): string {
  const countries: string[] = [];
  for (const d of visitedDestinations(trip)) {
    const country = (d.country || trip.country).trim();
    if (country && !countries.some((c) => c.localeCompare(country, activeLocale(), { sensitivity: 'base' }) === 0)) countries.push(country);
  }
  return countries.length ? countries.join(', ') : trip.country;
}

/** Destinations of the active scenario minus the departure/return points (see tripCountries). */
export function visitedDestinations(trip: Trip): Destination[] {
  const scenario = trip.scenarios.find((s) => s.id === trip.activeScenarioId) ?? trip.scenarios[0];
  const all = scenario?.destinations ?? [];
  // A departure or return point (no stay, nothing planned but the journey itself) is not a visited country.
  // The same goes for the city the first journey leaves from (home, even with a night there).
  const firstJourney = scenario?.items
    .filter((it) => it.type === 'transport' && it.origin && it.date)
    .sort((x, y) => `${x.date}${x.startTime ?? ''}`.localeCompare(`${y.date}${y.startTime ?? ''}`))[0];
  const isEndpoint = (d: Destination, i: number) =>
    (i === 0 || i === all.length - 1) &&
    all.length > 1 &&
    ((i === 0 && !!firstJourney?.origin && firstJourney.destinationId !== d.id && distanceKm(firstJourney.origin, d) < 150) ||
      (!scenario!.stays.some((st) => st.destinationId === d.id) &&
        scenario!.items.filter((it) => it.destinationId === d.id).every((it) => it.type === 'transport')));
  return all.filter((d, i) => !isEndpoint(d, i));
}
