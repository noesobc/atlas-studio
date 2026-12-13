import { register, TestApp } from './helpers';

/** Records shaped like the app's (TripRecord, ScenarioRecord, ItineraryItem, Payment), with ids unique per test run. */
let seq = 0;
export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export function tripRecord(id: string, scenarioId: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Lisbon in autumn',
    country: 'Portugal',
    startDate: '2027-10-04',
    endDate: '2027-10-08',
    travelers: 2,
    currency: 'EUR',
    budget: { target: 1500, categoryLimits: { food: 300 } },
    status: 'planning',
    activeScenarioId: scenarioId,
    primaryScenarioId: scenarioId,
    reservations: [] as unknown[],
    tasks: [{ id: newId('tsk'), title: 'Book flights', done: false, due: '2027-09-01' }],
    createdAt: '2026-11-29T10:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

export function scenarioRecord(id: string, ids: { destination: string; stay: string; group: string; options: [string, string] }, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Main',
    description: 'Balanced plan',
    destinations: [{ id: ids.destination, name: 'Lisbon', lat: 38.7223, lng: -9.1393, country: 'Portugal', timeZone: 'Europe/Lisbon' }],
    stays: [
      {
        id: ids.stay,
        destinationId: ids.destination,
        name: 'Hotel Avenida',
        checkIn: '2027-10-04',
        checkOut: '2027-10-08',
        checkInTime: '15:00',
        nightlyRate: { amount: 120, currency: 'EUR' },
        priceMode: 'night',
        rooms: 1,
        location: { lat: 38.72, lng: -9.14 },
      },
    ],
    rentals: [] as unknown[],
    alternativeGroups: [
      {
        id: ids.group,
        kind: 'stay',
        title: 'Where to sleep',
        targetId: ids.stay,
        selectedAlternativeId: ids.options[0],
        alternatives: [
          { id: ids.options[0], title: 'Hotel Avenida', provider: 'Booking', details: 'Breakfast included', price: { amount: 120, currency: 'EUR' }, rating: 4.5 },
          { id: ids.options[1], title: 'Alfama flat', provider: 'Airbnb', details: 'Kitchen', price: { amount: 95, currency: 'EUR' } },
        ],
      },
    ],
    createdAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

export function planRecord(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    type: 'transport',
    title: 'Flight Madrid → Lisbon',
    date: '2027-10-04',
    startTime: '08:10',
    endTime: '08:25',
    startZone: 'Europe/Madrid',
    endZone: 'Europe/Lisbon',
    origin: { name: 'Madrid', lat: 40.4168, lng: -3.7038 },
    location: { name: 'Lisbon airport', lat: 38.7742, lng: -9.1342 },
    cost: { amount: 89.5, currency: 'EUR' },
    quantity: 2,
    transportMode: 'flight',
    subtitle: 'TP 1015 · TAP',
    ...overrides,
  };
}

/** Creates a trip with one scenario (route, stay, stay comparison) and one plan, owned by a new user. */
export async function seedTrip(t: TestApp) {
  const account = await register(t);
  const ids = {
    trip: newId('trp'),
    scenario: newId('scn'),
    destination: newId('dst'),
    stay: newId('sty'),
    group: newId('grp'),
    options: [newId('alt'), newId('alt')] as [string, string],
    plan: newId('itm'),
  };
  const { token } = account;
  const trip = tripRecord(ids.trip, ids.scenario);
  const scenario = scenarioRecord(ids.scenario, ids);
  const plan = planRecord(ids.plan, { destinationId: ids.destination });
  await expectOk(t.request('PUT', `/trips/${ids.trip}`, { token, body: trip }));
  await expectOk(t.request('PUT', `/trips/${ids.trip}/scenarios/${ids.scenario}`, { token, body: scenario }));
  await expectOk(t.request('PUT', `/trips/${ids.trip}/scenarios/${ids.scenario}/plans/${ids.plan}`, { token, body: plan }));
  const base = `/trips/${ids.trip}`;
  return { ...account, ids, trip, scenario, plan, base, scenarioPath: `${base}/scenarios/${ids.scenario}` };
}

/** Books the seeded stay (with the chosen option) and adds a payment for it. */
export async function bookStay(t: TestApp, s: Awaited<ReturnType<typeof seedTrip>>) {
  const reservation = {
    id: newId('res'),
    scenarioId: s.ids.scenario,
    targetType: 'stay',
    targetId: s.ids.stay,
    alternativeId: s.ids.options[0],
    provider: 'Booking',
    confirmationCode: 'BK-123',
    amount: { amount: 480, currency: 'EUR' },
    createdAt: '2026-11-29T11:00:00.000Z',
  };
  await expectOk(t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [reservation] } }));
  const payment = { id: newId('pay'), reservationId: reservation.id, concept: 'Deposit', amount: { amount: 100, currency: 'EUR' }, dueDate: '2027-09-01' };
  await expectOk(t.request('PUT', `${s.base}/expenses/${payment.id}`, { token: s.token, body: payment }));
  return { reservation, payment };
}

/** Books the seeded plan and adds a payment for it. */
export async function bookPlan(t: TestApp, s: Awaited<ReturnType<typeof seedTrip>>) {
  const reservation = {
    id: newId('res'),
    scenarioId: s.ids.scenario,
    targetType: 'item',
    targetId: s.ids.plan,
    provider: 'TAP',
    amount: { amount: 179, currency: 'EUR' },
    createdAt: '2026-11-29T11:00:00.000Z',
  };
  await expectOk(t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [reservation] } }));
  const payment = { id: newId('pay'), reservationId: reservation.id, concept: 'Tickets', amount: { amount: 179, currency: 'EUR' }, paidAt: '2026-11-29T11:05:00.000Z' };
  await expectOk(t.request('PUT', `${s.base}/expenses/${payment.id}`, { token: s.token, body: payment }));
  return { reservation, payment };
}

export async function expectOk(pending: Promise<{ status: number; body: unknown }>) {
  const res = await pending;
  if (res.status >= 300) throw new Error(`Expected success, got ${res.status} ${JSON.stringify(res.body)}`);
  return res;
}
