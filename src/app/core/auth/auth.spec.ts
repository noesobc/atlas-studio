import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import en from '../../../assets/i18n/en.json';
import { environment as devEnvironment } from '../../../environments/environment.development';
import { environment as prodEnvironment } from '../../../environments/environment';
import { closeDb } from '../../data/indexed-db';
import * as db from '../../data/indexed-db';
import { TripRepository } from '../../data/trip.repository';
import { buildSeedTrips } from '../../data/seed';
import { AtlasStore } from '../../state/atlas.store';
import { AuthError, AuthService } from './auth.service';
import { LocalAuthService } from './local-auth.service';
import { hashPassword, PBKDF2_ITERATIONS, verifyPassword } from './password';

// PBKDF2 at 600,000 iterations takes a moment per hash.
vi.setConfig({ testTimeout: 60_000 });

async function freshDatabase(): Promise<void> {
  await closeDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('atlas-studio');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  localStorage.clear();
}

const alice = { name: 'Alice Example', email: 'Alice@Example.com', password: 'correct-horse' };
const bob = { name: 'Bob Example', email: 'bob@example.com', password: 'battery-staple' };

describe('password hashing (PBKDF2-SHA256)', () => {
  it('stores salt and parameters, never the password', async () => {
    const h = await hashPassword('secret-pass');
    expect(h).toMatchObject({ algorithm: 'PBKDF2-SHA256', iterations: PBKDF2_ITERATIONS });
    expect(atob(h.hash)).toHaveLength(32);
    expect(atob(h.salt)).toHaveLength(16);
    expect(JSON.stringify(h)).not.toContain('secret-pass');
  });

  it('verifies the right password only, with a different salt every time', async () => {
    const a = await hashPassword('secret-pass', 1000);
    const b = await hashPassword('secret-pass', 1000);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(await verifyPassword('secret-pass', a)).toBe(true);
    expect(await verifyPassword('Secret-pass', a)).toBe(false);
  });
});

describe('LocalAuthService', () => {
  beforeEach(freshDatabase);

  it('registers, signs in and keeps only a hash', async () => {
    const auth = new LocalAuthService();
    expect(await auth.hasAccounts()).toBe(false);
    const user = await auth.register(alice);
    expect(user).toMatchObject({ name: 'Alice Example', email: 'alice@example.com' });
    expect(auth.user()?.id).toBe(user.id);
    expect(await auth.hasAccounts()).toBe(true);
    const stored = await db.get<Record<string, unknown>>(db.STORES.users, user.id);
    expect(JSON.stringify(stored)).not.toContain(alice.password);
    expect((stored!['password'] as { algorithm: string }).algorithm).toBe('PBKDF2-SHA256');
    expect(user).not.toHaveProperty('password');
  });

  it('refuses duplicate emails (any case), invalid emails and short passwords', async () => {
    const auth = new LocalAuthService();
    await auth.register(alice);
    await expect(auth.register({ ...bob, email: 'ALICE@example.com' })).rejects.toMatchObject({ code: 'emailTaken' });
    await expect(auth.register({ ...bob, email: 'not-an-email' })).rejects.toMatchObject({ code: 'invalidEmail' });
    await expect(auth.register({ ...bob, password: 'short' })).rejects.toMatchObject({ code: 'weakPassword' });
    await expect(auth.register({ ...bob, name: '  ' })).rejects.toMatchObject({ code: 'nameRequired' });
  });

  it('signs in with the right password and gives one error for any wrong credential', async () => {
    const auth = new LocalAuthService();
    await auth.register(alice);
    await auth.logout();
    expect(auth.user()).toBeNull();
    await expect(auth.login(alice.email, 'wrong-password')).rejects.toMatchObject({ code: 'invalidCredentials' });
    await expect(auth.login('nobody@example.com', alice.password)).rejects.toMatchObject({ code: 'invalidCredentials' });
    const { user, reactivated } = await auth.login(' ALICE@example.com ', alice.password);
    expect(auth.user()?.id).toBe(user.id);
    expect(reactivated).toBe(false);
  });

  it('restores the session on start and forgets it after logging out', async () => {
    const first = new LocalAuthService();
    const user = await first.register(alice);
    const restored = new LocalAuthService();
    await restored.init();
    expect(restored.user()?.id).toBe(user.id);
    await restored.logout();
    const afterLogout = new LocalAuthService();
    await afterLogout.init();
    expect(afterLogout.user()).toBeNull();
  });

  it('changes the password only with the current one', async () => {
    const auth = new LocalAuthService();
    await auth.register(alice);
    await expect(auth.changePassword('wrong-password', 'new-password-1')).rejects.toBeInstanceOf(AuthError);
    await expect(auth.changePassword(alice.password, 'short')).rejects.toMatchObject({ code: 'weakPassword' });
    await auth.changePassword(alice.password, 'new-password-1');
    await auth.logout();
    await expect(auth.login(alice.email, alice.password)).rejects.toMatchObject({ code: 'invalidCredentials' });
    await expect(auth.login(alice.email, 'new-password-1')).resolves.toBeTruthy();
  });

  it('deactivates until the next sign-in, which reactivates the account', async () => {
    const auth = new LocalAuthService();
    await auth.register(alice);
    await expect(auth.deactivate('wrong-password')).rejects.toMatchObject({ code: 'wrongPassword' });
    expect(auth.user()).not.toBeNull();
    await auth.deactivate(alice.password);
    expect(auth.user()).toBeNull();
    const restored = new LocalAuthService();
    await restored.init();
    expect(restored.user()).toBeNull(); // a deactivated account has no session
    const { reactivated } = await restored.login(alice.email, alice.password);
    expect(reactivated).toBe(true);
    await restored.logout();
    expect((await restored.login(alice.email, alice.password)).reactivated).toBe(false);
  });

  it('deletes the account with the password; its email can be used again', async () => {
    const auth = new LocalAuthService();
    const user = await auth.register(alice);
    await expect(auth.deleteAccount('wrong-password')).rejects.toMatchObject({ code: 'wrongPassword' });
    expect(await auth.deleteAccount(alice.password)).toBe(user.id);
    expect(auth.user()).toBeNull();
    expect(await auth.hasAccounts()).toBe(false);
    await expect(auth.login(alice.email, alice.password)).rejects.toMatchObject({ code: 'invalidCredentials' });
    await expect(auth.register(alice)).resolves.toBeTruthy();
  });

  it('updates name, email and avatar, keeping emails unique', async () => {
    const auth = new LocalAuthService();
    await auth.register(bob);
    await auth.logout();
    await auth.register(alice);
    await expect(auth.updateProfile({ email: 'bob@example.com' })).rejects.toMatchObject({ code: 'emailTaken' });
    const updated = await auth.updateProfile({ name: 'Alice B.', email: 'alice.b@example.com', avatar: 'data:image/webp;base64,AAAA' });
    expect(updated).toMatchObject({ name: 'Alice B.', email: 'alice.b@example.com', avatar: 'data:image/webp;base64,AAAA' });
    expect((await auth.updateProfile({ avatar: null })).avatar).toBeUndefined();
    await auth.logout();
    await expect(auth.login('alice.b@example.com', alice.password)).resolves.toBeTruthy();
  });
});

describe('trips belong to their user', () => {
  beforeEach(async () => {
    await freshDatabase();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
      providers: [{ provide: AuthService, useClass: LocalAuthService }],
    });
  });

  const draft = (name: string) => ({ name, country: 'Italy', startDate: '2027-05-01', endDate: '2027-05-05', travelers: 2, currency: 'EUR' as const, target: 0, route: [] });

  async function settle(store: AtlasStore): Promise<void> {
    TestBed.tick();
    await store.whenLoaded();
  }

  it('each user only sees and keeps their own trips', async () => {
    const auth = TestBed.inject(AuthService);
    const store = TestBed.inject(AtlasStore);

    await auth.register(alice);
    await settle(store);
    store.createTrip(draft('Alice in Rome'));
    expect(store.trips().map((t) => t.name)).toEqual(['Alice in Rome']);

    await auth.logout();
    await settle(store);
    expect(store.trips()).toEqual([]);

    await auth.register(bob);
    await settle(store);
    expect(store.trips()).toEqual([]);
    store.createTrip(draft('Bob in Porto'));

    await auth.logout();
    await auth.login(alice.email, alice.password);
    await settle(store);
    expect(store.trips().map((t) => t.name)).toEqual(['Alice in Rome']);

    // Storage agrees: each trip is tagged with its owner and queried per owner.
    const repo = TestBed.inject(TripRepository);
    const all = await repo.loadAllTrips();
    expect(all.map((t) => [t.name, t.ownerId === auth.user()!.id])).toEqual(expect.arrayContaining([['Alice in Rome', true], ['Bob in Porto', false]]));
    expect((await repo.loadTrips(auth.user()!.id)).map((t) => t.name)).toEqual(['Alice in Rome']);
  });

  it("deleting an account removes its trips and preferences, not other users' data", async () => {
    const auth = TestBed.inject(AuthService);
    const store = TestBed.inject(AtlasStore);
    const repo = TestBed.inject(TripRepository);
    await auth.register(bob);
    await settle(store);
    store.createTrip(draft('Bob in Porto'));
    await auth.logout();
    await auth.register(alice);
    await settle(store);
    store.createTrip(draft('Alice in Rome'));
    const aliceId = await auth.deleteAccount(alice.password);
    await repo.deleteUserData(aliceId);
    await settle(store);
    expect(store.trips()).toEqual([]);
    const left = await repo.loadAllTrips();
    expect(left.map((t) => t.name)).toEqual(['Bob in Porto']);
    expect(await repo.loadSettings(aliceId)).toEqual({});
  });

  it("does not delete another user's trip", async () => {
    const auth = TestBed.inject(AuthService);
    const store = TestBed.inject(AtlasStore);
    const repo = TestBed.inject(TripRepository);
    await auth.register(bob);
    await settle(store);
    const bobsTrip = store.createTrip(draft('Bob in Porto'));
    await auth.logout();
    await auth.register(alice);
    await settle(store);
    store.deleteTrip(bobsTrip.id);
    expect((await repo.loadAllTrips()).some((t) => t.id === bobsTrip.id)).toBe(true);
  });

  it('only the demo account can restore the sample trips', async () => {
    const demo = devEnvironment.demo!;
    const auth = TestBed.inject(AuthService);
    const store = TestBed.inject(AtlasStore);
    await demo.install(auth as LocalAuthService, TestBed.inject(TripRepository));

    await auth.register(alice);
    await settle(store);
    expect(store.isDemoUser()).toBe(false);
    await store.resetDemo();
    expect(store.trips()).toEqual([]); // nothing restored for a normal account

    await auth.logout();
    await auth.login(demo.account.email.toUpperCase(), demo.account.password);
    await settle(store);
    expect(store.isDemoUser()).toBe(true);
    store.deleteTrip(store.trips()[0].id);
    await store.resetDemo();
    expect(store.trips().length).toBe(buildSeedTrips().length);
  });
});

describe('demo data', () => {
  beforeEach(freshDatabase);

  it('exists only in the development environment', () => {
    // Tests build with the development file replacement, so the production file is checked as source:
    // it must not import the demo module or the sample data (that keeps them out of the bundle;
    // `npm run check:prod-bundle` verifies the built output too).
    const prodSource = readFileSync(join(process.cwd(), 'src/environments/environment.ts'), 'utf8');
    expect(prodSource).toMatch(/production:\s*true/);
    expect(prodSource).toMatch(/demo:\s*undefined/);
    expect(prodSource).not.toMatch(/^import (?!type)[^;]*(data\/demo|data\/seed)/m);
    expect(devEnvironment.production).toBe(false);
    expect(devEnvironment.demo?.account.email).toBe('demo@atlas.studio');
    // What the app sees in this (development-like) build.
    expect(prodEnvironment.demo).toBe(devEnvironment.demo);
  });

  it('creates the demo user, claims trips saved before accounts and seeds only once', async () => {
    const demo = devEnvironment.demo!;
    const auth = new LocalAuthService();
    const repo = new TripRepository();
    const legacy = { ...buildSeedTrips()[1], id: 'legacy-trip', ownerId: undefined, name: 'Old trip' };
    await repo.saveTrip(legacy);

    await demo.install(auth, repo);
    const user = (await auth.findUser(demo.account.email))!;
    expect(user).toBeTruthy();
    const owned = await repo.loadTrips(user.id);
    expect(owned.map((t) => t.id)).toEqual(['legacy-trip']); // claimed; no samples added on top

    // A fresh install with no old data gets the sample trips once.
    await freshDatabase();
    await demo.install(auth, repo);
    const fresh = (await auth.findUser(demo.account.email))!;
    const samples = await repo.loadTrips(fresh.id);
    expect(samples.length).toBe(buildSeedTrips().length);
    await repo.deleteTripsOf(fresh.id);
    await demo.install(auth, repo);
    expect(await repo.loadTrips(fresh.id)).toEqual([]); // deleting them is respected
  });

  it('keeps the demo credentials working even if the password was changed', async () => {
    const demo = devEnvironment.demo!;
    const auth = new LocalAuthService();
    const repo = new TripRepository();
    await demo.install(auth, repo);
    await auth.login(demo.account.email, demo.account.password);
    await auth.changePassword(demo.account.password, 'something-else');
    await auth.logout();
    await demo.install(auth, repo);
    await expect(auth.login(demo.account.email, demo.account.password)).resolves.toBeTruthy();
  });
});
