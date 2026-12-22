import { addDays, formatDuration } from './dates';
import { t } from './i18n';
import { GeoPoint, ISODate, ItineraryItem, Place, TimeOfDay, TransportMode, TransportSegment } from './models';
import { toInstant, zoneAt } from './timezones';

/**
 * Journeys with stops (a flight with a layover). A journey keeps its legs in
 * `segments` only when it has two or more; its own origin, dates, times and
 * zones are always those of the first departure and the last arrival, so
 * everything that reads a plan (agenda, budget, PDF) keeps working with them.
 */

/** A journey with at least one stop. */
export function hasStops(item: Pick<ItineraryItem, 'segments'>): item is ItineraryItem & { segments: TransportSegment[] } {
  return (item.segments?.length ?? 0) > 1;
}

const departZone = (s: TransportSegment) => s.departZone ?? zoneAt(s.from);
const arriveZone = (s: TransportSegment) => s.arriveZone ?? zoneAt(s.to);

/**
 * Fills each leg's zones from its places and derives the journey's ends from
 * its first and last legs. A single leg is no stop at all: it is dropped and
 * the journey is a plain one, as before.
 */
export function withSegments(item: ItineraryItem): ItineraryItem {
  if (!hasStops(item)) return item.segments ? { ...item, segments: undefined } : item;
  const segments = item.segments.map((s) => ({ ...s, departZone: departZone(s), arriveZone: arriveZone(s) }));
  const first = segments[0];
  const last = segments.at(-1)!;
  return {
    ...item,
    segments,
    origin: first.from,
    location: last.to,
    date: first.departDate,
    startTime: first.departTime,
    startZone: first.departZone ?? item.startZone,
    endDate: last.arriveDate > first.departDate ? last.arriveDate : undefined,
    endTime: last.arriveTime,
    endZone: last.arriveZone ?? item.endZone,
  };
}

/** The time between two legs, where the traveller waits (or goes out, when it is free). */
export interface Layover {
  /** Index of the leg that arrives at the stop. */
  index: number;
  place: Place;
  startDate: ISODate;
  start: TimeOfDay;
  endDate: ISODate;
  end: TimeOfDay;
  zone?: string;
  /** Real length, across zones. */
  minutes: number;
  /** "I leave the airport": free time, which nothing clashes with. */
  free: boolean;
}

export function layovers(item: Pick<ItineraryItem, 'segments'>): Layover[] {
  if (!hasStops(item)) return [];
  const legs = item.segments;
  return legs.slice(0, -1).map((leg, index) => {
    const next = legs[index + 1];
    const from = toInstant(leg.arriveDate, leg.arriveTime, arriveZone(leg));
    const to = toInstant(next.departDate, next.departTime, departZone(next));
    return {
      index,
      place: leg.to,
      startDate: leg.arriveDate,
      start: leg.arriveTime,
      endDate: next.departDate,
      end: next.departTime,
      zone: arriveZone(leg),
      minutes: Math.round(to.diff(from, 'minutes').minutes),
      free: !!leg.leaveAirport,
    };
  });
}

/** Legs `a`…`b` as one plan with the journey's id and title. */
function span(item: ItineraryItem, a: TransportSegment, b: TransportSegment): ItineraryItem {
  return {
    ...item,
    date: a.departDate,
    startTime: a.departTime,
    startZone: departZone(a),
    endDate: b.arriveDate > a.departDate ? b.arriveDate : undefined,
    endTime: b.arriveTime,
    endZone: arriveZone(b),
  };
}

/** Each leg as a plan of its own (same id and title): one calendar block per leg. */
export function legItems(item: ItineraryItem): ItineraryItem[] {
  return hasStops(item) ? item.segments.map((s) => span(item, s, s)) : [item];
}

/**
 * The parts of a journey that keep the traveller busy: all of it, except the
 * free layovers. A plan without stops, or whose stops are all spent at the
 * airport, is a single part, as before.
 */
export function busyIntervals(item: ItineraryItem): ItineraryItem[] {
  if (!hasStops(item)) return [item];
  const legs = item.segments;
  const parts: ItineraryItem[] = [];
  let first = 0;
  legs.forEach((leg, i) => {
    if (i === legs.length - 1 || leg.leaveAirport) {
      parts.push(span(item, legs[first], leg));
      first = i + 1;
    }
  });
  return parts;
}

const shifted = (date: ISODate, time: TimeOfDay, zone: string | undefined, minutes: number) => {
  const at = toInstant(date, time, zone).plus({ minutes });
  return { date: at.toISODate()!, time: at.toFormat('HH:mm') };
};

/** Every leg moved by the same real time (each end stays in its own zone). */
export function shiftSegments(segments: TransportSegment[], minutes: number): TransportSegment[] {
  return segments.map((s) => {
    const depart = shifted(s.departDate, s.departTime, departZone(s), minutes);
    const arrive = shifted(s.arriveDate, s.arriveTime, arriveZone(s), minutes);
    return { ...s, departDate: depart.date, departTime: depart.time, arriveDate: arrive.date, arriveTime: arrive.time };
  });
}

/** Every leg moved by whole days, times unchanged. */
export function shiftSegmentDays(segments: TransportSegment[], days: number): TransportSegment[] {
  return segments.map((s) => ({ ...s, departDate: addDays(s.departDate, days), arriveDate: addDays(s.arriveDate, days) }));
}

/** Where a journey stops, by its mode: a flight at an airport, a ferry at a port, the rest at a station. */
export type StopKind = 'airport' | 'station' | 'port';
export function stopKind(mode: TransportMode | undefined): StopKind {
  return mode === 'flight' ? 'airport' : mode === 'ferry' ? 'port' : 'station';
}

/** The city near a point, if the app knows one (set by configureStopPlaces). */
let cityNear: (point: GeoPoint) => string | undefined = () => undefined;

/** Lets the app name the city near a place (the frontend uses its offline list of cities). */
export function configureStopPlaces(nearestCity: (point: GeoPoint) => string | undefined): void {
  cityNear = nearestCity;
}

/**
 * How a stop on the way reads: a station, an airport or a city as it is
 * ("Basel SBB", "Zurich Airport"), but an address ("Centralbahnstrasse 22")
 * as its city ("Basel"), else as the street without its number.
 */
export function stopName(place: Place): string {
  if (!/\d/.test(place.name)) return place.name;
  const city = cityNear(place);
  if (city) return city;
  const street = place.name.replace(/\s*\d[\w/-]*/g, '').replace(/[\s,]+$/, '').trim();
  return street || place.name;
}

/** "you leave the airport" (or the station, or the port) for a free stop of this journey. */
export function leaveStopLabel(item: Pick<ItineraryItem, 'transportMode'>): string {
  return t(`shared.layover.leave.${stopKind(item.transportMode)}`);
}

/** "Layover 2h in Frankfurt Airport · you leave the airport", one per stop. */
export function layoverSummary(item: Pick<ItineraryItem, 'segments' | 'transportMode'>): string {
  return layovers(item)
    .map((l) => `${t('shared.layover.summary', { duration: formatDuration(l.minutes), place: stopName(l.place) })}${l.free ? ` · ${leaveStopLabel(item)}` : ''}`)
    .join(' · ');
}

/**
 * "Madrid → Frankfurt → Tokyo · 2h layover in Frankfurt": the whole way and its
 * stops, for the month view, the phone agenda and tooltips. Empty without stops.
 */
export function routeLabel(item: Pick<ItineraryItem, 'segments'>): string {
  if (!hasStops(item)) return '';
  const places = [item.segments[0].from, ...item.segments.map((s) => s.to)].map(stopName).join(' → ');
  return `${places} · ${layoverSummary(item)}`;
}

/** "via Zurich Airport" (or several stops), for one-line summaries like the PDF. */
export function viaLabel(item: Pick<ItineraryItem, 'segments'>): string {
  const stops = layovers(item).map((l) => stopName(l.place));
  return stops.length ? t('shared.layover.via', { places: stops.join(', ') }) : '';
}
