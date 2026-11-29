import tzlookup from '@photostructure/tz-lookup';
import { DateTime } from 'luxon';
import { activeLocale } from '../core/i18n/locale';
import { formatDuration } from './dates';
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

/** Short zone name for display, e.g. "GMT-6" or "CEST". */
export function zoneShortName(zone: string | undefined, date: ISODate, time: TimeOfDay = '12:00'): string {
  if (!zone) return '';
  return toInstant(date, time, zone).setLocale(activeLocale()).toFormat('ZZZZ');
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

/**
 * For a timed transport, the arrival day worked out from the time zones when it
 * differs from the stored one (a day chosen by hand); null when they agree.
 */
export function arrivalDayMismatch(item: Pick<ItineraryItem, 'type' | 'date' | 'endDate' | 'startTime' | 'endTime' | 'startZone' | 'endZone'>): ISODate | null {
  if (item.type !== 'transport' || !item.date || !item.startTime || !item.endTime) return null;
  const expected = inferArrivalDate(item.date, item.startTime, item.endTime, item.startZone, item.endZone);
  return expected !== (item.endDate ?? item.date) ? expected : null;
}

/** The item with its arrival day set to the one the time zones give. */
export function withInferredArrival<T extends ItineraryItem>(item: T): T {
  const expected = arrivalDayMismatch(item);
  if (!expected) return item;
  return { ...item, endDate: expected > item.date! ? expected : undefined };
}
