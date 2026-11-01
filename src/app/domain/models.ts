/**
 * Atlas Studio domain entities.
 *
 * A Trip is the persisted aggregate root. Planning data (route, stays, items,
 * alternatives) lives inside each Scenario so scenarios stay fully independent.
 * Reservations and payments live at trip level and point at a scenario target,
 * which is why duplicating a scenario never duplicates them.
 */

export type ID = string;

/** ISO date `YYYY-MM-DD` (local, no timezone). */
export type ISODate = string;
/** Time of day `HH:mm`. */
export type TimeOfDay = string;

export type CurrencyCode = 'EUR' | 'USD' | 'GBP' | 'JPY' | 'CHF' | 'DKK' | 'MXN' | 'MDL';

export interface Money {
  amount: number;
  currency: CurrencyCode;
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

export type TransportMode = 'flight' | 'train' | 'bus' | 'car' | 'ferry' | 'transfer' | 'other';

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
  /** Visual theme for cards when there is no cover image. */
  cover: TripCover;
  coverImage?: string;
  scenarios: Scenario[];
  activeScenarioId: ID;
  primaryScenarioId: ID;
  reservations: Reservation[];
  payments: Payment[];
  tasks: Task[];
  createdAt: string;
  updatedAt: string;
}

export type TripCover = 'sea' | 'terracotta' | 'sage' | 'night';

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
  nightlyRate: Money;
  address?: string;
  location?: GeoPoint;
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
  /** Unit cost; total = cost.amount × quantity. */
  cost: Money;
  quantity: number;
  transportMode?: TransportMode;
  /** Short descriptor, e.g. "VY 6502 · BCN → NAP". */
  subtitle?: string;
  notes?: string;
}

/** Calendar day derived from the trip dates and the scenario's stays. */
export interface Day {
  index: number;
  date: ISODate;
  destinationId?: ID;
  destinationName?: string;
  stayId?: ID;
}

export type AlternativeKind = 'transport' | 'stay' | 'activity';

export interface AlternativeGroup {
  id: ID;
  kind: AlternativeKind;
  title: string;
  /** Item (transport) or stay this group decides. */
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
  /** Unit price (per person for transport, per night for stays). */
  price: Money;
  startTime?: TimeOfDay;
  endTime?: TimeOfDay;
  duration?: string;
  rating?: number;
  url?: string;
  location?: GeoPoint;
}

export type ReservationTargetType = 'item' | 'stay';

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
  /** Free-text due condition, e.g. "En destino". */
  dueLabel?: string;
  paidAt?: string;
}

export interface Task {
  id: ID;
  title: string;
  done: boolean;
  due?: ISODate;
}

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  stay: 'Alojamiento',
  transport: 'Transporte',
  activity: 'Actividades',
  food: 'Alimentación',
  other: 'Otros',
};

export const CATEGORY_ORDER: ExpenseCategory[] = ['stay', 'transport', 'activity', 'food', 'other'];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  transport: 'Transporte',
  activity: 'Actividad',
  food: 'Comida',
  other: 'Otro',
};

export const TRANSPORT_MODE_LABELS: Record<TransportMode, string> = {
  flight: 'Vuelo',
  train: 'Tren',
  bus: 'Autobús',
  car: 'Coche',
  ferry: 'Ferry',
  transfer: 'Traslado',
  other: 'Otro',
};

export const STATUS_LABELS: Record<TripStatus, string> = {
  planning: 'En planificación',
  confirmed: 'Confirmado',
  finished: 'Finalizado',
};
