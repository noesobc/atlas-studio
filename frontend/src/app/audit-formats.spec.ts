import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { budgetLines, DEFAULT_RATES, longDayLabel } from '@atlas/domain';
import en from '../assets/i18n/en.json';
import es from '../assets/i18n/es.json';
import { setActiveLanguage } from './core/i18n/locale';
import { buildSeedTrips } from './data/seed';
import { itemIcon } from './shared/ui-helpers';

beforeEach(() => {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en, es }, translocoConfig: { availableLangs: ['en', 'es'], defaultLang: 'en' }, preloadLangs: true })],
  });
  TestBed.inject(TranslocoService);
});
afterEach(() => setActiveLanguage('en'));

describe('formats and icons across screens', () => {
  it('writes the month in full in long dates', () => {
    TestBed.inject(TranslocoService).setActiveLang('es');
    setActiveLanguage('es');
    expect(longDayLabel('2027-05-16')).toBe('Domingo, 16 de mayo de 2027');
  });

  it("dates every line of Budget's Date column the same way: day and month, no year", () => {
    const trip = buildSeedTrips().find((t) => t.name.startsWith('Moldova'))!;
    const scenario = trip.scenarios.find((s) => s.id === trip.activeScenarioId)!;
    const labels = budgetLines(trip, scenario, DEFAULT_RATES).filter((l) => l.date).map((l) => l.dateLabel);
    expect(labels.length).toBeGreaterThan(3);
    for (const label of labels) expect(label).not.toMatch(/\d{4}/);
  });

  it('gives the "other" means of transport an icon of its own, not the route one', () => {
    expect(itemIcon({ type: 'transport', transportMode: 'other' })).toBe('transit');
    expect(itemIcon({ type: 'transport', transportMode: 'bus' })).toBe('bus');
  });
});
