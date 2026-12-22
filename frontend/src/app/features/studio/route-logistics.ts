import { addDays, Day, Destination, distanceKm, dropoffPlace, ID, ISODate, ItineraryItem, Rental, Scenario, Stay, stayNights, timeToMinutes } from '@atlas/domain';
import { visitForDate, visitRanges } from '../../shared/destination-visits';

/** Nights covered by some stay, each counted once: two stays sharing a night (a warning) do not double it. */
function nightsCovered(stays: Stay[]): number {
  const nights = new Set<ISODate>();
  for (const s of stays) for (let d = s.checkIn; d < s.checkOut; d = addDays(d, 1)) nights.add(d);
  return nights.size;
}

/** A destination of the route with its dates, stays and the journeys around it. */
export interface RouteStop {
  destination: Destination;
  /** Position in the route, from 0. */
  index: number;
  /** First and last day it covers: its stays, else its dated plans (not the journey home). */
  start?: ISODate;
  end?: ISODate;
  /** Nights spent there, each counted once even when two stays overlap (none for a day trip). */
  nights: number;
  stays: { stay: Stay; nights: number }[];
  /** Car rentals picked up here (a rental without a stop goes to the stop of its pick-up day). */
  rentals: Rental[];
  /** Rentals picked up at an earlier stop and still held here ("Car rented in Chișinău"). */
  carried: { rental: Rental; from: Destination }[];
  /** Journeys that bring the traveller here: the leg before this stop (from home for the first one). */
  arrival: ItineraryItem[];
  /** Journeys during the stay: day trips, the bus back, a taxi to the station… */
  local: ItineraryItem[];
}

export interface RouteLogistics {
  stops: RouteStop[];
  /** Journeys home, on the trip's last day. */
  return: ItineraryItem[];
}

/**
 * Whether a rental is still held when the traveller is at a later stop: the
 * stop starts before the drop-off day, or on it when the car is dropped off
 * there (within 50 km). A stop without dates is never reached.
 */
function rentalReaches(rental: Rental, stop: RouteStop): boolean {
  if (!stop.start || !stop.end || stop.end < rental.pickupDate) return false;
  if (stop.start < rental.dropoffDate) return true;
  const place = dropoffPlace(rental);
  return stop.start === rental.dropoffDate && !!place && distanceKm(place, stop.destination) < 50;
}

const byTime = (a: ItineraryItem, b: ItineraryItem) => `${a.date}${a.startTime ?? '99'}`.localeCompare(`${b.date}${b.startTime ?? '99'}`);

/** How far apart one journey's arrival and the next one's departure can be to make a connection (an airport and its bus stop). */
const CONNECTION_KM = 30;

/**
 * Whether `next` continues `prev`: it leaves, the day `prev` arrives and not
 * before it, from where `prev` arrives (a flight to Charleroi, then the bus
 * from Charleroi to Ghent). Never when `prev` arrives at a stop of the route
 * (within 30 km of one): it belongs to that stop's leg, and the chain ends
 * there (Ghent → Bruges by train, then Bruges → Breskens by bus are two legs).
 */
function connects(prev: ItineraryItem, next: ItineraryItem, destinations: Destination[]): boolean {
  if (!prev.location || !next.origin || next.date !== (prev.endDate ?? prev.date)) return false;
  const location = prev.location;
  if (destinations.some((d) => distanceKm(location, d) < CONNECTION_KM)) return false;
  if (prev.endTime && next.startTime && timeToMinutes(next.startTime) < timeToMinutes(prev.endTime)) return false;
  return distanceKm(prev.location, next.origin) < CONNECTION_KM;
}

/**
 * The route as logistics: each destination with its stays, car rentals and the journeys
 * that reach it, the ones during the stay, and the way home. Only dated
 * transport counts: a journey without a date is a general expense, which lives
 * on Budget.
 *
 * A journey goes, in this order:
 * - home, when it is on the trip's last day (or later);
 * - to the leg of its destination, when it is on or before that destination's
 *   first day (the flight there and the taxi from the airport);
 * - to that destination's local journeys otherwise (a day trip, the bus back);
 * - without a destination, to the destination of its day, else the first one;
 * - placed in a leg by hand (`pinnedLeg`): to its destination's leg, always.
 */
export function routeLogistics(scenario: Scenario, days: Day[], tripEnd: ISODate): RouteLogistics {
  const dated = scenario.items.filter((i) => !!i.date);
  // A place visited twice is two destinations: records go to the visit that covers their date.
  const ranges = visitRanges(scenario, days);
  const visitOf = (item: ItineraryItem) => visitForDate(scenario, ranges, item.destinationId, item.date);
  const stops: RouteStop[] = scenario.destinations.map((destination, index) => {
    const stays = scenario.stays.filter((s) => s.destinationId === destination.id);
    // Without stays, its plans give the dates; the journey home does not (a flight back from where it started).
    const plans = dated.filter((i) => visitOf(i) === destination.id);
    const beforeHome = plans.filter((i) => i.date! < tripEnd);
    const dates = stays.length
      ? stays.flatMap((s) => [s.checkIn, s.checkOut])
      : (beforeHome.length ? beforeHome : plans).flatMap((i) => [i.date!, i.endDate ?? i.date!]);
    const sorted = [...dates].sort();
    return {
      destination,
      index,
      start: sorted[0],
      end: sorted.at(-1),
      nights: nightsCovered(stays),
      stays: [...stays].sort((a, b) => a.checkIn.localeCompare(b.checkIn)).map((stay) => ({ stay, nights: stayNights(stay) })),
      rentals: [],
      carried: [],
      arrival: [],
      local: [],
    };
  });
  const byId = new Map<ID, RouteStop>(stops.map((s) => [s.destination.id, s]));
  const home: ItineraryItem[] = [];

  for (const rental of [...(scenario.rentals ?? [])].sort((a, b) => `${a.pickupDate}${a.pickupTime ?? ''}`.localeCompare(`${b.pickupDate}${b.pickupTime ?? ''}`))) {
    const stop = (rental.destinationId ? byId.get(rental.destinationId) : undefined) ?? byId.get(days.find((d) => d.date === rental.pickupDate)?.destinationId ?? '') ?? stops[0];
    stop?.rentals.push(rental);
  }
  // A rental still held at the next stops shows there too (without price or menu).
  for (const stop of stops) {
    for (const rental of stop.rentals) {
      for (const later of stops.slice(stop.index + 1)) {
        if (rentalReaches(rental, later)) later.carried.push({ rental, from: stop.destination });
      }
    }
  }

  const journeys = dated.filter((i) => i.type === 'transport').sort(byTime);
  for (const item of journeys) {
    const date = item.date!;
    // Placed in a leg by hand (dragged there, or its arrival changed in the form): it stays there.
    const pinned = item.pinnedLeg && item.destinationId ? byId.get(item.destinationId) : undefined;
    if (pinned) {
      pinned.arrival.push(item);
      continue;
    }
    const destinationId = visitOf(item);
    const stop = destinationId ? byId.get(destinationId) : undefined;
    if (date >= tripEnd) home.push(item);
    else if (stop && (!stop.start || date <= stop.start)) stop.arrival.push(item);
    else if (stop) stop.local.push(item);
    else {
      const dayStop = byId.get(days.find((d) => d.date === date)?.destinationId ?? '') ?? stops[0];
      if (dayStop) dayStop.local.push(item);
      else home.push(item);
    }
  }

  // Connected journeys travel together: a flight and the bus that continues it
  // go in the leg (or the way home) where the last of them arrives. A journey
  // arriving at a stop of the route ends the chain: it is that stop's leg.
  const lists = [...stops.flatMap((s) => [s.arrival, s.local]), home];
  const listOf = (item: ItineraryItem) => lists.find((l) => l.includes(item))!;
  for (let i = 0; i < journeys.length; ) {
    let j = i;
    while (j + 1 < journeys.length && connects(journeys[j], journeys[j + 1], scenario.destinations)) j++;
    const target = listOf(journeys[j]);
    if (j > i && (target === home || stops.some((s) => s.arrival === target))) {
      for (const item of journeys.slice(i, j)) {
        const from = listOf(item);
        // A journey placed by hand is never moved by its connections.
        if (from === target || item.pinnedLeg) continue;
        from.splice(from.indexOf(item), 1);
        target.push(item);
      }
      target.sort(byTime);
    }
    i = j + 1;
  }
  return { stops, return: home };
}

