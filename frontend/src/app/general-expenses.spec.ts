import 'fake-indexeddb/auto';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { BudgetLine, generalExpenseLabel, isGeneralExpense, itemCategory, ItineraryItem } from '@atlas/domain';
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
import { ItemFormData, ItemFormDialog } from './features/planner/item-form.dialog';
import { DialogService } from './shared/dialog/dialog.service';
import { PlannerActions } from './features/planner/planner-actions.service';
import { AtlasStore } from './state/atlas.store';

// Registering hashes the password with PBKDF2 (600,000 iterations).
vi.setConfig({ testTimeout: 60_000 });

const i18n = () => TranslocoTestingModule.forRoot({ langs: { en, es, ro }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' }, preloadLangs: true });
const use = (lang: Language) => {
  TestBed.inject(TranslocoService).setActiveLang(lang);
  setActiveLanguage(lang);
};
const plan = (patch: Partial<ItineraryItem> = {}): ItineraryItem => ({ id: 'p', type: 'other', title: 'Travel insurance', cost: { amount: 30, currency: 'EUR' }, quantity: 1, ...patch });

describe('general expenses: rules', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [i18n()] });
  });
  afterEach(() => use('en'));

  it('counts a plan in its own category, or in its type when it has none', () => {
    expect(itemCategory(plan())).toBe('other');
    expect(itemCategory(plan({ category: 'stay' }))).toBe('stay');
    expect(itemCategory(plan({ type: 'food' }))).toBe('food');
  });

  it('is a plan without a date', () => {
    expect(isGeneralExpense(plan())).toBe(true);
    expect(isGeneralExpense(plan({ date: '2027-05-14' }))).toBe(false);
  });

  it('is named in the PDF by its concept, with the category unless it is Other', () => {
    use('es');
    expect(generalExpenseLabel(plan())).toBe('Travel insurance');
    expect(generalExpenseLabel(plan({ title: 'Tasa turística', category: 'stay' }))).toBe('Tasa turística (Alojamiento)');
    use('en');
    expect(generalExpenseLabel(plan({ title: 'Metro pass', type: 'transport', category: 'transport' }))).toBe('Metro pass (Transport)');
  });
});

/** Budget and the expense form on the sample Moldova trip (2 travellers; insurance and an eSIM without a date). */
describe('general expenses on Budget', () => {
  let store: AtlasStore;
  let dialogData: ItemFormData = {};
  const close = vi.fn();

  beforeEach(async () => {
    await db.closeDb();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('atlas-studio');
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [i18n()],
      providers: [
        provideIndexedDbRepositories(),
        { provide: AuthService, useClass: LocalAuthService },
        provideRouter([]),
        // The expense form, as the budget page opens it.
        { provide: DIALOG_DATA, useFactory: () => dialogData },
        { provide: DialogRef, useValue: { close, containerInstance: {} } },
      ],
    });
    close.mockReset();
    dialogData = { type: 'other', general: true };
    use('es');
    const auth = TestBed.inject(AuthService);
    store = TestBed.inject(AtlasStore);
    const user = await auth.register({ name: 'Ana', email: 'ana@example.com', password: 'ana-password' });
    const sample = buildSeedTrips().find((t) => t.name.startsWith('Moldova'))!;
    await db.put(db.STORES.trips, { ...sample, ownerId: user.id });
    TestBed.tick();
    await store.whenLoaded();
    store.selectTrip(sample.id);
  });
  afterEach(() => use('en'));

  const renderBudget = async () => {
    const fixture = TestBed.createComponent(BudgetPage);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  };
  const rows = (host: HTMLElement) =>
    [...host.querySelectorAll('.expense-tr:not(.expense-th)')].map((r) => ({
      concept: r.querySelector('.concept b')!.textContent!.trim(),
      category: r.querySelector('.concept small')!.textContent!.trim(),
      date: r.querySelector('.date-cell')!.textContent!.trim(),
    }));
  const renderForm = () => {
    const fixture = TestBed.createComponent(ItemFormDialog);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const set = (name: string, value: string) => {
      const input = el.querySelector(`[name=${name}]`) as HTMLInputElement | HTMLSelectElement;
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      fixture.detectChanges();
    };
    const has = (name: string) => !!el.querySelector(`[name=${name}]`);
    return { fixture, el, set, has };
  };

  it('lists the plans without a date at the end of the one table, as "Sin fecha"', async () => {
    const fixture = await renderBudget();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('.expenses-section').length).toBe(1);
    expect(host.querySelector('.general-expenses')).toBeNull();
    expect(rows(host).slice(-2)).toEqual([
      { concept: 'Travel insurance', category: 'Otros', date: 'Sin fecha' },
      { concept: 'Data eSIM', category: 'Otros', date: 'Sin fecha' },
    ]);
    fixture.destroy();
  });

  it('filters the plans without a date as "Gastos generales", each dated "Sin fecha"', async () => {
    const fixture = await renderBudget();
    const host = fixture.nativeElement as HTMLElement;
    const select = [...host.querySelectorAll<HTMLSelectElement>('.expense-tools select')].find((s) => [...s.options].some((o) => o.value === 'undated'))!;
    expect([...select.options].find((o) => o.value === 'undated')!.textContent!.trim()).toBe('Gastos generales');
    select.value = 'undated';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(rows(host).map((r) => r.concept)).toEqual(['Travel insurance', 'Data eSIM']);
    expect([...host.querySelectorAll('.expenses-section .date-cell')].map((c) => c.textContent!.trim())).toEqual(['Sin fecha', 'Sin fecha']);
    fixture.destroy();
  });

  it('shows a journey with the icon of its means of transport, like the agenda', async () => {
    const fixture = await renderBudget();
    const page = fixture.componentInstance as unknown as { lineIcon(line: BudgetLine): string };
    const line = (title: string) => store.lines().find((l) => l.title === title)!;
    expect(page.lineIcon(line('Taxi to the center'))).toBe('car');
    expect(page.lineIcon(line('Flight Chișinău → Madrid'))).toBe('plane');
    expect(page.lineIcon(line('Travel insurance'))).toBe('receipt');
    fixture.destroy();
  });

  it('adds a general expense in the short form: concept, category, price, quantity, notes and booking', () => {
    const { fixture, el, set, has } = renderForm();
    // Above the heading, what it doesn't say: the trip and scenario it goes in, not «NUEVO GASTO».
    expect(el.querySelector('.eyebrow')!.textContent!.trim()).toBe(`${store.currentTrip()!.name} · ${store.activeScenario()!.name}`);
    expect(el.querySelector('h2, h1')!.textContent).toContain('Añadir gasto');
    expect(el.querySelector('.segmented')).toBeNull();
    for (const name of ['date', 'startTime', 'endTime', 'destinationId', 'subtitle', 'transportMode']) expect(has(name), name).toBe(false);
    expect(el.querySelector('app-place-search')).toBeNull();
    expect(el.querySelector('label.field span')!.textContent).toContain('Concepto');
    for (const name of ['title', 'category', 'amount', 'currency', 'quantity', 'notes', 'booked']) expect(has(name), name).toBe(true);
    expect((el.querySelector('[name=category]') as HTMLSelectElement).value).toBe('other');
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).value).toBe('1');
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).closest('label')!.textContent!.trim()).toBe('Cantidad');

    // A city tax counted as accommodation.
    set('title', 'Tasa turística');
    set('category', 'stay');
    set('amount', '4');
    set('quantity', '6');
    const stayBefore = store.summary()!.byCategory.stay;
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    expect(close).toHaveBeenCalledOnce();
    const tax = store.activeScenario()!.items.find((i) => i.title === 'Tasa turística')!;
    expect(tax).toMatchObject({ type: 'other', category: 'stay', quantity: 6, cost: { amount: 4, currency: 'EUR' } });
    expect(tax.date ?? tax.startTime ?? tax.endTime).toBeUndefined();
    expect(store.summary()!.byCategory.stay).toBeCloseTo(stayBefore + 24, 2);
    fixture.destroy();
  });

  it('keeps the full plan form, with no category, for a plan with a day', () => {
    dialogData = { date: '2027-05-15', type: 'activity' };
    const { fixture, el, set, has } = renderForm();
    expect(el.querySelector('.segmented')).not.toBeNull();
    expect(has('date') && has('startTime') && has('destinationId')).toBe(true);
    expect(has('category')).toBe(false);
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).value).toBe('2');
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).closest('label')!.textContent!.trim()).toBe('Cantidad / personas');
    set('title', 'Wine tasting');
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    const tasting = store.activeScenario()!.items.find((i) => i.title === 'Wine tasting')!;
    expect(tasting.category).toBeUndefined();
    expect(tasting.date).toBe('2027-05-15');
    fixture.destroy();
  });

  it('opens the short form as a centered dialog, never as a side panel', async () => {
    const dialogs = TestBed.inject(DialogService);
    const open = vi.spyOn(dialogs, 'open').mockReturnValue({ closed: of(undefined) } as never);
    const drawer = vi.spyOn(dialogs, 'drawer');
    await TestBed.inject(PlannerActions).addExpense();
    expect(open).toHaveBeenCalledWith(ItemFormDialog, { item: undefined, type: 'other', general: true, booking: false });
    // Its booking opens the same short form, with the booking section open.
    const insurance = store.activeScenario()!.items.find((i) => i.title === 'Travel insurance')!;
    TestBed.inject(PlannerActions).booking('item', insurance.id);
    expect(open).toHaveBeenLastCalledWith(ItemFormDialog, { item: insurance, type: 'other', general: true, booking: true });
    expect(drawer).not.toHaveBeenCalled();
  });

  it('edits an expense without a day in the short form, and a plan with a day in the full one', async () => {
    const items = store.activeScenario()!.items;
    const insurance = items.find((i) => i.title === 'Travel insurance')!;
    const taxi = items.find((i) => i.title === 'Taxi to the center')!;
    const planner = TestBed.inject(PlannerActions);
    const short = vi.spyOn(planner, 'addExpense').mockResolvedValue(undefined);
    const full = vi.spyOn(planner, 'editItem').mockResolvedValue(undefined);
    const page = await renderBudget();
    const row = (title: string) => [...(page.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.expense-tr')].find((r) => r.textContent!.includes(title))!;
    row('Travel insurance').click();
    expect(short).toHaveBeenCalledWith(insurance);
    row('Taxi to the center').click();
    expect(full).toHaveBeenCalledWith({ item: taxi });
    page.destroy();

    dialogData = { item: insurance, type: 'other', general: true };
    const { fixture, el, has } = renderForm();
    expect(el.textContent).toContain('EDITAR GASTO');
    expect((el.querySelector('[name=category]') as HTMLSelectElement).value).toBe('other');
    expect(has('date') || has('startTime')).toBe(false);
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).value).toBe('2');
    fixture.destroy();
  });

  it('titles the page "Presupuesto" and the table "Gastos", without "del viaje"', async () => {
    const fixture = await renderBudget();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('h1')!.textContent!.trim()).toBe('Presupuesto');
    expect(host.querySelector('.expenses-section h2')!.firstChild!.textContent!.trim()).toBe('Gastos');
    // The headings only: the currency card does say "Moneda del viaje".
    for (const h of host.querySelectorAll('h1, h2')) expect(h.textContent).not.toContain('del viaje');
    fixture.destroy();
  });

  it('puts "Añadir gasto" beside the expenses filters and the currency card under the payments card (desktop)', async () => {
    const fixture = await renderBudget();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.page-head button')).toBeNull();
    expect(host.querySelector('.expense-tools .add-expense')!.textContent!.trim()).toBe('Añadir gasto');
    const currency = host.querySelector('.payments-column > .payments + .currency-card')!;
    expect(currency.querySelector('.kicker')!.textContent!.trim()).toBe('Moneda del viaje');
    expect(currency.querySelector('strong')!.textContent!.trim()).toBe('EUR · Euro');
    expect(currency.querySelector('button')!.textContent!.trim()).toBe('Cambiar');
    fixture.destroy();
  });

  it('offers "Convert into a stay" only on an Other plan with a day', async () => {
    const fixture = await renderBudget();
    const page = fixture.componentInstance as unknown as { otherItem(line: BudgetLine): ItineraryItem | undefined };
    const line = (title: string) => store.lines().find((l) => l.title === title)!;
    expect(page.otherItem(line('Travel insurance'))).toBeUndefined();
    store.saveItem({ type: 'other', title: 'Spa voucher', date: '2027-05-16', cost: { amount: 40, currency: 'EUR' }, quantity: 1 });
    expect(page.otherItem(line('Spa voucher'))?.title).toBe('Spa voucher');
    fixture.destroy();
  });

  it('opens the ⋯ menu of the last row above the page, out of the table', async () => {
    const fixture = await renderBudget();
    const host = fixture.nativeElement as HTMLElement;
    const last = [...host.querySelectorAll<HTMLElement>('.expense-tr')].at(-1)!;
    last.querySelector<HTMLButtonElement>('.row-menu button')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    TestBed.tick();
    const menu = document.querySelector<HTMLElement>('.cdk-overlay-container .menu-pane > .menu')!;
    expect(menu).not.toBeNull();
    expect(host.contains(menu)).toBe(false);
    // The last row is a general expense: no conversion into a stay.
    expect(menu.textContent).not.toContain('Convertir en alojamiento');
    expect(menu.textContent).toContain('Editar');

    // Closing it takes it away, and leaves nothing behind in the row.
    menu.querySelector<HTMLButtonElement>('button.danger')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('.menu-pane > .menu')).toBeNull();
    expect(last.querySelector('.menu')).toBeNull();
    fixture.destroy();
  });
});
