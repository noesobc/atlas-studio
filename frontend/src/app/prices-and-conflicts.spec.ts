import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import {
  applyAlternative,
  budgetLines,
  DEFAULT_RATES,
  Destination,
  emptyScenario,
  findConflicts,
  itemInTripCurrency,
  ItineraryItem,
  priceInTripCurrency,
  repriceScenario,
  resolveConflicts,
  savedPrice,
  Scenario,
  Stay,
  stayInTripCurrency,
  Trip,
} from '@atlas/domain';
import en from '../assets/i18n/en.json';
import { buildSeedTrips } from './data/seed';

// Domain labels (check-in titles…) come from en.json through Transloco.
beforeAll(() => {
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
  });
  TestBed.inject(TranslocoService);
});

const rates = DEFAULT_RATES; // 1 EUR = 1.08 USD = 0.95 CHF

function plan(id: string, patch: Partial<ItineraryItem>): ItineraryItem {
  return { id, type: 'activity', title: id, cost: { amount: 0, currency: 'EUR' }, quantity: 1, ...patch };
}

function scenarioWith(items: ItineraryItem[], extra: Partial<Scenario> = {}): Scenario {
  return { ...emptyScenario('Test'), items, ...extra };
}

describe('prices in the trip currency', () => {
  it('converts a price in another currency and keeps what was entered and the rate', () => {
    const { price, original } = priceInTripCurrency({ amount: 25, currency: 'EUR' }, 'USD', rates);
    expect(price).toEqual({ amount: 27, currency: 'USD' });
    expect(original).toEqual({ amount: 25, currency: 'EUR', rate: 1.08 });
  });

  it('leaves a price in the trip currency as it is, with no original', () => {
    expect(priceInTripCurrency({ amount: 40, currency: 'USD' }, 'USD', rates)).toEqual({ price: { amount: 40, currency: 'USD' } });
  });

  it('rounds to what the currency can show (whole yen)', () => {
    expect(priceInTripCurrency({ amount: 10, currency: 'EUR' }, 'JPY', rates).price).toEqual({ amount: 1620, currency: 'JPY' });
    expect(priceInTripCurrency({ amount: 10, currency: 'USD' }, 'EUR', rates).price.amount).toBe(9.26);
  });

  it('keeps the earlier rate when the entered price has not changed, and converts again when it has', () => {
    const previous = { price: { amount: 27, currency: 'USD' }, original: { amount: 25, currency: 'EUR', rate: 1.08 } };
    const newRates = { ...rates, USD: 1.2 };
    expect(savedPrice({ amount: 25, currency: 'EUR' }, undefined, previous, 'USD', newRates)).toBe(previous);
    expect(savedPrice({ amount: 30, currency: 'EUR' }, undefined, previous, 'USD', newRates)).toEqual({
      price: { amount: 36, currency: 'USD' },
      original: { amount: 30, currency: 'EUR', rate: 1.2 },
    });
    // Back to the trip's currency: the original goes away.
    expect(savedPrice({ amount: 20, currency: 'USD' }, undefined, previous, 'USD', newRates)).toEqual({ price: { amount: 20, currency: 'USD' } });
  });

  it('saves plans and stays with the converted price as the main one', () => {
    const item = itemInTripCurrency(plan('museum', { cost: { amount: 25, currency: 'EUR' }, quantity: 2 }), undefined, 'USD', rates);
    expect(item.cost).toEqual({ amount: 27, currency: 'USD' });
    expect(item.costOriginal).toEqual({ amount: 25, currency: 'EUR', rate: 1.08 });
    // A move keeps the pair untouched.
    expect(itemInTripCurrency({ ...item, date: '2027-07-10' }, item, 'USD', { ...rates, USD: 2 }).cost).toEqual({ amount: 27, currency: 'USD' });
    // A new amount in the trip's currency, even with the old original still attached, drops it.
    const edited = itemInTripCurrency({ ...item, cost: { amount: 40, currency: 'USD' } }, item, 'USD', rates);
    expect(edited.cost).toEqual({ amount: 40, currency: 'USD' });
    expect(edited.costOriginal).toBeUndefined();

    const stay: Stay = { id: 'st', destinationId: 'd', name: 'Hotel', checkIn: '2027-07-08', checkOut: '2027-07-10', nightlyRate: { amount: 95, currency: 'CHF' } };
    const priced = stayInTripCurrency(stay, undefined, 'EUR', rates);
    expect(priced.nightlyRate).toEqual({ amount: 100, currency: 'EUR' });
    expect(priced.nightlyRateOriginal).toMatchObject({ amount: 95, currency: 'CHF' });
  });

  it('prices everything again from the originals when the trip currency changes', () => {
    const converted = itemInTripCurrency(plan('a', { cost: { amount: 25, currency: 'EUR' } }), undefined, 'USD', rates);
    const scenario = repriceScenario(scenarioWith([converted, plan('b', { cost: { amount: 54, currency: 'USD' } })]), 'EUR', rates);
    // Entered in euros: back to 25 € exactly, with no original.
    expect(scenario.items[0].cost).toEqual({ amount: 25, currency: 'EUR' });
    expect(scenario.items[0].costOriginal).toBeUndefined();
    // Entered in dollars in a dollar trip: now 50 € and its original 54 $.
    expect(scenario.items[1].cost).toEqual({ amount: 50, currency: 'EUR' });
    expect(scenario.items[1].costOriginal).toMatchObject({ amount: 54, currency: 'USD' });
  });

  it('shows the price as entered on budget lines, and adds up only the converted one', () => {
    const trip: Trip = buildSeedTrips()[0];
    const item = itemInTripCurrency(plan('extra', { title: 'Boat in CHF', cost: { amount: 95, currency: 'CHF' }, quantity: 2 }), undefined, trip.currency, rates);
    const scenario = { ...trip.scenarios[0], items: [...trip.scenarios[0].items, item] };
    const line = budgetLines(trip, scenario, rates).find((l) => l.targetId === 'extra')!;
    expect(line.total).toEqual({ amount: 200, currency: 'EUR' });
    expect(line.totalBase).toBe(200);
    expect(line.original).toEqual({ amount: 190, currency: 'CHF' });
  });

  it('drops the entered price when an option replaces the plan', () => {
    const trip = buildSeedTrips()[0];
    const scenario = trip.scenarios[0];
    const group = scenario.alternativeGroups[0];
    const withOriginal = { ...scenario, items: scenario.items.map((i) => (i.id === group.targetId ? { ...i, costOriginal: { amount: 1, currency: 'USD', rate: 0.9 } } : i)) };
    const next = applyAlternative(withOriginal, group.id, group.alternatives.at(-1)!.id);
    expect(next.items.find((i) => i.id === group.targetId)!.costOriginal).toBeUndefined();
  });
});

describe('schedule conflicts', () => {
  const day = '2027-07-10';

  it('lets a plan start right when another ends, with no hidden margin', () => {
    const train = plan('train', { type: 'transport', date: day, startTime: '11:15', endTime: '11:26' });
    for (const start of ['11:26', '11:27', '11:29']) {
      expect(findConflicts(scenarioWith([train, plan('visit', { date: day, startTime: start, endTime: '13:00' })]))).toEqual([]);
    }
    expect(findConflicts(scenarioWith([train, plan('visit', { date: day, startTime: '11:25', endTime: '13:00' })]))).toHaveLength(1);
  });

  it('treats a plan without an end time as a moment', () => {
    const lunch = plan('lunch', { date: day, startTime: '13:00' });
    expect(findConflicts(scenarioWith([lunch, plan('walk', { date: day, startTime: '13:30', endTime: '14:00' })]))).toEqual([]);
    expect(findConflicts(scenarioWith([lunch, plan('walk', { date: day, startTime: '12:30', endTime: '13:30' })]))).toHaveLength(1);
    expect(findConflicts(scenarioWith([lunch, plan('call', { date: day, startTime: '13:00' })]))).toHaveLength(1);
  });

  it('compares plans in different time zones by their real times', () => {
    const bucharest: Destination = { id: 'buc', name: 'Bucharest', lat: 44.43, lng: 26.1, timeZone: 'Europe/Bucharest' };
    const zurich: Destination = { id: 'zrh', name: 'Zurich', lat: 47.38, lng: 8.54, timeZone: 'Europe/Zurich' };
    // A night in Bucharest that ends at 11:00 on the 10th, and an evening train in Zurich that day.
    const lodging = plan('lodging', { title: 'Accommodation – Confort Inn', type: 'other', date: '2027-07-09', startTime: '15:00', endDate: day, endTime: '11:00', startZone: 'Europe/Bucharest', endZone: 'Europe/Bucharest', destinationId: 'buc' });
    const train = plan('train', { type: 'transport', title: 'Train Zurich HB – Airport', date: day, startTime: '18:15', endTime: '18:28', startZone: 'Europe/Zurich', endZone: 'Europe/Zurich', destinationId: 'zrh' });
    const extra = { destinations: [bucharest, zurich] };
    expect(findConflicts(scenarioWith([lodging, train], extra))).toEqual([]);

    // 10:00–10:45 in Bucharest is 09:00–09:45 in Zurich: no clash with a 09:50 start there…
    const call = plan('call', { date: day, startTime: '10:00', endTime: '10:45', startZone: 'Europe/Bucharest', endZone: 'Europe/Bucharest' });
    const tour = plan('tour', { date: day, startTime: '09:50', endTime: '11:00', startZone: 'Europe/Zurich', endZone: 'Europe/Zurich' });
    expect(findConflicts(scenarioWith([call, tour], extra))).toEqual([]);
    // …but a 09:30 start there is during the call.
    const early = { ...tour, startTime: '09:30' };
    const [conflict] = findConflicts(scenarioWith([call, early], extra));
    expect([conflict.first.id, conflict.second.id]).toEqual(['call', 'tour']);
  });

  it('counts a journey over several days on the days it covers', () => {
    const night = plan('night-train', { type: 'transport', date: '2027-07-09', startTime: '22:00', endDate: day, endTime: '08:00' });
    expect(findConflicts(scenarioWith([night, plan('breakfast', { date: day, startTime: '07:30', endTime: '08:30' })]))).toMatchObject([{ date: day }]);
    expect(findConflicts(scenarioWith([night, plan('museum', { date: day, startTime: '08:00', endTime: '10:00' })]))).toEqual([]);
  });

  it('keeps a plan without an end time without one when rearranging', () => {
    const items = [plan('a', { date: day, startTime: '10:00', endTime: '11:00' }), plan('b', { date: day, startTime: '10:30' })];
    expect(resolveConflicts(items, day).items.find((i) => i.id === 'b')).toEqual({ ...items[1], startTime: '11:00' });
  });
});
