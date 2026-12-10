import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { applyAlternative, budgetLines, DEFAULT_RATES, Stay, stayInTripCurrency, stayNightPrice, stayQuantityLabel, stayTotal, stayUnits } from '@atlas/domain';
import en from '../assets/i18n/en.json';
import { buildSeedTrips } from './data/seed';
import { groupMultiplier } from './features/alternatives/alternatives.logic';

beforeAll(() => {
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
  });
  TestBed.inject(TranslocoService);
});

const stay = (patch: Partial<Stay> = {}): Stay => ({
  id: 'st',
  destinationId: 'd',
  name: 'Hotel',
  checkIn: '2027-07-08',
  checkOut: '2027-07-11', // 3 nights
  nightlyRate: { amount: 120, currency: 'EUR' },
  ...patch,
});

describe('stay prices', () => {
  it('counts per night and per room', () => {
    expect(stayTotal(stay())).toEqual({ amount: 360, currency: 'EUR' });
    expect(stayTotal(stay({ rooms: 2 }))).toEqual({ amount: 720, currency: 'EUR' });
    expect(stayUnits(stay({ rooms: 2 }))).toBe(6);
    expect(stayQuantityLabel(stay({ rooms: 2 }))).toBe('3 nights × 2 rooms');
    expect(stayQuantityLabel(stay())).toBe('3 nights');
  });

  it('counts a total price per room, whatever the nights', () => {
    expect(stayTotal(stay({ priceMode: 'total', nightlyRate: { amount: 500, currency: 'EUR' } }))).toEqual({ amount: 500, currency: 'EUR' });
    expect(stayTotal(stay({ priceMode: 'total', rooms: 2, nightlyRate: { amount: 500, currency: 'EUR' } }))).toEqual({ amount: 1000, currency: 'EUR' });
    expect(stayQuantityLabel(stay({ priceMode: 'total', rooms: 2 }))).toBe('Whole stay × 2 rooms');
    // Comparisons of stays are per night: a 500 total over 3 nights is 166.67 a night.
    expect(stayNightPrice(stay({ priceMode: 'total', nightlyRate: { amount: 500, currency: 'EUR' } }))).toEqual({ amount: 166.67, currency: 'EUR' });
  });

  it('keeps older stays (no mode, no rooms) as they were: per night, one room', () => {
    const trip = buildSeedTrips()[0];
    const before = budgetLines(trip, trip.scenarios[0], DEFAULT_RATES).filter((l) => l.targetType === 'stay').map((l) => l.totalBase);
    const explicit = { ...trip.scenarios[0], stays: trip.scenarios[0].stays.map((s) => ({ ...s, priceMode: 'night' as const, rooms: 1 })) };
    expect(budgetLines(trip, explicit, DEFAULT_RATES).filter((l) => l.targetType === 'stay').map((l) => l.totalBase)).toEqual(before);
  });

  it('shows the rooms and the original price on the budget line', () => {
    const trip = buildSeedTrips()[0];
    const priced = stayInTripCurrency(stay({ id: 'two-rooms', rooms: 2, nightlyRate: { amount: 95, currency: 'CHF' } }), undefined, 'EUR', DEFAULT_RATES);
    const scenario = { ...trip.scenarios[0], stays: [...trip.scenarios[0].stays, priced] };
    const line = budgetLines(trip, scenario, DEFAULT_RATES).find((l) => l.targetId === 'two-rooms')!;
    expect(line.quantityLabel).toBe('3 nights × 2 rooms');
    expect(line.total).toEqual({ amount: 600, currency: 'EUR' });
    expect(line.original).toEqual({ amount: 570, currency: 'CHF' });
  });

  it('prices options per night for every room, and choosing one makes the stay per night', () => {
    const trip = buildSeedTrips()[0];
    const scenario = trip.scenarios[0];
    const group = scenario.alternativeGroups.find((g) => g.kind === 'stay')!;
    const withRooms = { ...scenario, stays: scenario.stays.map((s) => (s.id === group.targetId ? { ...s, rooms: 2, priceMode: 'total' as const } : s)) };
    const target = withRooms.stays.find((s) => s.id === group.targetId)!;
    expect(groupMultiplier(withRooms, group)).toBe(stayUnits({ ...target, priceMode: 'night' }));
    const next = applyAlternative(withRooms, group.id, group.alternatives.at(-1)!.id);
    expect(next.stays.find((s) => s.id === group.targetId)).toMatchObject({ priceMode: 'night', rooms: 2 });
  });
});
