import tzlookup from '@photostructure/tz-lookup';
import { DateTime } from 'luxon';
import { addDays, formatDuration } from './dates';
import { Destination, GeoPoint, ISODate, ItineraryItem, Place, Scenario, TimeOfDay, Trip } from './models';

/**
 * Time zones. Every time in Atlas is local wall-clock time; the IANA zone of
 * each end (e.g. America/Costa_Rica → Europe/Zurich) turns it into a real
 * instant so durations and arrival days are correct across zones.
 */

/** IANA zone for a point (offline lookup), or undefined for invalid input. */
export function zoneAt(point: GeoPoint | undefined | null): string | undefined {
  if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return undefined;
  try {
    return tzlookup(point.lat, point.lng);
  } catch {
    return undefined;
  }
}

/** A local date + time in a zone. Without a zone it is treated as UTC, i.e. plain wall-clock math. */
export function toInstant(date: ISODate, time: TimeOfDay, zone?: string): DateTime {
  return DateTime.fromISO(`${date}T${time}`, { zone: zone ?? 'UTC' });
}

/** Real minutes between departure and arrival, or null when the item is not fully timed. */
export function realMinutes(item: Pick<ItineraryItem, 'date' | 'endDate' | 'startTime' | 'endTime' | 'startZone' | 'endZone'>): number | null {
  if (!item.date || !item.startTime || !item.endTime) return null;
  const start = toInstant(item.date, item.startTime, item.startZone);
  const end = toInstant(item.endDate ?? item.date, item.endTime, item.endZone ?? item.startZone);
  const mins = end.diff(start, 'minutes').minutes;
  return Number.isFinite(mins) ? Math.round(mins) : null;
}

/**
 * First local arrival date (in the arrival zone) on which arriving at `endTime`
 * comes after departing — e.g. 15:45 in Costa Rica → 10:30 in Zurich is the next day.
 * Only a first guess: without the real duration it cannot tell a 15-minute hop
 * from a 24-hour journey with a layover, so the user may pick a later day.
 */
export function inferArrivalDate(date: ISODate, startTime: TimeOfDay, endTime: TimeOfDay, startZone?: string, endZone?: string): ISODate {
  const start = toInstant(date, startTime, startZone);
  let candidate = start.setZone(endZone ?? startZone ?? 'UTC').startOf('day');
  for (let i = 0; i < 4; i++) {
    const day = candidate.toISODate()!;
    if (toInstant(day, endTime, endZone ?? startZone) > start) return day;
    candidate = candidate.plus({ days: 1 });
  }
  return date;
}

/** Arrival local date/time for a departure plus a real duration. */
export function arrivalFor(date: ISODate, startTime: TimeOfDay, minutes: number, startZone?: string, endZone?: string): { date: ISODate; time: TimeOfDay } {
  const end = toInstant(date, startTime, startZone).plus({ minutes }).setZone(endZone ?? startZone ?? 'UTC');
  return { date: end.toISODate()!, time: end.toFormat('HH:mm') };
}

/**
 * Short zone name for display: its offset on that date, e.g. "GMT-6", "GMT+3",
 * "GMT+5:30" or "GMT". The same in every language: ICU's abbreviations differ
 * by locale (English shows "CST" and "EEST") and are ambiguous.
 */
export function zoneShortName(zone: string | undefined, date: ISODate, time: TimeOfDay = '12:00'): string {
  if (!zone) return '';
  const offset = toInstant(date, time, zone).offset;
  if (!offset) return 'GMT';
  const minutes = Math.abs(offset);
  const rest = minutes % 60;
  return `GMT${offset < 0 ? '-' : '+'}${Math.floor(minutes / 60)}${rest ? ':' + String(rest).padStart(2, '0') : ''}`;
}

/** "11h 55m" */
export const formatMinutes = formatDuration;

/** Fills the zones of an item from its places: origin → start zone, arrival place/destination → end zone. */
export function withZones(item: ItineraryItem, scenario: Pick<Scenario, 'destinations'>): ItineraryItem {
  const destination = scenario.destinations.find((d) => d.id === item.destinationId);
  const arrival: GeoPoint | undefined = item.location ?? destination;
  const endZone = zoneAt(arrival) ?? destination?.timeZone;
  const startZone = item.type === 'transport' && item.origin ? zoneAt(item.origin) : endZone;
  return { ...item, startZone: startZone ?? item.startZone, endZone: endZone ?? item.endZone };
}

export function withDestinationZone(destination: Destination): Destination {
  return destination.timeZone ? destination : { ...destination, timeZone: zoneAt(destination) };
}

export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * One-off upgrade of data saved before zones existed. Adds zones to
 * destinations and items; a transport whose only place is far from its
 * arrival destination is understood as having stored the origin there
 * (e.g. a flight pinned on the departure airport).
 */
export function migrateTripZones(trip: Trip): { trip: Trip; changed: boolean } {
  let changed = false;
  const scenarios = trip.scenarios.map((scenario) => {
    const destinations = scenario.destinations.map((d) => {
      const next = withDestinationZone(d);
      if (next !== d) changed = true;
      return next;
    });
    const withDest = { ...scenario, destinations };
    const items = scenario.items.map((item) => {
      if (item.startZone && item.endZone) return item;
      let next: ItineraryItem = item;
      const destination = destinations.find((d) => d.id === item.destinationId);
      if (item.type === 'transport' && !item.origin && item.location && destination && distanceKm(item.location, destination) > 300) {
        const arrival: Place = { name: destination.name, lat: destination.lat, lng: destination.lng };
        next = { ...item, origin: item.location, location: arrival };
      }
      changed = true;
      return withZones(next, withDest);
    });
    return { ...withDest, items };
  });
  return { trip: changed ? { ...trip, scenarios } : trip, changed };
}

/** Longest journey taken as plausible (long-haul flights with layovers, overnight trains). */
export const MAX_JOURNEY_MINUTES = 72 * 60;

export type ArrivalIssueReason = 'beforeDeparture' | 'tooLong';

/** Why a transport's arrival day cannot be right, with the duration it gives and the day to suggest. */
export interface ArrivalIssue {
  reason: ArrivalIssueReason;
  /** Real minutes from departure to arrival with the stored day (negative: arrives before it leaves). */
  minutes: number;
  /**
   * The valid day closest to the chosen one: the first day the arrival comes
   * after the departure (arriving too early), or the last one within 72 hours
   * (arriving too late).
   */
  suggested: ISODate;
}

/**
 * Checks the arrival day of a timed transport against the time zones. Any day
 * that gives a positive duration of up to 72 hours is accepted: the first such
 * day is only a guess, and a journey with a layover (San José 9 Jul 15:50 →
 * Bucharest 11 Jul 01:05, 24h 15m) arrives a day later than it. Only a journey
 * that ends before it starts, or takes longer than 72 hours, is an issue.
 */
export function arrivalDayIssue(item: Pick<ItineraryItem, 'type' | 'date' | 'endDate' | 'startTime' | 'endTime' | 'startZone' | 'endZone'>): ArrivalIssue | null {
  if (item.type !== 'transport' || !item.date || !item.startTime || !item.endTime) return null;
  const minutes = realMinutes(item);
  if (minutes === null) return null;
  const reason: ArrivalIssueReason | null = minutes <= 0 ? 'beforeDeparture' : minutes > MAX_JOURNEY_MINUTES ? 'tooLong' : null;
  if (!reason) return null;
  const first = inferArrivalDate(item.date, item.startTime, item.endTime, item.startZone, item.endZone);
  let suggested = first;
  if (reason === 'tooLong') {
    // Step back from the chosen day to the last one that still fits in 72 hours.
    for (let day = item.endDate ?? item.date; day > first; day = addDays(day, -1)) {
      const m = realMinutes({ ...item, endDate: day });
      if (m !== null && m > 0 && m <= MAX_JOURNEY_MINUTES) {
        suggested = day;
        break;
      }
    }
  }
  return { reason, minutes, suggested };
}

/** The item with its arrival day moved to the suggested one, when its current day is an issue. */
export function withInferredArrival<T extends ItineraryItem>(item: T): T {
  const issue = arrivalDayIssue(item);
  if (!issue) return item;
  return { ...item, endDate: issue.suggested > item.date! ? issue.suggested : undefined };
}
