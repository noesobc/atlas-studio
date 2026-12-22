import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import {
  AlternativeGroup,
  applyAlternative,
  budgetLines,
  buildDays,
  currenciesInUse,
  DEFAULT_RATES,
  Destination,
  duplicateScenario,
  findConflicts,
  ItineraryItem,
  removeDestination,
  Rental,
  rentalDayPrice,
  rentalDays,
  rentalEvents,
  rentalInTripCurrency,
  rentalQuantityLabel,
  rentalTotal,
  repriceScenario,
  Scenario,
  shiftScenario,
  Trip,
  withRentalZones,
} from '@atlas/domain';
import en from '../assets/i18n/en.json';
import { buildSeedTrips } from './data/seed';
import { groupMultiplier } from './features/alternatives/alternatives.logic';
import { rentalFromItem } from './features/planner/rental-form.dialog';
import { buildScenarioReport } from './features/scenarios/export/scenario-report';
import { routeLogistics } from './features/studio/route-logistics';

beforeAll(() => {
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
  });
  TestBed.inject(TranslocoService);
});

const rental = (patch: Partial<Rental> = {}): Rental => ({
  id: 'rnt1',
  destinationId: 'lis',
  name: 'Compact car',
  pickupDate: '2028-06-02',
  pickupTime: '10:00',
  dropoffDate: '2028-06-05',
  dropoffTime: '10:00',
  price: { amount: 40, currency: 'EUR' },
  ...patch,
});

const lisbon: Destination = { id: 'lis', name: 'Lisbon', lat: 38.72, lng: -9.14, timeZone: 'Europe/Lisbon' };
const porto: Destination = { id: 'opo', name: 'Porto', lat: 41.15, lng: -8.61, timeZone: 'Europe/Lisbon' };

/** A small trip: Lisbon then Porto, with one rental in Lisbon. */
function trip(rentals: Rental[] = [rental()], items: ItineraryItem[] = []): { trip: Trip; scenario: Scenario } {
  const scenario: Scenario = {
    id: 'sc1',
    name: 'Main',
    description: '',
    destinations: [lisbon, porto],
    stays: [
      { id: 'st1', destinationId: 'lis', name: 'Lisbon flat', checkIn: '2028-06-01', checkOut: '2028-06-06', nightlyRate: { amount: 100, currency: 'EUR' } },
      { id: 'st2', destinationId: 'opo', name: 'Porto flat', checkIn: '2028-06-06', checkOut: '2028-06-08', nightlyRate: { amount: 90, currency: 'EUR' } },
    ],
    rentals,
    items,
    alternativeGroups: [],
    createdAt: '2028-01-01T00:00:00.000Z',
  };
  const t: Trip = {
    id: 'trp1',
    name: 'Portugal',
    country: 'Portugal',
    startDate: '2028-06-01',
    endDate: '2028-06-08',
    travelers: 2,
    currency: 'EUR',
    budget: { target: 3000, categoryLimits: {} },
    status: 'planning',
    ownerId: 'u1',
    activeScenarioId: 'sc1',
    primaryScenarioId: 'sc1',
    scenarios: [scenario],
    reservations: [],
    payments: [],
    tasks: [],
    createdAt: '2028-01-01T00:00:00.000Z',
    updatedAt: '2028-01-01T00:00:00.000Z',
  };
  return { trip: t, scenario };
}

describe('rental days', () => {
  it('counts 24-hour blocks from the pick-up, rounded up', () => {
    expect(rentalDays(rental())).toBe(3);
    // One minute late is one more day.
    expect(rentalDays(rental({ dropoffTime: '10:01' }))).toBe(4);
    expect(rentalDays(rental({ dropoffTime: '09:00' }))).toBe(3);
    // A few hours the same day is one day.
    expect(rentalDays(rental({ dropoffDate: '2028-06-02', pickupTime: '09:00', dropoffTime: '18:00' }))).toBe(1);
  });

  it('counts calendar days when a time is missing, and at least one', () => {
    expect(rentalDays(rental({ pickupTime: undefined }))).toBe(3);
    expect(rentalDays(rental({ dropoffTime: undefined, dropoffDate: '2028-06-06' }))).toBe(4);
    expect(rentalDays(rental({ pickupTime: undefined, dropoffTime: undefined, dropoffDate: '2028-06-02' }))).toBe(1);
  });

  it('counts real time when the two ends are in different zones', () => {
    // 10:00 in Madrid is 08:00 UTC; 10:00 in Lisbon is 09:00 UTC: 3 days and 1 hour, so 4 days.
    expect(rentalDays(rental({ pickupZone: 'Europe/Madrid', dropoffZone: 'Europe/Lisbon' }))).toBe(4);
    // The other way round it is 1 hour short of 3 days: 3 days.
    expect(rentalDays(rental({ pickupZone: 'Europe/Lisbon', dropoffZone: 'Europe/Madrid' }))).toBe(3);
  });

  it('takes the zones from its places, else from its destination', () => {
    expect(withRentalZones(rental(), [lisbon])).toMatchObject({ pickupZone: 'Europe/Lisbon', dropoffZone: 'Europe/Lisbon' });
    const madrid = { name: 'Madrid airport', lat: 40.49, lng: -3.57 };
    expect(withRentalZones(rental({ dropoff: madrid }), [lisbon])).toMatchObject({ pickupZone: 'Europe/Lisbon', dropoffZone: 'Europe/Madrid' });
  });
});

describe('rental prices', () => {
  it('multiplies a price per day by the days, and keeps a total as it is', () => {
    expect(rentalTotal(rental())).toEqual({ amount: 120, currency: 'EUR' });
    expect(rentalQuantityLabel(rental())).toBe('3 days');
    const whole = rental({ priceMode: 'total', price: { amount: 150, currency: 'EUR' } });
    expect(rentalTotal(whole)).toEqual({ amount: 150, currency: 'EUR' });
    expect(rentalQuantityLabel(whole)).toBe('Whole rental');
    // Comparisons are per day: 150 over 3 days is 50 a day.
    expect(rentalDayPrice(whole)).toEqual({ amount: 50, currency: 'EUR' });
  });

  it('is a transport line of the budget: 3 days at €40 a day add up to €120', () => {
    const { trip: t, scenario } = trip();
    const line = budgetLines(t, scenario, DEFAULT_RATES).find((l) => l.targetId === 'rnt1')!;
    expect(line).toMatchObject({ targetType: 'rental', category: 'transport', title: 'Compact car', quantity: 3, quantityLabel: '3 days', total: { amount: 120, currency: 'EUR' }, totalBase: 120, status: 'estimated' });
  });

  it('is saved in the trip currency, keeping the price as entered', () => {
    const priced = rentalInTripCurrency(rental({ price: { amount: 200, currency: 'RON' } }), undefined, 'EUR', DEFAULT_RATES);
    expect(priced.price.currency).toBe('EUR');
    expect(priced.priceOriginal).toMatchObject({ amount: 200, currency: 'RON' });
    const { trip: t, scenario } = trip([priced]);
    const line = budgetLines(t, scenario, DEFAULT_RATES).find((l) => l.targetId === 'rnt1')!;
    expect(line.original).toEqual({ amount: 600, currency: 'RON' });
    // Its currency is in use, and a new trip currency prices it again from what was entered.
    expect(currenciesInUse([t]).has('RON')).toBe(true);
    const repriced = repriceScenario(scenario, 'USD', DEFAULT_RATES).rentals[0];
    expect(repriced.price.currency).toBe('USD');
    expect(repriced.priceOriginal).toMatchObject({ amount: 200, currency: 'RON' });
  });
});

describe('rental markers', () => {
  it('has a pick-up and a drop-off, at the usual time when none is set', () => {
    const { scenario } = trip([rental({ dropoffTime: undefined })]);
    expect(rentalEvents(scenario).map((e) => [e.id, e.date, e.time, e.explicit])).toEqual([
      ['rnt1:pickup', '2028-06-02', '10:00', true],
      ['rnt1:dropoff', '2028-06-05', '10:00', false],
    ]);
    expect(rentalEvents(scenario, '2028-06-05').map((e) => e.moment)).toEqual(['dropoff']);
  });

  it('never conflicts with the plans of the day', () => {
    const tour: ItineraryItem = { id: 'tour', type: 'activity', title: 'Tour', date: '2028-06-02', startTime: '09:30', endTime: '11:00', destinationId: 'lis', cost: { amount: 0, currency: 'EUR' }, quantity: 1 };
    const { scenario } = trip([rental()], [tour]);
    expect(findConflicts(scenario)).toEqual([]);
  });
});

describe('rentals in a scenario', () => {
  it('are copied with new ids when the scenario is duplicated, pointing at the copied stops', () => {
    const { scenario } = trip();
    const copy = duplicateScenario(scenario, 'Copy');
    expect(copy.rentals).toHaveLength(1);
    expect(copy.rentals[0].id).not.toBe('rnt1');
    expect(copy.rentals[0]).toMatchObject({ name: 'Compact car', price: { amount: 40, currency: 'EUR' } });
    expect(copy.destinations.map((d) => d.id)).toContain(copy.rentals[0].destinationId);
  });

  it('move with the trip dates and lose their stop when it is removed', () => {
    const { scenario } = trip();
    expect(shiftScenario(scenario, 2).rentals[0]).toMatchObject({ pickupDate: '2028-06-04', dropoffDate: '2028-06-07' });
    const without = removeDestination(scenario, 'lis');
    expect(without.rentals).toHaveLength(1);
    expect(without.rentals[0].destinationId).toBeUndefined();
  });

  it('compares options per day: choosing one sets the company and the price per day', () => {
    const group: AlternativeGroup = {
      id: 'g1',
      kind: 'rental',
      title: 'Car rental in Lisbon',
      targetId: 'rnt1',
      selectedAlternativeId: 'a1',
      alternatives: [
        { id: 'a1', title: 'Compact car', provider: '', details: '', price: { amount: 50, currency: 'EUR' } },
        { id: 'a2', title: 'SUV', provider: 'Sixt', details: '', price: { amount: 65, currency: 'EUR' } },
      ],
    };
    const { scenario } = trip([rental({ priceMode: 'total', price: { amount: 150, currency: 'EUR' } })]);
    const compared = { ...scenario, alternativeGroups: [group] };
    expect(groupMultiplier(compared, group)).toBe(3);
    const chosen = applyAlternative(compared, 'g1', 'a2').rentals[0];
    expect(chosen).toMatchObject({ name: 'SUV', provider: 'Sixt', priceMode: 'day', price: { amount: 65, currency: 'EUR' } });
    expect(rentalTotal(chosen)).toEqual({ amount: 195, currency: 'EUR' });
  });

  it('go in their stop of Route & logistics; without one, in the stop of their pick-up day', () => {
    const { trip: t, scenario } = trip([rental(), rental({ id: 'rnt2', destinationId: undefined, pickupDate: '2028-06-06', dropoffDate: '2028-06-07' })]);
    const logistics = routeLogistics(scenario, buildDays(t, scenario), t.endDate);
    expect(logistics.stops.map((s) => s.rentals.map((r) => r.id))).toEqual([['rnt1'], ['rnt2']]);
  });

  it('show their pick-up and drop-off in the PDF, and count in its transport costs', () => {
    const { trip: t, scenario } = trip();
    const report = buildScenarioReport(t, scenario, DEFAULT_RATES, { includePrices: true });
    const day = (n: string) => report.days.find((d) => d.number === n)!.plans.map((p) => p.text);
    expect(day('2')).toEqual(['10:00 Pick-up · Compact car']);
    expect(day('5')).toEqual(['10:00 Drop-off · Compact car']);
    // Days with nothing to show (the car simply held) are left out.
    expect(report.days.map((d) => d.number)).toEqual(['1', '2', '5', '6', '8']);
    // The car's €120 (3 days at €40) is in the cost summary.
    expect(report.costs!.rows.find((r) => r.category === 'transport')!.total).toBe('€120');
  });
});

describe('a rental held beyond its stop', () => {
  const lagos: Destination = { id: 'lag', name: 'Lagos', lat: 37.1, lng: -8.67, timeZone: 'Europe/Lisbon' };
  function covered(r: Rental): string[][] {
    const { trip: t, scenario } = trip([r]);
    const sc: Scenario = {
      ...scenario,
      destinations: [lisbon, porto, lagos],
      stays: [...scenario.stays, { id: 'st3', destinationId: 'lag', name: 'Lagos flat', checkIn: '2028-06-08', checkOut: '2028-06-08', nightlyRate: { amount: 0, currency: 'EUR' } }],
    };
    return routeLogistics(sc, buildDays(t, sc), t.endDate).stops.map((s) => s.carried.map((c) => `${c.rental.id} from ${c.from.name}`));
  }

  it('shows a line in the later stops it covers, naming where it was picked up', () => {
    expect(covered(rental({ dropoffDate: '2028-06-08' }))).toEqual([[], ['rnt1 from Lisbon'], []]);
  });

  it('shows nothing when it is dropped off before the next stop begins', () => {
    expect(covered(rental())).toEqual([[], [], []]);
  });

  it('covers a stop it is dropped off in on its first day, but not one far away', () => {
    expect(covered(rental({ dropoffDate: '2028-06-06', dropoff: { name: 'Porto airport', lat: 41.24, lng: -8.68 } }))).toEqual([[], ['rnt1 from Lisbon'], []]);
    expect(covered(rental({ dropoffDate: '2028-06-06', dropoff: { name: 'Lisbon airport', lat: 38.77, lng: -9.13 } }))).toEqual([[], [], []]);
  });
});

describe('converting a car journey into a rental', () => {
  it('fills the rental from the journey: its days, times, start and total price', () => {
    const drive: ItineraryItem = {
      id: 'drv',
      type: 'transport',
      transportMode: 'car',
      title: 'Car to Orheiul Vechi',
      date: '2028-06-02',
      startTime: '09:00',
      endDate: '2028-06-04',
      endTime: '18:00',
      origin: { name: 'Lisbon airport', lat: 38.77, lng: -9.13 },
      location: { name: 'Porto', lat: 41.15, lng: -8.61 },
      destinationId: 'opo',
      cost: { amount: 35, currency: 'EUR' },
      quantity: 3,
      notes: 'Full insurance',
    };
    // The form resolves its destination by date (destinationForDate): here, the journey's own.
    expect(rentalFromItem(drive, 'opo', '2028-06-01')).toEqual({
      destinationId: 'opo',
      name: 'Car to Orheiul Vechi',
      pickup: { name: 'Lisbon airport', lat: 38.77, lng: -9.13 },
      pickupDate: '2028-06-02',
      pickupTime: '09:00',
      dropoffDate: '2028-06-04',
      dropoffTime: '18:00',
      priceMode: 'total',
      price: { amount: 105, currency: 'EUR' },
      notes: 'Full insurance',
    });
  });

  it('keeps the sample trip in step: the Moldova car is a rental of the northern route', () => {
    const moldova = buildSeedTrips().find((x) => x.name.startsWith('Moldova'))!;
    const northern = moldova.scenarios.find((s) => s.name === 'Northern route')!;
    expect(northern.rentals.map((r) => [r.name, rentalDays(r)])).toEqual([['Compact car', 5]]);
    expect(northern.items.some((i) => i.title === 'Car rental')).toBe(false);
  });
});
