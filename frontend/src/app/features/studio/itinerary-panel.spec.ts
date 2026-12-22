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
import { TripSync } from '../../state/trip-sync';
import { buildDays, Trip } from '@atlas/domain';
import { ToastService } from '../../core/toast.service';
import { routeLogistics } from './route-logistics';
import { ItemFormData, ItemFormDialog } from '../planner/item-form.dialog';
import { PlannerActions } from '../planner/planner-actions.service';
import { RentalFormData, RentalFormDialog } from '../planner/rental-form.dialog';
import { StayFormData, StayFormDialog } from '../planner/stay-form.dialog';
import { TripFormData, TripFormDialog } from '../trips/trip-form.dialog';
import { ItineraryPanelComponent } from './itinerary-panel.component';
import { StudioState } from './studio-state';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

/** Trip Studio's panel on the sample Moldova trip ("Base in Chișinău"), in Spanish. */
describe('Route & logistics and the daily agenda', () => {
  let store: AtlasStore;
  let state: StudioState;
  let dialogData: ItemFormData | RentalFormData | StayFormData | TripFormData = {};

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
    // "Add stay" and "Add car rental" once per stop, in the stop; never in the agenda.
    expect([...el.querySelectorAll('.route-stop .stop-adds')].map(text)).toEqual(Array(3).fill('Añadir alojamiento Añadir alquiler de coche'));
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

  it('dates a car rental like the other rows, and shows it discreetly in the later stops it covers', async () => {
    const trip = store.currentTrip()!;
    const chisinau = store.activeScenario()!.destinations[0];
    const id = store.saveRental({
      destinationId: chisinau.id,
      name: 'Compact car',
      pickupDate: trip.startDate,
      pickupTime: '10:00',
      dropoffDate: trip.endDate,
      dropoffTime: '10:00',
      price: { amount: 40, currency: 'EUR' },
    });
    const { fixture, el } = await render('route');
    // The tab already says «Ruta y logística»: no label repeats it over the route.
    expect(el.querySelector('.route-heading .kicker')).toBeNull();
    const row = el.querySelector(`[data-route-id="${id}"]`)!;
    expect(text(row.querySelector('.row-copy span')!)).toMatch(/^vie 14 · 10:00 → \S+ \d+ · 10:00$/i);
    const lines = [...el.querySelectorAll('.carried-rental')];
    expect(lines.map(text)).toEqual(['Coche alquilado desde Chișinău', 'Coche alquilado desde Chișinău']);
    // No price or menu: tapping it selects the rental.
    expect(el.querySelector('.carried-rental .row-price, .carried-rental [appMenu]')).toBeNull();
    (lines[0] as HTMLButtonElement).click();
    expect(state.selection()).toEqual({ kind: 'rental', id });
    fixture.destroy();
    await TestBed.inject(TripSync).whenIdle();
  });

  it('books a car rental in its own form: "Already booked?" unfolds the booking, saved after the rental', async () => {
    const trip = store.currentTrip()!;
    dialogData = { destinationId: store.activeScenario()!.destinations[0].id, pickupDate: trip.startDate };
    const form = TestBed.createComponent(RentalFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    // Above «Añadir alquiler de coche», where it is picked up rather than «NUEVO ALQUILER DE COCHE».
    expect(text(el.querySelector('.eyebrow')!)).toBe('Chișinău');
    const booked = el.querySelector<HTMLInputElement>('app-booking-section input[name="booked"]')!;
    expect(booked.checked).toBe(false);
    expect(el.querySelector('app-booking-section input[name="provider"]')).toBeNull();
    booked.click();
    form.detectChanges();
    expect(el.querySelector('app-booking-section input[name="provider"]')).not.toBeNull();
    form.destroy();

    // "Booking and payments" opens the rental's form with the section unfolded.
    const id = store.saveRental({ destinationId: store.activeScenario()!.destinations[0].id, name: 'Compact car', pickupDate: trip.startDate, dropoffDate: trip.endDate, price: { amount: 40, currency: 'EUR' } });
    const editRental = vi.spyOn(TestBed.inject(PlannerActions), 'editRental').mockResolvedValue(undefined);
    TestBed.inject(PlannerActions).booking('rental', id);
    expect(editRental).toHaveBeenCalledWith({ rental: expect.objectContaining({ id }), booking: true });
    await TestBed.inject(TripSync).whenIdle();
  });

  it('adds another visit of a stop: the same city right after it, without stays or plans', async () => {
    const before = store.activeScenario()!;
    const chisinau = before.destinations[0];
    const { fixture, el } = await render('route');
    el.querySelector<HTMLButtonElement>('.route-stop [aria-haspopup=menu]')!.click();
    fixture.detectChanges();
    const add = [...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => text(b) === 'Añadir otra visita')!;
    add.click();
    fixture.detectChanges();
    const after = store.activeScenario()!;
    // Right after the original, where another visit usually goes.
    const visit = after.destinations[1];
    expect(after.destinations.map((d) => d.id)).toEqual([chisinau.id, visit.id, ...before.destinations.slice(1).map((d) => d.id)]);
    expect(after.destinations).toHaveLength(before.destinations.length + 1);
    expect(visit).toMatchObject({ name: chisinau.name, lat: chisinau.lat, lng: chisinau.lng, timeZone: chisinau.timeZone });
    expect(visit.id).not.toBe(chisinau.id);
    expect(after.stays.some((x) => x.destinationId === visit.id) || after.items.some((i) => i.destinationId === visit.id)).toBe(false);
    fixture.destroy();
    await TestBed.inject(TripSync).whenIdle();
  });

  it('starts a new plan in the destination of its day, and follows the day until one is picked', () => {
    const [chisinau] = store.activeScenario()!.destinations;
    dialogData = { date: '2027-05-14', types: ['activity', 'food', 'other'] };
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    const select = (form.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('select[name="destinationId"]')!;
    expect(select.value).toBe(chisinau.id);
    expect(text((form.nativeElement as HTMLElement).querySelector('.eyebrow')!)).toBe('Chișinău');
    form.destroy();
  });

  it('opens "Booking and payments" on an unbooked stay with the provider empty but no error yet', () => {
    const stay = store.activeScenario()!.stays.find((x) => !store.reservationFor(x.id))!;
    dialogData = { stay, booking: true };
    const form = TestBed.createComponent(StayFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    const provider = el.querySelector<HTMLInputElement>('app-booking-section input[name="provider"]')!;
    expect(provider.hasAttribute('cdk-focus-initial')).toBe(true);
    provider.dispatchEvent(new Event('blur'));
    form.detectChanges();
    expect(el.querySelector('app-booking-section .field-error')).toBeNull();
    form.destroy();
  });

  it('has nothing to discard when a plan being converted into a stay is closed untouched', () => {
    const plan = store.activeScenario()!.items.find((i) => i.type !== 'transport' && i.location)!;
    dialogData = { fromItem: plan };
    const form = TestBed.createComponent(StayFormDialog);
    form.detectChanges();
    expect((form.componentInstance as StayFormDialog).isDirty()).toBe(false);
    form.destroy();
  });

  /**
   * Opens the calendar of a date field and reads which days can be picked around
   * the trip (14–21 May 2027): a day before it, its first and last days, and the
   * morning after. A field dated in another month is read there first, then May.
   */
  const tripCalendar = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown>; nativeElement: HTMLElement }, name: string, early = '2027-05-13') => {
    const trip = store.currentTrip()!;
    const field = fixture.nativeElement.querySelector(`app-date-field input[name="${name}"]`)!.closest('app-date-field')!;
    field.querySelector<HTMLButtonElement>('.open')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const pick = (date: string) => document.querySelector<HTMLButtonElement>(`.calendar-picker .picker-day[data-date="${date}"]`);
    const state = (date: string) => (pick(date) ? !pick(date)!.disabled : 'not shown');
    const before = state(early);
    if (!pick(trip.startDate)) {
      document.querySelectorAll<HTMLButtonElement>('.calendar-picker .picker-nav')[1].click();
      fixture.detectChanges();
    }
    const days = { before, first: state(trip.startDate), last: state(trip.endDate), nextMorning: state('2027-05-22') };
    // Escape closes the calendar (and only it).
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    return { name, ...days };
  };

  it('limits the calendar to the trip for stays and rentals (until the morning after), never for payment due dates', async () => {
    const trip = store.currentTrip()!;
    expect([trip.startDate, trip.endDate]).toEqual(['2027-05-14', '2027-05-21']);

    // A stay: check-in within the trip, check-out until the morning after its last day.
    dialogData = { stay: store.activeScenario()!.stays.find((x) => !store.reservationFor(x.id))! };
    const stay = TestBed.createComponent(StayFormDialog);
    stay.detectChanges();
    expect(await tripCalendar(stay, 'checkIn')).toEqual({ name: 'checkIn', before: false, first: true, last: true, nextMorning: false });
    expect(await tripCalendar(stay, 'checkOut')).toEqual({ name: 'checkOut', before: false, first: true, last: true, nextMorning: true });
    // Its booking's payments are usually due before the trip: any day.
    const stayEl = stay.nativeElement as HTMLElement;
    stayEl.querySelector<HTMLInputElement>('app-booking-section input[name="booked"]')!.click();
    stay.detectChanges();
    stayEl.querySelector<HTMLButtonElement>('app-booking-section .link-button')!.click();
    stay.detectChanges();
    // A deposit due a month before the trip (typed in Spanish order).
    const due = stayEl.querySelector<HTMLInputElement>('input[name="dueDate-0"]')!;
    due.value = '14/04/2027';
    due.dispatchEvent(new Event('input'));
    due.dispatchEvent(new Event('blur'));
    stay.detectChanges();
    expect(due.value).toBe('14/04/2027');
    expect(await tripCalendar(stay, 'dueDate-0', '2027-04-10')).toEqual({ name: 'dueDate-0', before: true, first: true, last: true, nextMorning: true });
    stay.destroy();

    // A rental: picked up within the trip, dropped off until the morning after.
    dialogData = { destinationId: store.activeScenario()!.destinations[0].id, pickupDate: trip.startDate };
    const rental = TestBed.createComponent(RentalFormDialog);
    rental.detectChanges();
    expect(await tripCalendar(rental, 'pickupDate')).toEqual({ name: 'pickupDate', before: false, first: true, last: true, nextMorning: false });
    expect(await tripCalendar(rental, 'dropoffDate')).toEqual({ name: 'dropoffDate', before: false, first: true, last: true, nextMorning: true });
    rental.destroy();

    await TestBed.inject(TripSync).whenIdle();
  });

  it('lets the trip itself, and only it among these, take any day', async () => {
    dialogData = { trip: store.currentTrip()! };
    const tripForm = TestBed.createComponent(TripFormDialog);
    tripForm.detectChanges();
    expect(await tripCalendar(tripForm, 'startDate')).toEqual({ name: 'startDate', before: true, first: true, last: true, nextMorning: true });
    expect(await tripCalendar(tripForm, 'endDate')).toEqual({ name: 'endDate', before: true, first: true, last: true, nextMorning: true });
    tripForm.destroy();
  });

  type DragPanel = {
    dropStay(e: unknown): void;
    dropJourney(e: unknown): void;
    dragStarted(): void;
  };
  /** What a drop in Route & logistics hands over: the dragged id, from one list to another. */
  const dropped = (id: string, from: string, to: string) => ({ item: { data: id }, previousContainer: { id: from }, container: { id: 'to-' + to, data: to } });
  /** The trip as a reload reads it back from storage, and its route. */
  const reloaded = async () => {
    await TestBed.inject(TripSync).whenIdle();
    const trip = (await db.get<Trip>(db.STORES.trips, store.currentTrip()!.id))!;
    const scenario = trip.scenarios.find((x) => x.id === trip.activeScenarioId)!;
    return { scenario, logistics: routeLogistics(scenario, buildDays(trip, scenario), trip.endDate) };
  };

  it('moves a stay to the stop it is dropped on, with a discreet warning when its dates are outside that visit, and keeps it after reloading', async () => {
    const [chisinau, , soroca] = store.activeScenario()!.destinations;
    const stay = store.activeScenario()!.stays.find((x) => x.destinationId === chisinau.id)!;
    const warn = vi.spyOn(TestBed.inject(ToastService), 'show');
    const { fixture } = await render('route');
    const panel = fixture.componentInstance as unknown as DragPanel;

    panel.dropStay(dropped(stay.id, 'stop-' + chisinau.id, soroca.id));
    expect(store.activeScenario()!.stays.find((x) => x.id === stay.id)!.destinationId).toBe(soroca.id);
    // Soroca is a day trip on 18 May; the apartment is 14–21 May.
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^«Apartment in the center» pasa a Soroca, pero sus fechas \(14.21 may\) no caen dentro de esa visita\.$/), 'warning', 6000);
    fixture.destroy();

    const { scenario, logistics } = await reloaded();
    expect(scenario.stays.find((x) => x.id === stay.id)!.destinationId).toBe(soroca.id);
    expect(logistics.stops.find((x) => x.destination.id === soroca.id)!.stays.map((x) => x.stay.id)).toContain(stay.id);
  });

  it('pins a journey to the leg it is dropped on, as "Arrives in … · Change" does, and keeps it after reloading', async () => {
    const [chisinau, orhei] = store.activeScenario()!.destinations;
    const bus = store.activeScenario()!.items.find((i) => i.title === 'Bus back to Chișinău')!;
    const { fixture } = await render('route');
    const panel = fixture.componentInstance as unknown as DragPanel;

    // Dropped back on its own list: nothing changes.
    const own = { id: 'local-' + chisinau.id, data: chisinau.id };
    panel.dropJourney({ item: { data: bus.id }, previousContainer: own, container: own });
    expect(store.activeScenario()!.items.find((i) => i.id === bus.id)!.pinnedLeg).toBeUndefined();

    panel.dropJourney(dropped(bus.id, 'local-' + chisinau.id, orhei.id));
    expect(store.activeScenario()!.items.find((i) => i.id === bus.id)).toMatchObject({ destinationId: orhei.id, pinnedLeg: true });
    fixture.detectChanges();
    expect(state.logistics().stops[1].arrival.map((i) => i.id)).toContain(bus.id);
    fixture.destroy();

    const { scenario, logistics } = await reloaded();
    expect(scenario.items.find((i) => i.id === bus.id)).toMatchObject({ destinationId: orhei.id, pinnedLeg: true });
    expect(logistics.stops[1].arrival.map((i) => i.id)).toContain(bus.id);
    expect(logistics.stops[0].local.map((i) => i.id)).not.toContain(bus.id);

    // The form shows the leg chosen by hand; going back to the deduced destination unpins it.
    dialogData = { item: scenario.items.find((i) => i.id === bus.id)! };
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    const select = el.querySelector<HTMLSelectElement>('select[name="arrivalDestination"]')!;
    expect(select.selectedOptions[0].value).toBe(orhei.id);
    // The sample bus has no departure place, which the legs need to save.
    (form.componentInstance as unknown as LegsDialog).legs.at(0).patchValue({ from: { name: 'Soroca bus station', lat: 48.16, lng: 28.3 } });
    select.value = 'auto';
    select.dispatchEvent(new Event('change'));
    form.detectChanges();
    await (form.componentInstance as unknown as { save(): Promise<void> }).save();
    expect(store.activeScenario()!.items.find((i) => i.id === bus.id)!.pinnedLeg).toBeUndefined();
    form.destroy();
    await TestBed.inject(TripSync).whenIdle();
  });

  it('cancels a drag with Escape: the row goes back and nothing changes', async () => {
    const [chisinau, orhei] = store.activeScenario()!.destinations;
    const bus = store.activeScenario()!.items.find((i) => i.title === 'Bus back to Chișinău')!;
    const { fixture } = await render('route');
    const panel = fixture.componentInstance as unknown as DragPanel;
    panel.dragStarted();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    panel.dropJourney(dropped(bus.id, 'local-' + chisinau.id, orhei.id));
    expect(store.activeScenario()!.items.find((i) => i.id === bus.id)).toMatchObject({ destinationId: chisinau.id });
    expect(store.activeScenario()!.items.find((i) => i.id === bus.id)!.pinnedLeg).toBeUndefined();
    // The next drag is not cancelled.
    panel.dragStarted();
    panel.dropJourney(dropped(bus.id, 'local-' + chisinau.id, orhei.id));
    expect(store.activeScenario()!.items.find((i) => i.id === bus.id)!.pinnedLeg).toBe(true);
    fixture.destroy();
    await TestBed.inject(TripSync).whenIdle();
  });

  it('shows the usual check-in and check-out times, as approximate, when a stay has none set', async () => {
    const { fixture, el } = await render('route');
    const row = () => [...el.querySelectorAll('.route-stop .logistics-row')].find((r) => r.textContent!.includes('Apartment in the center'))!;
    expect(text(row())).toContain('Check-in 15:00 · Check-out 11:00 (horas aprox.)');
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

  it('shows no stop anywhere for a journey of a single leg', async () => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!;
    // Even one leg sent as segments is a direct journey.
    store.saveItem({ ...flight, segments: [{ from: madrid, to: kishinev, departDate: '2027-05-14', departTime: '13:10', arriveDate: '2027-05-14', arriveTime: '20:45', leaveAirport: true }] });
    expect(store.activeScenario()!.items.find((i) => i.id === flight.id)!.segments).toBeUndefined();
    const route = await render('route');
    expect(route.el.querySelector('.stops-line')).toBeNull();
    expect(route.el.textContent).not.toContain('Escala');
    route.fixture.destroy();
    const agenda = await render('agenda');
    expect(agenda.el.textContent).not.toContain('Escala');
    agenda.fixture.destroy();
    dialogData = { item: store.activeScenario()!.items.find((i) => i.id === flight.id)! };
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.leg-card').length).toBe(1);
    expect(el.querySelector('.stop-line')).toBeNull();
    expect(el.textContent).not.toContain('Escala en');
    form.destroy();
  });

  type LegsDialog = {
    legs: { length: number; at(i: number): { patchValue(v: unknown): void; getRawValue(): Record<string, unknown> } };
    form: { controls: { transportMode: { setValue(v: string): void } } };
    save(): void;
  };
  const openForm = (data: ItemFormData) => {
    dialogData = data;
    const form = TestBed.createComponent(ItemFormDialog);
    form.detectChanges();
    return { form, el: form.nativeElement as HTMLElement, dialog: form.componentInstance as unknown as LegsDialog };
  };
  const addLeg = (form: { detectChanges(): void; nativeElement: HTMLElement }) => {
    form.nativeElement.querySelector<HTMLButtonElement>('.add-leg')!.click();
    form.detectChanges();
  };
  const labels = (el: HTMLElement) => [...el.querySelectorAll('.leg-card label.field')].map(text);

  it('edits a journey by legs: one leg looks like a plain journey, "Add leg" starts where it arrives, with labels for the mode', () => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!;
    const { form, el, dialog } = openForm({ item: flight });
    // A single leg: from, to, departure and arrival, no card, no carrier, no stop.
    expect(el.querySelectorAll('.leg-card.single').length).toBe(1);
    expect(el.querySelector('.leg-card legend:not(.sr-only)')).toBeNull();
    expect(labels(el)).toEqual([]);
    expect([...el.querySelectorAll<HTMLInputElement>('.leg-card app-place-search input')].map((i) => i.value)).toEqual(['Madrid-Barajas Airport', 'Chișinău Airport']);
    // The fields the legs replace are gone.
    expect(el.querySelector('select[name="date"], input[name="startTime"], select[name="endDate"], select[name="destinationId"]')).toBeNull();
    expect(text(el.querySelector('.arrival-destination')!)).toBe('Llega a: Chișinău Cambiar');
    expect(text(el.querySelector('.add-leg')!)).toBe('Añadir tramo');

    dialog.legs.at(0).patchValue({ to: bucharest, arriveTime: '18:10', leaveAirport: true });
    addLeg(form);
    // The new leg leaves from where the previous one arrives, that day.
    expect(dialog.legs.at(1).getRawValue()).toMatchObject({ from: bucharest, departDate: '2027-05-14' });
    dialog.legs.at(1).patchValue({ to: kishinev, departTime: '19:20', arriveTime: '20:45', carrier: 'TAROM', number: 'RO 202' });
    form.detectChanges();
    expect([...el.querySelectorAll('.leg-card legend')].map(text)).toEqual(['Tramo 1', 'Tramo 2']);
    expect(labels(el)).toEqual(['Aerolínea', 'Nº de vuelo', 'Aerolínea', 'Nº de vuelo']);
    expect(text(el.querySelector('.stop-line .stop-summary')!)).toBe('Escala en Bucharest Otopeni · 1 h 10 min');
    expect(text(el.querySelector('.stop-line strong')!)).toBe('Salgo del aeropuerto');
    // Each leg's real duration, through its zones: 13:10 in Madrid → 18:10 in Bucharest is 4 hours.
    expect(text(el.querySelector('.leg-card .duration-note')!)).toBe('Duración real 4 h · GMT+2 → GMT+3');

    // A train has an operator and a train number, and the traveller leaves the station.
    dialog.form.controls.transportMode.setValue('train');
    form.detectChanges();
    expect(labels(el)).toEqual(['Operador', 'Nº de tren', 'Operador', 'Nº de tren']);
    expect(text(el.querySelector('.stop-line strong')!)).toBe('Salgo de la estación');
    dialog.form.controls.transportMode.setValue('flight');

    dialog.save();
    const saved = store.activeScenario()!.items.find((i) => i.id === flight.id)!;
    expect(saved.segments!.map((s) => [s.from.name, s.to.name, s.departTime, s.arriveTime, !!s.leaveAirport, s.carrier ?? ''])).toEqual([
      ['Madrid-Barajas Airport', 'Bucharest Otopeni', '13:10', '18:10', true, ''],
      ['Bucharest Otopeni', 'Chișinău Airport', '19:20', '20:45', false, 'TAROM'],
    ]);
    expect(saved).toMatchObject({ date: '2027-05-14', startTime: '13:10', endTime: '20:45', location: kishinev, destinationId: flight.destinationId });
    form.destroy();
  });

  it('calls a car journey a transfer, with examples for each mode and none about car hire', () => {
    const { form, el, dialog } = openForm({ type: 'transport', types: ['transport'], date: '2027-05-17' });
    const car = el.querySelector<HTMLOptionElement>('select[name="transportMode"] option[value="car"]')!;
    expect(text(car)).toBe('Traslado');
    const placeholders = () => [el.querySelector<HTMLInputElement>('input[name="title"]')!.placeholder, el.querySelector<HTMLInputElement>('input[name="subtitle"]')!.placeholder];
    dialog.form.controls.transportMode.setValue('car');
    form.detectChanges();
    expect(placeholders()).toEqual(['Ej. Taxi al hotel', 'Ej. Uber, traslado del hotel']);
    for (const mode of ['flight', 'train', 'bus', 'ferry', 'other']) {
      dialog.form.controls.transportMode.setValue(mode);
      form.detectChanges();
      expect(placeholders().join(' ')).not.toMatch(/alquiler/i);
    }
    form.destroy();
  });

  it('opens a journey with its legs, and removing one saves a direct journey', () => {
    const id = withStop(true);
    const { form, el, dialog } = openForm({ item: store.activeScenario()!.items.find((i) => i.id === id)! });
    expect(el.querySelectorAll('.leg-card').length).toBe(2);
    expect(el.querySelectorAll<HTMLInputElement>('.leg-card app-place-search input')[1].value).toBe('Bucharest Otopeni');
    expect(el.querySelector<HTMLInputElement>('.stop-line input[type="checkbox"]')!.checked).toBe(true);
    expect(form.componentInstance.isDirty()).toBe(false);
    // Without the stop: the first leg goes all the way.
    el.querySelectorAll<HTMLButtonElement>('.remove-leg')[1].click();
    dialog.legs.at(0).patchValue({ to: kishinev, arriveTime: '20:45' });
    form.detectChanges();
    expect(el.querySelector('.stop-line')).toBeNull();
    dialog.save();
    expect(store.activeScenario()!.items.find((i) => i.id === id)).toMatchObject({ segments: undefined, location: kishinev, endTime: '20:45' });
    form.destroy();
  });

  it('refuses legs without their places and times, or one that leaves before the previous one arrives', () => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!;
    const { form, el, dialog } = openForm({ item: flight });
    dialog.legs.at(0).patchValue({ to: bucharest, arriveTime: '18:10' });
    addLeg(form);
    dialog.save();
    form.detectChanges();
    expect(text(el.querySelector('.legs-error')!)).toBe('Cada tramo necesita desde dónde sale y adónde llega, su día y las dos horas.');
    // The second leg's day, chosen by hand: it leaves at 17:00, before landing at 18:10.
    el.querySelector<HTMLSelectElement>('select[name="departDate-1"]')!.dispatchEvent(new Event('change'));
    dialog.legs.at(1).patchValue({ to: kishinev, departTime: '17:00', arriveTime: '20:45' });
    dialog.save();
    form.detectChanges();
    expect(text(el.querySelector('.stop-line .field-error')!)).toBe('Este tramo sale antes de que llegue el anterior.');
    expect(store.activeScenario()!.items.find((i) => i.id === flight.id)!.segments).toBeUndefined();
    form.destroy();
  });

  it('saves a multi-city journey of three legs in one booking, arriving in the destination nearest the last place', () => {
    const chisinau = { name: 'Chișinău', lat: 47.0105, lng: 28.8638 };
    const orhei = { name: 'Orheiul Vechi', lat: 47.3017, lng: 28.9786 };
    const balti = { name: 'Bălți', lat: 47.7617, lng: 27.9289 };
    const soroca = { name: 'Soroca Fortress', lat: 48.1597, lng: 28.3036 };
    const { form, el, dialog } = openForm({ type: 'transport', types: ['transport'], date: '2027-05-18', origin: chisinau });
    (form.componentInstance as unknown as { form: { controls: { title: { setValue(v: string): void } } } }).form.controls.title.setValue('Bus tour of the north');
    dialog.form.controls.transportMode.setValue('bus');
    dialog.legs.at(0).patchValue({ to: orhei, departTime: '07:00', arriveTime: '08:00', leaveAirport: true });
    addLeg(form);
    dialog.legs.at(1).patchValue({ to: balti, departTime: '12:00', arriveTime: '13:30' });
    addLeg(form);
    dialog.legs.at(2).patchValue({ to: soroca, departTime: '15:00', arriveTime: '16:30', carrier: 'Autogara Nord', number: '512' });
    form.detectChanges();
    expect(labels(el).slice(0, 2)).toEqual(['Compañía', 'Línea']);
    expect([...el.querySelectorAll('.stop-line .stop-summary')].map(text)).toEqual(['Escala en Orheiul Vechi · 4 h', 'Escala en Bălți · 1 h 30 min']);
    expect(text(el.querySelector('.stop-line strong')!)).toBe('Salgo de la estación');
    expect(text(el.querySelector('.arrival-destination')!)).toBe('Llega a: Soroca Cambiar');
    expect(el.querySelectorAll('.leg-card').length).toBe(3);

    dialog.save();
    const journey = store.activeScenario()!.items.find((i) => i.title === 'Bus tour of the north')!;
    const soroca2 = store.activeScenario()!.destinations.find((d) => d.name === 'Soroca')!;
    expect(journey).toMatchObject({ transportMode: 'bus', date: '2027-05-18', startTime: '07:00', endTime: '16:30', endDate: undefined, origin: chisinau, location: soroca, destinationId: soroca2.id });
    expect(journey.segments!.map((s) => [s.from.name, s.to.name, s.departTime, s.arriveTime, !!s.leaveAirport, s.number ?? ''])).toEqual([
      ['Chișinău', 'Orheiul Vechi', '07:00', '08:00', true, ''],
      ['Orheiul Vechi', 'Bălți', '12:00', '13:30', false, ''],
      ['Bălți', 'Soroca Fortress', '15:00', '16:30', false, '512'],
    ]);
    form.destroy();
  });

  it('lets the arrival destination be changed by hand, discreetly', () => {
    const flight = store.activeScenario()!.items.find((i) => i.title === 'Flight Madrid → Chișinău')!;
    const { form, el, dialog } = openForm({ item: flight });
    el.querySelector<HTMLButtonElement>('.arrival-destination .link-button')!.click();
    form.detectChanges();
    const select = el.querySelector<HTMLSelectElement>('.arrival-destination select')!;
    expect(select.options[0].textContent!.trim()).toBe('Automático (Chișinău)');
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(form.componentInstance.isDirty()).toBe(true);
    dialog.save();
    expect(store.activeScenario()!.items.find((i) => i.id === flight.id)!.destinationId).toBeUndefined();
    form.destroy();
  });
});
