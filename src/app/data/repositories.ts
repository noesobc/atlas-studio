import type { User } from '../core/auth/auth.service';
import type { PasswordHash } from '../core/auth/password';
import type { ExchangeRates } from '../domain/money';
import type { ID, ItineraryItem, Payment, Scenario, Trip } from '../domain/models';

/**
 * Data access contracts. Every call is asynchronous so that an HTTP backend can
 * replace the IndexedDB implementation (see indexed-db.repositories.ts) by
 * providing these same classes, without touching the store or the screens.
 *
 * Resources mirror a REST API:
 *   trips      /trips?owner=…                    TripRecord
 *   scenarios  /trips/:tripId/scenarios          ScenarioRecord
 *   plans      /trips/:tripId/scenarios/:id/plans ItineraryItem
 *   expenses   /trips/:tripId/expenses           Payment
 *   users      /users                            UserRecord
 */

/** A trip without its nested resources (scenarios and expenses are fetched separately). */
export type TripRecord = Omit<Trip, 'scenarios' | 'payments'>;

/** A scenario without its plans (fetched separately). */
export type ScenarioRecord = Omit<Scenario, 'items'>;

/** What is stored per account: the public user plus the password hash. */
export interface UserRecord extends User {
  password: PasswordHash;
  /** Set while the account is deactivated; cleared by signing in again. */
  deactivatedAt?: string;
}

/** Preferences kept per user. */
export interface AppSettings {
  currentTripId: ID | null;
  rates: ExchangeRates | null;
  sidebarCollapsed: boolean;
}

export abstract class TripsRepository {
  /** Trips owned by a user; other users' trips are never returned. */
  abstract list(ownerId: ID): Promise<TripRecord[]>;
  /** Creates or replaces a trip (its scenarios and expenses are kept). */
  abstract save(trip: TripRecord): Promise<void>;
  /** Deletes a trip with everything in it. */
  abstract delete(tripId: ID): Promise<void>;
  abstract deleteAllOf(ownerId: ID): Promise<void>;
}

export abstract class ScenariosRepository {
  /** Scenarios of a trip, in display order. */
  abstract list(tripId: ID): Promise<ScenarioRecord[]>;
  /** Creates (appended) or replaces a scenario; its plans are kept. */
  abstract save(tripId: ID, scenario: ScenarioRecord): Promise<void>;
  abstract delete(tripId: ID, scenarioId: ID): Promise<void>;
}

/** Plans are the itinerary items of a scenario (transport, activities, meals…). */
export abstract class PlansRepository {
  abstract list(tripId: ID, scenarioId: ID): Promise<ItineraryItem[]>;
  /** Creates (appended) or replaces a plan. */
  abstract save(tripId: ID, scenarioId: ID, plan: ItineraryItem): Promise<void>;
  abstract delete(tripId: ID, scenarioId: ID, planId: ID): Promise<void>;
  /** Sets the order of a scenario's plans. */
  abstract reorder(tripId: ID, scenarioId: ID, planIds: ID[]): Promise<void>;
}

/** Expenses are the payments of a trip's bookings. */
export abstract class ExpensesRepository {
  abstract list(tripId: ID): Promise<Payment[]>;
  /** Creates (appended) or replaces an expense. */
  abstract save(tripId: ID, expense: Payment): Promise<void>;
  abstract delete(tripId: ID, expenseId: ID): Promise<void>;
}

export abstract class UsersRepository {
  abstract get(id: ID): Promise<UserRecord | null>;
  /** Looks up an account by its (normalized) email. */
  abstract findByEmail(email: string): Promise<UserRecord | null>;
  abstract count(): Promise<number>;
  /** Creates or replaces an account. */
  abstract save(user: UserRecord): Promise<void>;
  abstract delete(id: ID): Promise<void>;
}

export abstract class PreferencesRepository {
  abstract load(userId: ID): Promise<Partial<AppSettings>>;
  abstract save(userId: ID, settings: AppSettings): Promise<void>;
  abstract delete(userId: ID): Promise<void>;
}

/** Splits a trip into the record stored by TripsRepository. */
export function tripRecord(trip: Trip): TripRecord {
  const { scenarios: _scenarios, payments: _payments, ...record } = trip;
  return record;
}

/** Splits a scenario into the record stored by ScenariosRepository. */
export function scenarioRecord(scenario: Scenario): ScenarioRecord {
  const { items: _items, ...record } = scenario;
  return record;
}
