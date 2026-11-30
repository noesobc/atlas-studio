import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import type { Trip } from '@atlas/domain';
import en from '../../assets/i18n/en.json';
import { AuthService } from '../core/auth/auth.service';
import { LocalAuthService } from '../core/auth/local-auth.service';
import * as db from '../data/indexed-db';
import { provideIndexedDbRepositories } from '../data/provide-repositories';
import { buildSeedTrips } from '../data/seed';
import { AtlasStore } from './atlas.store';
import { TripSync } from './trip-sync';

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
});
