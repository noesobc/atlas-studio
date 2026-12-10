import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { addDays, type Stay, type Trip } from '@atlas/domain';
import en from '../../assets/i18n/en.json';
import { AuthService } from '../core/auth/auth.service';
import { LocalAuthService } from '../core/auth/local-auth.service';
import * as db from '../data/indexed-db';
import { provideIndexedDbRepositories } from '../data/provide-repositories';
import { buildSeedTrips } from '../data/seed';
import { AtlasStore } from './atlas.store';
import { TripSync, tripChanges } from './trip-sync';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

/** The rules the API also enforces: bookings only go with an explicit choice. */
describe('store booking rules', () => {
  let store: AtlasStore;
  let trip: Trip;

  beforeEach(async () => {
    await db.closeDb();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('atlas-studio');
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
      providers: [provideIndexedDbRepositories(), { provide: AuthService, useClass: LocalAuthService }],
    });
    const auth = TestBed.inject(AuthService);
    store = TestBed.inject(AtlasStore);
    const user = await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    // A sample trip with a booked flight chosen among compared options.
    const sample = buildSeedTrips().find((t) => t.reservations.some((r) => r.alternativeId))!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    trip = store.tripById(sample.id)!;
  });

  it('deletes a trip with bookings only after the user confirmed it', async () => {
    expect(trip.reservations.length).toBeGreaterThan(0);
    expect(store.deleteTrip(trip.id)).toBe(false);
    expect(store.tripById(trip.id)).toBeDefined();

    expect(store.deleteTrip(trip.id, { removeReservations: true })).toBe(true);
    await TestBed.inject(TripSync).whenIdle();
    expect(store.tripById(trip.id)).toBeUndefined();
    expect(await db.get(db.STORES.trips, trip.id)).toBeUndefined();
  });

  it('creates a plan already booked, with its payments, in one change written in order', async () => {
    store.selectTrip(trip.id);
    const before = store.currentTrip()!;
    const id = store.saveItem(
      { type: 'activity', title: 'Boat tour', cost: { amount: 50, currency: 'EUR' }, quantity: 2 },
      {
        provider: 'Boats SA',
        confirmationCode: 'B-42',
        amount: { amount: 100, currency: 'EUR' },
        payments: [
          { concept: 'Deposit', amount: { amount: 40, currency: 'EUR' }, paid: true },
          { concept: 'Balance', amount: { amount: 60, currency: 'EUR' }, dueDate: '2027-01-15', paid: false },
        ],
      },
    );
    const after = store.currentTrip()!;

    const booking = after.reservations.find((r) => r.targetId === id)!;
    expect(store.activeScenario()!.items.some((i) => i.id === id)).toBe(true);
    expect(booking).toMatchObject({ targetType: 'item', scenarioId: after.activeScenarioId, provider: 'Boats SA', confirmationCode: 'B-42', amount: { amount: 100, currency: 'EUR' } });
    expect(booking.alternativeId).toBeUndefined();
    const payments = after.payments.filter((p) => p.reservationId === booking.id);
    expect(payments.map((p) => [p.concept, p.amount.amount, p.dueDate, !!p.paidAt])).toEqual([
      ['Deposit', 40, undefined, true],
      ['Balance', 60, '2027-01-15', false],
    ]);
    expect(store.pending().some((p) => p.payment.id === payments[1].id)).toBe(true);

    // The trip without the new booking, the plan, the trip with it, then its payments.
    expect(tripChanges(before, after).map((op) => op.type)).toEqual(['saveTrip', 'savePlan', 'saveTrip', 'saveExpense', 'saveExpense']);
    await TestBed.inject(TripSync).whenIdle();
    const stored = (await db.get<Trip>(db.STORES.trips, trip.id))!;
    expect(stored.reservations.some((r) => r.id === booking.id)).toBe(true);
    expect(stored.payments.filter((p) => p.reservationId === booking.id)).toHaveLength(2);
  });

  it('books a compared plan with its chosen option', () => {
    const booking = trip.reservations.find((r) => r.alternativeId)!;
    store.selectTrip(trip.id);
    store.setActiveScenario(booking.scenarioId);
    const group = store.activeScenario()!.alternativeGroups.find((g) => g.targetId === booking.targetId)!;
    store.removeReservation(booking.id);

    store.reserve({ targetType: booking.targetType, targetId: booking.targetId, provider: 'Other agency', amount: booking.amount, payments: [] });
    expect(store.reservationFor(booking.targetId)?.alternativeId).toBe(group.selectedAlternativeId);
  });

  it('removes a comparison with a booked option only after the user confirmed it, with the booking record', () => {
    const booking = trip.reservations.find((r) => r.alternativeId)!;
    store.selectTrip(trip.id);
    store.setActiveScenario(booking.scenarioId);
    const group = store.activeScenario()!.alternativeGroups.find((g) => g.alternatives.some((a) => a.id === booking.alternativeId))!;

    expect(store.removeAlternativeGroup(group.id)).toBe(false);
    expect(store.activeScenario()!.alternativeGroups.some((g) => g.id === group.id)).toBe(true);

    expect(store.removeAlternativeGroup(group.id, { removeReservations: true })).toBe(true);
    const after = store.currentTrip()!;
    expect(after.scenarios.find((s) => s.id === booking.scenarioId)!.alternativeGroups.some((g) => g.id === group.id)).toBe(false);
    expect(after.reservations.some((r) => r.id === booking.id)).toBe(false);
    expect(after.payments.some((p) => p.reservationId === booking.id)).toBe(false);
  });

  describe('converting a plan into a stay', () => {
    const draft = (over: Partial<Stay> = {}): Omit<Stay, 'id'> => {
      const scenario = store.activeScenario()!;
      return { destinationId: scenario.destinations[0].id, name: 'Hotel from a plan', checkIn: trip.startDate, checkOut: addDays(trip.startDate, 2), nightlyRate: { amount: 300, currency: 'EUR' }, priceMode: 'total', rooms: 1, ...over };
    };

    it('moves the booking and its payments to the stay, saving the stay before the booking and deleting the plan last', async () => {
      store.selectTrip(trip.id);
      const planId = store.saveItem(
        { type: 'other', title: 'Hotel entered as Other', date: trip.startDate, cost: { amount: 150, currency: 'EUR' }, quantity: 2 },
        { provider: 'Hotels SA', amount: { amount: 300, currency: 'EUR' }, payments: [{ concept: 'Deposit', amount: { amount: 100, currency: 'EUR' }, paid: true }] },
      );
      await TestBed.inject(TripSync).whenIdle();
      const before = store.currentTrip()!;
      const booking = before.reservations.find((r) => r.targetId === planId)!;

      const stayId = store.convertItemToStay(planId, draft());
      const after = store.currentTrip()!;

      expect(store.activeScenario()!.items.some((i) => i.id === planId)).toBe(false);
      expect(store.activeScenario()!.stays.find((s) => s.id === stayId)).toMatchObject({ name: 'Hotel from a plan', priceMode: 'total', nightlyRate: { amount: 300, currency: 'EUR' } });
      expect(after.reservations.find((r) => r.id === booking.id)).toMatchObject({ targetType: 'stay', targetId: stayId });
      expect(after.payments.filter((p) => p.reservationId === booking.id)).toHaveLength(1);

      // The booking keeps its old target in the first save (never dropped with its payments),
      // the stay is saved, the booking moves, and only then is the plan deleted.
      const ops = tripChanges(before, after);
      expect(ops.map((op) => op.type)).toEqual(['saveTrip', 'saveScenario', 'saveTrip', 'deletePlan']);
      const first = ops[0] as Extract<(typeof ops)[number], { type: 'saveTrip' }>;
      expect(first.trip.reservations.find((r) => r.id === booking.id)).toMatchObject({ targetType: 'item', targetId: planId });

      await TestBed.inject(TripSync).whenIdle();
      const stored = (await db.get<Trip>(db.STORES.trips, trip.id))!;
      expect(stored.reservations.find((r) => r.id === booking.id)).toMatchObject({ targetType: 'stay', targetId: stayId });
      expect(stored.payments.filter((p) => p.reservationId === booking.id)).toHaveLength(1);
    });

    it('drops the comparison of a compared plan, and the option from its booking', () => {
      const booking = trip.reservations.find((r) => r.alternativeId && r.targetType === 'item')!;
      store.selectTrip(trip.id);
      store.setActiveScenario(booking.scenarioId);
      const before = store.currentTrip()!;
      const stayId = store.convertItemToStay(booking.targetId, draft());
      const after = store.currentTrip()!;
      expect(store.activeScenario()!.alternativeGroups.some((g) => g.targetId === booking.targetId)).toBe(false);
      expect(after.reservations.find((r) => r.id === booking.id)).toMatchObject({ targetType: 'stay', targetId: stayId, alternativeId: undefined });
      const first = tripChanges(before, after)[0] as Extract<ReturnType<typeof tripChanges>[number], { type: 'saveTrip' }>;
      expect(first.trip.reservations.find((r) => r.id === booking.id)).toMatchObject({ targetType: 'item', targetId: booking.targetId, alternativeId: undefined });
    });
  });

});
