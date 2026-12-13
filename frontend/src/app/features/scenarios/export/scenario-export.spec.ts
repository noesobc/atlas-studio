import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { addDays, DEFAULT_RATES, Destination, ItineraryItem, Scenario, Stay, summarize, Trip } from '@atlas/domain';
import en from '../../../../assets/i18n/en.json';
import es from '../../../../assets/i18n/es.json';
import ro from '../../../../assets/i18n/ro.json';
import { FileExport } from '../../../core/file-export.service';
import { Language, setActiveLanguage } from '../../../core/i18n/locale';
import { buildSeedTrips } from '../../../data/seed';
import { scenarioDocument } from './scenario-pdf';
import { buildScenarioReport, dayLineWidth, plansColumnWidth, ReportDay, slug, textWidth } from './scenario-report';

const SECRET = 'INTERNAL-NOTE-42';

/** The sample trip with bookings, payments and compared options, plus notes everywhere. */
function sample(): { trip: Trip; scenario: Scenario } {
  const trip = buildSeedTrips().find((t) => t.name === 'Amalfi Coast')!;
  const booked = trip.scenarios.find((s) => trip.reservations.some((r) => r.scenarioId === s.id))!;
  const scenario: Scenario = {
    ...booked,
    destinations: booked.destinations.map((d) => ({ ...d, notes: SECRET })),
    stays: booked.stays.map((s) => ({ ...s, notes: SECRET })),
    items: booked.items.map((i) => ({ ...i, notes: SECRET })),
  };
  return { trip: { ...trip, scenarios: trip.scenarios.map((s) => (s.id === scenario.id ? scenario : s)) }, scenario };
}

/**
 * A 20-day trip made only for the tests: four cities of five nights, a train
 * between them, two to nine plans a day with long titles, and travel insurance.
 */
function twentyDayTrip(): { trip: Trip; scenario: Scenario } {
  const start = '2028-06-01';
  const cities = ['Lisbon', 'Porto', 'Salamanca', 'San Sebastián'];
  const destinations: Destination[] = cities.map((name, i) => ({ id: `dst${i}`, name, lat: 40 + i, lng: -8 + i }));
  const stays: Stay[] = cities.map((name, i) => ({
    id: `sty${i}`,
    destinationId: `dst${i}`,
    name: `Guesthouse in ${name}`,
    checkIn: addDays(start, i * 5),
    checkOut: addDays(start, i * 5 + 5),
    nightlyRate: { amount: 90, currency: 'EUR' },
  }));
  const items: ItineraryItem[] = [];
  for (let day = 0; day < 20; day++) {
    const date = addDays(start, day);
    const city = Math.min(3, Math.floor(day / 5));
    if (day % 5 === 0 && day > 0) {
      items.push({ id: `trn${day}`, type: 'transport', transportMode: 'train', title: `Train ${cities[city - 1]} → ${cities[city]}`, date, startTime: '08:15', endTime: '11:40', destinationId: `dst${city}`, cost: { amount: 45, currency: 'EUR' }, quantity: 2 });
    }
    const count = 2 + ((day * 7) % 8); // 2 to 9 plans
    for (let n = 0; n < count; n++) {
      const type = n % 3 === 2 ? 'food' : 'activity';
      items.push({
        id: `itm${day}-${n}`,
        type,
        title: type === 'food' ? `Dinner at a long-named family restaurant ${n}` : `Guided walk through the historic quarter ${n}`,
        date,
        startTime: `${String(9 + n).padStart(2, '0')}:00`,
        destinationId: `dst${city}`,
        cost: { amount: 20, currency: 'EUR' },
        quantity: 2,
        notes: SECRET,
      });
    }
  }
  items.push({ id: 'ins', type: 'other', title: 'Travel insurance', cost: { amount: 60, currency: 'EUR' }, quantity: 1 });
  const scenario: Scenario = { id: 'sc20', name: 'Slow travel', description: '', destinations, stays, rentals: [], items, alternativeGroups: [], createdAt: '2026-12-01T00:00:00.000Z' };
  const trip: Trip = {
    id: 'trp20',
    name: 'Iberian rail loop',
    country: 'Portugal',
    startDate: start,
    endDate: addDays(start, 19),
    travelers: 2,
    currency: 'EUR',
    budget: { target: 0, categoryLimits: {} },
    status: 'planning',
    scenarios: [scenario],
    activeScenarioId: scenario.id,
    primaryScenarioId: scenario.id,
    reservations: [{ id: 'res1', scenarioId: scenario.id, targetType: 'item', targetId: 'trn5', provider: 'CP', confirmationCode: 'CP-99812', amount: { amount: 80, currency: 'EUR' }, createdAt: '2026-12-01T00:00:00.000Z' }],
    payments: [],
    tasks: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  return { trip, scenario };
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

  it('sums up the trip: header, route, one row per day, stays and costs by category', () => {
    const { trip, scenario } = sample();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });

    expect(report.title).toBe(trip.name);
    expect(report.scenario).toBe(`Scenario: ${scenario.name}`);
    expect(report.facts.map((f) => f.label)).toEqual(['Dates', 'Travelers', 'Total', 'Per person']);
    expect(report.facts[0].value).toMatch(/· 8 days$/);
    expect(report.route.map((s) => s.name)).toEqual(scenario.destinations.map((d) => d.name));

    expect(report.days.map((d) => d.number)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    const first = report.days[0];
    expect(first.date).toBe('Wed, Sep 12');
    expect(first.place).toBe('Praiano');
    // Transport with its time, activities and meals by title, booked ones flagged; what doesn't fit on the line is counted.
    expect(first.plans).toEqual([{ text: '09:40 Flight Barcelona → Naples', booked: true }]);
    expect(first.more).toBe('+2 more');
    // Without the cost column there is room for one more.
    const plain = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false }).days[0];
    expect(plain.plans).toEqual([
      { text: '09:40 Flight Barcelona → Naples', booked: true },
      { text: '12:00 Private transfer to Praiano', booked: true },
    ]);
    expect(plain.more).toBe('+1 more');
    expect(first.cost).toBe('€468'); // flight 184 + transfer 74 + 1 of 3 nights at Casa Angelina (630)

    expect(report.undated?.date).toBe('General expenses');
    expect(report.undated?.plans.map((p) => p.text)).toEqual(['Travel insurance']);

    expect(report.stays.map((s) => [s.name, s.place, s.nights, s.booked])).toEqual([
      ['Casa Angelina', 'Praiano', '3 nights', true],
      ['Hotel La Floridiana', 'Capri', '2 nights', false],
      ['Villa Piedimonte', 'Ravello', '2 nights', false],
    ]);
    expect(report.costs!.rows.map((r) => r.category)).toEqual(['stay', 'transport', 'activity', 'food', 'other']);
    expect(report.costs!.total).toBe(report.facts[2].value);
  });

  it('names every general expense by its concept, with its category unless it is Other', () => {
    const { trip, scenario } = sample();
    const general = (id: string, title: string, patch: Partial<ItineraryItem> = {}): ItineraryItem => ({ id, type: 'other', title, cost: { amount: 10, currency: 'EUR' }, quantity: 1, ...patch });
    const withGeneral: Scenario = {
      ...scenario,
      items: [
        ...scenario.items.filter((i) => i.date),
        general('ins', 'Travel insurance', { category: 'other' }),
        general('tax', 'City tax', { category: 'stay' }),
        general('pass', 'Metro pass', { type: 'transport', category: 'transport' }),
        general('esim', 'Data eSIM'),
      ],
    };
    const report = buildScenarioReport(trip, withGeneral, DEFAULT_RATES, { includePrices: false });
    expect(report.undated?.date).toBe('General expenses');
    expect(report.undated?.plans.map((p) => p.text)).toEqual(['Travel insurance', 'City tax (Accommodation)', 'Metro pass (Transport)', 'Data eSIM']);
    // A general expense counts in its own category.
    const costs = buildScenarioReport(trip, withGeneral, DEFAULT_RATES, { includePrices: true }).costs!;
    const without = buildScenarioReport(trip, { ...withGeneral, items: withGeneral.items.filter((i) => i.id !== 'tax') }, DEFAULT_RATES, { includePrices: true }).costs!;
    const stayTotal = (c: typeof costs) => Number(c.rows.find((r) => r.category === 'stay')!.total.replace(/[^\d.]/g, ''));
    expect(stayTotal(costs) - stayTotal(without)).toBeCloseTo(10, 2);
  });

  it('fits a 20-day trip: one line per day, the rest as "+N more", and the days add up to the total', () => {
    const { trip, scenario } = twentyDayTrip();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });

    expect(report.days.length).toBe(20);
    for (const day of report.days) expect(dayLineWidth(day), day.number).toBeLessThanOrEqual(plansColumnWidth(true));
    const busy = report.days.find((d) => d.more)!;
    expect(busy.more).toMatch(/^\+\d+ more$/);
    const shown = busy.plans.length + Number(busy.more.match(/\d+/)![0]);
    expect(shown).toBe(scenario.items.filter((i) => i.date && addDays(trip.startDate, Number(busy.number) - 1) === i.date).length);
    expect(report.days[5].plans[0]).toEqual({ text: '08:15 Train Lisbon → Porto', booked: true });

    const amount = (s?: string) => Number((s ?? '0').replace(/[^\d.]/g, ''));
    const daysTotal = [...report.days, report.undated!].reduce((sum, d) => sum + amount(d.cost), 0);
    expect(daysTotal).toBeCloseTo(summarize(trip, scenario, DEFAULT_RATES).total, 0);

    const plain = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false });
    for (const day of plain.days) expect(dayLineWidth(day), day.number).toBeLessThanOrEqual(plansColumnWidth(false));
    // Without the cost column there is room for more.
    expect(plain.days.reduce((n, d) => n + d.plans.length, 0)).toBeGreaterThan(report.days.reduce((n, d) => n + d.plans.length, 0));
    expect(JSON.stringify(scenarioDocument(plain))).not.toContain(SECRET);
  });

  it('measures text in the PDF font and shortens a plan too long for the line', () => {
    expect(textWidth('WWW')).toBeGreaterThan(textWidth('iii') * 2);
    expect(textWidth('Booked', true)).toBeGreaterThan(textWidth('Booked'));
    expect(plansColumnWidth(false) - plansColumnWidth(true)).toBeCloseTo(56 + 12, 5);

    const { trip, scenario } = twentyDayTrip();
    const long = 'A remarkably long and detailed guided tour of every single cathedral, museum, palace and garden in the old town';
    const items = scenario.items.map((i) => (i.id === 'itm0-0' ? { ...i, title: long } : i));
    const day = buildScenarioReport(trip, { ...scenario, items }, DEFAULT_RATES, { includePrices: true }).days[0];
    expect(day.plans[0].text).toMatch(/^A remarkably long.*…$/);
    expect(day.more).toBe('+1 more');
    expect(dayLineWidth(day)).toBeLessThanOrEqual(plansColumnWidth(true));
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

    const shown = [...scenario.items.map((i) => i.title), ...scenario.stays.map((s) => s.name)].join('\n');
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
    const text = JSON.stringify(scenarioDocument(report));

    expect(report.costs).toBeUndefined();
    expect(report.facts.map((f) => f.label)).toEqual(['Dates', 'Travelers']);
    expect(report.days.every((d) => d.cost === undefined)).toBe(true);
    expect(text).not.toMatch(/€|EUR|Cost summary|Per person|COST/);
    expect(text).toContain('Plans in bold green are booked.');
    expect(text).toContain('BOOKED');
  });

  it('writes the texts and formats in the active language', () => {
    const { trip, scenario } = sample();

    use('es');
    let report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    expect(report.labels.days).toBe('Día a día');
    expect(report.days[0].date).toBe('mié, 12 sept');
    expect(report.facts[0].value).toMatch(/· 8 días$/);
    expect(report.route.map((s) => s.detail)).toEqual(['', '3 noches', '2 noches', '2 noches']);
    expect(report.labels.notBooked).toBe('Sin reservar');
    expect(report.costs!.total).toMatch(/^[\d.]+ €$/);

    use('ro');
    report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    expect(report.labels.days).toBe('Zi cu zi');
    expect(report.days[0].date).toBe('mie., 12 sept.');
    expect(report.facts[0].value).toMatch(/· 8 zile$/);
    expect(report.labels.notBooked).toBe('Nerezervat');
    expect(report.costs!.total).toMatch(/EUR$/);
    // The app's fonts have no thin or narrow no-break space.
    expect(JSON.stringify(report)).not.toMatch(/[  ]/);

    const { trip: long, scenario: busy } = twentyDayTrip();
    expect(buildScenarioReport(long, busy, DEFAULT_RATES, { includePrices: true }).days.find((d) => d.more)!.more).toMatch(/^\+\d+ în plus$/);
  });

  it('marks stops visited without sleeping there as day trips, but not a city you only fly in and out of', () => {
    const trip = buildSeedTrips().find((t) => t.name.startsWith('Moldova'))!;
    const scenario = trip.scenarios.find((s) => s.id === trip.primaryScenarioId)!;
    expect(buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false }).route).toEqual([
      { name: 'Chișinău', detail: '7 nights' },
      { name: 'Orheiul Vechi', detail: 'day trip' },
      { name: 'Soroca', detail: 'day trip' },
    ]);

    const amalfi = sample();
    expect(buildScenarioReport(amalfi.trip, amalfi.scenario, DEFAULT_RATES, { includePrices: false }).route[0]).toEqual({ name: 'Naples', detail: '' });

    // A stop marked as a day trip says so even with nothing planned there.
    const marked = { ...scenario, destinations: scenario.destinations.map((d, i) => (i === 2 ? { ...d, dayTrip: true } : d)), items: scenario.items.filter((i) => i.destinationId !== scenario.destinations[2].id) };
    expect(buildScenarioReport(trip, marked, DEFAULT_RATES, { includePrices: false }).route[2].detail).toBe('day trip');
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

  it('keeps the booked note with the last row of the day table, so it never opens a page alone', () => {
    type Block = { text?: string; stack?: Block[]; unbreakable?: boolean; table?: { body: { text?: string }[][] } };
    const { trip, scenario } = sample();
    const content = scenarioDocument(buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true })).content as Block[];
    const block = content.find((b) => b.stack?.some((s) => s.text === 'Plans in bold green are booked.'))!;
    expect(block.unbreakable).toBe(true);
    // The general expenses row is the table's last one here.
    expect(block.stack![0].table!.body.map((row) => row[1].text)).toEqual(['General expenses']);
    // The rows before it stay in the main table, whose header repeats on every page.
    const main = content.find((b) => b.table?.body.some((row) => row[1].text === 'Wed, Sep 12'))!;
    expect(main.table!.body.length).toBe(1 + 8);

    // Nothing booked, no note, and the table stays in one piece.
    const unbooked = { ...trip, reservations: [] };
    const plain = scenarioDocument(buildScenarioReport(unbooked, scenario, DEFAULT_RATES, { includePrices: false })).content as Block[];
    expect(JSON.stringify(plain)).not.toContain('Plans in bold green are booked.');
    expect(plain.find((b) => b.table?.body.some((row) => row[1].text === 'Wed, Sep 12'))!.table!.body.length).toBe(1 + 8 + 1);
  });

  it('shows a journey over three days on each of them: leaves, on the way, arrives', () => {
    // Like San José 15:50 → Bucharest 01:05 two days later (24 h 15 min with a layover).
    const { trip, scenario } = sample();
    const journey = {
      ...scenario.items[0],
      id: 'itm_layover',
      type: 'transport' as const,
      title: 'SJO → OTP',
      date: '2029-09-13',
      endDate: '2029-09-15',
      startTime: '15:50',
      endTime: '01:05',
      startZone: 'America/Costa_Rica',
      endZone: 'Europe/Bucharest',
      cost: { amount: 900, currency: 'EUR' as const },
      quantity: 1,
    };
    const withJourney = { ...scenario, items: [...scenario.items, journey] };
    const days = buildScenarioReport({ ...trip, scenarios: [withJourney] }, withJourney, DEFAULT_RATES, { includePrices: false }).days;
    const line = (date: string) => days.find((d) => d.date === date)!.plans.map((p) => p.text);
    expect(line('Thu, Sep 13')).toContain('15:50 SJO → OTP');
    expect(line('Fri, Sep 14')[0]).toBe('SJO → OTP · on the way');
    expect(line('Sat, Sep 15')[0]).toBe('Arrives 01:05 · SJO → OTP');

    // Its cost counts once, on the day it leaves.
    const priced = buildScenarioReport({ ...trip, scenarios: [withJourney] }, withJourney, DEFAULT_RATES, { includePrices: true }).days;
    const without = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true }).days;
    const amount = (d: ReportDay | undefined) => Number((d?.cost ?? '0').replace(/[^\d.]/g, ''));
    expect(amount(priced[1]) - amount(without[1])).toBe(900);
    expect(amount(priced[2])).toBe(amount(without[2]));
    expect(amount(priced[3])).toBe(amount(without[3]));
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
