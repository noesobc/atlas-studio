import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { applyAlternative, arrivalDayIssue, arrivalFor, budgetLines, compactRange, DEFAULT_RATES, duplicateScenario, findConflicts, formatDate, formatDuration, formatMoney, inferArrivalDate, itemDuration, itemTimeLabel, itemZoneLabel, MAX_JOURNEY_MINUTES, migrateTripZones, moveItem, rangeLabel, realMinutes, resolveConflicts, stayEvents, summarize, timeToMinutes, Trip, tripCountries, withInferredArrival, zoneAt, zoneShortName } from '@atlas/domain';
import en from '../assets/i18n/en.json';
import { buildSeedTrips, localizeSampleTrips } from './data/seed';
import { alternativeOptions, groupStatus } from './features/alternatives/alternatives.logic';
import { plural } from './core/i18n/plural';

// Domain labels (plurals, durations, "All day"…) come from en.json through Transloco.
beforeAll(() => {
  TestBed.configureTestingModule({
    imports: [TranslocoTestingModule.forRoot({ langs: { en }, translocoConfig: { availableLangs: ['en'], defaultLang: 'en' }, preloadLangs: true })],
  });
  TestBed.inject(TranslocoService);
});

function amalfi(): Trip {
  return buildSeedTrips()[0];
}

describe('budget', () => {
  it('reproduces the prototype totals for each scenario', () => {
    const trip = amalfi();
    const totals = trip.scenarios.map((s) => summarize(trip, s, DEFAULT_RATES).total);
    expect(totals).toEqual([2340, 3180, 2060]);
  });

  it('derives line status from reservations and payments', () => {
    const trip = amalfi();
    const lines = budgetLines(trip, trip.scenarios[0], DEFAULT_RATES);
    expect(lines.find((l) => l.title === 'Flight Barcelona → Naples')?.status).toBe('paid');
    expect(lines.find((l) => l.title === 'Casa Angelina')?.status).toBe('reserved');
    expect(lines.find((l) => l.title === 'Dinner in Capri')?.status).toBe('estimated');
  });

  it('converts foreign currencies into the trip currency', () => {
    const trip = amalfi();
    const scenario = structuredClone(trip.scenarios[1]); // unbooked, so lines use their estimate
    scenario.items = [{ ...scenario.items[0], cost: { amount: 108, currency: 'USD' }, quantity: 1 }];
    scenario.stays = [];
    expect(summarize(trip, scenario, DEFAULT_RATES).total).toBeCloseTo(100);
  });
});

describe('scenarios', () => {
  it('duplicates planning data with new ids but without reservations', () => {
    const trip = amalfi();
    const source = trip.scenarios[0];
    const copy = duplicateScenario(source, 'Copy');
    trip.scenarios.push(copy);

    expect(copy.id).not.toBe(source.id);
    expect(copy.items).toHaveLength(source.items.length);
    expect(copy.items.map((i) => i.id)).not.toContain(source.items[0].id);
    // references are remapped to the copy's own entities
    const destIds = new Set(copy.destinations.map((d) => d.id));
    expect(copy.stays.every((s) => destIds.has(s.destinationId))).toBe(true);
    expect(copy.alternativeGroups.every((g) => copy.items.some((i) => i.id === g.targetId) || copy.stays.some((s) => s.id === g.targetId))).toBe(true);

    const s = summarize(trip, copy, DEFAULT_RATES);
    expect(s.total).toBe(2340);
    expect(s.confirmed).toBe(0);
    expect(summarize(trip, source, DEFAULT_RATES).confirmed).toBeGreaterThan(0);
  });

  it('applies an alternative to its target so the budget follows', () => {
    const trip = amalfi();
    const scenario = trip.scenarios[1]; // Confort: nothing booked
    const group = scenario.alternativeGroups.find((g) => g.title === 'Outbound flight')!;
    const cheapest = group.alternatives.find((a) => a.title === 'AZ 0077')!;
    const next = applyAlternative(scenario, group.id, cheapest.id);
    const flight = next.items.find((i) => i.id === group.targetId)!;
    expect(flight.startTime).toBe('12:20');
    expect(summarize(trip, next, DEFAULT_RATES).total).toBe(3180 - (184 - 142));
  });

  it('applies an activity alternative by renaming the plan and updating its cost', () => {
    const trip = amalfi();
    const scenario = trip.scenarios[1];
    const group = scenario.alternativeGroups.find((g) => g.kind === 'activity')!;
    const ferry = group.alternatives.find((a) => a.title.startsWith('Ferry'))!;
    const next = applyAlternative(scenario, group.id, ferry.id);
    const item = next.items.find((i) => i.id === group.targetId)!;
    expect(item.title).toBe('Ferry and Blue Grotto on your own');
    expect(item.startTime).toBe('09:00');
    expect(summarize(trip, next, DEFAULT_RATES).total).toBe(3180 - (150 - 38) * 2);
  });

  it('keeps counting the confirmed amount when a booked plan changes', () => {
    const trip = amalfi();
    const scenario = trip.scenarios[0]; // Equilibrado: outbound flight booked for €184
    const group = scenario.alternativeGroups.find((g) => g.title === 'Outbound flight')!;
    const cheaper = group.alternatives.find((a) => a.title === 'AZ 0077')!;
    const next = applyAlternative(scenario, group.id, cheaper.id);
    const line = budgetLines(trip, next, DEFAULT_RATES).find((l) => l.targetId === group.targetId)!;
    expect(line.totalBase).toBe(184);
    expect(line.estimateBase).toBe(142);
    expect(summarize(trip, next, DEFAULT_RATES).total).toBe(2340);
  });

  it('never moves booked plans when resolving conflicts', () => {
    const scenario = amalfi().scenarios[0];
    const rufolo = scenario.items.find((i) => i.title === 'Ravello and Villa Rufolo')!;
    const lunch = scenario.items.find((i) => i.title === 'Lunch in Ravello')!;
    // Pretend the lunch (12:30) is booked: the visit (10:00–13:30) must move instead.
    const fixed = resolveConflicts(scenario.items, '2029-09-14', new Set([lunch.id]));
    expect(fixed.find((i) => i.id === lunch.id)).toMatchObject({ startTime: '12:30', endTime: '14:00' });
    expect(fixed.find((i) => i.id === rufolo.id)).toMatchObject({ startTime: '14:00', endTime: '17:30' });
  });

  it('classifies comparisons as pending, decided, reserved or single', () => {
    const trip = amalfi();
    const [eq, confort] = trip.scenarios;
    const status = (scenarioIndex: number, title: string) => {
      const s = trip.scenarios[scenarioIndex];
      const g = s.alternativeGroups.find((x) => x.title === title)!;
      return groupStatus(g, alternativeOptions(trip, s, g, DEFAULT_RATES));
    };
    expect(status(0, 'Outbound flight')).toBe('reserved'); // booked in Balanced
    expect(status(1, 'Outbound flight')).toBe('pending'); // same comparison, no booking in Comfort
    const decided = { ...confort.alternativeGroups[0], decided: true };
    expect(groupStatus(decided, alternativeOptions(trip, confort, decided, DEFAULT_RATES))).toBe('decided');
    const single = { ...eq.alternativeGroups[0], alternatives: eq.alternativeGroups[0].alternatives.slice(1, 2) };
    expect(groupStatus({ ...single, selectedAlternativeId: single.alternatives[0].id }, alternativeOptions(trip, confort, single, DEFAULT_RATES))).toBe('single');
  });

  it('detects and resolves overlapping plans', () => {
    const scenario = amalfi().scenarios[0];
    const conflicts = findConflicts(scenario);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].date).toBe('2029-09-14');

    const fixed = { ...scenario, items: resolveConflicts(scenario.items, '2029-09-14') };
    expect(findConflicts(fixed)).toHaveLength(0);
    const lunch = fixed.items.find((i) => i.title === 'Lunch in Ravello')!;
    expect(lunch.startTime).toBe('13:30');
    expect(lunch.endTime).toBe('15:00');
  });

  describe('journeys that arrive on a later day', () => {
    const flight = () => ({
      ...amalfi().scenarios[0].items[0],
      title: 'SJO → ZRH',
      date: '2029-09-16',
      startTime: '15:45',
      endTime: '10:30',
      endDate: '2029-09-17',
    });

    it('labels departure and arrival in local times', () => {
      expect(itemTimeLabel(flight()).replace(/\s/g, ' ')).toBe('15:45 → 10:30 (+1 day)');
    });

    it('moves the arrival together with the departure', () => {
      const moved = moveItem(flight(), '2029-09-18', '16:00');
      expect(moved).toMatchObject({ date: '2029-09-18', startTime: '16:00', endDate: '2029-09-19', endTime: '10:45' });
    });

    it('occupies the rest of its departure day for conflicts', () => {
      const scenario = { ...amalfi().scenarios[0] };
      const dinner = { ...scenario.items[1], id: 'dinner', date: '2029-09-16', startTime: '20:00', endTime: '21:00' };
      scenario.items = [flight(), dinner];
      expect(findConflicts(scenario).map((c) => c.second.id)).toEqual(['dinner']);
    });
  });

  describe('stay check-in and check-out times', () => {
    // Day 1 in Equilibrado: transfer to Praiano 12:00–13:25, Casa Angelina check-in.
    const withCheckIn = (time?: string) => {
      const scenario = structuredClone(amalfi().scenarios[0]);
      scenario.stays[0].checkInTime = time;
      return scenario;
    };

    it('uses usual times as a reference without raising conflicts', () => {
      const events = stayEvents(withCheckIn(undefined), '2029-09-12');
      expect(events).toMatchObject([{ moment: 'in', time: '15:00', explicit: false }]);
      expect(findConflicts(withCheckIn('13:00')).some((c) => c.second.id.endsWith(':in') || c.first.id.endsWith(':in'))).toBe(true);
      expect(findConflicts(withCheckIn(undefined)).some((c) => c.second.id.includes(':'))).toBe(false);
    });

    it('treats an explicit check-in as a fixed block when resolving conflicts', () => {
      const scenario = withCheckIn('17:00'); // clashes with Walk around Positano 17:00–19:00
      const busy = stayEvents(scenario, '2029-09-12')
        .filter((e) => e.explicit)
        .map((e): [number, number] => [timeToMinutes(e.time), timeToMinutes(e.time) + 30]);
      const fixed = resolveConflicts(scenario.items, '2029-09-12', new Set(), busy);
      expect(fixed.find((i) => i.title === 'Walk around Positano')).toMatchObject({ startTime: '17:30', endTime: '19:30' });
    });
  });

  it('keeps duration when moving an item', () => {
    const item = amalfi().scenarios[0].items[0];
    const moved = moveItem(item, '2029-09-13', '14:00');
    expect(moved).toMatchObject({ date: '2029-09-13', startTime: '14:00', endTime: '15:55' });
  });
});

describe('formatMoney', () => {
  it('formats with the active locale (en-US)', () => {
    expect(formatMoney(4270, 'USD')).toBe('$4,270');
    expect(formatMoney(2800)).toBe('€2,800');
    expect(formatMoney(-380)).toBe('-€380');
    expect(formatMoney(840, 'EUR', { sign: true })).toBe('+€840');
    expect(formatMoney(21000, 'JPY', { decimals: true })).toBe('¥21,000');
    expect(formatMoney(12.5, 'EUR', { decimals: true })).toBe('€12.50');
  });
});

describe('dates', () => {
  it('formats with the active locale (en-US)', () => {
    expect(formatDate('2027-07-16', { day: 'numeric', month: 'short', year: 'numeric' })).toBe('Jul 16, 2027');
    // Intl puts thin spaces around the range dash.
    const plain = (v: string) => v.replace(/\s/g, ' ');
    expect(plain(rangeLabel('2027-07-16', '2027-07-26'))).toBe('Jul 16 – 26, 2027');
    expect(plain(compactRange('2027-09-28', '2027-10-03'))).toBe('Sep 28 – Oct 3');
    expect(formatDuration(715)).toBe('11h 55m');
  });
});

describe('time zones', () => {
  const sjo = { name: 'Juan Santamaría Airport', lat: 9.9939, lng: -84.2088 };
  const zrh = { name: 'Zurich Airport', lat: 47.4582, lng: 8.5555 };

  it('looks up IANA zones from coordinates', () => {
    expect(zoneAt(sjo)).toBe('America/Costa_Rica');
    expect(zoneAt(zrh)).toBe('Europe/Zurich');
  });

  it('measures a flight across zones in real time and infers the arrival day', () => {
    // 16 Sep 15:00 in San José (UTC-6) → 17 Sep 10:00 in Zurich (UTC+2) = 11 h.
    expect(inferArrivalDate('2027-09-16', '15:00', '10:00', 'America/Costa_Rica', 'Europe/Zurich')).toBe('2027-09-17');
    const flight = { date: '2027-09-16', endDate: '2027-09-17', startTime: '15:00', endTime: '10:00', startZone: 'America/Costa_Rica', endZone: 'Europe/Zurich' };
    expect(realMinutes(flight)).toBe(11 * 60);
    expect(arrivalFor('2027-09-16', '15:00', 660, 'America/Costa_Rica', 'Europe/Zurich')).toEqual({ date: '2027-09-17', time: '10:00' });
  });

  it('keeps the real duration when a zoned journey is moved', () => {
    const base = amalfi().scenarios[0].items[0];
    const flight = { ...base, date: '2027-09-16', endDate: '2027-09-17', startTime: '15:00', endTime: '10:00', startZone: 'America/Costa_Rica', endZone: 'Europe/Zurich' };
    const moved = moveItem(flight, '2027-09-20', '20:00');
    expect(moved.endDate).toBe('2027-09-21');
    expect(moved.endTime).toBe('15:00');
    expect(itemZoneLabel(moved)).toMatch(/→ .* · 11h$/);
  });

  it('migrates saved trips: zones on destinations and items, origin from a far-away pin', () => {
    const trip = amalfi();
    const napoles = trip.scenarios[0].destinations[0];
    const item = { ...trip.scenarios[0].items[0], type: 'transport' as const, origin: undefined, startZone: undefined, endZone: undefined, destinationId: napoles.id, location: { name: 'Barcelona Airport', lat: 41.2974, lng: 2.0833 } };
    const old: Trip = { ...trip, scenarios: [{ ...trip.scenarios[0], destinations: trip.scenarios[0].destinations.map((d) => ({ ...d, timeZone: undefined })), items: [item] }] };
    const { trip: migrated, changed } = migrateTripZones(old);
    expect(changed).toBe(true);
    expect(migrated.scenarios[0].destinations[0].timeZone).toBe('Europe/Rome');
    const m = migrated.scenarios[0].items[0];
    expect(m.origin?.name).toBe('Barcelona Airport');
    expect(m.location?.name).toBe(napoles.name);
    expect([m.startZone, m.endZone]).toEqual(['Europe/Madrid', 'Europe/Rome']);
    expect(migrateTripZones(migrated).changed).toBe(false);
  });

  it('seeds flights with zones (Tokyo lands the next morning)', () => {
    const tokyo = buildSeedTrips().find((t) => t.country === 'Japan')!;
    const flight = tokyo.scenarios[0].items.find((i) => i.title === 'Flight Madrid → Tokyo')!;
    expect(flight.startZone).toBe('Europe/Madrid');
    expect(flight.endZone).toBe('Asia/Tokyo');
    expect(realMinutes(flight)).toBe(12 * 60 + 30);
  });
});

describe('plurals', () => {
  it('selects the form with Intl.PluralRules', () => {
    expect(plural(1, 'scenario')).toBe('1 scenario');
    expect(plural(3, 'scenario')).toBe('3 scenarios');
    expect(plural(0, 'night')).toBe('0 nights');
    expect(plural(1000, 'night')).toBe('1,000 nights');
    expect(plural(2, 'person')).toBe('2 people');
  });
});

describe('tripCountries', () => {
  it('lists the countries of the route, skipping the departure point', () => {
    const trip = amalfi();
    const s = trip.scenarios[0];
    const home = { id: 'home', name: 'San José', lat: 9.93, lng: -84.08, country: 'Costa Rica' };
    const zurich = { ...s.destinations[0], id: 'zrh', name: 'Zurich', country: 'Switzerland' };
    const paris = { ...s.destinations[0], id: 'par', name: 'Paris', country: 'France' };
    const strasbourg = { ...s.destinations[0], id: 'sxb', name: 'Strasbourg', country: 'France' };
    const multi: Trip = { ...trip, country: 'Switzerland', scenarios: [{ ...s, destinations: [home, zurich, strasbourg, paris], stays: s.stays.map((st) => ({ ...st, destinationId: 'zrh' })), items: [] }], activeScenarioId: s.id };
    expect(tripCountries(multi)).toBe('Switzerland, France');
  });
});

describe('seed v4: English sample trips', () => {
  it('replaces stored Spanish samples, keeping their id, and leaves user trips alone', () => {
    const fresh = buildSeedTrips();
    const legacyAmalfi: Trip = { ...fresh[0], id: 'old-amalfi', name: 'Costa Amalfitana' };
    const user: Trip = { ...fresh[1], id: 'mine', name: 'My trip' };
    const { trips, changed } = localizeSampleTrips([legacyAmalfi, user]);
    expect(trips[0]).toMatchObject({ id: 'old-amalfi', name: 'Amalfi Coast', country: 'Italy' });
    expect(trips[0].scenarios.map((s) => s.name)).toEqual(['Balanced', 'Comfort', 'Adventure']);
    expect(trips[1]).toBe(user);
    expect(changed.map((t) => t.id)).toEqual(['old-amalfi']);
  });
});

describe('arrival day check', () => {
  // 16 Sep 15:00 San José (UTC-6) → 10:00 Zurich (UTC+2): lands on the 17th.
  const flight = {
    ...amalfi().scenarios[0].items[0],
    type: 'transport' as const,
    date: '2027-09-16',
    startTime: '15:00',
    endTime: '10:00',
    startZone: 'America/Costa_Rica',
    endZone: 'Europe/Zurich',
  };

  it('accepts the day the time zones give first', () => {
    expect(arrivalDayIssue({ ...flight, endDate: '2027-09-17' })).toBeNull();
  });

  it('accepts a later day chosen by hand while the journey stays within 72 hours', () => {
    // 35 h and 59 h: possible with layovers, so no warning.
    expect(arrivalDayIssue({ ...flight, endDate: '2027-09-18' })).toBeNull();
    expect(arrivalDayIssue({ ...flight, endDate: '2027-09-19' })).toBeNull();
  });

  it('flags an arrival before the departure, suggesting the first day after it', () => {
    expect(arrivalDayIssue({ ...flight, endDate: undefined })).toEqual({ reason: 'beforeDeparture', minutes: -13 * 60, suggested: '2027-09-17' });
  });

  it('flags a journey over 72 hours, suggesting the last day within them', () => {
    expect(MAX_JOURNEY_MINUTES).toBe(72 * 60);
    expect(arrivalDayIssue({ ...flight, endDate: '2027-09-20' })).toEqual({ reason: 'tooLong', minutes: 83 * 60, suggested: '2027-09-19' });
  });

  it('ignores untimed items and non-transport plans', () => {
    expect(arrivalDayIssue({ ...flight, endTime: undefined, endDate: '2027-09-25' })).toBeNull();
    expect(arrivalDayIssue({ ...flight, type: 'activity', endDate: '2027-09-25' })).toBeNull();
  });

  it('moves only an arrival day with an issue to the suggested one', () => {
    expect(withInferredArrival({ ...flight, endDate: '2027-09-21' }).endDate).toBe('2027-09-19');
    expect(withInferredArrival({ ...flight, endDate: undefined }).endDate).toBe('2027-09-17');
    expect(withInferredArrival({ ...flight, endDate: '2027-09-18' }).endDate).toBe('2027-09-18');
    // Arriving before leaving on the same day is fixed by the same day: no end date.
    const sameDay = { ...flight, startTime: '08:00', endTime: '07:00', startZone: 'Europe/Zurich' };
    expect(withInferredArrival({ ...sameDay, endDate: undefined }).endDate).toBe('2027-09-17');
    // 16 Sep 08:00 → 21 Sep 09:00 is 121 h; the 19th would still be 73 h, the 18th is 49 h.
    expect(withInferredArrival({ ...sameDay, endTime: '09:00', endDate: '2027-09-21' }).endDate).toBe('2027-09-18');
  });
});

describe('a journey over two days with a layover (San José → Bucharest)', () => {
  // 9 Jul 15:50 in San José (GMT-6) → 11 Jul 01:05 in Bucharest (GMT+3): 24 h 15 min.
  const journey = {
    ...amalfi().scenarios[0].items[0],
    type: 'transport' as const,
    title: 'SJO → OTP',
    date: '2027-07-09',
    endDate: '2027-07-11',
    startTime: '15:50',
    endTime: '01:05',
    startZone: 'America/Costa_Rica',
    endZone: 'Europe/Bucharest',
  };

  it('is a valid arrival day, though not the first guess', () => {
    // The first day the arrival time falls after the departure gives a 15-minute "flight".
    expect(inferArrivalDate(journey.date, journey.startTime, journey.endTime, journey.startZone, journey.endZone)).toBe('2027-07-10');
    expect(realMinutes({ ...journey, endDate: '2027-07-10' })).toBe(15);
    // The day the user chose is fine: no warning, and nothing to switch.
    expect(arrivalDayIssue(journey)).toBeNull();
    expect(withInferredArrival(journey)).toBe(journey);
  });

  it('shows its real duration, the zones and the days it spans', () => {
    expect(realMinutes(journey)).toBe(24 * 60 + 15);
    expect(itemDuration(journey)).toBe('24h 15m');
    // Offsets, not ICU's abbreviations (CST, EEST), in every language.
    expect(itemZoneLabel(journey)).toBe('GMT-6 → GMT+3 · 24h 15m');
    expect(zoneShortName('Asia/Kolkata', '2027-07-09')).toBe('GMT+5:30');
    expect(zoneShortName('Europe/London', '2027-01-09')).toBe('GMT');
    expect(itemTimeLabel(journey)).toBe('15:50 → 01:05 (+2 days)');
  });

  it('warns only beyond 72 hours, and then suggests the last day within them', () => {
    expect(arrivalDayIssue({ ...journey, endDate: '2027-07-12' })).toBeNull(); // 48 h 15 min
    expect(arrivalDayIssue({ ...journey, endDate: '2027-07-13' })).toEqual({ reason: 'tooLong', minutes: 72 * 60 + 15, suggested: '2027-07-12' });
    expect(arrivalDayIssue({ ...journey, endDate: undefined })).toEqual({ reason: 'beforeDeparture', minutes: -(23 * 60 + 45), suggested: '2027-07-10' });
  });
});
