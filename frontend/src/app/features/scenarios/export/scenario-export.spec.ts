import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { addDays, budgetLines, DEFAULT_RATES, Destination, formatMoney, ItineraryItem, Scenario, Stay, Trip } from '@atlas/domain';
import en from '../../../../assets/i18n/en.json';
import es from '../../../../assets/i18n/es.json';
import ro from '../../../../assets/i18n/ro.json';
import { FileExport } from '../../../core/file-export.service';
import { Language, setActiveLanguage } from '../../../core/i18n/locale';
import '../../../core/stop-names';
import { buildSeedTrips } from '../../../data/seed';
import { scenarioDocument } from './scenario-pdf';
import { buildScenarioReport, plansColumnWidth, slug, textWidth, wrappedLines } from './scenario-report';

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

  it('sums up the trip: header, route, the days with something to show, stays and costs by category', () => {
    const { trip, scenario } = sample();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });

    expect(report.title).toBe(trip.name);
    expect(report.scenario).toBe(`Scenario: ${scenario.name}`);
    expect(report.facts.map((f) => f.label)).toEqual(['Dates', 'Travelers', 'Total', 'Per person']);
    // The days on a line of their own: no "·" left hanging after the dates.
    expect(report.facts[0].value).toMatch(/^Sep 12\s–\s19, 2029\n8\sdays$/);
    expect(report.route.map((s) => s.name)).toEqual(scenario.destinations.map((d) => d.name));

    // Every day of this trip has something dated.
    expect(report.days.map((d) => d.number)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    const first = report.days[0];
    expect(first.date).toBe('Wed, Sep 12');
    expect(first.place).toBe('Praiano');
    // Everything dated, booked or not; booked lines end with " *" (it shows printed in black and white too).
    expect(first.plans).toEqual([
      { text: '09:40 Flight Barcelona → Naples *', booked: true },
      { text: '12:00 Private transfer to Praiano *', booked: true },
      { text: '15:00 Check-in · Casa Angelina *', booked: true },
      { text: 'Walk around Positano', booked: false },
    ]);
    expect(report.days[1].plans).toEqual([{ text: 'Capri by boat *', booked: true }]);
    // A day of moving, in time order: the morning walk, check-out, the ferry, the next check-in and dinner, each on its own line.
    expect(report.days[3].plans.map((p) => p.text)).toEqual(['Path of the Gods', '11:00 Check-out · Casa Angelina *', '15:00 Ferry Positano → Capri', '15:00 Check-in · Hotel La Floridiana', 'Dinner in Capri']);
    // General expenses too, booked or not.
    expect(report.undated?.date).toBe('General expenses');
    expect(report.undated?.plans).toEqual([{ text: 'Travel insurance', booked: false }]);
    expect(report.labels.bookedNote).toBe('* Booked');

    expect(report.stays.map((s) => [s.name, s.place, s.nights, s.booked])).toEqual([
      ['Casa Angelina', 'Praiano', '3 nights', true],
      ['Hotel La Floridiana', 'Capri', '2 nights', false],
      ['Villa Piedimonte', 'Ravello', '2 nights', false],
    ]);
    expect(report.costs!.rows.map((r) => r.category)).toEqual(['stay', 'transport', 'activity', 'food', 'other']);
    expect(report.costs!.total).toBe(report.facts[2].value);
  });

  it('marks every booked line with an asterisk, and only those', () => {
    const { trip, scenario } = sample();
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false });
    const lines = [...report.days.flatMap((d) => d.plans), ...(report.undated?.plans ?? [])];
    expect(lines.some((p) => p.booked)).toBe(true);
    expect(lines.some((p) => !p.booked)).toBe(true);
    for (const p of lines) expect(p.text.endsWith(' *'), p.text).toBe(p.booked);
    // A plan booked later gets the mark; the same plan without a booking has none.
    const unbooked = buildScenarioReport({ ...trip, reservations: [] }, scenario, DEFAULT_RATES, { includePrices: false });
    expect(unbooked.days.flatMap((d) => d.plans).every((p) => !p.text.endsWith(' *'))).toBe(true);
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

  it('lists each journey of a busy day on its own line, with no "+N more"', () => {
    const { trip, scenario } = twentyDayTrip();
    // 20 Jul-like day: a train, a bus, a ferry and another train.
    const date = addDays(trip.startDate, 2);
    const leg = (id: string, transportMode: ItineraryItem['transportMode'], title: string, startTime: string): ItineraryItem => ({ id, type: 'transport', transportMode, title, date, startTime, cost: { amount: 10, currency: 'EUR' }, quantity: 1 });
    const busy = { ...scenario, items: [...scenario.items, leg('t1', 'train', 'Train Lisbon → Lagos', '07:05'), leg('b1', 'bus', 'Bus Lagos → Sagres', '11:20'), leg('f1', 'ferry', 'Ferry Sagres → Berlengas', '14:00'), leg('t2', 'train', 'Train Lagos → Faro', '18:45')] };
    const day = buildScenarioReport(trip, busy, DEFAULT_RATES, { includePrices: true }).days.find((d) => d.number === '3')!;
    const journeys = day.plans.map((p) => p.text).filter((text) => /Train|Bus|Ferry/.test(text));
    expect(journeys).toEqual(['07:05 Train Lisbon → Lagos', '11:20 Bus Lagos → Sagres', '14:00 Ferry Sagres → Berlengas', '18:45 Train Lagos → Faro']);
    // With the day's plans, each on its own line, none counted as "+N more".
    expect(day.plans.length).toBe(4 + scenario.items.filter((i) => i.date === date).length);
    expect('more' in day).toBe(false);
    // Each of these fits one line of the plans column, measured in the PDF font.
    for (const p of day.plans) expect(wrappedLines(p.text, p.booked)).toBe(1);
  });

  it('leaves out days with nothing to show, and keeps a check-out the morning after the trip', () => {
    const { trip, scenario } = twentyDayTrip();
    // Days 3 and 4 with nothing planned (no plans, no journeys, no check-in or check-out).
    const quiet = { ...scenario, items: scenario.items.filter((i) => i.date !== addDays(trip.startDate, 2) && i.date !== addDays(trip.startDate, 3)) };
    const report = buildScenarioReport(trip, quiet, DEFAULT_RATES, { includePrices: true });
    const numbers = report.days.map((d) => d.number);
    expect(numbers).not.toContain('3');
    expect(numbers).not.toContain('4');
    expect(numbers.slice(0, 3)).toEqual(['1', '2', '5']);
    // The last check-out, the morning after the trip ends, has its row (no day number).
    expect(numbers.at(-1)).toBe('');
    expect(report.days.at(-1)!.plans.map((p) => p.text)).toEqual(['11:00 Check-out · Guesthouse in San Sebastián']);
    expect(JSON.stringify(scenarioDocument(report))).not.toMatch(/Free day/);
  });

  it('measures text in the PDF font and wraps a line too long for the column, never cutting it', () => {
    expect(textWidth('WWW')).toBeGreaterThan(textWidth('iii') * 2);
    expect(textWidth('Booked', true)).toBeGreaterThan(textWidth('Booked'));

    const { trip, scenario } = twentyDayTrip();
    const long = 'A remarkably long and detailed guided tour of every single cathedral, museum, palace and garden in the old town and its harbour';
    const items = scenario.items.map((i) => (i.id === 'itm0-0' ? { ...i, title: long } : i));
    const day = buildScenarioReport(trip, { ...scenario, items }, DEFAULT_RATES, { includePrices: true }).days[0];
    const line = day.plans.find((p) => p.text.includes('remarkably'))!;
    // Whole, on as many lines as it needs.
    expect(line.text.endsWith(long)).toBe(true);
    expect(line.text).not.toContain('…');
    expect(textWidth(line.text)).toBeGreaterThan(plansColumnWidth());
    expect(wrappedLines(line.text)).toBe(2);
    expect(wrappedLines('09:00 Short walk')).toBe(1);
    const doc = JSON.stringify(scenarioDocument(buildScenarioReport(trip, { ...scenario, items }, DEFAULT_RATES, { includePrices: true })));
    expect(doc).toContain(long);
    expect(doc).not.toMatch(/remarkably[^"]*","noWrap":true/);
    expect(JSON.stringify(scenarioDocument(buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false })))).not.toContain(SECRET);
  });

  it('shows each stay with its total only when prices are included, by the stay price rule', () => {
    const { trip, scenario } = sample();
    const priced = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    const lines = budgetLines(trip, scenario, DEFAULT_RATES);
    for (const [i, stay] of [...scenario.stays].sort((a, b) => a.checkIn.localeCompare(b.checkIn)).entries()) {
      expect(priced.stays[i].price).toBe(formatMoney(lines.find((l) => l.targetId === stay.id)!.totalBase, trip.currency));
    }
    // A whole-stay price is the total, however many rooms.
    const whole = { ...scenario, stays: scenario.stays.map((s, i) => (i === 1 ? { ...s, priceMode: 'total' as const, rooms: 3, nightlyRate: { amount: 500, currency: 'EUR' as const } } : s)) };
    expect(buildScenarioReport(trip, whole, DEFAULT_RATES, { includePrices: true }).stays[1].price).toBe('€500');
    type Table = { table?: { widths: unknown[]; body: unknown[][] } };
    const staysTable = (r: ReturnType<typeof buildScenarioReport>) => (scenarioDocument(r).content as Table[]).filter((b) => b.table?.widths.length && b.table.body.some((row) => JSON.stringify(row).includes('Casa Angelina'))).at(-1)!;
    expect(staysTable(priced).table!.widths.length).toBe(5);
    const plain = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false });
    expect(plain.stays.every((s) => s.price === undefined)).toBe(true);
    expect(staysTable(plain).table!.widths.length).toBe(4);
  });

  it('names a stop on the way by its city or station, never a street', () => {
    const { trip, scenario } = twentyDayTrip();
    const date = addDays(trip.startDate, 2);
    const train = (id: string, via: { name: string; lat: number; lng: number }): ItineraryItem => ({
      id,
      type: 'transport',
      transportMode: 'train',
      title: 'Train Zurich → Paris',
      date,
      startTime: '07:00',
      endTime: '12:00',
      cost: { amount: 90, currency: 'EUR' },
      quantity: 1,
      segments: [
        { from: { name: 'Zürich HB', lat: 47.378, lng: 8.54 }, to: via, departDate: date, departTime: '07:00', arriveDate: date, arriveTime: '08:00' },
        { from: via, to: { name: 'Paris Gare de Lyon', lat: 48.844, lng: 2.374 }, departDate: date, departTime: '08:30', arriveDate: date, arriveTime: '12:00' },
      ],
    });
    const street = { ...scenario, items: [...scenario.items, train('z1', { name: 'Centralbahnstrasse 22', lat: 47.547, lng: 7.589 })] };
    const station = { ...scenario, items: [...scenario.items, train('z2', { name: 'Basel SBB', lat: 47.547, lng: 7.589 })] };
    const line = (sc: Scenario) => buildScenarioReport(trip, sc, DEFAULT_RATES, { includePrices: false }).days.find((d) => d.number === '3')!.plans[0].text;
    expect(line(street)).toBe('07:00 Train Zurich → Paris (via Basel)');
    expect(line(station)).toBe('07:00 Train Zurich → Paris (via Basel SBB)');
    use('es');
    expect(line(street)).toBe('07:00 Train Zurich → Paris (vía Basilea)');
  });

  it('writes each visit of a city in the route on its own', () => {
    const { trip, scenario } = twentyDayTrip();
    const [lisbon, porto] = scenario.destinations;
    const again = { ...lisbon, id: 'dst-again' };
    const visits = {
      ...scenario,
      destinations: [lisbon, porto, again],
      stays: [
        { ...scenario.stays[0], checkIn: trip.startDate, checkOut: addDays(trip.startDate, 1) },
        { ...scenario.stays[1], checkIn: addDays(trip.startDate, 1), checkOut: addDays(trip.startDate, 5) },
        { ...scenario.stays[0], id: 'sty-again', destinationId: 'dst-again', checkIn: addDays(trip.startDate, 5), checkOut: addDays(trip.startDate, 7) },
      ],
      items: [],
    };
    expect(buildScenarioReport(trip, visits, DEFAULT_RATES, { includePrices: false }).route).toEqual([
      { name: 'Lisbon', detail: '1 night' },
      { name: 'Porto', detail: '4 nights' },
      { name: 'Lisbon', detail: '2 nights' },
    ]);
    // The same city saved as one stop, its stays split by another stop's: still two visits, in date order.
    const one = { ...visits, destinations: [lisbon, porto], stays: visits.stays.map((x) => (x.destinationId === 'dst-again' ? { ...x, destinationId: lisbon.id } : x)) };
    expect(buildScenarioReport(trip, one, DEFAULT_RATES, { includePrices: false }).route.map((r) => `${r.name} (${r.detail})`)).toEqual(['Lisbon (1 night)', 'Porto (4 nights)', 'Lisbon (2 nights)']);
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
    expect(report.stays.every((s) => s.price === undefined)).toBe(true);
    expect(text).not.toMatch(/€|EUR|Cost summary|Per person|COST/);
    expect(text).toContain('* Booked');
    expect(text).toContain('BOOKED');
  });

  it('writes the texts and formats in the active language', () => {
    const { trip, scenario } = sample();

    use('es');
    let report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    expect(report.labels.days).toBe('Día a día');
    expect(report.days[0].date).toBe('mié, 12 sept');
    expect(report.facts[0].value).toMatch(/\n8.días$/);
    expect(report.days[0].plans.map((p) => p.text)).toContain('15:00 Check-in · Casa Angelina *');
    expect(report.labels.bookedNote).toBe('* Reservado');
    expect(report.route.map((s) => s.detail)).toEqual(['', '3 noches', '2 noches', '2 noches']);
    expect(report.labels.notBooked).toBe('Sin reservar');
    expect(report.costs!.total).toMatch(/^[\d.]+ €$/);

    use('ro');
    report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: true });
    expect(report.labels.days).toBe('Zi cu zi');
    expect(report.days[0].date).toBe('mie., 12 sept.');
    expect(report.facts[0].value).toMatch(/\n8.zile$/);
    expect(report.labels.notBooked).toBe('Nerezervat');
    expect(report.labels.bookedNote).toBe('* Rezervat');
    expect(report.costs!.total).toMatch(/EUR$/);
    // The app's fonts have no thin or narrow no-break space.
    expect(JSON.stringify(report)).not.toMatch(/[  ]/);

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
    const block = content.find((b) => b.stack?.some((s) => s.text === '* Booked'))!;
    expect(block.unbreakable).toBe(true);
    // The general expenses row is the table's last one here.
    expect(block.stack![0].table!.body.map((row) => row[1].text)).toEqual(['General expenses']);
    // The rows before it stay in the main table, whose header repeats on every page.
    const main = content.find((b) => b.table?.body.some((row) => row[1].text === 'Wed, Sep 12'))!;
    expect(main.table!.body.length).toBe(1 + 8);

    // Nothing booked, no note, and the table stays in one piece.
    const unbooked = { ...trip, reservations: [] };
    const plain = scenarioDocument(buildScenarioReport(unbooked, scenario, DEFAULT_RATES, { includePrices: false })).content as Block[];
    expect(JSON.stringify(plain)).not.toContain('* Booked');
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
