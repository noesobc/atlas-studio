import { buildSeedTrips, patchSeedJourneys } from '../data/seed';
import { alternativeOptions, groupStatus } from '../features/alternatives/alternatives.logic';
import { budgetLines, summarize } from './budget';
import { Trip } from './models';
import { DEFAULT_RATES, formatMoney } from './money';
import { applyAlternative, duplicateScenario, findConflicts, itemTimeLabel, itemZoneLabel, moveItem, resolveConflicts, stayEvents, tripCountries } from './scenario';
import { arrivalFor, inferArrivalDate, migrateTripZones, realMinutes, zoneAt } from './timezones';
import { plural } from '../core/i18n/plural';
import { timeToMinutes } from './dates';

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
    expect(lines.find((l) => l.title === 'Vuelo Barcelona → Nápoles')?.status).toBe('paid');
    expect(lines.find((l) => l.title === 'Casa Angelina')?.status).toBe('reserved');
    expect(lines.find((l) => l.title === 'Cena en Capri')?.status).toBe('estimated');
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
    const copy = duplicateScenario(source, 'Copia');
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
    const group = scenario.alternativeGroups.find((g) => g.title === 'Vuelo de ida')!;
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
    expect(item.title).toBe('Ferry y Grotta Azzurra por libre');
    expect(item.startTime).toBe('09:00');
    expect(summarize(trip, next, DEFAULT_RATES).total).toBe(3180 - (150 - 38) * 2);
  });

  it('keeps counting the confirmed amount when a booked plan changes', () => {
    const trip = amalfi();
    const scenario = trip.scenarios[0]; // Equilibrado: outbound flight booked for €184
    const group = scenario.alternativeGroups.find((g) => g.title === 'Vuelo de ida')!;
    const cheaper = group.alternatives.find((a) => a.title === 'AZ 0077')!;
    const next = applyAlternative(scenario, group.id, cheaper.id);
    const line = budgetLines(trip, next, DEFAULT_RATES).find((l) => l.targetId === group.targetId)!;
    expect(line.totalBase).toBe(184);
    expect(line.estimateBase).toBe(142);
    expect(summarize(trip, next, DEFAULT_RATES).total).toBe(2340);
  });

  it('never moves booked plans when resolving conflicts', () => {
    const scenario = amalfi().scenarios[0];
    const rufolo = scenario.items.find((i) => i.title === 'Ravello y Villa Rufolo')!;
    const lunch = scenario.items.find((i) => i.title === 'Almuerzo en Ravello')!;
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
    expect(status(0, 'Vuelo de ida')).toBe('reserved'); // booked in Equilibrado
    expect(status(1, 'Vuelo de ida')).toBe('pending'); // same comparison, no booking in Confort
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
    const lunch = fixed.items.find((i) => i.title === 'Almuerzo en Ravello')!;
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
      expect(itemTimeLabel(flight())).toBe('15:45 → 10:30 (+1 día)');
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
      const scenario = withCheckIn('17:00'); // clashes with Paseo por Positano 17:00–19:00
      const busy = stayEvents(scenario, '2029-09-12')
        .filter((e) => e.explicit)
        .map((e): [number, number] => [timeToMinutes(e.time), timeToMinutes(e.time) + 30]);
      const fixed = resolveConflicts(scenario.items, '2029-09-12', new Set(), busy);
      expect(fixed.find((i) => i.title === 'Paseo por Positano')).toMatchObject({ startTime: '17:30', endTime: '19:30' });
    });
  });

  it('keeps duration when moving an item', () => {
    const item = amalfi().scenarios[0].items[0];
    const moved = moveItem(item, '2029-09-13', '14:00');
    expect(moved).toMatchObject({ date: '2029-09-13', startTime: '14:00', endTime: '15:55' });
  });
});

describe('formatMoney', () => {
  it('uses the prototype format', () => {
    expect(formatMoney(2800)).toBe('€2.800');
    expect(formatMoney(-380)).toBe('−€380');
    expect(formatMoney(840, 'EUR', { sign: true })).toBe('+€840');
    expect(formatMoney(21000, 'JPY', { decimals: true })).toBe('¥21.000');
  });
});

describe('time zones', () => {
  const sjo = { name: 'Aeropuerto Juan Santamaría', lat: 9.9939, lng: -84.2088 };
  const zrh = { name: 'Aeropuerto de Zúrich', lat: 47.4582, lng: 8.5555 };

  it('looks up IANA zones from coordinates', () => {
    expect(zoneAt(sjo)).toBe('America/Costa_Rica');
    expect(zoneAt(zrh)).toBe('Europe/Zurich');
  });

  it('measures a flight across zones in real time and infers the arrival day', () => {
    // 16 Sep 15:00 in San José (UTC-6) → 17 Sep 10:00 in Zúrich (UTC+2) = 11 h.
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
    expect(itemZoneLabel(moved)).toMatch(/→ .* · 11 h$/);
  });

  it('migrates saved trips: zones on destinations and items, origin from a far-away pin', () => {
    const trip = amalfi();
    const napoles = trip.scenarios[0].destinations[0];
    const item = { ...trip.scenarios[0].items[0], type: 'transport' as const, origin: undefined, startZone: undefined, endZone: undefined, destinationId: napoles.id, location: { name: 'Aeropuerto de Barcelona', lat: 41.2974, lng: 2.0833 } };
    const old: Trip = { ...trip, scenarios: [{ ...trip.scenarios[0], destinations: trip.scenarios[0].destinations.map((d) => ({ ...d, timeZone: undefined })), items: [item] }] };
    const { trip: migrated, changed } = migrateTripZones(old);
    expect(changed).toBe(true);
    expect(migrated.scenarios[0].destinations[0].timeZone).toBe('Europe/Rome');
    const m = migrated.scenarios[0].items[0];
    expect(m.origin?.name).toBe('Aeropuerto de Barcelona');
    expect(m.location?.name).toBe(napoles.name);
    expect([m.startZone, m.endZone]).toEqual(['Europe/Madrid', 'Europe/Rome']);
    expect(migrateTripZones(migrated).changed).toBe(false);
  });

  it('seeds flights with zones (Tokio lands the next morning)', () => {
    const tokio = buildSeedTrips().find((t) => t.country === 'Japón')!;
    const flight = tokio.scenarios[0].items.find((i) => i.title === 'Vuelo Madrid → Tokio')!;
    expect(flight.startZone).toBe('Europe/Madrid');
    expect(flight.endZone).toBe('Asia/Tokyo');
    expect(realMinutes(flight)).toBe(12 * 60 + 30);
  });
});

describe('plurals', () => {
  it('selects the form with Intl.PluralRules', () => {
    expect(plural(1, 'scenario')).toBe('1 escenario');
    expect(plural(3, 'scenario')).toBe('3 escenarios');
    expect(plural(1, 'savedTrip')).toBe('1 viaje guardado');
    expect(plural(0, 'night')).toBe('0 noches');
    expect(plural(1000, 'night')).toBe('1000 noches');
    expect(plural(2, 'night', 'ro')).toBe('2 noches'); // unknown locale falls back to Spanish forms
  });
});

describe('tripCountries', () => {
  it('lists the countries of the route, skipping the departure point', () => {
    const trip = amalfi();
    const s = trip.scenarios[0];
    const home = { id: 'home', name: 'San José', lat: 9.93, lng: -84.08, country: 'Costa Rica' };
    const zurich = { ...s.destinations[0], id: 'zrh', name: 'Zúrich', country: 'Suiza' };
    const paris = { ...s.destinations[0], id: 'par', name: 'París', country: 'Francia' };
    const strasbourg = { ...s.destinations[0], id: 'sxb', name: 'Estrasburgo', country: 'Francia' };
    const multi: Trip = { ...trip, country: 'Suiza', scenarios: [{ ...s, destinations: [home, zurich, strasbourg, paris], stays: s.stays.map((st) => ({ ...st, destinationId: 'zrh' })), items: [] }], activeScenarioId: s.id };
    expect(tripCountries(multi)).toBe('Suiza, Francia');
  });
});

describe('seed v3 patch', () => {
  it('adds origins to sample flights saved by an older seed, without touching user trips', () => {
    const trips = buildSeedTrips().map((t) => ({
      ...t,
      scenarios: t.scenarios.map((s) => ({
        ...s,
        items: s.items.map((i) => (i.title === 'Vuelo Madrid → Tokio' ? { ...i, origin: undefined, endTime: '23:59', endDate: undefined, startZone: undefined, endZone: undefined } : i.origin ? { ...i, origin: undefined } : i)),
      })),
    }));
    const user: Trip = { ...trips[0], id: 'mine', name: 'Mi viaje' };
    const { trips: patched } = patchSeedJourneys([...trips, user]);
    const tokio = migrateTripZones(patched.find((t) => t.country === 'Japón')!).trip;
    const flight = tokio.scenarios[0].items.find((i) => i.title === 'Vuelo Madrid → Tokio')!;
    expect(flight.origin?.name).toBe('Aeropuerto de Madrid-Barajas');
    expect([flight.endDate, flight.endTime]).toEqual(['2027-04-17', '08:00']);
    expect(realMinutes(flight)).toBe(750);
    expect(patched.find((t) => t.id === 'mine')).toBe(user);
  });
});
