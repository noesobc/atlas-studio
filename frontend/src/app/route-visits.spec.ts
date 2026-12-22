import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { buildDays, Destination, ItineraryItem, Scenario, Stay, Trip } from '@atlas/domain';
import en from '../assets/i18n/en.json';
import { arrivalDestination } from './features/planner/journey-legs';
import { buildScenarioReport } from './features/scenarios/export/scenario-report';
// Plugs the app's translations into the domain (check-in, check-out…).
import './core/i18n/locale';
import { DEFAULT_RATES } from '@atlas/domain';
import { routeLogistics } from './features/studio/route-logistics';
import { destinationLabels, visitForDate, visitRanges } from './shared/destination-visits';

beforeAll(() => {
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
  });
  TestBed.inject(TranslocoService);
});

const bucharest = { name: 'Bucharest', lat: 44.43, lng: 26.1, country: 'Romania', timeZone: 'Europe/Bucharest' };
const b1: Destination = { id: 'b1', ...bucharest };
const brasov: Destination = { id: 'bv', name: 'Brașov', lat: 45.65, lng: 25.6, country: 'Romania', timeZone: 'Europe/Bucharest' };
const b2: Destination = { id: 'b2', ...bucharest };
const ghent: Destination = { id: 'gh', name: 'Ghent', lat: 51.05, lng: 3.72, country: 'Belgium', timeZone: 'Europe/Brussels' };

const stay = (id: string, destinationId: string, checkIn: string, checkOut: string): Stay => ({ id, destinationId, name: `Hotel ${id}`, checkIn, checkOut, nightlyRate: { amount: 80, currency: 'EUR' } });
const journey = (id: string, patch: Partial<ItineraryItem>): ItineraryItem => ({
  id,
  type: 'transport',
  title: id,
  cost: { amount: 20, currency: 'EUR' },
  quantity: 1,
  ...patch,
});

/** Bucharest 11–12 July, Brașov 12–16, Bucharest again 16–18, Ghent 18–20. */
function romania(items: ItineraryItem[], stays: Stay[] = [stay('s1', 'b1', '2027-07-11', '2027-07-12'), stay('s2', 'bv', '2027-07-12', '2027-07-16'), stay('s3', 'b2', '2027-07-16', '2027-07-18'), stay('s4', 'gh', '2027-07-18', '2027-07-20')]) {
  const scenario: Scenario = { id: 'sc', name: 'Main', description: '', destinations: [b1, brasov, b2, ghent], stays, rentals: [], items, alternativeGroups: [], createdAt: '2027-01-01T00:00:00.000Z' };
  const trip = { id: 't', name: 'Romania and Belgium', startDate: '2027-07-11', endDate: '2027-07-20', scenarios: [scenario], activeScenarioId: 'sc' } as Trip;
  const days = buildDays(trip, scenario);
  return { scenario, days, logistics: routeLogistics(scenario, days, trip.endDate) };
}

// The bus back to Bucharest was saved pointing at the first Bucharest (the nearest city by distance).
const busBack = journey('bus-back', { date: '2027-07-16', startTime: '09:00', endTime: '12:00', destinationId: 'b1', origin: { name: 'Brașov', lat: 45.65, lng: 25.6 }, location: { name: 'Bucharest', lat: 44.43, lng: 26.1 } });

describe('a city visited twice', () => {
  it('is two stops, each with its own dates and stays', () => {
    const { logistics } = romania([busBack]);
    expect(logistics.stops.map((s) => [s.destination.id, s.start, s.end, s.nights])).toEqual([
      ['b1', '2027-07-11', '2027-07-12', 1],
      ['bv', '2027-07-12', '2027-07-16', 4],
      ['b2', '2027-07-16', '2027-07-18', 2],
      ['gh', '2027-07-18', '2027-07-20', 2],
    ]);
  });

  it('gives a journey to the visit that covers its date, not to the first one of the city', () => {
    const { logistics } = romania([busBack]);
    const [first, , second] = logistics.stops;
    expect(second.arrival.map((i) => i.id)).toEqual(['bus-back']);
    expect([...first.arrival, ...first.local]).toEqual([]);
  });

  it('places a new visit without stays in the gap it takes in the route', () => {
    const stays = [stay('s1', 'b1', '2027-07-11', '2027-07-12'), stay('s2', 'bv', '2027-07-12', '2027-07-16'), stay('s4', 'gh', '2027-07-18', '2027-07-20')];
    const { scenario, days, logistics } = romania([busBack], stays);
    expect(visitRanges(scenario, days).get('b2')).toEqual({ start: '2027-07-16', end: '2027-07-18' });
    expect(visitForDate(scenario, visitRanges(scenario, days), 'b1', '2027-07-17')).toBe('b2');
    expect(visitForDate(scenario, visitRanges(scenario, days), 'b1', '2027-07-11')).toBe('b1');
    expect(logistics.stops[2].arrival.map((i) => i.id)).toEqual(['bus-back']);
  });

  it('tells the visits apart in lists, by their dates', () => {
    const { scenario, days } = romania([]);
    const labels = destinationLabels(scenario, days);
    expect(labels.get('bv')).toBe('Brașov');
    expect(labels.get('b1')).toMatch(/^Bucharest · Jul 11/);
    expect(labels.get('b2')).toMatch(/^Bucharest · Jul 16/);
  });

  it('arrives in the visit nearest the arrival day', () => {
    const { scenario, days } = romania([]);
    const place = { name: 'Bucharest Nord', lat: 44.44, lng: 26.07 };
    expect(arrivalDestination(scenario.destinations, days, place, '2027-07-16')).toBe('b2');
    expect(arrivalDestination(scenario.destinations, days, place, '2027-07-11')).toBe('b1');
  });
});

describe('connected journeys', () => {
  // OTP → CRL, then the bus from Charleroi to Ghent the same day.
  const flight = journey('flight', { transportMode: 'flight', date: '2027-07-18', startTime: '06:00', endTime: '08:00', destinationId: 'b2', origin: { name: 'Henri Coandă Airport', lat: 44.57, lng: 26.08 }, location: { name: 'Brussels South Charleroi Airport', lat: 50.46, lng: 4.45 } });
  const bus = journey('bus', { transportMode: 'bus', date: '2027-07-18', startTime: '09:30', endTime: '11:30', destinationId: 'gh', origin: { name: 'Charleroi Airport', lat: 50.46, lng: 4.46 }, location: { name: 'Ghent', lat: 51.05, lng: 3.72 } });

  it('go together in the leg where the last one arrives', () => {
    const { logistics } = romania([flight, bus]);
    const [, , bucharestAgain, ghentStop] = logistics.stops;
    expect(ghentStop.arrival.map((i) => i.id)).toEqual(['flight', 'bus']);
    expect(bucharestAgain.local).toEqual([]);
  });

  it('stay apart when the next one leaves from somewhere else, or before the first arrives', () => {
    const elsewhere = { ...bus, origin: { name: 'Brussels', lat: 50.85, lng: 4.35 } };
    expect(romania([flight, elsewhere]).logistics.stops[2].local.map((i) => i.id)).toEqual(['flight']);
    const tooEarly = { ...bus, startTime: '07:30' };
    expect(romania([flight, tooEarly]).logistics.stops[2].local.map((i) => i.id)).toEqual(['flight']);
  });

  it('keeps a journey placed in a leg by hand there: not moved by its date or by a connection', () => {
    // The flight, set by hand to the leg into the second Bucharest: its bus to Ghent would carry it to Ghent, but it stays.
    const pinnedFlight = { ...flight, destinationId: 'b2', pinnedLeg: true };
    const { logistics } = romania([pinnedFlight, bus]);
    const [, , bucharestAgain, ghentStop] = logistics.stops;
    expect(bucharestAgain.arrival.map((i) => i.id)).toEqual(['flight']);
    expect(ghentStop.arrival.map((i) => i.id)).toEqual(['bus']);
    // Unpinned, the same flight goes with its bus (the rule for connected journeys).
    expect(romania([flight, bus]).logistics.stops[3].arrival.map((i) => i.id)).toEqual(['flight', 'bus']);

    // A journey dated during a stay goes to its leg too when it is pinned there.
    const late = { ...flight, destinationId: 'bv', pinnedLeg: true };
    expect(romania([late]).logistics.stops[1].arrival.map((i) => i.id)).toEqual(['flight']);
  });
});

describe('connected journeys and the stops of the route', () => {
  // Ghent 18–20 July, then Bruges, Breskens and Vlissingen on the way, and Amsterdam 20–23.
  const dest = (id: string, name: string, lat: number, lng: number, country: string): Destination => ({ id, name, lat, lng, country, timeZone: 'Europe/Brussels' });
  const ghent = dest('gnt', 'Ghent', 51.05, 3.72, 'Belgium');
  const bruges = dest('bru', 'Bruges', 51.209, 3.225, 'Belgium');
  const breskens = dest('bre', 'Breskens', 51.398, 3.553, 'Netherlands');
  const vlissingen = dest('vli', 'Vlissingen', 51.442, 3.573, 'Netherlands');
  const amsterdam = dest('ams', 'Amsterdam', 52.379, 4.9, 'Netherlands');
  const at = (name: string, lat: number, lng: number) => ({ name, lat, lng });
  const leg = (id: string, transportMode: ItineraryItem['transportMode'], title: string, start: string, end: string, destinationId: string, origin: ReturnType<typeof at>, location: ReturnType<typeof at>): ItineraryItem =>
    journey(id, { transportMode, title, date: '2027-07-20', startTime: start, endTime: end, destinationId, origin, location });
  // 20 July: each one leaves from where the one before arrives, the same day.
  const day = [
    leg('t1', 'train', 'Train Ghent → Bruges', '08:10', '08:35', 'bru', at('Gent-Sint-Pieters', 51.036, 3.71), at('Brugge station', 51.197, 3.217)),
    leg('b1', 'bus', 'Bus Bruges → Breskens', '10:00', '11:05', 'bre', at('Brugge station', 51.197, 3.217), at('Breskens ferry', 51.399, 3.556)),
    leg('f1', 'ferry', 'Ferry Breskens → Vlissingen', '12:00', '12:25', 'vli', at('Breskens ferry', 51.399, 3.556), at('Vlissingen ferry', 51.444, 3.596)),
    leg('t2', 'train', 'Train Vlissingen → Amsterdam', '14:05', '17:10', 'ams', at('Vlissingen station', 51.444, 3.597), at('Amsterdam Centraal', 52.379, 4.9)),
  ];
  function lowCountries(items: ItineraryItem[], destinations: Destination[] = [ghent, bruges, breskens, vlissingen, amsterdam]) {
    const stays = [stay('g', 'gnt', '2027-07-18', '2027-07-20'), stay('a', 'ams', '2027-07-20', '2027-07-23')];
    const scenario: Scenario = { id: 'sc', name: 'Main', description: '', destinations, stays, rentals: [], items, alternativeGroups: [], createdAt: '2027-01-01T00:00:00.000Z' };
    const trip = { id: 't', name: 'Low Countries', startDate: '2027-07-18', endDate: '2027-07-23', travelers: 2, currency: 'EUR', budget: { target: 0, categoryLimits: {} }, scenarios: [scenario], activeScenarioId: 'sc', reservations: [], payments: [], tasks: [] } as unknown as Trip;
    return { trip, scenario, logistics: routeLogistics(scenario, buildDays(trip, scenario), trip.endDate) };
  }

  it('puts each journey of 20 July in the leg of the stop it reaches: Bruges, Breskens and Vlissingen are stops, so nothing is chained', () => {
    const { logistics } = lowCountries(day);
    expect(logistics.stops.map((s) => [s.destination.name, s.arrival.map((i) => i.id)])).toEqual([
      ['Ghent', []],
      ['Bruges', ['t1']],
      ['Breskens', ['b1']],
      ['Vlissingen', ['f1']],
      ['Amsterdam', ['t2']],
    ]);
    expect(logistics.stops.flatMap((s) => s.local)).toEqual([]);
  });

  it('still chains through a place that is not a stop: OTP → CRL by air, then the bus from Charleroi to Ghent', () => {
    const flightOut = journey('otp', { transportMode: 'flight', title: 'Flight OTP → CRL', date: '2027-07-18', startTime: '06:00', endTime: '08:00', destinationId: 'gnt', origin: at('Henri Coandă Airport', 44.57, 26.08), location: at('Brussels South Charleroi Airport', 50.46, 4.45) });
    const busOut = journey('crl', { transportMode: 'bus', title: 'Bus Charleroi → Ghent', date: '2027-07-18', startTime: '09:30', endTime: '11:30', destinationId: 'gnt', origin: at('Charleroi Airport', 50.46, 4.46), location: at('Gent-Sint-Pieters', 51.036, 3.71) });
    const { logistics } = lowCountries([flightOut, busOut, ...day]);
    expect(logistics.stops[0].arrival.map((i) => i.id)).toEqual(['otp', 'crl']);
    // The day of the four stops is unchanged by it.
    expect(logistics.stops.slice(1).map((s) => s.arrival.map((i) => i.id))).toEqual([['t1'], ['b1'], ['f1'], ['t2']]);
  });

  it('never moves a journey placed in a leg by hand', () => {
    const pinned = day.map((i) => (i.id === 'b1' ? { ...i, destinationId: 'ams', pinnedLeg: true } : i));
    const { logistics } = lowCountries(pinned);
    expect(logistics.stops.find((s) => s.destination.id === 'ams')!.arrival.map((i) => i.id)).toEqual(['b1', 't2']);
    expect(logistics.stops.find((s) => s.destination.id === 'bre')!.arrival).toEqual([]);
  });

  it('shows the four journeys of 20 July in the PDF, each on its line in time order, and the route with every stop', () => {
    const { trip, scenario } = lowCountries(day);
    const report = buildScenarioReport(trip, scenario, DEFAULT_RATES, { includePrices: false });
    const july20 = report.days.find((d) => d.number === '3')!;
    expect(july20.plans.map((p) => p.text)).toEqual([
      '08:10 Train Ghent → Bruges',
      '10:00 Bus Bruges → Breskens',
      '11:00 Check-out · Hotel g',
      '12:00 Ferry Breskens → Vlissingen',
      '14:05 Train Vlissingen → Amsterdam',
      '15:00 Check-in · Hotel a',
    ]);
    expect(report.route.map((r) => r.name)).toEqual(['Ghent', 'Bruges', 'Breskens', 'Vlissingen', 'Amsterdam']);
  });
});
