import 'fake-indexeddb/auto';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import type { ItineraryItem, Trip } from '@atlas/domain';
import en from '../../assets/i18n/en.json';
import { API_URL, apiInterceptor, TokenStore } from '../core/api/api';
import { AccountAuthService } from '../core/auth/account-auth.service';
import { AuthError, AuthService } from '../core/auth/auth.service';
import { LocalAuthService } from '../core/auth/local-auth.service';
import { LOCAL_AUTH } from '../core/auth/local-auth.token';
import { DEMO } from '../core/demo';
import { TripSync } from '../state/trip-sync';
import { provideApiRepositories } from './http.repositories';
import { closeDb } from './indexed-db';
import { IndexedDbUsersRepository } from './indexed-db.repositories';
import { provideIndexedDbRepositories } from './provide-repositories';
import { API_REPOSITORIES, LOCAL_REPOSITORIES, ScenarioRecord, tripRecord } from './repositories';

const API = 'http://api.test/api';
const DEMO_ACCOUNT = { name: 'Demo', email: 'demo@atlas.studio', password: 'atlas-demo' };
const user = { id: 'usr_ana', email: 'ana@example.com', name: 'Ana', createdAt: '2026-11-30T09:00:00.000Z' };

// The demo account is created with a real PBKDF2 hash (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

async function freshStorage(): Promise<void> {
  await closeDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('atlas-studio');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  localStorage.clear();
}

/** The app's wiring: API repositories and accounts, plus local storage and accounts for the demo. */
function configure(): { http: HttpTestingController; auth: AuthService } {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([apiInterceptor])),
      provideHttpClientTesting(),
      { provide: API_URL, useValue: API },
      provideApiRepositories(),
      provideIndexedDbRepositories(),
      { provide: LOCAL_AUTH, useFactory: () => new LocalAuthService(new IndexedDbUsersRepository()) },
      { provide: DEMO, useValue: { account: DEMO_ACCOUNT, install: async () => {}, sampleTrips: () => [] } },
      { provide: AuthService, useClass: AccountAuthService },
    ],
  });
  return { http: TestBed.inject(HttpTestingController), auth: TestBed.inject(AuthService) };
}

/** Signs Ana in through the API. */
async function signInToApi(http: HttpTestingController, auth: AuthService): Promise<void> {
  const pending = auth.login('Ana@Example.com', 'correct horse');
  http.expectOne({ method: 'POST', url: `${API}/auth/login` }).flush({ accessToken: 'token-1', tokenType: 'Bearer', expiresIn: '7d', user, reactivated: false });
  await pending;
}

describe('accounts: demo locally, everyone else on the API', () => {
  beforeEach(freshStorage);
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('signs a regular account in through the API and keeps its token', async () => {
    const { http, auth } = configure();
    await signInToApi(http, auth);
    expect(auth.user()).toEqual(user);
    expect(auth.storage()).toBe('api');
    expect(TestBed.inject(TokenStore).get()).toBe('token-1');
  });

  it('keeps the demo account local, without calling the API', async () => {
    const { auth } = configure();
    await TestBed.inject(LOCAL_AUTH).createAccount(DEMO_ACCOUNT);
    await auth.login(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password);
    expect(auth.user()?.email).toBe(DEMO_ACCOUNT.email);
    expect(auth.storage()).toBe('local');
  });

  it('restores an API session after a reload with the saved kind and token', async () => {
    const first = configure();
    await signInToApi(first.http, first.auth);

    const { http, auth } = configure();
    const init = auth.init();
    const me = http.expectOne(`${API}/auth/me`);
    expect(me.request.headers.get('Authorization')).toBe('Bearer token-1');
    me.flush(user);
    await init;
    expect(auth.user()).toEqual(user);
    expect(auth.storage()).toBe('api');
  });

  it('replaces the saved token with the one the API returns after a password change', async () => {
    const { http, auth } = configure();
    await signInToApi(http, auth);
    const change = auth.changePassword('correct horse', 'a new password');
    http.expectOne({ method: 'PUT', url: `${API}/users/me/password` }).flush({ accessToken: 'token-2', tokenType: 'Bearer', expiresIn: '7d' });
    await change;
    expect(TestBed.inject(TokenStore).get()).toBe('token-2');
  });

  it('turns API error codes into the errors the screens already translate', async () => {
    const { http, auth } = configure();
    const wrong = auth.login('ana@example.com', 'nope');
    http.expectOne(`${API}/auth/login`).flush({ statusCode: 401, code: 'invalidCredentials', message: '…' }, { status: 401, statusText: 'Unauthorized' });
    await expect(wrong).rejects.toEqual(new AuthError('invalidCredentials'));

    const limited = auth.login('ana@example.com', 'nope');
    http.expectOne(`${API}/auth/login`).flush({ statusCode: 429, code: 'tooManyAttempts', message: '…' }, { status: 429, statusText: 'Too Many Requests' });
    await expect(limited).rejects.toEqual(new AuthError('tooManyAttempts'));
    expect(en.auth.errors.tooManyAttempts).toBe('Too many attempts. Wait a minute and try again.');

    const down = auth.register({ name: 'Ana', email: 'ana@example.com', password: 'long enough' });
    http.expectOne(`${API}/auth/register`).error(new ProgressEvent('error'));
    await expect(down).rejects.toEqual(new AuthError('unavailable'));
  });

  it('signs out and goes to the sign-in screen when the API ends the session', async () => {
    const { http, auth } = configure();
    await signInToApi(http, auth);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const prefs = TestBed.inject(TripSync).loadPreferences(user.id);
    http.expectOne(`${API}/users/me/preferences`).flush({ statusCode: 401, code: 'notSignedIn', message: '…' }, { status: 401, statusText: 'Unauthorized' });
    await expect(prefs).rejects.toBeTruthy();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/login'], {}));
    expect(auth.user()).toBeNull();
    expect(TestBed.inject(TokenStore).get()).toBeNull();
  });

  it('only sends the token to the API', async () => {
    const { http, auth } = configure();
    await signInToApi(http, auth);
    TestBed.inject(API_REPOSITORIES); // HttpClient is ready
    const client = TestBed.inject((await import('@angular/common/http')).HttpClient);
    client.get('https://elsewhere.example/x').subscribe();
    expect(http.expectOne('https://elsewhere.example/x').request.headers.has('Authorization')).toBe(false);
  });
});

describe('HTTP repositories', () => {
  beforeEach(freshStorage);
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('send only the fields the API accepts, with amounts in cents', async () => {
    const { http } = configure();
    const repos = TestBed.inject(API_REPOSITORIES);
    const plan = {
      id: 'itm_1',
      type: 'activity',
      title: 'Tram 28',
      cost: { amount: 3.333, currency: 'EUR' },
      quantity: 2,
      location: { name: 'Lisbon', lat: 38.7, lng: -9.1, country: 'Portugal', label: 'Lisbon, Portugal' },
    } as unknown as ItineraryItem;
    const save = repos.plans.save('trp_1', 'scn_1', plan);
    const req = http.expectOne({ method: 'PUT', url: `${API}/trips/trp_1/scenarios/scn_1/plans/itm_1` });
    expect(JSON.parse(JSON.stringify(req.request.body))).toEqual({
      id: 'itm_1',
      type: 'activity',
      title: 'Tram 28',
      cost: { amount: 3.33, currency: 'EUR' },
      quantity: 2,
      location: { name: 'Lisbon', lat: 38.7, lng: -9.1 },
    });
    req.flush(plan);
    await save;
  });

  it('send the budget category of a general expense', async () => {
    const { http } = configure();
    const repos = TestBed.inject(API_REPOSITORIES);
    const tax: ItineraryItem = { id: 'itm_2', type: 'other', title: 'City tax', category: 'stay', cost: { amount: 4, currency: 'EUR' }, quantity: 6 };
    const save = repos.plans.save('trp_1', 'scn_1', tax);
    const req = http.expectOne({ method: 'PUT', url: `${API}/trips/trp_1/scenarios/scn_1/plans/itm_2` });
    expect(JSON.parse(JSON.stringify(req.request.body))).toEqual(tax);
    req.flush(tax);
    await save;
  });

  it('send the legs of a journey with stops, with plain places', async () => {
    const { http } = configure();
    const repos = TestBed.inject(API_REPOSITORIES);
    const madrid = { name: 'Madrid', lat: 40.4, lng: -3.7 };
    const zurich = { name: 'Zurich', lat: 47.46, lng: 8.56 };
    const tokyo = { name: 'Tokyo', lat: 35.77, lng: 140.39 };
    const segments = [
      { from: { ...madrid, extra: 1 } as typeof madrid, to: zurich, departDate: '2027-05-01', departTime: '05:55', arriveDate: '2027-05-01', arriveTime: '08:00', leaveAirport: true },
      { from: zurich, to: tokyo, departDate: '2027-05-01', departTime: '20:00', arriveDate: '2027-05-02', arriveTime: '15:45' },
    ];
    const flight: ItineraryItem = { id: 'itm_3', type: 'transport', title: 'Madrid → Tokyo', date: '2027-05-01', origin: madrid, location: tokyo, cost: { amount: 640, currency: 'EUR' }, quantity: 1, segments };
    const save = repos.plans.save('trp_1', 'scn_1', flight);
    const req = http.expectOne({ method: 'PUT', url: `${API}/trips/trp_1/scenarios/scn_1/plans/itm_3` });
    const body = JSON.parse(JSON.stringify(req.request.body));
    expect(body.segments).toEqual([{ ...segments[0], from: madrid }, segments[1]]);
    req.flush(flight);
    await save;
  });

  it('send the car rentals of a scenario, with plain places and a price mode', async () => {
    const { http } = configure();
    const repos = TestBed.inject(API_REPOSITORIES);
    const office = { name: 'Rental office', lat: 47.0236, lng: 28.8348 };
    const scenario: ScenarioRecord = {
      id: 'scn_2',
      name: 'Northern route',
      description: '',
      destinations: [],
      stays: [],
      rentals: [
        {
          id: 'rnt_1',
          name: 'Compact car',
          pickup: { ...office, country: 'Moldova' } as typeof office,
          pickupDate: '2027-05-16',
          pickupTime: '10:00',
          dropoffDate: '2027-05-20',
          price: { amount: 33.337, currency: 'EUR' },
          priceOriginal: { amount: 650, currency: 'MDL', rate: 19.5 },
        },
      ],
      alternativeGroups: [],
      createdAt: '2027-01-01T00:00:00.000Z',
    };
    const save = repos.scenarios.save('trp_1', scenario);
    const req = http.expectOne({ method: 'PUT', url: `${API}/trips/trp_1/scenarios/scn_2` });
    const body = JSON.parse(JSON.stringify(req.request.body));
    expect(body.rentals).toEqual([
      {
        id: 'rnt_1',
        name: 'Compact car',
        pickup: office,
        pickupDate: '2027-05-16',
        pickupTime: '10:00',
        dropoffDate: '2027-05-20',
        priceMode: 'day',
        price: { amount: 33.34, currency: 'EUR' },
        priceOriginal: { amount: 650, currency: 'MDL', rate: 19.5 },
      },
    ]);
    req.flush(scenario);
    await save;
  });

  it('confirm the deletion of bookings only when asked, and accept what is already gone', async () => {
    const { http } = configure();
    const repos = TestBed.inject(API_REPOSITORIES);
    const plain = repos.trips.delete('trp_1');
    expect(http.expectOne({ method: 'DELETE', url: `${API}/trips/trp_1` }).request.params.has('removeBookings')).toBe(false);
    const confirmed = repos.trips.delete('trp_2', { removeBookings: true });
    const req = http.expectOne((r) => r.url === `${API}/trips/trp_2`);
    expect(req.request.params.get('removeBookings')).toBe('true');
    req.flush({ statusCode: 404, code: 'tripNotFound', message: '…' }, { status: 404, statusText: 'Not Found' });
    await expect(confirmed).resolves.toBeUndefined();
    void plain;
  });

  it('duplicate a scenario with POST …/duplicate', async () => {
    const { http } = configure();
    const copy = TestBed.inject(API_REPOSITORIES).scenarios.duplicate('trp_1', 'scn_1', 'Main (copy)');
    const req = http.expectOne({ method: 'POST', url: `${API}/trips/trp_1/scenarios/scn_1/duplicate` });
    expect(req.request.body).toEqual({ name: 'Main (copy)' });
    req.flush({ id: 'scn_2', name: 'Main (copy)', items: [] });
    expect((await copy).id).toBe('scn_2');
  });
});

describe('pending writes keep their storage', () => {
  beforeEach(freshStorage);
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('a write that failed on the API is retried on the API after switching to the local demo account', async () => {
    const { http, auth } = configure();
    await signInToApi(http, auth);
    const sync = TestBed.inject(TripSync);
    const trip = { id: 'trp_1', name: 'Lisbon', ownerId: user.id, budget: { target: 0, categoryLimits: {} }, scenarios: [], payments: [], reservations: [], tasks: [] } as unknown as Trip;
    sync.saveTrip(null, trip);
    http.expectOne({ method: 'PUT', url: `${API}/trips/trp_1` }).flush('down', { status: 503, statusText: 'Unavailable' });
    await sync.whenIdle();
    expect(sync.failed()).toBe(true);

    await auth.logout();
    await TestBed.inject(LOCAL_AUTH).createAccount(DEMO_ACCOUNT);
    await auth.login(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password);
    expect(auth.storage()).toBe('local');

    const retry = sync.retry();
    const req = http.expectOne({ method: 'PUT', url: `${API}/trips/trp_1` });
    expect(req.request.body.id).toBe('trp_1');
    req.flush(tripRecord(trip));
    await retry;
    expect(await TestBed.inject(LOCAL_REPOSITORIES).trips.list(user.id)).toEqual([]);
  });
});
