import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { conflictMessage, findConflicts, ItineraryItem, resolveConflicts } from '@atlas/domain';
import en from '../../assets/i18n/en.json';
import es from '../../assets/i18n/es.json';
import ro from '../../assets/i18n/ro.json';
import { AuthService } from '../core/auth/auth.service';
import { LocalAuthService } from '../core/auth/local-auth.service';
import { Language, setActiveLanguage } from '../core/i18n/locale';
import { ToastService } from '../core/toast.service';
import * as db from '../data/indexed-db';
import { provideIndexedDbRepositories } from '../data/provide-repositories';
import { buildSeedTrips } from '../data/seed';
import { AtlasStore } from './atlas.store';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

let transloco: TranslocoService;
const use = (lang: Language) => {
  transloco.setActiveLang(lang);
  setActiveLanguage(lang);
};

function plan(id: string, patch: Partial<ItineraryItem>): ItineraryItem {
  return { id, type: 'activity', title: id, cost: { amount: 0, currency: 'EUR' }, quantity: 1, ...patch };
}

const day = '2027-07-10';

describe('Adjust times', () => {
  it('never squeezes a plan to 23:59 when the day has no free slot', () => {
    // A journey that left the day before and arrives the day after takes the whole day.
    const flight = plan('flight', { type: 'transport', date: '2027-07-09', startTime: '20:00', endDate: '2027-07-11', endTime: '10:00' });
    const dinner = plan('dinner', { date: day, startTime: '20:00', endTime: '21:30' });
    const walk = plan('walk', { date: day, startTime: '21:00', endTime: '22:00' });
    const result = resolveConflicts([flight, dinner, walk], day);
    expect(result.moved).toEqual([]);
    expect(result.unplaced).toEqual(['dinner', 'walk']);
    expect(result.items).toEqual([flight, dinner, walk]);
    expect(result.items.some((i) => i.startTime === '23:59' || i.endTime === '23:59')).toBe(false);
  });

  it('moves what fits and leaves the rest where it was', () => {
    // An overnight flight from 14:00 takes the rest of the day.
    const flight = plan('flight', { type: 'transport', date: day, startTime: '14:00', endDate: '2027-07-11', endTime: '06:00' });
    const museum = plan('museum', { date: day, startTime: '10:00', endTime: '11:00' });
    const coffee = plan('coffee', { date: day, startTime: '10:30', endTime: '11:30' });
    const visit = plan('visit', { date: day, startTime: '13:00', endTime: '15:00' });
    const result = resolveConflicts([flight, museum, coffee, visit], day);
    expect(result.moved).toEqual(['coffee']);
    expect(result.items.find((i) => i.id === 'coffee')).toMatchObject({ startTime: '11:00', endTime: '12:00' });
    // 12:00–14:00 is free but too short for a two-hour visit that must start at 13:00 or later.
    expect(result.unplaced).toEqual(['visit']);
    expect(result.items.find((i) => i.id === 'visit')).toEqual(visit);
  });

  it('keeps the morning of a journey that arrives that day busy', () => {
    const nightTrain = plan('night-train', { type: 'transport', date: '2027-07-09', startTime: '22:00', endDate: day, endTime: '08:00' });
    const breakfast = plan('breakfast', { date: day, startTime: '07:30', endTime: '08:30' });
    const result = resolveConflicts([nightTrain, breakfast], day);
    expect(result.items.find((i) => i.id === 'breakfast')).toMatchObject({ startTime: '08:00', endTime: '09:00' });
    expect(result.moved).toEqual(['breakfast']);
  });
});

describe('conflict message', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en, es, ro }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' }, preloadLangs: true })],
    });
    transloco = TestBed.inject(TranslocoService);
  });
  afterEach(() => use('en'));

  const flight = plan('flight', { title: 'Vuelo a Bucarest', type: 'transport', date: day, startTime: '22:30', endDate: '2027-07-11', endTime: '01:05' });
  const dinner = plan('dinner', { title: 'Cena', date: day, startTime: '23:00', endTime: '23:45' });

  it('names the day the first plan ends when it is not the day of the conflict', () => {
    const [conflict] = findConflicts({ id: 's', name: 's', description: '', destinations: [], stays: [], rentals: [], items: [flight, dinner], alternativeGroups: [], createdAt: '' });
    expect(conflict.date).toBe(day);
    use('es');
    expect(conflictMessage(conflict)).toBe('«Vuelo a Bucarest» termina el dom 11 a las 01:05 y «Cena» empieza a las 23:00.');
    use('en');
    expect(conflictMessage(conflict)).toBe('“Vuelo a Bucarest” ends on Sun 11 at 01:05 and “Cena” starts at 23:00.');
  });

  it('says only the time when the first plan ends that day', () => {
    use('es');
    const lunch = plan('lunch', { title: 'Comida', date: day, startTime: '13:00', endTime: '14:30' });
    const visit = plan('visit', { title: 'Visita', date: day, startTime: '14:00', endTime: '16:00' });
    expect(conflictMessage({ date: day, first: lunch, second: visit })).toBe('«Comida» termina a las 14:30 y «Visita» empieza a las 14:00.');
  });
});

describe('store: Adjust times', () => {
  let store: AtlasStore;
  let toast: ReturnType<typeof vi.spyOn>;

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
    use('es');
    const auth = TestBed.inject(AuthService);
    store = TestBed.inject(AtlasStore);
    const user = await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    const sample = buildSeedTrips().find((t) => t.name === 'Amalfi Coast')!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    store.selectTrip(sample.id);
    toast = vi.spyOn(TestBed.inject(ToastService), 'show');
  });
  afterEach(() => use('en'));

  it('on a day taken by a journey, moves nothing and says there is no free slot', () => {
    // 14 Sep: Ravello and Villa Rufolo (10:00–13:30) clashes with Lunch in Ravello (12:30–14:00).
    store.saveItem({ type: 'transport', title: 'Long journey', date: '2029-09-13', startTime: '20:00', endDate: '2029-09-15', endTime: '10:00', cost: { amount: 0, currency: 'EUR' }, quantity: 1 });
    const before = store.activeScenario()!.items.filter((i) => i.date === '2029-09-14');
    toast.mockClear();
    store.resolveConflicts('2029-09-14');
    expect(store.activeScenario()!.items.filter((i) => i.date === '2029-09-14')).toEqual(before);
    const [message, tone] = toast.mock.calls.at(-1)!;
    expect(tone).toBe('warning');
    expect(message).toContain('no hay ningún hueco libre');
    expect(message).not.toContain('Horarios ajustados');
  });

  it('on a day with room, adjusts the times as before', () => {
    store.resolveConflicts('2029-09-14');
    const lunch = store.activeScenario()!.items.find((i) => i.title === 'Lunch in Ravello')!;
    expect(lunch).toMatchObject({ startTime: '13:30', endTime: '15:00' });
    expect(toast.mock.calls.at(-1)![0]).toContain('Horarios ajustados');
    expect(toast.mock.calls.at(-1)![1]).toBeUndefined();
  });
});
