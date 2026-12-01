import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { currenciesInUse, currencyName, currencySymbol, DEFAULT_RATES, formatMoney, isBuiltInCurrency, isCurrencyCode, type Trip } from '@atlas/domain';
import en from '../../assets/i18n/en.json';
import es from '../../assets/i18n/es.json';
import ro from '../../assets/i18n/ro.json';
import { AuthService } from '../core/auth/auth.service';
import { LocalAuthService } from '../core/auth/local-auth.service';
import { Language, setActiveLanguage } from '../core/i18n/locale';
import * as db from '../data/indexed-db';
import { provideIndexedDbRepositories } from '../data/provide-repositories';
import { buildSeedTrips } from '../data/seed';
import { AtlasStore } from './atlas.store';
import { TripSync } from './trip-sync';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

describe('ISO 4217 currencies in @atlas/domain', () => {
  it('accepts any ISO 4217 code and nothing else', () => {
    for (const code of ['EUR', 'RON', 'KRW', 'BRL', 'MDL']) expect(isCurrencyCode(code), code).toBe(true);
    for (const code of ['ABC', 'ron', 'Ron', 'EURO', 'EU', '', ' RON', 42, null, undefined]) expect(isCurrencyCode(code), String(code)).toBe(false);
  });

  it('names and symbols come from Intl in each language', () => {
    expect(currencyName('RON', 'en-US')).toBe('Romanian Leu');
    expect(currencyName('RON', 'es-ES')).toBe('leu rumano');
    expect(currencyName('RON', 'ro-RO')).toBe('leu românesc');
    expect(currencySymbol('RON', 'ro-RO')).toBe('lei');
    expect(currencySymbol('KRW', 'en-US')).toBe('₩');
  });

  it('knows the built-in currencies apart from the added ones', () => {
    expect(isBuiltInCurrency('EUR')).toBe(true);
    expect(isBuiltInCurrency('MDL')).toBe(true);
    expect(isBuiltInCurrency('RON')).toBe(false);
  });

  it('formats added currencies, with decimals only when they have minor units', () => {
    // Intl separates the code with a no-break space.
    expect(formatMoney(1234.5, 'RON', { decimals: true }).replace(/\s/g, ' ')).toBe('RON 1,234.50');
    expect(formatMoney(1234.5, 'KRW', { decimals: true })).toBe('₩1,235');
    expect(formatMoney(1234.5, 'JPY', { decimals: true })).toBe('¥1,235');
  });

  it('finds every currency a trip uses: trip, plans, stays, options, bookings and payments', () => {
    const trip = buildSeedTrips().find((t) => t.name === 'Amalfi Coast')!;
    expect([...currenciesInUse([trip])]).toEqual(['EUR']);
    const scenario = trip.scenarios[0];
    const priced: Trip = {
      ...trip,
      scenarios: [
        {
          ...scenario,
          items: scenario.items.map((i, n) => (n === 0 ? { ...i, cost: { ...i.cost, currency: 'RON' } } : i)),
          stays: scenario.stays.map((s, n) => (n === 0 ? { ...s, nightlyRate: { ...s.nightlyRate, currency: 'CZK' } } : s)),
        },
      ],
      payments: trip.payments.map((p, n) => (n === 0 ? { ...p, amount: { ...p.amount, currency: 'HUF' } } : p)),
    };
    expect([...currenciesInUse([priced])].sort()).toEqual(['CZK', 'EUR', 'HUF', 'RON']);
  });
});

describe('store: currencies the user adds', () => {
  let store: AtlasStore;
  let transloco: TranslocoService;
  let userId: string;
  const use = (lang: Language) => {
    transloco.setActiveLang(lang);
    setActiveLanguage(lang);
  };

  beforeEach(async () => {
    await db.closeDb();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('atlas-studio');
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en, es, ro }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' }, preloadLangs: true })],
      providers: [provideIndexedDbRepositories(), { provide: AuthService, useClass: LocalAuthService }],
    });
    transloco = TestBed.inject(TranslocoService);
    use('en');
    const auth = TestBed.inject(AuthService);
    store = TestBed.inject(AtlasStore);
    const user = await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    userId = user.id;
    const sample = buildSeedTrips().find((t) => t.name === 'Amalfi Coast')!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    store.selectTrip(sample.id);
  });
  afterEach(() => use('en'));

  it('adds any ISO 4217 currency with its rate, offers it in the forms and saves it', async () => {
    expect(store.addCurrency('ron', 4.97)).toBe('added');
    expect(store.rates()['RON']).toBe(4.97);
    expect(store.customCurrencies()).toEqual(['RON']);
    const option = store.currencyOptions().find((c) => c.code === 'RON')!;
    expect(option).toEqual({ code: 'RON', symbol: 'lei', name: 'Romanian Leu', custom: true });
    // Built-in ones first, in their order; added ones after.
    expect(store.currencyOptions().map((c) => c.code).slice(0, 8)).toEqual(Object.keys(DEFAULT_RATES));

    // The name follows the language.
    use('es');
    expect(store.currencyOptions().find((c) => c.code === 'RON')!.name).toBe('leu rumano');

    await TestBed.inject(TripSync).whenIdle();
    const saved = await db.get<{ rates: Record<string, number> }>(db.STORES.settings, `user:${userId}`);
    expect(saved?.rates['RON']).toBe(4.97);
  });

  it('refuses codes that are not ISO 4217, duplicates and rates that are not positive', () => {
    expect(store.addCurrency('ABC', 2)).toBe('invalidCode');
    expect(store.addCurrency('EURO', 2)).toBe('invalidCode');
    expect(store.addCurrency('USD', 2)).toBe('exists');
    expect(store.addCurrency('RON', 0)).toBe('invalidRate');
    expect(store.addCurrency('RON', Number.NaN)).toBe('invalidRate');
    expect(store.addCurrency('RON', 4.97)).toBe('added');
    expect(store.addCurrency('RON', 5)).toBe('exists');
    expect(store.customCurrencies()).toEqual(['RON']);
  });

  it('changes the rate, and removes a currency only while nothing uses it', () => {
    store.addCurrency('RON', 4.97);
    store.setRate('RON', 5.02);
    expect(store.rates()['RON']).toBe(5.02);

    // A plan priced in RON keeps it.
    const item = store.activeScenario()!.items[0];
    store.saveItem({ ...item, cost: { amount: 100, currency: 'RON' } });
    expect(store.usedCurrencies().has('RON')).toBe(true);
    expect(store.removeCurrency('RON')).toBe('inUse');
    expect(store.rates()['RON']).toBe(5.02);

    // Also when it is another trip that uses it.
    store.saveItem({ ...item, cost: { amount: 100, currency: 'EUR' } });
    const other = store.trips().find((t) => t.id !== store.currentTrip()!.id);
    if (other) {
      store.selectTrip(other.id);
      store.updateTripInfo(other.id, { currency: 'RON' });
      store.selectTrip(store.trips().find((t) => t.name === 'Amalfi Coast')!.id);
      expect(store.removeCurrency('RON')).toBe('inUse');
      store.updateTripInfo(other.id, { currency: 'EUR' });
    }

    expect(store.removeCurrency('RON')).toBe('removed');
    expect('RON' in store.rates()).toBe(false);
    expect(store.currencyOptions().some((c) => c.code === 'RON')).toBe(false);
    // Built-in currencies always stay.
    expect(store.removeCurrency('USD')).toBe('builtIn');
    expect(store.removeCurrency('CZK')).toBe('unknown');
  });
});
