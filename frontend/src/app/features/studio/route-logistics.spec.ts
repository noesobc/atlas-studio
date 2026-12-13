import { buildDays, ItineraryItem, Scenario, Trip } from '@atlas/domain';
import { buildSeedTrips } from '../../data/seed';
import { routeLogistics } from './route-logistics';

const seed = (name: string, scenario?: string) => {
  const trip = buildSeedTrips().find((t) => t.name.startsWith(name))!;
  const sc = trip.scenarios.find((s) => !scenario || s.name === scenario)!;
  return { trip, sc, logistics: routeLogistics(sc, buildDays(trip, sc), trip.endDate) };
};
const titles = (items: ItineraryItem[]) => items.map((i) => i.title);

describe('route logistics', () => {
  it('puts each journey in the leg that reaches its destination, and the flights home last', () => {
    const { logistics } = seed('Amalfi', 'Balanced');
    expect(logistics.stops.map((s) => [s.destination.name, titles(s.arrival)])).toEqual([
      ['Naples', ['Flight Barcelona → Naples']],
      ['Praiano', ['Private transfer to Praiano']],
      ['Capri', ['Ferry Positano → Capri']],
      ['Ravello', ['Transfer Capri → Ravello']],
    ]);
    expect(titles(logistics.return)).toEqual(['Return to Barcelona']);
  });

  it('dates each stop by its stays, or by its plans for a stop without them (never by the way home)', () => {
    const { logistics } = seed('Amalfi', 'Balanced');
    const [naples, praiano] = logistics.stops;
    expect([naples.start, naples.end, naples.nights]).toEqual(['2029-09-12', '2029-09-12', 0]);
    expect([praiano.start, praiano.end, praiano.nights]).toEqual(['2029-09-12', '2029-09-15', 3]);
    expect(praiano.stays.map((s) => [s.stay.name, s.nights])).toEqual([['Casa Angelina', 3]]);
  });

  it('keeps the taxi from the airport with the flight there, and the bus back of a day trip as a local journey', () => {
    const { logistics } = seed('Moldova', 'Base in Chișinău');
    const [chisinau, , soroca] = logistics.stops;
    expect(titles(chisinau.arrival)).toEqual(['Flight Madrid → Chișinău', 'Taxi to the center']);
    expect(titles(chisinau.local)).toEqual(['Bus back to Chișinău']);
    expect(titles(soroca.arrival)).toEqual(['Bus to Soroca']);
    expect(titles(logistics.return)).toEqual(['Taxi to the airport', 'Flight Chișinău → Madrid']);
  });

  it('leaves out journeys without a date (general expenses) and plans that are not journeys', () => {
    const { trip, sc } = seed('Moldova', 'Northern route');
    const all = routeLogistics(sc, buildDays(trip, sc), trip.endDate);
    const listed = [...all.stops.flatMap((s) => [...s.arrival, ...s.local]), ...all.return];
    expect(listed.every((i) => i.type === 'transport' && !!i.date)).toBe(true);
    expect(titles(listed)).not.toContain('Fuel');
  });

  it('gives a journey without a destination to the destination of its day', () => {
    const trip = { startDate: '2027-01-01', endDate: '2027-01-05' } as Trip;
    const sc: Scenario = {
      id: 's', name: 'S', description: '', createdAt: '', alternativeGroups: [], rentals: [],
      destinations: [{ id: 'a', name: 'A', lat: 0, lng: 0 }, { id: 'b', name: 'B', lat: 1, lng: 1 }],
      stays: [
        { id: 'sa', destinationId: 'a', name: 'Hotel A', checkIn: '2027-01-01', checkOut: '2027-01-03', nightlyRate: { amount: 50, currency: 'EUR' } },
        { id: 'sb', destinationId: 'b', name: 'Hotel B', checkIn: '2027-01-03', checkOut: '2027-01-05', nightlyRate: { amount: 50, currency: 'EUR' } },
      ],
      items: [
        { id: 't1', type: 'transport', title: 'Train to B', date: '2027-01-03', destinationId: 'b', cost: { amount: 20, currency: 'EUR' }, quantity: 1 },
        { id: 't2', type: 'transport', title: 'Cable car', date: '2027-01-04', cost: { amount: 5, currency: 'EUR' }, quantity: 1 },
        { id: 't3', type: 'transport', title: 'Taxi', date: '2027-01-02', destinationId: 'a', cost: { amount: 5, currency: 'EUR' }, quantity: 1 },
      ],
    };
    const r = routeLogistics(sc, buildDays(trip, sc), trip.endDate);
    expect(titles(r.stops[1].arrival)).toEqual(['Train to B']);
    expect(titles(r.stops[1].local)).toEqual(['Cable car']);
    expect(titles(r.stops[0].local)).toEqual(['Taxi']);
    expect(r.return).toEqual([]);
  });

  it('counts each night of a stop once, even when two of its stays share nights', () => {
    const { trip, sc } = seed('Moldova', 'Base in Chișinău');
    const chisinau = sc.destinations[0];
    // A second stay over three of the same nights (a warning, never a conflict).
    const overlap = { ...sc.stays[0], id: 'extra', name: 'Hostel', checkIn: '2027-05-16', checkOut: '2027-05-19' };
    const r = routeLogistics({ ...sc, stays: [...sc.stays, overlap] }, buildDays(trip, sc), trip.endDate);
    const stop = r.stops.find((s) => s.destination.id === chisinau.id)!;
    expect([stop.start, stop.end]).toEqual(['2027-05-14', '2027-05-21']);
    expect(stop.stays.map((s) => s.nights)).toEqual([7, 3]);
    expect(stop.nights).toBe(7);
  });
});
