import 'fake-indexeddb/auto';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
import { AtlasStore } from '../../state/atlas.store';
import { ItemFormData, ItemFormDialog } from '../planner/item-form.dialog';
import { PlannerActions } from '../planner/planner-actions.service';
import { ItineraryPanelComponent } from './itinerary-panel.component';
import { StudioState } from './studio-state';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

/** Trip Studio's panel on the sample Moldova trip ("Base in Chișinău"), in Spanish. */
describe('Route & logistics and the daily agenda', () => {
  let store: AtlasStore;
  let state: StudioState;
  let dialogData: ItemFormData = {};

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
      providers: [
        provideIndexedDbRepositories(),
        { provide: AuthService, useClass: LocalAuthService },
        provideRouter([]),
        StudioState,
        { provide: DIALOG_DATA, useFactory: () => dialogData },
        { provide: DialogRef, useValue: { close: vi.fn(), containerInstance: {} } },
      ],
    });
    TestBed.inject(TranslocoService).setActiveLang('es');
    setActiveLanguage('es');
    const auth = TestBed.inject(AuthService);
    store = TestBed.inject(AtlasStore);
    const user = await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    const sample = buildSeedTrips().find((t) => t.name.startsWith('Moldova'))!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    store.selectTrip(sample.id);
    state = TestBed.inject(StudioState);
  });
  afterEach(() => {
    TestBed.inject(TranslocoService).setActiveLang('en');
    setActiveLanguage('en');
  });

  const render = async (mode: 'route' | 'agenda') => {
    state.mode.set(mode);
    const fixture = TestBed.createComponent(ItineraryPanelComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };
  const text = (e: Element) => e.textContent!.trim().replace(/\s+/g, ' ');

  it('lists the route as legs and stops: the way there, each stop with its stays and local journeys, and home', async () => {
    const { fixture, el } = await render('route');
    expect([...el.querySelectorAll('.planning-tabs button')].map(text)).toEqual(['Ruta y logística', 'Agenda diaria']);
    expect([...el.querySelectorAll('.leg-label')].map(text)).toEqual(['Ida', 'Chișinău → Orheiul Vechi', 'Orheiul Vechi → Soroca', 'Vuelta']);
    const [chisinau] = el.querySelectorAll('.route-stop');
    expect(text(chisinau.querySelector('.stop-body small')!)).toBe('14–21 may · 7 noches · Moldova');
    expect([...chisinau.querySelectorAll('.logistics-row strong')].map(text)).toEqual(['Apartment in the center', 'Bus back to Chișinău']);
    expect(text(el.querySelector('.leg.return')!)).toContain('Flight Chișinău → Madrid');
    // A leg with no journey offers one, with the distance as a hint.
    expect([...el.querySelectorAll('.leg-empty')].map(text)).toEqual(['Añadir transporte≈ 34 km desde Chișinău']);
    // "Add stay" once per stop, in the stop; never in the agenda.
    expect(el.querySelectorAll('.route-stop .add-inline').length).toBe(3);
    fixture.destroy();
  });

  it('adds the journey of a leg from the stop before, on the next stop\'s first day', async () => {
    const editItem = vi.spyOn(TestBed.inject(PlannerActions), 'editItem').mockResolvedValue(undefined);
    const { fixture, el } = await render('route');
    el.querySelector<HTMLButtonElement>('.leg-empty .link-button')!.click();
    const orhei = store.activeScenario()!.destinations[1];
    expect(editItem).toHaveBeenCalledWith({ date: '2027-05-17', destinationId: orhei.id, origin: { name: 'Chișinău', lat: expect.any(Number), lng: expect.any(Number) }, type: 'transport', types: ['transport'] });
    fixture.destroy();
  });

  it('shows journeys and stays in the agenda as context, edited in the route', async () => {
    const { fixture, el } = await render('agenda');
    const rows = [...el.querySelectorAll('.timeline .event')];
    expect(rows.map((r) => [r.classList.contains('context'), text(r.querySelector('strong')!)])).toEqual([
      [true, 'Flight Madrid → Chișinău'],
      [true, 'Apartment in the center'],
      [true, 'Taxi to the center'],
    ]);
    // No menu and no price: they are not edited here.
    expect(rows.some((r) => r.querySelector('.event-menu, .event-price'))).toBe(false);
    rows[0].querySelector<HTMLButtonElement>('.edit-in-route')!.click();
    fixture.detectChanges();
    expect(state.mode()).toBe('route');
    expect(state.selection()).toEqual({ kind: 'item', id: store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!.id });
    fixture.detectChanges();
    expect(text(el.querySelector('.logistics-row.active strong')!)).toBe('Flight Madrid → Chișinău');
    fixture.destroy();
  });

  it('adds activities, food and other plans from the agenda, never journeys or stays', async () => {
    const editItem = vi.spyOn(TestBed.inject(PlannerActions), 'editItem').mockResolvedValue(undefined);
    const { fixture, el } = await render('agenda');
    expect([...el.querySelectorAll('button')].map(text)).not.toContain('Añadir alojamiento');
    el.querySelector<HTMLButtonElement>('.dashed-add')!.click();
    expect(editItem).toHaveBeenCalledWith(expect.objectContaining({ date: '2027-05-14', types: ['activity', 'food', 'other'] }));
    fixture.destroy();

    dialogData = { date: '2027-05-14', types: ['activity', 'food', 'other'] };
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    expect([...(form.nativeElement as HTMLElement).querySelectorAll('.segmented button')].map(text)).toEqual(['Actividad', 'Comida', 'Otro']);
    form.destroy();
  });

  it('opens a journey form with no type tabs, leaving from the stop before, and nothing to discard yet', () => {
    dialogData = { type: 'transport', types: ['transport'], date: '2027-05-17', origin: { name: 'Chișinău', lat: 47.01, lng: 28.86 } };
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    expect(el.querySelector('.segmented')).toBeNull();
    expect(el.textContent).toContain('Añadir transporte');
    expect(el.querySelector<HTMLInputElement>('app-place-search input')!.value).toBe('Chișinău');
    expect(form.componentInstance.isDirty()).toBe(false);
    form.destroy();
  });

  it('shows the usual check-in and check-out times, as approximate, when a stay has none set', async () => {
    const { fixture, el } = await render('route');
    const row = () => [...el.querySelectorAll('.route-stop .logistics-row')].find((r) => r.textContent!.includes('Apartment in the center'))!;
    expect(text(row())).toContain('Check-in 15:00 (hora aprox.) · Check-out 11:00 (hora aprox.)');
    const stay = store.activeScenario()!.stays[0];
    store.saveStay({ ...stay, checkOutTime: '10:30' });
    fixture.detectChanges();
    expect(text(row())).toContain('Check-in 15:00 (hora aprox.) · Check-out 10:30');
    expect(text(row())).not.toContain('—');
    fixture.destroy();
  });

  it('shows neither the list of other days under the agenda nor the scenario hint under the route', async () => {
    const agenda = await render('agenda');
    expect(agenda.el.querySelector('.day-preview')).toBeNull();
    expect(agenda.el.textContent).not.toContain('0 planes');
    agenda.fixture.destroy();
    const route = await render('route');
    expect(route.el.textContent).not.toContain('es propia de');
    route.fixture.destroy();
  });
  /** The outbound flight with its real stop in Bucharest (13:10 Madrid → 18:10, 19:20 → 20:45 Chișinău). */
  const madrid = { name: 'Madrid-Barajas', lat: 40.4719, lng: -3.5626 };
  const bucharest = { name: 'Bucharest Otopeni', lat: 44.5711, lng: 26.085 };
  const kishinev = { name: 'Chișinău Airport', lat: 46.9277, lng: 28.931 };
  const withStop = (leaveAirport: boolean, departTime = '19:20') => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!;
    store.saveItem({
      ...flight,
      segments: [
        { from: madrid, to: bucharest, departDate: '2027-05-14', departTime: '13:10', arriveDate: '2027-05-14', arriveTime: '18:10', leaveAirport },
        { from: bucharest, to: kishinev, departDate: '2027-05-14', departTime, arriveDate: '2027-05-14', arriveTime: '20:45' },
      ],
    });
    return flight.id;
  };

  it('shows the stops of a journey in the route and in the agenda, with "+" only on a free one', async () => {
    const editItem = vi.spyOn(TestBed.inject(PlannerActions), 'editItem').mockResolvedValue(undefined);
    const id = withStop(true, '23:10');
    // The journey keeps its ends; its arrival is derived from the last leg.
    expect(store.activeScenario()!.items.find((i) => i.id === id)).toMatchObject({ origin: madrid, location: kishinev, startTime: '13:10', endTime: '20:45', startZone: 'Europe/Madrid', endZone: 'Europe/Chisinau' });

    const route = await render('route');
    const row = [...route.el.querySelectorAll('.logistics-row')].find((r) => r.textContent!.includes('Flight Madrid → Chișinău'))!;
    expect(text(row.querySelector('.stops-line')!)).toBe('Escala 5 h en Bucharest Otopeni · sales del aeropuerto');
    route.fixture.destroy();

    const agenda = await render('agenda');
    const rows = [...agenda.el.querySelectorAll('.timeline .event')];
    const stop = rows.find((r) => r.textContent!.includes('Escala en Bucharest Otopeni'))!;
    expect(stop.classList).toContain('context');
    expect(text(stop.querySelector('.event-copy span')!)).toBe('18:10–23:10 · 5 h · sales del aeropuerto');
    stop.querySelector<HTMLButtonElement>('.add-during')!.click();
    expect(editItem).toHaveBeenCalledWith({ date: '2027-05-14', startTime: '18:10', destinationId: undefined, location: bucharest, types: ['activity', 'food', 'other'] });
    agenda.fixture.destroy();

    // Spent at the airport: informative only.
    withStop(false);
    const again = await render('agenda');
    const airport = [...again.el.querySelectorAll('.timeline .event')].find((r) => r.textContent!.includes('Escala en Bucharest Otopeni'))!;
    expect(text(airport.querySelector('.event-copy span')!)).toBe('18:10–19:20 · 1 h 10 min en el aeropuerto');
    expect(airport.querySelector('.add-during')).toBeNull();
    again.fixture.destroy();
  });

  it('draws one arc per leg on the map, with a point at each stop', () => {
    withStop(true);
    state.dayIndex.set(0);
    expect(state.links()).toEqual([
      [madrid, bucharest],
      [bucharest, kishinev],
    ]);
    expect(state.markers().some((m) => m.label === 'Bucharest Otopeni' && m.sublabel === 'Escala · 18:10–19:20')).toBe(true);
  });

  it('edits the stops of a journey: one leg to start with, "Add a stop", and removing it joins the legs again', () => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!;
    dialogData = { item: flight };
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    const dialog = form.componentInstance as unknown as { addStop(): void; removeStop(i: number): void; setStopPlace(i: number, p: unknown): void; save(): void; stops: { at(i: number): { patchValue(v: unknown): void } } };
    expect(el.querySelectorAll('.stop-edit').length).toBe(0);
    expect(text(el.querySelector('.add-stop')!)).toBe('Añadir escala');

    dialog.addStop();
    dialog.setStopPlace(0, bucharest);
    dialog.stops.at(0).patchValue({ arriveTime: '18:10', departTime: '19:20', leaveAirport: true, carrier: 'TAROM', number: 'RO 202' });
    form.detectChanges();
    expect(el.querySelectorAll('.stop-edit').length).toBe(1);
    expect([...el.querySelectorAll('.leg-edit .leg-label')].map(text)).toEqual(['Tramo 1 · Madrid-Barajas Airport → Bucharest Otopeni', 'Tramo 2 · Bucharest Otopeni → Chișinău Airport']);
    expect(text(el.querySelector('.stop-edit legend')!)).toBe('Escala 1 · 1 h 10 min');
    dialog.save();
    const saved = store.activeScenario()!.items.find((i) => i.id === flight.id)!;
    expect(saved.segments!.map((s) => [s.from.name, s.to.name, s.departTime, s.arriveTime, !!s.leaveAirport, s.carrier ?? ''])).toEqual([
      ['Madrid-Barajas Airport', 'Bucharest Otopeni', '13:10', '18:10', true, ''],
      ['Bucharest Otopeni', 'Chișinău Airport', '19:20', '20:45', false, 'TAROM'],
    ]);
    form.destroy();
  });

  it('opens a journey with its stops, and removing the stop saves a direct journey', () => {
    const id = withStop(true);
    const saved = store.activeScenario()!.items.find((i) => i.id === id)!;
    dialogData = { item: saved };
    const again = TestBed.createComponent(ItemFormDialog);
    again.detectChanges();
    const el2 = again.nativeElement as HTMLElement;
    expect(el2.querySelectorAll('.stop-edit').length).toBe(1);
    expect(el2.querySelector<HTMLInputElement>('.stop-edit app-place-search input')!.value).toBe('Bucharest Otopeni');
    expect(el2.querySelector<HTMLInputElement>('.stop-edit input[type="checkbox"]')!.checked).toBe(true);
    expect(again.componentInstance.isDirty()).toBe(false);
    const dialog2 = again.componentInstance as unknown as { removeStop(i: number): void; save(): void };
    dialog2.removeStop(0);
    dialog2.save();
    expect(store.activeScenario()!.items.find((i) => i.id === id)!.segments).toBeUndefined();
    again.destroy();
  });

  it('refuses stops out of order or without their times', () => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!;
    dialogData = { item: flight };
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    const dialog = form.componentInstance as unknown as { addStop(): void; setStopPlace(i: number, p: unknown): void; save(): void; stops: { at(i: number): { patchValue(v: unknown): void } } };
    dialog.addStop();
    dialog.setStopPlace(0, bucharest);
    dialog.save();
    form.detectChanges();
    expect(text(el.querySelector('.stops-error')!)).toBe('Cada escala necesita su lugar y sus horas de llegada y salida.');
    // Leaving the stop before landing there.
    dialog.stops.at(0).patchValue({ arriveTime: '18:10', departTime: '17:00' });
    dialog.save();
    form.detectChanges();
    expect(text(el.querySelector('.stops-error')!)).toBe('Las horas deben ir en orden: cada salida, después de la llegada anterior.');
    expect(store.activeScenario()!.items.find((i) => i.id === flight.id)!.segments).toBeUndefined();
    form.destroy();
  });
});
