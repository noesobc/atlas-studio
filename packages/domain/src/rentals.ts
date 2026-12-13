import { plural, t } from './i18n';
import { diffDays, minutesToTime, timeToMinutes } from './dates';
import { Destination, ISODate, ItineraryItem, Money, Place, Rental, Scenario, TimeOfDay } from './models';
import { toInstant, zoneAt } from './timezones';

/** Usual pick-up and drop-off times, shown as approximate while none is set. */
export const DEFAULT_PICKUP = '10:00';
export const DEFAULT_DROPOFF = '10:00';
/** Length of the pick-up / drop-off block in the agenda and calendar. */
export const RENTAL_EVENT_MINUTES = 30;

/**
 * Days a rental is charged: 24-hour blocks from the pick-up to the drop-off,
 * in real time (each end in its own zone), rounded up; at least one. Without
 * both times, the calendar days between the two dates.
 */
export function rentalDays(rental: Pick<Rental, 'pickupDate' | 'pickupTime' | 'pickupZone' | 'dropoffDate' | 'dropoffTime' | 'dropoffZone'>): number {
  if (rental.pickupTime && rental.dropoffTime) {
    const from = toInstant(rental.pickupDate, rental.pickupTime, rental.pickupZone);
    const to = toInstant(rental.dropoffDate, rental.dropoffTime, rental.dropoffZone ?? rental.pickupZone);
    const minutes = Math.round(to.diff(from, 'minutes').minutes);
    return Math.max(1, Math.ceil(minutes / (24 * 60)));
  }
  return Math.max(1, diffDays(rental.pickupDate, rental.dropoffDate));
}

/** What a rental's price is multiplied by: its days for a price per day, 1 for a total. */
export function rentalUnits(rental: Rental): number {
  return rental.priceMode === 'total' ? 1 : rentalDays(rental);
}

export function rentalTotal(rental: Rental): Money {
  return { amount: rental.price.amount * rentalUnits(rental), currency: rental.price.currency };
}

/** Price of one day (comparisons of rentals are per day). */
export function rentalDayPrice(rental: Rental): Money {
  const amount = rental.priceMode === 'total' ? rental.price.amount / rentalDays(rental) : rental.price.amount;
  return { amount: Math.round(amount * 100) / 100, currency: rental.price.currency };
}

/** "3 days", or "whole rental". */
export function rentalQuantityLabel(rental: Rental): string {
  return rental.priceMode === 'total' ? t('shared.rentalForm.priceModes.total') : plural(rentalDays(rental), 'day');
}

/** Where it is dropped off: its own place, or where it was picked up. */
export function dropoffPlace(rental: Pick<Rental, 'pickup' | 'dropoff'>): Place | undefined {
  return rental.dropoff ?? rental.pickup;
}

/**
 * The rental with the zones of its two ends: from each place, else from the
 * destination it belongs to (as the store does for plans).
 */
export function withRentalZones(rental: Rental, destinations: readonly Destination[]): Rental {
  const destination = destinations.find((d) => d.id === rental.destinationId);
  const fallback = destination?.timeZone ?? zoneAt(destination);
  const pickupZone = zoneAt(rental.pickup) ?? fallback;
  const dropoffZone = zoneAt(dropoffPlace(rental)) ?? pickupZone;
  const { pickupZone: _p, dropoffZone: _d, ...rest } = rental;
  return { ...rest, ...(pickupZone ? { pickupZone } : {}), ...(dropoffZone ? { dropoffZone } : {}) };
}

/** Pick-up or drop-off of a rental, placed in time like a stay's check-in. */
export interface RentalEvent {
  /** `<rentalId>:pickup` or `<rentalId>:dropoff` */
  id: string;
  rental: Rental;
  moment: 'pickup' | 'dropoff';
  date: ISODate;
  time: TimeOfDay;
  place?: Place;
  /** The user set this time (otherwise it is the usual one, shown as a reference). */
  explicit: boolean;
}

export function rentalEvents(scenario: Pick<Scenario, 'rentals'>, date?: ISODate): RentalEvent[] {
  const events: RentalEvent[] = [];
  for (const rental of scenario.rentals ?? []) {
    events.push({ id: `${rental.id}:pickup`, rental, moment: 'pickup', date: rental.pickupDate, time: rental.pickupTime ?? DEFAULT_PICKUP, place: rental.pickup, explicit: !!rental.pickupTime });
    events.push({ id: `${rental.id}:dropoff`, rental, moment: 'dropoff', date: rental.dropoffDate, time: rental.dropoffTime ?? DEFAULT_DROPOFF, place: dropoffPlace(rental), explicit: !!rental.dropoffTime });
  }
  return date ? events.filter((e) => e.date === date) : events;
}

/** "Pick-up · Compact car" (or "Drop-off · …"). */
export function rentalEventTitle(e: Pick<RentalEvent, 'moment' | 'rental'>): string {
  return `${t(e.moment === 'pickup' ? 'shared.rental.pickup' : 'shared.rental.dropoff')} · ${e.rental.name}`;
}

/** A rental event shaped as an itinerary item, so layouts treat it like a stay's check-in. */
export function rentalEventAsItem(e: RentalEvent): ItineraryItem {
  return {
    id: e.id,
    type: 'other',
    title: rentalEventTitle(e),
    date: e.date,
    startTime: e.time,
    endTime: minutesToTime(timeToMinutes(e.time) + RENTAL_EVENT_MINUTES),
    destinationId: e.rental.destinationId,
    location: e.place,
    cost: { amount: 0, currency: e.rental.price.currency },
    quantity: 1,
  };
}
