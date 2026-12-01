import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { DEFAULT_RATES, Scenario, Trip } from '@atlas/domain';
import en from '../../../../assets/i18n/en.json';
import es from '../../../../assets/i18n/es.json';
import ro from '../../../../assets/i18n/ro.json';
import { FileExport } from '../../../core/file-export.service';
import { Language, setActiveLanguage } from '../../../core/i18n/locale';
import { buildSeedTrips } from '../../../data/seed';
import { scenarioDocument } from './scenario-pdf';
import { buildScenarioReport, slug } from './scenario-report';

const SECRET = 'INTERNAL-NOTE-42';

/** The sample trip with bookings, payments and compared options, plus notes everywhere. */
function sample(): { trip: Trip; scenario: Scenario } {
  const trip = buildSeedTrips().find((t) => t.reservations.some((r) => r.confirmationCode))!;
  const booked = trip.scenarios.find((s) => trip.reservations.some((r) => r.scenarioId === s.id))!;
  const scenario: Scenario = {
    ...booked,
    destinations: booked.destinations.map((d) => ({ ...d, notes: SECRET })),
    stays: booked.stays.map((s) => ({ ...s, notes: SECRET })),
    items: booked.items.map((i) => ({ ...i, notes: SECRET })),
  };
  return { trip: { ...trip, scenarios: trip.scenarios.map((s) => (s.id === scenario.id ? scenario : s)) }, scenario };
}

describe('scenario PDF export', () => {
  let transloco: TranslocoService;
  const use = (lang: Language) => {
    transloco.setActiveLang(lang);
    setActiveLanguage(lang);
  };

  beforeAll(() => {
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en, es, ro }, translocoConfig: { availableLangs: ['en', 'es', 'ro'], defaultLang: 'en' }, preloadLangs: true })],
    });
    transloco = TestBed.inject(TranslocoService);
  });
  afterAll(() => use('en'));
  beforeEach(() => use('en'));

  it('covers the trip, route, every day, stays and the costs by category', () => {
    const { trip, scenario } = sample();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });

    expect(report.title).toBe(trip.name);
    expect(report.scenario).toBe(`Scenario: ${scenario.name}`);
    expect(report.facts.map((f) => f.label)).toEqual(['Dates', 'Travelers', 'Total', 'Per person']);
    expect(report.facts[1].value).toBe(`${trip.travelers} travelers`);
    expect(report.route.map((s) => s.name)).toEqual(scenario.destinations.map((d) => d.name));
    expect(report.days[0].heading).toBe('Day 1');
    expect(report.days.length).toBeGreaterThanOrEqual(new Set(scenario.items.filter((i) => i.date).map((i) => i.date)).size);
    expect(report.stays.map((s) => s.name).sort()).toEqual(scenario.stays.map((s) => s.name).sort());

    // A transport shows its mode, where it goes and its times.
    const flight = report.days.flatMap((d) => d.entries).find((e) => e.title === 'Flight Barcelona → Naples')!;
    expect(flight.kind).toBe('Flight');
    expect(flight.time).toBe('09:40 – 11:35');
    expect(flight.details).toContain('Barcelona Airport → Naples Airport');
    expect(flight.booked).toBe(true);
    expect(flight.price).toBe('€184');

    // Check-in and check-out appear on their days.
    expect(report.days.some((d) => d.entries.some((e) => e.kind === 'Check-in'))).toBe(true);

    // Undated plans (insurance) are listed apart.
    expect(report.undated.map((e) => e.title)).toEqual(scenario.items.filter((i) => !i.date).map((i) => i.title));

    const costs = report.costs!;
    expect(costs.total).toBe(report.facts[2].value);
    expect(costs.rows.map((r) => r.category)).toEqual(['stay', 'transport', 'activity', 'food', 'other']);
    expect(costs.rows.find((r) => r.category === 'transport')!.booked).not.toBe('€0');
  });

  it('leaves out notes, discarded options and booking details', () => {
    const { trip, scenario } = sample();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    const text = JSON.stringify(scenarioDocument(report));

    expect(text).not.toContain(SECRET);
    for (const r of trip.reservations) {
      if (r.confirmationCode) expect(text).not.toContain(r.confirmationCode);
    }
    for (const p of trip.payments) expect(text).not.toContain(p.concept);
    expect(text).not.toContain(scenario.description || '\u0000');

    const shown = [...scenario.items.flatMap((i) => [i.title, i.subtitle ?? '']), ...scenario.stays.map((s) => s.name)].join('\n');
    const discarded = scenario.alternativeGroups
      .flatMap((g) => g.alternatives.filter((a) => a.id !== g.selectedAlternativeId))
      .map((a) => a.title)
      .filter((title) => !shown.includes(title));
    expect(discarded.length).toBeGreaterThan(0);
    for (const title of discarded) expect(text).not.toContain(title);
  });

  it('shows no amounts at all without prices, but still says what is booked', () => {
    const { trip, scenario } = sample();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false });
    const doc = scenarioDocument(report);
    const text = JSON.stringify(doc);

    expect(report.costs).toBeUndefined();
    expect(report.facts.map((f) => f.label)).toEqual(['Dates', 'Travelers']);
    expect(text).not.toMatch(/€|EUR|Cost summary|Per person/);
    expect(report.days.flatMap((d) => d.entries).every((e) => e.price === undefined)).toBe(true);
    expect(text).toContain('BOOKED');
  });

  it('writes the texts and formats in the active language', () => {
    const { trip, scenario } = sample();

    use('es');
    let report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    expect(report.days[0].heading).toBe('Día 1');
    expect(report.labels.itinerary).toBe('Itinerario día a día');
    expect(report.facts[1].value).toBe(`${trip.travelers} viajeros`);
    expect(report.days[0].date).toBe('Miércoles, 12 de sept de 2029');
    expect(report.costs!.total).toMatch(/^[\d.]+ €$/);

    use('ro');
    report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    expect(report.days[0].heading).toBe('Ziua 1');
    expect(report.labels.costs).toBe('Rezumatul costurilor');
    expect(report.costs!.total).toMatch(/EUR$/);
    // The app's fonts have no thin or narrow no-break space.
    expect(JSON.stringify(report)).not.toMatch(/[  ]/);
  });

  it('builds an A4 document in the app fonts, with numbered pages', () => {
    const { trip, scenario } = sample();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    const doc = scenarioDocument(report, 'en-US');

    expect(doc.pageSize).toBe('A4');
    expect(doc.language).toBe('en-US');
    expect(doc.defaultStyle?.font).toBe('DMSans');
    expect(doc.info?.title).toBe(`${trip.name} · Scenario: ${scenario.name}`);
    const footer = (doc.footer as (page: number, pages: number) => { columns: { text: string }[] })(2, 5);
    expect(footer.columns[1].text).toBe('2 / 5');
    expect(report.fileName).toBe(`${slug(`${trip.name} ${scenario.name}`)}.pdf`);
  });

  it('names files safely', () => {
    expect(slug('Chișinău · Plan B!')).toBe('chisinau-plan-b');
    expect(slug('   ')).toBe('');
  });
});

describe('FileExport', () => {
  afterEach(() => vi.restoreAllMocks());

  it('downloads a file through a temporary link', () => {
    const files = TestBed.inject(FileExport);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    URL.createObjectURL ??= () => '';
    URL.revokeObjectURL ??= () => undefined;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pdf');
    let clicked: HTMLAnchorElement | undefined;
    click.mockImplementation(function (this: HTMLAnchorElement) {
      clicked = this;
    });

    files.download(new File(['%PDF'], 'trip.pdf', { type: 'application/pdf' }));

    expect(clicked?.download).toBe('trip.pdf');
    expect(clicked?.href).toBe('blob:pdf');
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('reports a cancelled share instead of failing', async () => {
    const files = TestBed.inject(FileExport);
    Object.defineProperty(navigator, 'share', { configurable: true, value: () => Promise.reject(new DOMException('cancelled', 'AbortError')) });
    try {
      expect(await files.share(new File([''], 'trip.pdf'), 'Trip')).toBe('cancelled');
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });
});
