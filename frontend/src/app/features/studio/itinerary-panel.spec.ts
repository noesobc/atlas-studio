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
});
