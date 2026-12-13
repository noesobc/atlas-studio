import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import {
  applyAlternative,
  busyIntervals,
  emptyScenario,
  findConflicts,
  ItineraryItem,
  layovers,
  layoverSummary,
  legItems,
  moveItem,
  Place,
  resolveConflicts,
  routeLabel,
  Scenario,
  shiftScenario,
  TransportSegment,
  viaLabel,
  withSegments,
} from '@atlas/domain';
import en from '../assets/i18n/en.json';
// Plugs Transloco into the domain's texts.
import './core/i18n/locale';

beforeAll(() => {
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
  });
  TestBed.inject(TranslocoService);
});

const madrid: Place = { name: 'Madrid-Barajas', lat: 40.4719, lng: -3.5626 };
const zurich: Place = { name: 'Zurich Airport', lat: 47.4582, lng: 8.5555 };
const frankfurt: Place = { name: 'Frankfurt Airport', lat: 50.0379, lng: 8.5622 };
const tokyo: Place = { name: 'Narita', lat: 35.772, lng: 140.3929 };

/** MAD → ZRH landing at 08:00, ZRH → NRT leaving at 20:00: a 12-hour stop in Zurich. */
function zurichFlight(leaveAirport: boolean): ItineraryItem {
  const segments: TransportSegment[] = [
    { from: madrid, to: zurich, departDate: '2027-05-01', departTime: '05:55', arriveDate: '2027-05-01', arriveTime: '08:00', leaveAirport },
    { from: zurich, to: tokyo, departDate: '2027-05-01', departTime: '20:00', arriveDate: '2027-05-02', arriveTime: '15:45' },
  ];
  return withSegments({ id: 'flight', type: 'transport', transportMode: 'flight', title: 'Madrid → Tokyo', cost: { amount: 640, currency: 'EUR' }, quantity: 1, segments });
}

const visit: ItineraryItem = {
  id: 'visit',
  type: 'activity',
  title: 'Old town of Zurich',
  date: '2027-05-01',
  startTime: '10:00',
  endTime: '16:00',
  startZone: 'Europe/Zurich',
  endZone: 'Europe/Zurich',
  location: { name: 'Zurich', lat: 47.3769, lng: 8.5417 },
  cost: { amount: 0, currency: 'EUR' },
  quantity: 1,
};

function scenarioWith(items: ItineraryItem[], extra: Partial<Scenario> = {}): Scenario {
  return { ...emptyScenario('Test'), items, ...extra };
}

describe('journeys with stops', () => {
  it('derive the journey from its first and last legs, with the zones of each place', () => {
    const flight = zurichFlight(true);
    expect(flight).toMatchObject({
      origin: madrid,
      location: tokyo,
      date: '2027-05-01',
      startTime: '05:55',
      startZone: 'Europe/Madrid',
      endDate: '2027-05-02',
      endTime: '15:45',
      endZone: 'Asia/Tokyo',
    });
    expect(flight.segments!.map((s) => [s.departZone, s.arriveZone])).toEqual([
      ['Europe/Madrid', 'Europe/Zurich'],
      ['Europe/Zurich', 'Asia/Tokyo'],
    ]);
    // A single leg is no stop: the journey is a plain one again.
    expect(withSegments({ ...flight, segments: flight.segments!.slice(0, 1) }).segments).toBeUndefined();
  });

  it('list each layover with its place, times, real length and whether it is free', () => {
    expect(layovers(zurichFlight(true))).toEqual([
      { index: 0, place: zurich, startDate: '2027-05-01', start: '08:00', endDate: '2027-05-01', end: '20:00', zone: 'Europe/Zurich', minutes: 720, free: true },
    ]);
    expect(layovers(zurichFlight(false))[0].free).toBe(false);
    expect(layoverSummary(zurichFlight(true))).toBe('12h layover in Zurich Airport · you leave the airport');
    expect(layoverSummary(zurichFlight(false))).toBe('12h layover in Zurich Airport');
    expect(viaLabel(zurichFlight(true))).toBe('via Zurich Airport');
    expect(routeLabel(zurichFlight(false))).toBe('Madrid-Barajas → Zurich Airport → Narita · 12h layover in Zurich Airport');
    expect(routeLabel(visit)).toBe('');
    expect(legItems(zurichFlight(true)).map((l) => [l.date, l.startTime, l.endDate, l.endTime])).toEqual([
      ['2027-05-01', '05:55', undefined, '08:00'],
      ['2027-05-01', '20:00', '2027-05-02', '15:45'],
    ]);
  });

  it('are busy except during the free layovers', () => {
    const free = busyIntervals(zurichFlight(true));
    expect(free.map((p) => [p.startTime, p.endTime, p.endDate])).toEqual([
      ['05:55', '08:00', undefined],
      ['20:00', '15:45', '2027-05-02'],
    ]);
    // Spent at the airport: one part, as a journey without stops.
    const airport = busyIntervals(zurichFlight(false));
    expect(airport.map((p) => [p.startTime, p.endTime, p.endDate])).toEqual([['05:55', '15:45', '2027-05-02']]);
    // A plan without stops is itself.
    expect(busyIntervals(visit)).toEqual([visit]);
  });

  it('a 12-hour free layover in Zurich leaves room for a visit to the city', () => {
    const items = [zurichFlight(true), visit];
    expect(findConflicts(scenarioWith(items))).toEqual([]);
    const resolved = resolveConflicts(items, '2027-05-01');
    expect(resolved.moved).toEqual([]);
    expect(resolved.unplaced).toEqual([]);
    expect(resolved.items.find((i) => i.id === 'visit')).toEqual(visit);
  });

  it('the same visit clashes when the traveller stays at the airport', () => {
    const items = [zurichFlight(false), visit];
    const conflicts = findConflicts(scenarioWith(items));
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].first.id).toBe('flight');
    expect(conflicts[0].second.id).toBe('visit');
    // The journey takes the rest of the day: no free slot to move the visit to.
    const resolved = resolveConflicts(items, '2027-05-01');
    expect(resolved.moved).toEqual([]);
    expect(resolved.unplaced).toEqual(['visit']);
  });

  it('a plan during a non-free part of the journey still clashes', () => {
    const breakfast = { ...visit, id: 'breakfast', title: 'Breakfast', startTime: '07:00', endTime: '07:45' };
    const conflicts = findConflicts(scenarioWith([zurichFlight(true), breakfast]));
    expect(conflicts.map((c) => c.second.id)).toEqual(['breakfast']);
  });

  it('move every leg together, by days or by real time', () => {
    const flight = zurichFlight(true);
    const nextDay = moveItem(flight, '2027-05-03');
    expect(nextDay.segments!.map((s) => [s.departDate, s.departTime, s.arriveDate, s.arriveTime])).toEqual([
      ['2027-05-03', '05:55', '2027-05-03', '08:00'],
      ['2027-05-03', '20:00', '2027-05-04', '15:45'],
    ]);
    expect([nextDay.date, nextDay.endDate]).toEqual(['2027-05-03', '2027-05-04']);

    // Two hours later: every time moves two real hours, each in its own zone.
    const later = moveItem(flight, '2027-05-01', '07:55');
    expect(later.segments!.map((s) => [s.departTime, s.arriveTime, s.arriveDate])).toEqual([
      ['07:55', '10:00', '2027-05-01'],
      ['22:00', '17:45', '2027-05-02'],
    ]);
    expect([later.startTime, later.endTime, later.endDate]).toEqual(['07:55', '17:45', '2027-05-02']);
    expect(layovers(later)[0].minutes).toBe(720);
  });

  it('move with the whole trip, arrival day included', () => {
    const flight = zurichFlight(true);
    const shifted = shiftScenario(scenarioWith([flight]), 2).items[0];
    expect([shifted.date, shifted.endDate]).toEqual(['2027-05-03', '2027-05-04']);
    expect(shifted.segments!.map((s) => [s.departDate, s.arriveDate])).toEqual([
      ['2027-05-03', '2027-05-03'],
      ['2027-05-03', '2027-05-04'],
    ]);
  });

  it('keep their times when an option of a comparison is chosen: only price and provider change', () => {
    const legs: TransportSegment[] = [
      { from: madrid, to: frankfurt, departDate: '2027-05-01', departTime: '07:00', arriveDate: '2027-05-01', arriveTime: '09:35' },
      { from: frankfurt, to: tokyo, departDate: '2027-05-01', departTime: '11:40', arriveDate: '2027-05-02', arriveTime: '07:00' },
    ];
    const flight = withSegments({ id: 'f', type: 'transport', title: 'MAD → NRT', cost: { amount: 700, currency: 'EUR' }, quantity: 1, segments: legs });
    const scenario = scenarioWith([flight], {
      alternativeGroups: [
        {
          id: 'g',
          targetId: 'f',
          kind: 'transport',
          title: 'Flights',
          selectedAlternativeId: 'b',
          alternatives: [
            { id: 'a', title: 'Cheaper flight', provider: 'Lufthansa', details: '', price: { amount: 550, currency: 'EUR' }, startTime: '06:00', endTime: '20:00' },
            { id: 'b', title: 'Current flight', provider: 'Iberia', details: '', price: { amount: 700, currency: 'EUR' } },
          ],
        },
      ],
    });
    const applied = applyAlternative(scenario, 'g', 'a').items[0];
    expect(applied.cost.amount).toBe(550);
    expect([applied.startTime, applied.endTime, applied.endDate]).toEqual(['07:00', '07:00', '2027-05-02']);
    expect(applied.segments).toEqual(flight.segments);
  });
});
