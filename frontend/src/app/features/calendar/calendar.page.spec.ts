import 'fake-indexeddb/auto';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ItineraryItem } from '@atlas/domain';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import en from '../../../assets/i18n/en.json';
import es from '../../../assets/i18n/es.json';
import ro from '../../../assets/i18n/ro.json';
import { AuthService } from '../../core/auth/auth.service';
import { LocalAuthService } from '../../core/auth/local-auth.service';
import { setActiveLanguage } from '../../core/i18n/locale';
import * as db from '../../data/indexed-db';
import { provideIndexedDbRepositories } from '../../data/provide-repositories';
import { buildSeedTrips } from '../../data/seed';
import { TripMapComponent } from '../../map/trip-map.component';
import { AtlasStore } from '../../state/atlas.store';
import { StudioState } from '../studio/studio-state';
import { CalendarPage } from './calendar.page';
import { layoutDay } from './calendar-layout';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

/** The desktop calendar on the sample Amalfi trip (12–19 Sep 2029), without its map. */
describe('calendar page (desktop)', () => {
  let store: AtlasStore;
  let fixture: ComponentFixture<CalendarPage>;
  const el = () => fixture.nativeElement as HTMLElement;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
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
      providers: [provideIndexedDbRepositories(), { provide: AuthService, useClass: LocalAuthService }, provideRouter([]), StudioState],
    });
    // Leaflet has no place in a DOM without layout: the map is left as an empty element.
    TestBed.overrideComponent(CalendarPage, { remove: { imports: [TripMapComponent] }, add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] } });
    TestBed.inject(TranslocoService).setActiveLang('es');
    setActiveLanguage('es');
    const auth = TestBed.inject(AuthService);
    store = TestBed.inject(AtlasStore);
    const user = await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    const sample = buildSeedTrips().find((t) => t.name === 'Amalfi Coast')!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    store.selectTrip(sample.id);
    fixture = TestBed.createComponent(CalendarPage);
    await render();
  });
  afterEach(() => {
    fixture?.destroy();
    TestBed.inject(TranslocoService).setActiveLang('en');
    setActiveLanguage('en');
  });

  it('shows the conflict notice with "Adjust times" outside the scrolling grid', async () => {
    // 14 Sep: Ravello and Villa Rufolo (10:00–13:30) clashes with Lunch in Ravello (12:30–14:00).
    expect(store.conflicts().map((c) => c.date)).toContain('2029-09-14');
    const notices = [...el().querySelectorAll('.calendar-conflicts .conflict-notice')];
    expect(notices.length).toBe(store.conflicts().length);
    expect(notices[0].textContent).toContain('Conflicto de horario');
    expect(notices[0].querySelector('button')?.textContent?.trim()).toBe('Ajustar horarios');
    // The grid scrolls to the hours with plans: a notice inside it would scroll out of view.
    expect(el().querySelector('.week-calendar .conflict-notice')).toBeNull();
    expect(el().querySelector('.calendar-conflicts')!.compareDocumentPosition(el().querySelector('.week-calendar')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // The button adjusts that day.
    const date = store.conflicts()[0].date;
    const adjust = vi.spyOn(store, 'resolveConflicts');
    (notices[0].querySelector('button') as HTMLButtonElement).click();
    expect(adjust).toHaveBeenCalledWith(date);
  });

  it('shows no notice when the week has no conflict', async () => {
    for (const c of store.conflicts()) store.removeItem(c.second.id, { removeReservation: true });
    expect(store.conflicts()).toEqual([]);
    await render();
    expect(el().querySelector('.calendar-conflicts')).toBeNull();
  });

  it('gives a check-in the same time as the daily agenda of Trip Studio', async () => {
    const studio = TestBed.inject(StudioState);
    const stay = store.activeScenario()!.stays.find((s) => s.name === 'Casa Angelina')!;
    const agendaTime = () => {
      studio.dayIndex.set(store.days().findIndex((d) => d.date === stay.checkIn));
      return studio.agenda().find((e) => e.kind === 'stay' && e.id === stay.id && e.moment === 'in')!;
    };
    const marker = () => [...el().querySelectorAll<HTMLElement>('.stay-marker')].find((m) => m.textContent!.includes('Check-in · Casa Angelina'))!;
    const axisTop = (hour: string) => [...el().querySelectorAll('.time-axis span')].findIndex((s) => s.textContent!.trim() === hour) * 52;

    // The usual time: 15:00 in both, marked as approximate.
    expect(agendaTime()).toMatchObject({ time: '15:00', explicit: false });
    expect(marker().textContent!.trim()).toBe('15:00 · Check-in · Casa Angelina');
    expect(marker().classList).toContain('usual');
    expect(marker().title).toContain('Hora habitual');
    expect(marker().style.top).toBe(`${axisTop('15:00')}px`);

    // A time set on the stay: 16:30 in both, at half past four on the grid.
    store.saveStay({ ...stay, checkInTime: '16:30' });
    await render();
    expect(agendaTime()).toMatchObject({ time: '16:30', explicit: true });
    expect(marker().textContent!.trim()).toBe('16:30 · Check-in · Casa Angelina');
    expect(marker().classList).not.toContain('usual');
    expect(marker().style.top).toBe(`${axisTop('16:00') + 26}px`);
  });
  it('draws a journey with stops as one block per leg, a free stop as a band and a stop at the airport as a faint block', async () => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Barcelona → Naples')!;
    const rome = { name: 'Rome Fiumicino', lat: 41.8003, lng: 12.2389 };
    const save = (leaveAirport: boolean) =>
      store.saveItem({
        ...flight,
        segments: [
          { from: flight.origin!, to: rome, departDate: '2029-09-12', departTime: '09:40', arriveDate: '2029-09-12', arriveTime: '11:00', leaveAirport },
          { from: rome, to: flight.location!, departDate: '2029-09-12', departTime: '15:00', arriveDate: '2029-09-12', arriveTime: '16:00' },
        ],
      });
    save(true);
    await render();
    const column = () => el().querySelector('.day-column[data-date="2029-09-12"]')!;
    const blocks = () => [...column().querySelectorAll('.calendar-event')].filter((e) => e.textContent!.includes('Flight Barcelona → Naples') || e.classList.contains('layover-block'));
    expect(blocks().length).toBe(2);
    expect(blocks()[0].getAttribute('title')).toContain('Rome Fiumicino');
    expect(column().querySelector('.layover-band')!.textContent!.trim()).toBe('Escala en Rome Fiumicino · sales del aeropuerto');

    save(false);
    await render();
    expect(column().querySelector('.layover-band')).toBeNull();
    expect(blocks().length).toBe(3);
    expect(column().querySelector('.layover-block')!.textContent).toContain('Escala en Rome Fiumicino');
  });
});

describe('calendar lanes', () => {
  const plan = (id: string, startTime: string, endTime: string): ItineraryItem => ({ id, type: 'activity', title: id, date: '2027-05-21', startTime, endTime, cost: { amount: 0, currency: 'EUR' }, quantity: 1 });

  it('lets a plan widen into the lanes nothing uses while it lasts', () => {
    // A long flight, a bus that overlaps it, and a taxi later beside the bus only.
    const events = layoutDay([plan('flight', '06:30', '12:40'), plan('bus', '09:00', '17:30'), plan('taxi', '13:00', '14:00')], 4, 52, new Set());
    const by = Object.fromEntries(events.map((e) => [e.item.id, e]));
    expect(by['flight']).toMatchObject({ lane: 0, lanes: 2, span: 1 });
    expect(by['bus']).toMatchObject({ lane: 1, lanes: 2, span: 1 });
    // The taxi takes the first lane, free again after the flight, and keeps to it.
    expect(by['taxi']).toMatchObject({ lane: 0, span: 1 });
  });

  it('widens a later plan over the lanes freed before it starts', () => {
    const events = layoutDay([plan('a', '09:00', '10:00'), plan('b', '09:00', '09:30'), plan('c', '09:00', '12:00'), plan('d', '10:30', '11:30')], 7, 52, new Set());
    const by = Object.fromEntries(events.map((e) => [e.item.id, e]));
    // Same start: the longest plan takes the first lane.
    expect(by['c']).toMatchObject({ lane: 0, lanes: 3, span: 1 });
    // From 10:30 only c is still on: d takes the second lane and widens over the free third one.
    expect(by['d']).toMatchObject({ lane: 1, span: 2 });
  });
});
