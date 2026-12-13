import { addDays, Day, Destination, distanceKm, dropoffPlace, ID, ISODate, ItineraryItem, Rental, Scenario, Stay, stayNights } from '@atlas/domain';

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
 * - without a destination, to the destination of its day, else the first one.
 */
export function routeLogistics(scenario: Scenario, days: Day[], tripEnd: ISODate): RouteLogistics {
  const dated = scenario.items.filter((i) => !!i.date);
  const stops: RouteStop[] = scenario.destinations.map((destination, index) => {
    const stays = scenario.stays.filter((s) => s.destinationId === destination.id);
    // Without stays, its plans give the dates; the journey home does not (a flight back from where it started).
    const plans = dated.filter((i) => i.destinationId === destination.id);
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

  for (const item of dated.filter((i) => i.type === 'transport').sort(byTime)) {
    const date = item.date!;
    const stop = item.destinationId ? byId.get(item.destinationId) : undefined;
    if (date >= tripEnd) home.push(item);
    else if (stop && (!stop.start || date <= stop.start)) stop.arrival.push(item);
    else if (stop) stop.local.push(item);
    else {
      const dayStop = byId.get(days.find((d) => d.date === date)?.destinationId ?? '') ?? stops[0];
      if (dayStop) dayStop.local.push(item);
      else home.push(item);
    }
  }
  return { stops, return: home };
}

