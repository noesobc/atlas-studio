import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { overlappingStays, Stay, stayOverlapMessage } from '@atlas/domain';
import en from '../assets/i18n/en.json';
import es from '../assets/i18n/es.json';
import ro from '../assets/i18n/ro.json';
import { AuthService } from './core/auth/auth.service';
import { LocalAuthService } from './core/auth/local-auth.service';
import { Language, setActiveLanguage } from './core/i18n/locale';
import * as db from './data/indexed-db';
import { provideIndexedDbRepositories } from './data/provide-repositories';
import { buildSeedTrips } from './data/seed';
import { BudgetPage } from './features/budget/budget.page';
import { ItineraryPanelComponent } from './features/studio/itinerary-panel.component';
import { StudioState } from './features/studio/studio-state';
import { AtlasStore } from './state/atlas.store';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

const use = (lang: Language) => {
  TestBed.inject(TranslocoService).setActiveLang(lang);
  setActiveLanguage(lang);
};

const stay = (id: string, checkIn: string, checkOut: string): Stay => ({
  id,
  destinationId: 'd',
  name: id,
  checkIn,
  checkOut,
  nightlyRate: { amount: 100, currency: 'EUR' },
});

describe('overlapping stays', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en, es, ro }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' }, preloadLangs: true })],
    });
  });
  afterEach(() => use('en'));

  it('finds stays that share a night, with the nights they share', () => {
    const a = stay('A', '2027-05-14', '2027-05-18');
    const b = stay('B', '2027-05-16', '2027-05-20');
    expect(overlappingStays({ stays: [b, a] })).toEqual([{ first: a, second: b, from: '2027-05-16', to: '2027-05-18', nights: 2 }]);
  });

  it('does not count a check-out on the day of the next check-in', () => {
    expect(overlappingStays({ stays: [stay('A', '2027-05-14', '2027-05-18'), stay('B', '2027-05-18', '2027-05-21')] })).toEqual([]);
  });

  it('finds a stay inside another, and every pair of three on the same night', () => {
    const long = stay('long', '2027-05-14', '2027-05-21');
    const inside = stay('inside', '2027-05-16', '2027-05-17');
    const third = stay('third', '2027-05-16', '2027-05-18');
    const found = overlappingStays({ stays: [long, inside, third] });
    expect(found.map((o) => `${o.first.id}+${o.second.id}:${o.nights}`)).toEqual(['long+inside:1', 'long+third:2', 'inside+third:1']);
  });

  it('ignores stays without nights', () => {
    expect(overlappingStays({ stays: [stay('A', '2027-05-14', '2027-05-18'), stay('B', '2027-05-16', '2027-05-16')] })).toEqual([]);
  });

  it('says which stays share which nights', () => {
    const a = { ...stay('a', '2027-05-14', '2027-05-18'), name: 'Casa Angelina' };
    const b = { ...stay('b', '2027-05-16', '2027-05-20'), name: 'Hotel Codru' };
    const c = { ...stay('c', '2027-05-17', '2027-05-19'), name: 'Hostel' };
    use('es');
    const [ab] = overlappingStays({ stays: [a, b] });
    expect(stayOverlapMessage(ab)).toBe('«Casa Angelina» y «Hotel Codru» coinciden 2 noches (16–17 may).');
    const [ac] = overlappingStays({ stays: [{ ...a, checkOut: '2027-05-18' }, { ...c, checkOut: '2027-05-18' }] });
    expect(stayOverlapMessage(ac)).toBe('«Casa Angelina» y «Hostel» coinciden 1 noche (17 may).');
    use('en');
    // Intl puts thin spaces around the dash of a range.
    expect(stayOverlapMessage(ab).replace(/\s/g, ' ')).toBe('“Casa Angelina” and “Hotel Codru” share 2 nights (May 16 – 17).');
  });
});

/** The warning on screen: in Route & logistics (Trip Studio) and on the Budget page, never as a schedule conflict. */
describe('overlapping stays on screen', () => {
  let store: AtlasStore;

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
      providers: [provideIndexedDbRepositories(), { provide: AuthService, useClass: LocalAuthService }, provideRouter([]), StudioState],
    });
    use('es');
    const auth = TestBed.inject(AuthService);
    store = TestBed.inject(AtlasStore);
    const user = await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    const sample = buildSeedTrips().find((t) => t.name === 'Amalfi Coast')!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    store.selectTrip(sample.id);
  });
  afterEach(() => use('en'));

  /** A second stay in Praiano on the nights of Casa Angelina (12–14 Sep). */
  const addOverlap = () => {
    const angelina = store.activeScenario()!.stays.find((s) => s.name === 'Casa Angelina')!;
    store.saveStay({ destinationId: angelina.destinationId, name: 'Villa Twice', checkIn: angelina.checkIn, checkOut: '2029-09-13', nightlyRate: { amount: 90, currency: 'EUR' } });
  };
  const notice = (host: HTMLElement) => host.querySelector('app-stay-overlap-notice .stay-overlap');

  it('warns on the Budget page, and only while two stays share a night', async () => {
    const fixture = TestBed.createComponent(BudgetPage);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(notice(fixture.nativeElement)).toBeNull();

    const conflicts = store.conflicts().length;
    addOverlap();
    fixture.detectChanges();
    const text = notice(fixture.nativeElement)?.textContent ?? '';
    expect(text).toContain('Alojamientos que coinciden');
    expect(text).toContain('«Casa Angelina» y «Villa Twice» coinciden 1 noche (12 sept)');
    // A warning, not a schedule conflict.
    expect(store.conflicts().length).toBe(conflicts);
    fixture.destroy();
  });

  it('warns in Route & logistics of Trip Studio', async () => {
    TestBed.inject(StudioState).mode.set('route');
    const fixture = TestBed.createComponent(ItineraryPanelComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(notice(fixture.nativeElement)).toBeNull();
    addOverlap();
    fixture.detectChanges();
    expect(notice(fixture.nativeElement)?.textContent).toContain('«Casa Angelina» y «Villa Twice»');
    fixture.destroy();
  });
});
