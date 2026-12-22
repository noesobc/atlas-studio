import { duplicateScenario, withCurrentMode, withStayTotal, type ID, type ItineraryItem, type Payment, type Scenario, type Trip } from '@atlas/domain';
import * as db from './indexed-db';
import {
  AppSettings,
  ExpensesRepository,
  PlansRepository,
  PreferencesRepository,
  ScenarioRecord,
  ScenariosRepository,
  scenarioRecord,
  TripRecord,
  tripRecord,
  TripsRepository,
  UserRecord,
  UsersRepository,
} from './repositories';

/**
 * Local implementation of the repositories, in this browser's IndexedDB.
 *
 * Each trip is stored as one document holding its scenarios, plans and
 * expenses; every call is a read-modify-write of that document in a single
 * transaction, so writes of the same trip never overwrite each other.
 * The classes implement (not extend) the contracts so that they only depend
 * on their types.
 */

export class TripNotFoundError extends Error {
  constructor(tripId: ID) {
    super(`Trip ${tripId} not found`);
    this.name = 'TripNotFoundError';
  }
}

const available = () => db.isIndexedDbAvailable();

/** Applies `fn` to a stored trip; fails if the trip does not exist. */
function updateTrip(tripId: ID, fn: (trip: Trip) => Trip): Promise<void> {
  if (!available()) return Promise.resolve();
  return db.update<Trip>(db.STORES.trips, tripId, (trip) => {
    if (!trip) throw new TripNotFoundError(tripId);
    return fn(trip);
  });
}

async function readTrip(tripId: ID): Promise<Trip | undefined> {
  const trip = available() ? await db.get<Trip>(db.STORES.trips, tripId) : undefined;
  // Plans saved before a mode was retired read as their current mode.
  return trip && { ...trip, scenarios: trip.scenarios.map((s) => ({ ...s, rentals: s.rentals ?? [], stays: s.stays.map(withStayTotal), items: s.items.map(withCurrentMode) })) };
}

/** Replaces the element with the same id, or appends it. */
function upsert<T extends { id: ID }>(list: T[], value: T): T[] {
  return list.some((x) => x.id === value.id) ? list.map((x) => (x.id === value.id ? value : x)) : [...list, value];
}

function updateScenario(tripId: ID, scenarioId: ID, fn: (scenario: Scenario) => Scenario): Promise<void> {
  return updateTrip(tripId, (trip) => {
    if (!trip.scenarios.some((s) => s.id === scenarioId)) throw new Error(`Scenario ${scenarioId} not found`);
    return { ...trip, scenarios: trip.scenarios.map((s) => (s.id === scenarioId ? fn(s) : s)) };
  });
}

export class IndexedDbTripsRepository implements TripsRepository {
  async list(ownerId: ID): Promise<TripRecord[]> {
    if (!available()) return [];
    return (await db.getAll<Trip>(db.STORES.trips)).filter((t) => t.ownerId === ownerId).map(tripRecord);
  }

  async save(record: TripRecord): Promise<void> {
    if (!available()) return;
    await db.update<Trip>(db.STORES.trips, record.id, (current) => ({
      ...record,
      scenarios: current?.scenarios ?? [],
      payments: current?.payments ?? [],
    }));
  }

  async delete(tripId: ID): Promise<void> {
    if (!available()) return;
    await db.remove(db.STORES.trips, tripId);
  }

  async deleteAllOf(ownerId: ID): Promise<void> {
    for (const trip of await this.list(ownerId)) await this.delete(trip.id);
  }
}

export class IndexedDbScenariosRepository implements ScenariosRepository {
  async list(tripId: ID): Promise<ScenarioRecord[]> {
    return ((await readTrip(tripId))?.scenarios ?? []).map(scenarioRecord);
  }

  save(tripId: ID, record: ScenarioRecord): Promise<void> {
    return updateTrip(tripId, (trip) => {
      const items = trip.scenarios.find((s) => s.id === record.id)?.items ?? [];
      return { ...trip, scenarios: upsert(trip.scenarios, { ...record, items }) };
    });
  }

  delete(tripId: ID, scenarioId: ID): Promise<void> {
    return updateTrip(tripId, (trip) => ({ ...trip, scenarios: trip.scenarios.filter((s) => s.id !== scenarioId) }));
  }

  async duplicate(tripId: ID, scenarioId: ID, name: string): Promise<Scenario> {
    let copy: Scenario | undefined;
    await updateTrip(tripId, (trip) => {
      const source = trip.scenarios.find((s) => s.id === scenarioId);
      if (!source) throw new Error(`Scenario ${scenarioId} not found`);
      copy = duplicateScenario(source, name);
      return { ...trip, scenarios: [...trip.scenarios, copy] };
    });
    if (!copy) throw new Error('IndexedDB is not available');
    return copy;
  }
}

export class IndexedDbPlansRepository implements PlansRepository {
  async list(tripId: ID, scenarioId: ID): Promise<ItineraryItem[]> {
    return (await readTrip(tripId))?.scenarios.find((s) => s.id === scenarioId)?.items ?? [];
  }

  save(tripId: ID, scenarioId: ID, plan: ItineraryItem): Promise<void> {
    return updateScenario(tripId, scenarioId, (s) => ({ ...s, items: upsert(s.items, plan) }));
  }

  delete(tripId: ID, scenarioId: ID, planId: ID): Promise<void> {
    return updateScenario(tripId, scenarioId, (s) => ({ ...s, items: s.items.filter((i) => i.id !== planId) }));
  }

  reorder(tripId: ID, scenarioId: ID, planIds: ID[]): Promise<void> {
    return updateScenario(tripId, scenarioId, (s) => {
      const rank = new Map(planIds.map((id, i) => [id, i]));
      // Plans missing from the list keep their place at the end.
      const items = [...s.items].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
      return { ...s, items };
    });
  }
}

export class IndexedDbExpensesRepository implements ExpensesRepository {
  async list(tripId: ID): Promise<Payment[]> {
    return (await readTrip(tripId))?.payments ?? [];
  }

  save(tripId: ID, expense: Payment): Promise<void> {
    return updateTrip(tripId, (trip) => ({ ...trip, payments: upsert(trip.payments, expense) }));
  }

  delete(tripId: ID, expenseId: ID): Promise<void> {
    return updateTrip(tripId, (trip) => ({ ...trip, payments: trip.payments.filter((p) => p.id !== expenseId) }));
  }
}

export class IndexedDbUsersRepository implements UsersRepository {
  async get(id: ID): Promise<UserRecord | null> {
    if (!available()) return null;
    return (await db.get<UserRecord>(db.STORES.users, id)) ?? null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    if (!available()) return null;
    return (await db.getByIndex<UserRecord>(db.STORES.users, 'email', email)) ?? null;
  }

  async count(): Promise<number> {
    return available() ? db.count(db.STORES.users) : 0;
  }

  async save(user: UserRecord): Promise<void> {
    if (!available()) throw new Error('IndexedDB is not available');
    await db.put(db.STORES.users, user);
  }

  async delete(id: ID): Promise<void> {
    if (!available()) return;
    await db.remove(db.STORES.users, id);
  }
}

const settingsKey = (userId: ID) => `user:${userId}`;

export class IndexedDbPreferencesRepository implements PreferencesRepository {
  async load(userId: ID): Promise<Partial<AppSettings>> {
    if (!available()) return {};
    return (await db.get<AppSettings>(db.STORES.settings, settingsKey(userId))) ?? {};
  }

  async save(userId: ID, settings: AppSettings): Promise<void> {
    if (!available()) return;
    await db.put(db.STORES.settings, settings, settingsKey(userId));
  }

  async delete(userId: ID): Promise<void> {
    if (!available()) return;
    await db.remove(db.STORES.settings, settingsKey(userId));
  }
}
