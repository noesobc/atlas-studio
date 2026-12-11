import 'fake-indexeddb/auto';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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

/** Budget and the expense panel on the sample Moldova trip (2 travellers; insurance and an eSIM without a date). */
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
        // The expense panel, as the budget page opens it.
        { provide: DIALOG_DATA, useFactory: () => dialogData },
        { provide: DialogRef, useValue: { close, containerInstance: {} } },
      ],
    });
    close.mockReset();
    dialogData = { type: 'other', drawer: true };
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

  it('filters the plans without a date with "Sin fecha"', async () => {
    const fixture = await renderBudget();
    const host = fixture.nativeElement as HTMLElement;
    const select = [...host.querySelectorAll<HTMLSelectElement>('.expense-tools select')].find((s) => [...s.options].some((o) => o.value === 'undated'))!;
    expect([...select.options].find((o) => o.value === 'undated')!.textContent!.trim()).toBe('Sin fecha');
    select.value = 'undated';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(rows(host).map((r) => r.concept)).toEqual(['Travel insurance', 'Data eSIM']);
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

  it('adds an expense without a day in the panel: no times, place or destination, a category and one unit', () => {
    const { fixture, el, set, has } = renderForm();
    // "Add expense" starts without a day.
    expect((el.querySelector('[name=date]') as HTMLSelectElement).value).toBe('');
    expect(has('startTime') || has('endTime') || has('destinationId')).toBe(false);
    expect(el.querySelector('app-place-search')).toBeNull();
    expect((el.querySelector('[name=category]') as HTMLSelectElement).value).toBe('other');
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).value).toBe('1');
    expect(el.querySelector('.undated-hint')!.textContent).toContain('gasto general');

    // With a day it is a plan again: times, destination and place, for every traveller.
    set('date', '2027-05-15');
    expect(has('startTime') && has('endTime') && has('destinationId')).toBe(true);
    expect(el.querySelector('app-place-search')).not.toBeNull();
    expect(has('category')).toBe(false);
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).value).toBe('2');

    // Back to no day: a city tax counted as accommodation.
    set('date', '');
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

  it('keeps no category on a plan with a day', () => {
    const { fixture, el, set } = renderForm();
    set('date', '2027-05-15');
    set('title', 'Wine tasting');
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    const tasting = store.activeScenario()!.items.find((i) => i.title === 'Wine tasting')!;
    expect(tasting.category).toBeUndefined();
    expect(tasting.date).toBe('2027-05-15');
    fixture.destroy();
  });

  it('edits an expense without a day in the same panel, in "Sin fecha" mode', async () => {
    const insurance = store.activeScenario()!.items.find((i) => i.title === 'Travel insurance')!;
    const panel = vi.spyOn(TestBed.inject(PlannerActions), 'addExpense').mockResolvedValue(undefined);
    const page = await renderBudget();
    const row = [...(page.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.expense-tr')].find((r) => r.textContent!.includes('Travel insurance'))!;
    row.click();
    expect(panel).toHaveBeenCalledWith(insurance);
    page.destroy();

    dialogData = { item: insurance, type: 'other', drawer: true };
    const { fixture, el, has } = renderForm();
    expect(el.textContent).toContain('EDITAR GASTO');
    expect((el.querySelector('[name=category]') as HTMLSelectElement).value).toBe('other');
    expect(has('startTime')).toBe(false);
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).value).toBe('2');
    fixture.destroy();
  });
});
