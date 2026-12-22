/**
 * Atlas Studio domain entities.
 *
 * A Trip is the persisted aggregate root. Planning data (route, stays, items,
 * alternatives) lives inside each Scenario so scenarios stay fully independent.
 * Reservations and payments live at trip level and point at a scenario target,
 * which is why duplicating a scenario never duplicates them.
 */

import { translatedLabels } from './i18n';

export type ID = string;

/** ISO date `YYYY-MM-DD` (local, no timezone). */
export type ISODate = string;
/** Time of day `HH:mm`. */
export type TimeOfDay = string;

/**
 * ISO 4217 currency code, e.g. "EUR" or "RON". The app ships with a few
 * (CURRENCIES in money.ts); users can add any other with its exchange rate.
 * Check unknown input with `isCurrencyCode`.
 */
export type CurrencyCode = string;

export interface Money {
  amount: number;
  currency: CurrencyCode;
}

/**
 * A price as the user entered it, in a currency other than the trip's, and the
 * exchange rate used to convert it when it was saved. The plan's main price is
 * the converted one; this is kept to show and correct what was entered, and to
 * convert again if the trip's currency changes.
 */
export interface OriginalPrice extends Money {
  /** Units of the trip's currency per unit of `currency`, at the time it was saved. */
  rate: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Place extends GeoPoint {
  name: string;
}

export type ExpenseCategory = 'transport' | 'stay' | 'activity' | 'food' | 'other';

export type ItemType = 'transport' | 'activity' | 'food' | 'other';

/** A stay's price is per night (and room), or for the whole stay (per room). */
export type StayPriceMode = 'night' | 'total';

/** A rental's price is per day (24-hour blocks from the pick-up) or for the whole rental. */
export type RentalPriceMode = 'day' | 'total';

export type TransportMode = 'flight' | 'train' | 'bus' | 'car' | 'ferry' | 'other';

export type TripStatus = 'planning' | 'confirmed' | 'finished';

export interface Trip {
  id: ID;
  name: string;
  country: string;
  startDate: ISODate;
  endDate: ISODate;
  travelers: number;
  /** Base currency in which totals are shown. */
  currency: CurrencyCode;
  budget: Budget;
  status: TripStatus;
  /** Cover photo (data URL); without it the trip shows a map of its route. */
  coverImage?: string;
  /** User the trip belongs to; each user only sees their own trips. */
  ownerId?: ID;
  scenarios: Scenario[];
  activeScenarioId: ID;
  primaryScenarioId: ID;
  reservations: Reservation[];
  payments: Payment[];
  tasks: Task[];
  createdAt: string;
  updatedAt: string;
}


export interface Budget {
  /** Target total, in the trip currency. */
  target: number;
  /** Optional per-category limits, in the trip currency. */
  categoryLimits: Partial<Record<ExpenseCategory, number>>;
}

export interface Scenario {
  id: ID;
  name: string;
  description: string;
  /** Scenario this one was duplicated from, if any. */
  sourceScenarioId?: ID;
  destinations: Destination[];
  stays: Stay[];
  /** Rental cars (and the like): picked up and dropped off, priced per day or in total. */
  rentals: Rental[];
  items: ItineraryItem[];
  alternativeGroups: AlternativeGroup[];
  createdAt: string;
}

/** A stop on the route. Array order in the scenario is the route order. */
export interface Destination extends Place {
  id: ID;
  country?: string;
  notes?: string;
  /** Visited for the day without sleeping there (no stay expected). */
  dayTrip?: boolean;
  /** IANA zone, e.g. "Europe/Zurich" (derived from the coordinates). */
  timeZone?: string;
}

export interface Stay {
  id: ID;
  destinationId: ID;
  name: string;
  checkIn: ISODate;
  checkOut: ISODate;
  /** Arrival time at the accommodation; unset means "usual" (see DEFAULT_CHECK_IN). */
  checkInTime?: TimeOfDay;
  /** Departure time from the accommodation; unset means "usual" (see DEFAULT_CHECK_OUT). */
  checkOutTime?: TimeOfDay;
  /**
   * Price in the trip's currency: per night and room, or the total for the
   * whole stay (`priceMode`). See stayTotal.
   */
  nightlyRate: Money;
  /** How the price is given: per night (the default) or for the whole stay. */
  priceMode?: StayPriceMode;
  /** Rooms booked at a price per night (1 by default; always 1 for a total). */
  rooms?: number;
  /** The price per night as entered, when it was in another currency. */
  nightlyRateOriginal?: OriginalPrice;
  address?: string;
  location?: GeoPoint;
  notes?: string;
}

/**
 * A rental car: picked up at a place and time, dropped off at another (or the
 * same) place. Pick-up and drop-off are markers like a stay's check-in and
 * check-out: they never clash with plans. It belongs to the destination where
 * it is picked up.
 */
export interface Rental {
  id: ID;
  /** The destination it is picked up in (none when it starts elsewhere). */
  destinationId?: ID;
  /** What is rented, e.g. "Compact car" or "Fiat 500". */
  name: string;
  /** Rental company. */
  provider?: string;
  /** Where it is picked up; unset while not known. */
  pickup?: Place;
  pickupDate: ISODate;
  /** Unset means "usual" (see DEFAULT_PICKUP). */
  pickupTime?: TimeOfDay;
  /** IANA zone of the pick-up (from its place or destination). */
  pickupZone?: string;
  /** Where it is dropped off; unset means the pick-up place. */
  dropoff?: Place;
  dropoffDate: ISODate;
  /** Unset means "usual" (see DEFAULT_DROPOFF). */
  dropoffTime?: TimeOfDay;
  dropoffZone?: string;
  /** Per day (the default) or for the whole rental. See rentalTotal. */
  priceMode?: RentalPriceMode;
  /** Price in the trip's currency: per day or in total (priceMode). */
  price: Money;
  /** The price as entered, when it was in another currency. */
  priceOriginal?: OriginalPrice;
  notes?: string;
}

export interface ItineraryItem {
  id: ID;
  type: ItemType;
  title: string;
  /** Unscheduled items (e.g. travel insurance) have no date and only count for the budget. */
  date?: ISODate;
  startTime?: TimeOfDay;
  endTime?: TimeOfDay;
  /**
   * Day it ends when that is not `date` (overnight flights, trains…). Times are
   * local to each end, so a 15:00 departure can arrive at 10:00 the next day.
   */
  endDate?: ISODate;
  /** IANA zone of startTime (the origin for transport). */
  startZone?: string;
  /** IANA zone of endTime (the arrival place). */
  endZone?: string;
  /** Where a transport departs from; `location` is where it arrives. */
  origin?: Place;
  destinationId?: ID;
  location?: Place;
  /** Unit cost in the trip's currency; total = cost.amount × quantity. */
  cost: Money;
  /** The unit cost as entered, when it was in another currency. */
  costOriginal?: OriginalPrice;
  quantity: number;
  /**
   * Budget category when it is not the type's own: set on general expenses
   * (plans without a date, e.g. a city tax counted as "stay"). See itemCategory.
   */
  category?: ExpenseCategory;
  transportMode?: TransportMode;
  /**
   * The legs of a journey with stops (a flight with a layover), in order; only
   * set when there are two or more. The journey's own origin, place, dates,
   * times and zones are those of its first departure and last arrival (see
   * withSegments). Without it the journey is a single leg.
   */
  segments?: TransportSegment[];
  /**
   * The journey belongs to the leg that reaches its destination, as set by hand
   * (dragged onto that leg in Route & logistics, or "Arrives in … · Change" in
   * its form): Route & logistics keeps it there whatever its date or the
   * journeys it connects with. Unset: the leg is worked out from its date.
   */
  pinnedLeg?: boolean;
  /** Short descriptor, e.g. "VY 6502 · BCN → NAP". */
  subtitle?: string;
  notes?: string;
}

/** Maximum legs of one journey (seven stops). */
export const MAX_SEGMENTS = 8;

/** One leg of a journey with stops: from one place to the next, each time local to its place. */
export interface TransportSegment {
  from: Place;
  to: Place;
  departDate: ISODate;
  departTime: TimeOfDay;
  /** IANA zone of the departure (from `from` when not set). */
  departZone?: string;
  arriveDate: ISODate;
  arriveTime: TimeOfDay;
  /** IANA zone of the arrival (from `to` when not set). */
  arriveZone?: string;
  /** Airline or company, and flight or train number: optional, per leg. */
  carrier?: string;
  number?: string;
  /**
   * "I leave the airport" during the stop this leg arrives at: that layover is
   * free time (other plans can go there and nothing clashes with it). It has no
   * effect on the last leg.
   */
  leaveAirport?: boolean;
}

/** Calendar day derived from the trip dates and the scenario's stays. */
export interface Day {
  index: number;
  date: ISODate;
  destinationId?: ID;
  destinationName?: string;
  stayId?: ID;
}

export type AlternativeKind = 'transport' | 'stay' | 'activity' | 'rental';

export interface AlternativeGroup {
  id: ID;
  kind: AlternativeKind;
  title: string;
  /** Item (transport, activity), stay or rental this group decides. */
  targetId: ID;
  selectedAlternativeId: ID;
  alternatives: Alternative[];
  /** The traveller has made an explicit choice (otherwise the default option is provisional). */
  decided?: boolean;
}

export interface Alternative {
  id: ID;
  title: string;
  provider: string;
  details: string;
  /** Unit price (per person for transport, per night for stays, per day for rentals). */
  price: Money;
  startTime?: TimeOfDay;
  endTime?: TimeOfDay;
  duration?: string;
  rating?: number;
  url?: string;
  location?: GeoPoint;
}

export type ReservationTargetType = 'item' | 'stay' | 'rental';

export interface Reservation {
  id: ID;
  scenarioId: ID;
  targetType: ReservationTargetType;
  targetId: ID;
  /** Alternative chosen when the booking was made. */
  alternativeId?: ID;
  provider: string;
  confirmationCode?: string;
  amount: Money;
  createdAt: string;
}

export interface Payment {
  id: ID;
  reservationId: ID;
  concept: string;
  amount: Money;
  dueDate?: ISODate;
  /** Free-text due condition, e.g. "On arrival". */
  dueLabel?: string;
  paidAt?: string;
}

export interface Task {
  id: ID;
  title: string;
  done: boolean;
  due?: ISODate;
}

export const CATEGORY_ORDER: ExpenseCategory[] = ['stay', 'transport', 'activity', 'food', 'other'];

export const CATEGORY_LABELS = translatedLabels<ExpenseCategory>('shared.categories', CATEGORY_ORDER);

/** Allowed values of each enumeration, for validation (e.g. in the API). */
export const ITEM_TYPES: readonly ItemType[] = ['transport', 'activity', 'food', 'other'];
export const TRANSPORT_MODES: readonly TransportMode[] = ['flight', 'train', 'bus', 'car', 'ferry', 'other'];

/**
 * A plan saved with a mode that no longer exists: "transfer" (a taxi or a
 * private driver) is now a car. Applied where old local data is read; the
 * database was migrated (`*_transfer_to_car`).
 */
export function withCurrentMode<T extends { transportMode?: string }>(item: T): T {
  return item.transportMode === 'transfer' ? { ...item, transportMode: 'car' } : item;
}
/**
 * A stay saved "for the whole stay" with several rooms when that price was per
 * room: the total keeps its value as price × rooms, with one room. Applied where
 * old local data is read; the database was migrated (`*_stay_total_whole_stay`).
 */
export function withStayTotal<T extends { priceMode?: string; rooms?: number; nightlyRate: { amount: number; currency: string }; nightlyRateOriginal?: { amount: number; currency: string; rate: number } }>(stay: T): T {
  const rooms = Math.floor(stay.rooms ?? 1);
  if (stay.priceMode !== 'total' || rooms <= 1) return stay;
  const times = (m: { amount: number }) => Math.round(m.amount * rooms * 100) / 100;
  return {
    ...stay,
    rooms: 1,
    nightlyRate: { ...stay.nightlyRate, amount: times(stay.nightlyRate) },
    nightlyRateOriginal: stay.nightlyRateOriginal && { ...stay.nightlyRateOriginal, amount: times(stay.nightlyRateOriginal) },
  };
}
export const TRIP_STATUSES: readonly TripStatus[] = ['planning', 'confirmed', 'finished'];
export const ALTERNATIVE_KINDS: readonly AlternativeKind[] = ['transport', 'stay', 'activity', 'rental'];
export const RESERVATION_TARGET_TYPES: readonly ReservationTargetType[] = ['item', 'stay', 'rental'];
export const STAY_PRICE_MODES: readonly StayPriceMode[] = ['night', 'total'];
export const RENTAL_PRICE_MODES: readonly RentalPriceMode[] = ['day', 'total'];

export const ITEM_TYPE_LABELS = translatedLabels<ItemType>('shared.itemTypes', ITEM_TYPES);

export const TRANSPORT_MODE_LABELS = translatedLabels<TransportMode>('shared.transportModes', TRANSPORT_MODES);

export const STATUS_LABELS = translatedLabels<TripStatus>('shared.tripStatus', TRIP_STATUSES);
