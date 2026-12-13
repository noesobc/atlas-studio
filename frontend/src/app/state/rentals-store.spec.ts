import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { addDays, type Rental, type Trip } from '@atlas/domain';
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

type Op = ReturnType<typeof tripChanges>[number];

describe('store car rentals', () => {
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
    const sample = buildSeedTrips().find((t) => t.name.startsWith('Moldova'))!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    trip = store.tripById(sample.id)!;
    store.selectTrip(trip.id);
  });

  const draft = (over: Partial<Rental> = {}): Omit<Rental, 'id'> => ({
    destinationId: store.activeScenario()!.destinations[0].id,
    name: 'Small car',
    pickupDate: trip.startDate,
    pickupTime: '10:00',
    dropoffDate: addDays(trip.startDate, 2),
    dropoffTime: '10:00',
    price: { amount: 40, currency: 'EUR' },
    ...over,
  });

  it('saves a rental with the zones of its stop and its price in the trip currency', async () => {
    const id = store.saveRental(draft({ price: { amount: 200, currency: 'RON' } }));
    const saved = store.activeScenario()!.rentals.find((r) => r.id === id)!;
    expect(saved.pickupZone).toBe('Europe/Chisinau');
    expect(saved.price.currency).toBe(trip.currency);
    expect(saved.priceOriginal).toMatchObject({ amount: 200, currency: 'RON' });

    // Editing keeps the rate of a price that did not change.
    store.saveRental({ ...saved, name: 'Bigger car', price: { amount: 200, currency: 'RON' }, priceOriginal: undefined });
    expect(store.activeScenario()!.rentals.find((r) => r.id === id)).toMatchObject({ name: 'Bigger car', price: saved.price });

    await TestBed.inject(TripSync).whenIdle();
    const stored = (await db.get<Trip>(db.STORES.trips, trip.id))!;
    expect(stored.scenarios.find((s) => s.id === trip.activeScenarioId)!.rentals.some((r) => r.id === id)).toBe(true);
  });

  it('saves a new rental before its booking, and refuses to delete it while booked', async () => {
    const before = store.currentTrip()!;
    const id = store.saveRental(draft());
    store.reserve({ targetType: 'rental', targetId: id, provider: 'Rent a Car', amount: { amount: 80, currency: 'EUR' }, payments: [] });
    const after = store.currentTrip()!;
    // The rental travels in the scenario; its booking waits for a second save of the trip.
    const ops = tripChanges(before, after);
    expect(ops.map((op) => op.type)).toEqual(['saveTrip', 'saveScenario', 'saveTrip']);
    expect((ops[0] as Extract<Op, { type: 'saveTrip' }>).trip.reservations.some((r) => r.targetId === id)).toBe(false);
    expect((ops[1] as Extract<Op, { type: 'saveScenario' }>).scenario.rentals.some((r) => r.id === id)).toBe(true);
    expect((ops[2] as Extract<Op, { type: 'saveTrip' }>).trip.reservations.some((r) => r.targetId === id && r.targetType === 'rental')).toBe(true);
    await TestBed.inject(TripSync).whenIdle();

    expect(store.removeRental(id)).toBe(false);
    expect(store.activeScenario()!.rentals.some((r) => r.id === id)).toBe(true);
    expect(store.removeRental(id, { removeReservation: true })).toBe(true);
    expect(store.activeScenario()!.rentals.some((r) => r.id === id)).toBe(false);
    expect(store.currentTrip()!.reservations.some((r) => r.targetId === id)).toBe(false);
  });

  it('compares a rental in the same save as the rental itself', async () => {
    const before = store.currentTrip()!;
    const id = store.saveRental(draft());
    const groupId = store.createAlternativeGroup('rental', id, 'Car rental')!;
    const group = store.activeScenario()!.alternativeGroups.find((g) => g.id === groupId)!;
    expect(group.alternatives[0]).toMatchObject({ title: 'Small car', price: { amount: 40, currency: 'EUR' } });
    const ops = tripChanges(before, store.currentTrip()!);
    expect(ops.map((op) => op.type)).toEqual(['saveTrip', 'saveScenario']);
    expect((ops[1] as Extract<Op, { type: 'saveScenario' }>).scenario.alternativeGroups.some((g) => g.id === groupId)).toBe(true);
    await TestBed.inject(TripSync).whenIdle();
  });

  it('converts a booked car journey into a rental: the booking moves, then the journey is deleted', async () => {
    const planId = store.saveItem(
      { type: 'transport', transportMode: 'car', title: 'Car hire', date: trip.startDate, startTime: '09:00', cost: { amount: 35, currency: 'EUR' }, quantity: 3 },
      { provider: 'Rent a Car', amount: { amount: 105, currency: 'EUR' }, payments: [{ concept: 'Deposit', amount: { amount: 50, currency: 'EUR' }, paid: true }] },
    );
    await TestBed.inject(TripSync).whenIdle();
    const before = store.currentTrip()!;
    const booking = before.reservations.find((r) => r.targetId === planId)!;

    const rentalId = store.convertItemToRental(planId, draft({ priceMode: 'total', price: { amount: 105, currency: 'EUR' } }));
    const after = store.currentTrip()!;
    expect(store.activeScenario()!.items.some((i) => i.id === planId)).toBe(false);
    expect(after.reservations.find((r) => r.id === booking.id)).toMatchObject({ targetType: 'rental', targetId: rentalId });
    expect(tripChanges(before, after).map((op) => op.type)).toEqual(['saveTrip', 'saveScenario', 'saveTrip', 'deletePlan']);

    await TestBed.inject(TripSync).whenIdle();
    const stored = (await db.get<Trip>(db.STORES.trips, trip.id))!;
    expect(stored.reservations.find((r) => r.id === booking.id)).toMatchObject({ targetType: 'rental', targetId: rentalId });
    expect(stored.payments.filter((p) => p.reservationId === booking.id)).toHaveLength(1);
  });

  it('edits a booking in place from the form: keeps its id, the ids and paid dates of its payments, and removes it with null', async () => {
    const id = store.saveRental(draft());
    store.saveBooking('rental', id, { provider: 'Rent a Car', amount: { amount: 80, currency: 'EUR' }, payments: [{ concept: 'Deposit', amount: { amount: 30, currency: 'EUR' }, paid: true }] });
    const booking = store.reservationFor(id)!;
    const deposit = store.currentTrip()!.payments.find((p) => p.reservationId === booking.id)!;
    expect(booking).toMatchObject({ targetType: 'rental', targetId: id, provider: 'Rent a Car' });
    expect(deposit.paidAt).toBeDefined();

    store.saveBooking('rental', id, {
      provider: 'Sixt',
      confirmationCode: 'SX-1',
      amount: { amount: 90, currency: 'EUR' },
      payments: [
        { id: deposit.id, concept: 'Deposit', amount: { amount: 30, currency: 'EUR' }, paid: true },
        { concept: 'At the desk', amount: { amount: 60, currency: 'EUR' }, paid: false },
      ],
    });
    const edited = store.reservationFor(id)!;
    expect(edited).toMatchObject({ id: booking.id, provider: 'Sixt', confirmationCode: 'SX-1', amount: { amount: 90, currency: 'EUR' } });
    const payments = store.currentTrip()!.payments.filter((p) => p.reservationId === booking.id);
    expect(payments).toHaveLength(2);
    expect(payments.find((p) => p.id === deposit.id)!.paidAt).toBe(deposit.paidAt);
    expect(payments.find((p) => p.concept === 'At the desk')!.paidAt).toBeUndefined();

    store.saveBooking('rental', id, null);
    expect(store.reservationFor(id)).toBeUndefined();
    expect(store.currentTrip()!.payments.some((p) => p.reservationId === booking.id)).toBe(false);
    await TestBed.inject(TripSync).whenIdle();
  });
});
