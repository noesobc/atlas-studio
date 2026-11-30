import { InjectionToken } from '@angular/core';
import type { User } from '../core/auth/auth.service';
import type { PasswordHash } from '../core/auth/password';
import type { ExchangeRates, ID, ItineraryItem, Payment, Scenario, Trip } from '@atlas/domain';

/**
 * Data access contracts. Every call is asynchronous; there are two
 * implementations of the same classes: IndexedDB (indexed-db.repositories.ts,
 * the demo account in development builds) and HTTP (http.repositories.ts, the
 * API, every other account). RepositorySelector picks one per signed-in account.
 *
 * Resources mirror the REST API (backend/README.md):
 *   trips      /trips                            TripRecord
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

/** Explicit confirmation that deleting may remove booking records (and their payments). */
export interface DeleteOptions {
  removeBookings?: boolean;
}

export abstract class TripsRepository {
  /** Trips owned by a user; other users' trips are never returned. */
  abstract list(ownerId: ID): Promise<TripRecord[]>;
  /** Creates or replaces a trip (its scenarios and expenses are kept). */
  abstract save(trip: TripRecord): Promise<void>;
  /** Deletes a trip with everything in it; with bookings, only if `removeBookings` is set. */
  abstract delete(tripId: ID, options?: DeleteOptions): Promise<void>;
  /** Deletes every trip of a user, bookings included. */
  abstract deleteAllOf(ownerId: ID): Promise<void>;
}

export abstract class ScenariosRepository {
  /** Scenarios of a trip, in display order. */
  abstract list(tripId: ID): Promise<ScenarioRecord[]>;
  /** Creates (appended) or replaces a scenario; its plans are kept. */
  abstract save(tripId: ID, scenario: ScenarioRecord): Promise<void>;
  abstract delete(tripId: ID, scenarioId: ID): Promise<void>;
  /**
   * Stores a copy of a scenario (duplicateScenario from @atlas/domain: new ids,
   * never bookings or payments), appended to the trip, and returns it with its plans.
   */
  abstract duplicate(tripId: ID, scenarioId: ID, name: string): Promise<Scenario>;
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

/** Where an account's data lives. */
export type StorageKind = 'local' | 'api';

/** The repositories of one storage (users only exist locally: the API has its own accounts). */
export interface RepositorySet {
  kind: StorageKind;
  trips: TripsRepository;
  scenarios: ScenariosRepository;
  plans: PlansRepository;
  expenses: ExpensesRepository;
  preferences: PreferencesRepository;
}

/** IndexedDB repositories: development builds only (see environment.development.ts). */
export const LOCAL_REPOSITORIES = new InjectionToken<RepositorySet>('LOCAL_REPOSITORIES');
/** HTTP repositories against the API. */
export const API_REPOSITORIES = new InjectionToken<RepositorySet>('API_REPOSITORIES');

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
