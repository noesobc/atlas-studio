import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import en from '../../assets/i18n/en.json';
import { AuthService } from '../core/auth/auth.service';
import { LocalAuthService } from '../core/auth/local-auth.service';
import type { ItineraryItem, Payment, Trip } from '@atlas/domain';
import { AtlasStore } from '../state/atlas.store';
import { tripChanges, TripSync, WriteOp } from '../state/trip-sync';
import { closeDb } from './indexed-db';
import {
  IndexedDbExpensesRepository,
  IndexedDbPlansRepository,
  IndexedDbScenariosRepository,
  IndexedDbTripsRepository,
  TripNotFoundError,
} from './indexed-db.repositories';
import { provideIndexedDbRepositories } from './provide-repositories';
import { ScenarioRecord, tripRecord, TripRecord, TripsRepository } from './repositories';
import { buildSeedTrips } from './seed';

async function freshDatabase(): Promise<void> {
  await closeDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('atlas-studio');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  localStorage.clear();
}

/** A sample trip with several scenarios, plans and expenses, owned by `ownerId`. */
function sample(ownerId = 'usr-1'): Trip {
  const trip = buildSeedTrips()[0];
  return { ...trip, ownerId };
}

const plan = (id: string, title = id): ItineraryItem => ({ id, type: 'activity', title, cost: { amount: 10, currency: 'EUR' }, quantity: 1 });

function configure(providers: unknown[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
    providers: [provideIndexedDbRepositories(), { provide: AuthService, useClass: LocalAuthService }, ...(providers as never[])],
  });
}

describe('IndexedDB repositories', () => {
  beforeEach(async () => {
    await freshDatabase();
    configure();
  });

  it('store trips, scenarios, plans and expenses separately and assemble them back', async () => {
    const trip = sample();
    for (const op of tripChanges(null, trip)) await send(op);
    const loaded = await TestBed.inject(TripSync).loadTrips('usr-1');
    expect(loaded).toEqual([trip]);
    expect(await new IndexedDbTripsRepository().list('someone-else')).toEqual([]);
  });

  it('keep the nested resources when their parent is saved again', async () => {
    const trip = sample();
    for (const op of tripChanges(null, trip)) await send(op);
    const trips = new IndexedDbTripsRepository();
    const scenarios = new IndexedDbScenariosRepository();
    await trips.save({ ...tripRecord(trip), name: 'Renamed' });
    const scenario = (await scenarios.list(trip.id))[0];
    await scenarios.save(trip.id, { ...scenario, name: 'Plan A' });
    const [reloaded] = await TestBed.inject(TripSync).loadTrips('usr-1');
    expect(reloaded.name).toBe('Renamed');
    expect(reloaded.scenarios[0].name).toBe('Plan A');
    expect(reloaded.scenarios[0].items).toEqual(trip.scenarios[0].items);
    expect(reloaded.payments).toEqual(trip.payments);
  });

  it('create, update, reorder and delete plans and expenses', async () => {
    const trip: Trip = { ...sample(), scenarios: [{ ...sample().scenarios[0], items: [] }], payments: [] };
    for (const op of tripChanges(null, trip)) await send(op);
    const plans = new IndexedDbPlansRepository();
    const expenses = new IndexedDbExpensesRepository();
    const scenarioId = trip.scenarios[0].id;

    for (const id of ['a', 'b', 'c']) await plans.save(trip.id, scenarioId, plan(id));
    await plans.save(trip.id, scenarioId, plan('b', 'B (edited)'));
    await plans.reorder(trip.id, scenarioId, ['c', 'a', 'b']);
    await plans.delete(trip.id, scenarioId, 'a');
    expect((await plans.list(trip.id, scenarioId)).map((p) => p.title)).toEqual(['c', 'B (edited)']);

    const expense: Payment = { id: 'pay-1', reservationId: 'res-1', concept: 'Deposit', amount: { amount: 50, currency: 'EUR' } };
    await expenses.save(trip.id, expense);
    await expenses.save(trip.id, { ...expense, paidAt: '2027-01-01' });
    expect(await expenses.list(trip.id)).toEqual([{ ...expense, paidAt: '2027-01-01' }]);
    await expenses.delete(trip.id, 'pay-1');
    expect(await expenses.list(trip.id)).toEqual([]);
  });

  it('read a journey saved with the retired "transfer" mode as a car', async () => {
    const trip: Trip = { ...sample(), scenarios: [{ ...sample().scenarios[0], items: [] }], payments: [] };
    for (const op of tripChanges(null, trip)) await send(op);
    const plans = new IndexedDbPlansRepository();
    const scenarioId = trip.scenarios[0].id;
    const taxi = { ...plan('taxi', 'Taxi to the hotel'), type: 'transport', transportMode: 'transfer' } as unknown as ItineraryItem;
    await plans.save(trip.id, scenarioId, taxi);
    expect((await plans.list(trip.id, scenarioId)).map((p) => p.transportMode)).toEqual(['car']);
  });

  it('refuse writes into a trip that does not exist', async () => {
    await expect(new IndexedDbPlansRepository().save('missing', 'scn', plan('x'))).rejects.toBeInstanceOf(TripNotFoundError);
    const scenario = { id: 'scn', name: 'x' } as ScenarioRecord;
    await expect(new IndexedDbScenariosRepository().save('missing', scenario)).rejects.toBeInstanceOf(TripNotFoundError);
  });
});

describe('tripChanges', () => {
  const trip = sample();
  const scenario = trip.scenarios[0];
  const withScenario = (fn: (s: typeof scenario) => typeof scenario): Trip => ({
    ...trip,
    updatedAt: 'later',
    scenarios: trip.scenarios.map((s) => (s === scenario ? fn(s) : s)),
  });
  const types = (ops: WriteOp[]) => ops.map((o) => o.type);

  it('writes nothing when nothing changed', () => {
    expect(tripChanges(trip, trip)).toEqual([]);
  });

  it('creates everything for a new trip and deletes the whole trip at once', () => {
    const create = tripChanges(null, trip);
    expect(trip.reservations.length).toBeGreaterThan(0);
    // The trip goes first without bookings (their plans and stays are not stored yet), and again at the end with them.
    expect(create[0]).toEqual({ type: 'saveTrip', trip: { ...tripRecord(trip), reservations: [] } });
    const lastTripSave = create.map((o) => o.type).lastIndexOf('saveTrip');
    expect(create[lastTripSave]).toEqual({ type: 'saveTrip', trip: tripRecord(trip) });
    expect(create.findIndex((o) => o.type === 'saveExpense')).toBeGreaterThan(lastTripSave);
    expect(create.filter((o) => o.type === 'savePlan')).toHaveLength(trip.scenarios.reduce((n, s) => n + s.items.length, 0));
    expect(create.filter((o) => o.type === 'saveExpense')).toHaveLength(trip.payments.length);
    expect(tripChanges(trip, null)).toEqual([{ type: 'deleteTrip', tripId: trip.id, removeBookings: true }]);
    expect(tripChanges({ ...trip, reservations: [] }, null)).toEqual([{ type: 'deleteTrip', tripId: trip.id, removeBookings: false }]);
  });

  it('writes every record after what it points at', () => {
    const create = tripChanges(null, trip);
    const saved = new Set<string>();
    for (const op of create) {
      if (op.type === 'saveTrip') {
        for (const r of op.trip.reservations) expect(saved.has(r.targetId), `booking ${r.id} before ${r.targetId}`).toBe(true);
      } else if (op.type === 'saveScenario') {
        for (const s of op.scenario.stays) saved.add(s.id);
        for (const g of op.scenario.alternativeGroups) {
          if (g.kind !== 'stay') expect(saved.has(g.targetId), `comparison ${g.id} before plan ${g.targetId}`).toBe(true);
          for (const a of g.alternatives) saved.add(a.id);
        }
      } else if (op.type === 'savePlan') {
        saved.add(op.plan.id);
      }
    }
    // Each scenario with comparisons of plans is sent twice: before its plans without them, after with them.
    const scenarioSaves = create.filter((o) => o.type === 'saveScenario');
    const withPlanComparisons = trip.scenarios.filter((s) => s.alternativeGroups.some((g) => g.kind !== 'stay')).length;
    expect(scenarioSaves).toHaveLength(trip.scenarios.length + withPlanComparisons);
  });

  it('leaves out a scenario the repository already stored (a duplicate)', () => {
    const copy = { ...scenario, id: 'copy' };
    const after = { ...trip, updatedAt: 'later', activeScenarioId: 'copy', scenarios: [...trip.scenarios, copy] };
    expect(types(tripChanges(trip, after, 'copy'))).toEqual(['saveTrip']);
  });

  it('sends only the plan that changed', () => {
    const edited = { ...scenario.items[1], title: 'Changed' };
    const after = withScenario((s) => ({ ...s, items: s.items.map((i) => (i.id === edited.id ? edited : i)) }));
    expect(tripChanges(trip, after)).toEqual([
      { type: 'saveTrip', trip: tripRecord(after) },
      { type: 'savePlan', tripId: trip.id, scenarioId: scenario.id, plan: edited },
    ]);
  });

  it('deletes removed plans, scenarios and expenses, and sends a new order', () => {
    const removed = withScenario((s) => ({ ...s, items: s.items.slice(1) }));
    expect(types(tripChanges(trip, removed))).toEqual(['saveTrip', 'deletePlan']);

    const reordered = withScenario((s) => ({ ...s, items: [...s.items].reverse() }));
    const ops = tripChanges(trip, reordered);
    expect(types(ops)).toEqual(['saveTrip', 'reorderPlans']);

    const fewer: Trip = { ...trip, scenarios: trip.scenarios.slice(0, 1), payments: trip.payments.slice(1) };
    expect(types(tripChanges(trip, fewer)).sort()).toEqual(['deleteExpense', ...trip.scenarios.slice(1).map(() => 'deleteScenario')].sort());
  });

  it('saves a scenario when its own fields change, without resending its plans', () => {
    const renamed = withScenario((s) => ({ ...s, name: 'Renamed' }));
    expect(types(tripChanges(trip, renamed))).toEqual(['saveTrip', 'saveScenario']);
  });
});

describe('TripSync write queue', () => {
  beforeEach(async () => {
    await freshDatabase();
  });

  it('keeps failed writes, in order, until a retry succeeds', async () => {
    const real = new IndexedDbTripsRepository();
    let offline = true;
    const calls: string[] = [];
    const flaky: TripsRepository = {
      list: (owner) => real.list(owner),
      save: async (record: TripRecord) => {
        calls.push(record.name);
        if (offline) throw new Error('offline');
        return real.save(record);
      },
      delete: (id) => real.delete(id),
      deleteAllOf: (owner) => real.deleteAllOf(owner),
    };
    configure([{ provide: TripsRepository, useValue: flaky }]);
    const sync = TestBed.inject(TripSync);
    const trip: Trip = { ...sample(), scenarios: [], payments: [], reservations: [] };

    sync.saveTrip(null, trip);
    sync.saveTrip(trip, { ...trip, name: 'Second' });
    await sync.whenIdle();
    expect(sync.failed()).toBe(true);
    expect(calls).toEqual([trip.name]); // the second write waits behind the failed one

    offline = false;
    await sync.retry();
    expect(sync.failed()).toBe(false);
    expect(calls).toEqual([trip.name, trip.name, 'Second']);
    expect((await real.list('usr-1')).map((t) => t.name)).toEqual(['Second']);
  });
});

describe('store loading states', () => {
  beforeEach(async () => {
    await freshDatabase();
  });

  it('goes from loading to error, and to ready after a retry', async () => {
    const real = new IndexedDbTripsRepository();
    let failing = true;
    let release!: () => void;
    let gate = new Promise<void>((resolve) => (release = resolve));
    const slow: TripsRepository = {
      list: async (owner) => {
        await gate;
        if (failing) throw new Error('server down');
        return real.list(owner);
      },
      save: (r) => real.save(r),
      delete: (id) => real.delete(id),
      deleteAllOf: (owner) => real.deleteAllOf(owner),
    };
    configure([{ provide: TripsRepository, useValue: slow }]);
    const auth = TestBed.inject(AuthService);
    const store = TestBed.inject(AtlasStore);
    await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    TestBed.tick();
    expect(store.status()).toBe('loading');

    release();
    await store.whenLoaded();
    expect(store.status()).toBe('error');
    expect(store.trips()).toEqual([]);

    failing = false;
    gate = Promise.resolve();
    await store.reload();
    expect(store.status()).toBe('ready');
  });

  it('shows a save error with retry instead of losing the change', async () => {
    configure();
    const auth = TestBed.inject(AuthService);
    const store = TestBed.inject(AtlasStore);
    const sync = TestBed.inject(TripSync);
    await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    TestBed.tick();
    await store.whenLoaded();

    const trips = TestBed.inject(TripsRepository);
    const save = vi.spyOn(trips, 'save').mockRejectedValueOnce(new Error('offline'));
    store.createTrip({ name: 'Lisbon', country: 'Portugal', startDate: '2027-05-01', endDate: '2027-05-04', travelers: 2, currency: 'EUR', target: 0, route: [] });
    await sync.whenIdle();
    expect(store.saveFailed()).toBe(true);
    expect(store.trips().map((t) => t.name)).toEqual(['Lisbon']); // still on screen

    await store.retrySave();
    expect(store.saveFailed()).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
    expect((await trips.list(auth.user()!.id)).map((t) => t.name)).toEqual(['Lisbon']);
  });
});

/** Sends one write directly to the IndexedDB repositories. */
async function send(op: WriteOp): Promise<void> {
  const trips = new IndexedDbTripsRepository();
  const scenarios = new IndexedDbScenariosRepository();
  const plans = new IndexedDbPlansRepository();
  const expenses = new IndexedDbExpensesRepository();
  switch (op.type) {
    case 'saveTrip':
      return trips.save(op.trip);
    case 'saveScenario':
      return scenarios.save(op.tripId, op.scenario);
    case 'savePlan':
      return plans.save(op.tripId, op.scenarioId, op.plan);
    case 'saveExpense':
      return expenses.save(op.tripId, op.expense);
    default:
      throw new Error(`Unexpected ${op.type}`);
  }
}
