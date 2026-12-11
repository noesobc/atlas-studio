import 'fake-indexeddb/auto';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { generalExpenseLabel, isGeneralExpense, itemCategory, ItineraryItem, typeForCategory } from '@atlas/domain';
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
import { GeneralExpenseFormDialog } from './features/planner/general-expense-form.dialog';
import { usesGeneralForm } from './features/planner/planner-actions.service';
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
    expect(typeForCategory('stay')).toBe('other');
    expect(typeForCategory('transport')).toBe('transport');
  });

  it('is a plan without a date', () => {
    expect(isGeneralExpense(plan())).toBe(true);
    expect(isGeneralExpense(plan({ date: '2027-05-14' }))).toBe(false);
  });

  it('always shows the concept, and the category unless it is Other', () => {
    use('es');
    expect(generalExpenseLabel(plan())).toBe('Travel insurance');
    expect(generalExpenseLabel(plan({ category: 'other' }))).toBe('Travel insurance');
    expect(generalExpenseLabel(plan({ title: 'Tasa turística', category: 'stay' }))).toBe('Tasa turística (Alojamiento)');
    use('en');
    expect(generalExpenseLabel(plan({ title: 'Metro pass', type: 'transport', category: 'transport' }))).toBe('Metro pass (Transport)');
  });

  it('opens the short form for general expenses only', () => {
    expect(usesGeneralForm(plan())).toBe(true);
    expect(usesGeneralForm(plan({ type: 'food', category: 'food' }))).toBe(true);
    // An activity still waiting for its day keeps the full form (date, times, place).
    expect(usesGeneralForm(plan({ type: 'activity' }))).toBe(false);
    expect(usesGeneralForm(plan({ date: '2027-05-14' }))).toBe(false);
  });
});

/** The Budget page and the general expense form, on the sample Moldova trip (insurance and an eSIM without a date). */
describe('general expenses on Budget', () => {
  let store: AtlasStore;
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
        // The general expense form, as a new expense.
        { provide: DIALOG_DATA, useValue: {} },
        { provide: DialogRef, useValue: { close, containerInstance: {} } },
      ],
    });
    close.mockReset();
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

  const render = async () => {
    const fixture = TestBed.createComponent(BudgetPage);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  };
  const rows = (host: HTMLElement, section: string) =>
    [...host.querySelectorAll(`${section} .expense-tr:not(.expense-th)`)].map((r) => ({
      concept: r.querySelector('.concept b')!.textContent!.trim(),
      category: r.querySelector('.concept small')!.textContent!.trim(),
      date: r.querySelector('.date-cell')?.textContent?.trim(),
    }));

  it('lists the plans without a date in their own section, with concept and category, and not in the table', async () => {
    const fixture = await render();
    const host = fixture.nativeElement as HTMLElement;
    expect(rows(host, '.general-expenses')).toEqual([
      { concept: 'Travel insurance', category: 'Otros', date: undefined },
      { concept: 'Data eSIM', category: 'Otros', date: undefined },
    ]);
    const table = rows(host, '.expenses-section:not(.general-expenses)').map((r) => r.concept);
    expect(table).not.toContain('Travel insurance');
    expect(table.length).toBeGreaterThan(0);
    expect(host.querySelector('.general-expenses h2')!.textContent).toContain('Sin día del viaje');
    fixture.destroy();
  });

  it('adds a general expense with its category: a city tax counts as accommodation', async () => {
    const stayBefore = store.summary()!.byCategory.stay;
    const form = TestBed.createComponent(GeneralExpenseFormDialog);
    form.detectChanges();
    const el = form.nativeElement as HTMLElement;
    // One by default, not the number of travellers.
    expect((el.querySelector('[name=quantity]') as HTMLInputElement).value).toBe('1');
    const set = (name: string, value: string) => {
      const input = el.querySelector(`[name=${name}]`) as HTMLInputElement | HTMLSelectElement;
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
    };
    set('title', 'Tasa turística');
    set('category', 'stay');
    set('amount', '4');
    set('quantity', '6');
    form.detectChanges();
    expect(el.querySelector('.drawer-total strong')!.textContent).toContain('24');
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    expect(close).toHaveBeenCalledOnce();

    const tax = store.activeScenario()!.items.find((i) => i.title === 'Tasa turística')!;
    expect(tax).toMatchObject({ type: 'other', category: 'stay', quantity: 6, cost: { amount: 4, currency: 'EUR' } });
    expect(tax.date).toBeUndefined();
    expect(store.summary()!.byCategory.stay).toBeCloseTo(stayBefore + 24, 2);

    const page = await render();
    expect(rows(page.nativeElement, '.general-expenses')).toContainEqual({ concept: 'Tasa turística', category: 'Alojamiento', date: undefined });
    page.destroy();
  });

  it('asks for the concept before saving', () => {
    const form = TestBed.createComponent(GeneralExpenseFormDialog);
    form.detectChanges();
    const count = store.activeScenario()!.items.length;
    (form.nativeElement.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    form.detectChanges();
    expect(close).not.toHaveBeenCalled();
    expect(store.activeScenario()!.items.length).toBe(count);
    expect(form.nativeElement.querySelector('.field-error')?.textContent).toContain('Escribe en qué consiste el gasto');
  });
});
