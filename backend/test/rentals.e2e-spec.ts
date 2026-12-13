import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { expectOk, newId, seedTrip } from './fixtures';
import { startApp, type TestApp } from './helpers';

/** Rental cars: part of the scenario (like stays), bookable and comparable. */
describe('rentals', () => {
  let t: TestApp;
  before(async () => (t = await startApp()));
  after(() => t.close());

  const rental = (destinationId: string, overrides: Record<string, unknown> = {}) => ({
    id: newId('rnt'),
    destinationId,
    name: 'Compact car',
    provider: 'Europcar',
    pickup: { name: 'Lisbon airport', lat: 38.7742, lng: -9.1342 },
    pickupDate: '2027-10-05',
    pickupTime: '10:00',
    pickupZone: 'Europe/Lisbon',
    dropoffDate: '2027-10-08',
    dropoffTime: '09:30',
    dropoffZone: 'Europe/Lisbon',
    priceMode: 'day',
    price: { amount: 40, currency: 'EUR' },
    notes: 'Full to full',
    ...overrides,
  });

  /** A seeded trip with one rental in its scenario. */
  const withRental = async (overrides: Record<string, unknown> = {}) => {
    const s = await seedTrip(t);
    const car = rental(s.ids.destination, overrides);
    const scenario = { ...s.scenario, rentals: [car] };
    await expectOk(t.request('PUT', s.scenarioPath, { token: s.token, body: scenario }));
    return { ...s, car, scenario };
  };

  const book = async (s: Awaited<ReturnType<typeof withRental>>, alternativeId?: string) => {
    const reservation = {
      id: newId('res'),
      scenarioId: s.ids.scenario,
      targetType: 'rental',
      targetId: s.car.id,
      ...(alternativeId ? { alternativeId } : {}),
      provider: 'Europcar',
      amount: { amount: 120, currency: 'EUR' },
      createdAt: '2026-12-13T10:00:00.000Z',
    };
    await expectOk(t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [reservation] } }));
    const payment = { id: newId('pay'), reservationId: reservation.id, concept: 'Deposit', amount: { amount: 30, currency: 'EUR' } };
    await expectOk(t.request('PUT', `${s.base}/expenses/${payment.id}`, { token: s.token, body: payment }));
    return reservation;
  };

  it('saves a rental with the scenario and reads it back as sent', async () => {
    const s = await withRental({ dropoff: { name: 'Porto airport', lat: 41.2481, lng: -8.6814 }, priceOriginal: { amount: 200, currency: 'USD', rate: 0.925 }, price: { amount: 185, currency: 'EUR' }, priceMode: 'total' });
    const [scenario] = (await t.request('GET', `${s.base}/scenarios`, { token: s.token })).body;
    assert.deepEqual(scenario.rentals, [s.car]);
    // Without a drop-off place, times or destination: the optional parts stay out.
    const bare = rental(s.ids.destination, { pickup: undefined, pickupTime: undefined, pickupZone: undefined, dropoffTime: undefined, dropoffZone: undefined, destinationId: undefined, provider: undefined, notes: undefined });
    const saved = await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, rentals: [bare] } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.rentals, [JSON.parse(JSON.stringify(bare))]);
  });

  it('refuses invalid rentals', async () => {
    const s = await seedTrip(t);
    const invalid = [
      rental(s.ids.destination, { priceMode: 'week' }),
      rental(s.ids.destination, { dropoffDate: '2027-10-04' }),
      rental(s.ids.destination, { pickupTime: '25:00' }),
      rental(s.ids.destination, { pickupZone: 'Mars/Olympus' }),
      rental(s.ids.destination, { pickup: { name: 'Lisbon' } }),
      rental(s.ids.destination, { price: { amount: -5, currency: 'EUR' } }),
      rental(s.ids.destination, { name: undefined }),
    ];
    for (const car of invalid) {
      const res = await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, rentals: [car] } });
      assert.equal(res.status, 400, JSON.stringify(car).slice(0, 160));
    }
    const elsewhere = await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, rentals: [rental('dst_nowhere')] } });
    assert.equal(elsewhere.status, 400);
    assert.equal(elsewhere.body.code, 'referenceNotFound');
  });

  it('keeps the rental, without its destination, when the destination goes', async () => {
    const s = await withRental();
    const saved = await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, destinations: [], stays: [], alternativeGroups: [], rentals: [{ ...s.car, destinationId: undefined }] } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.rentals[0].destinationId, undefined);
    // The server unlinks it too when the client still sends the old destination with the route gone.
    const again = await withRental();
    const refused = await t.request('PUT', again.scenarioPath, { token: again.token, body: { ...again.scenario, destinations: [], stays: [], alternativeGroups: [] } });
    assert.equal(refused.status, 400);
  });

  it('books a rental, and deletes the booking only with removeBookings=true', async () => {
    const s = await withRental();
    await book(s);
    const trip = (await t.request('GET', s.base, { token: s.token })).body;
    assert.deepEqual(
      trip.reservations.map((r: { targetType: string; targetId: string }) => [r.targetType, r.targetId]),
      [['rental', s.car.id]],
    );
    const without = { ...s.scenario, rentals: [] };
    const refused = await t.request('PUT', s.scenarioPath, { token: s.token, body: without });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, 'bookingExists');
    assert.equal((await t.request('PUT', `${s.scenarioPath}?removeBookings=true`, { token: s.token, body: without })).status, 200);
    assert.equal(await t.prisma.reservation.count({ where: { tripId: s.ids.trip } }), 0);
    assert.equal(await t.prisma.payment.count({ where: { tripId: s.ids.trip } }), 0);
  });

  it('refuses a booking of a rental that is not in the scenario', async () => {
    const s = await seedTrip(t);
    const reservation = { id: newId('res'), scenarioId: s.ids.scenario, targetType: 'rental', targetId: 'rnt_nowhere', provider: 'Hertz', amount: { amount: 1, currency: 'EUR' }, createdAt: '2026-12-13T10:00:00.000Z' };
    const res = await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [reservation] } });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'referenceNotFound');
  });

  it('compares rentals, and keeps the chosen option of a booked one', async () => {
    const s = await withRental();
    const options = [newId('alt'), newId('alt')];
    const group = {
      id: newId('grp'),
      kind: 'rental',
      title: 'Which car',
      targetId: s.car.id,
      selectedAlternativeId: options[0],
      alternatives: [
        { id: options[0], title: 'Compact car', provider: 'Europcar', details: 'Manual', price: { amount: 40, currency: 'EUR' } },
        { id: options[1], title: 'SUV', provider: 'Hertz', details: 'Automatic', price: { amount: 65, currency: 'EUR' } },
      ],
    };
    const scenario = { ...s.scenario, alternativeGroups: [...s.scenario.alternativeGroups, group] };
    await expectOk(t.request('PUT', s.scenarioPath, { token: s.token, body: scenario }));
    const row = await t.prisma.alternativeGroup.findUniqueOrThrow({ where: { id: group.id } });
    assert.deepEqual([row.rentalId, row.itineraryItemId, row.stayId], [s.car.id, null, null]);

    await book({ ...s, scenario }, options[0]);
    const switched = { ...scenario, alternativeGroups: [scenario.alternativeGroups[0], { ...group, selectedAlternativeId: options[1] }] };
    const locked = await t.request('PUT', s.scenarioPath, { token: s.token, body: switched });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.code, 'optionLocked');

    // A comparison of a rental that is not in the scenario.
    const lost = { ...scenario, alternativeGroups: [{ ...group, id: newId('grp'), targetId: 'rnt_nowhere', alternatives: group.alternatives.map((a) => ({ ...a, id: newId('alt') })) }] };
    lost.alternativeGroups[0].selectedAlternativeId = lost.alternativeGroups[0].alternatives[0].id;
    assert.equal((await t.request('PUT', s.scenarioPath, { token: s.token, body: lost })).status, 400);
  });

  it('copies rentals into a duplicated scenario with new ids and no bookings', async () => {
    const s = await withRental();
    await book(s);
    const copy = await t.request('POST', `${s.scenarioPath}/duplicate`, { token: s.token, body: { name: 'Copy' } });
    assert.equal(copy.status, 201, JSON.stringify(copy.body));
    const [car] = copy.body.rentals;
    assert.notEqual(car.id, s.car.id);
    assert.notEqual(car.destinationId, s.car.destinationId);
    assert.equal(car.destinationId, copy.body.destinations[0].id);
    assert.deepEqual({ ...car, id: s.car.id, destinationId: s.car.destinationId }, s.car);
    assert.equal(await t.prisma.reservation.count({ where: { scenarioId: copy.body.id } }), 0);
  });

  it('keeps a currency in use while a rental is priced in it', async () => {
    const s = await seedTrip(t);
    const rates = { EUR: 1, USD: 1.08, GBP: 0.85, JPY: 162, CHF: 0.95, DKK: 7.46, MXN: 19.6, MDL: 19.5 };
    const savePrefs = (r: Record<string, number>) => t.request('PUT', '/users/me/preferences', { token: s.token, body: { currentTripId: null, rates: r, sidebarCollapsed: false } });
    await expectOk(savePrefs({ ...rates, RON: 4.97 }));
    const car = rental(s.ids.destination, { price: { amount: 40.24, currency: 'EUR' }, priceOriginal: { amount: 200, currency: 'RON', rate: 0.2012 } });
    await expectOk(t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, rentals: [car] } }));
    const refused = await savePrefs(rates);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, 'currencyInUse');
  });

  describe('database checks', () => {
    it('a booking or comparison targets exactly one plan, stay or rental, and a comparison matches its kind', async () => {
      const s = await withRental();
      const reservation = {
        id: newId('res'),
        tripId: s.ids.trip,
        scenarioId: s.ids.scenario,
        provider: 'x',
        amount: 1,
        currency: 'EUR',
        createdAt: new Date(),
      };
      await assert.rejects(t.prisma.reservation.create({ data: { ...reservation, stayId: s.ids.stay, rentalId: s.car.id } }), /Reservation_target_check/);
      await assert.rejects(t.prisma.reservation.create({ data: { ...reservation } }), /Reservation_target_check/);
      await t.prisma.reservation.create({ data: { ...reservation, rentalId: s.car.id } });

      const group = { id: newId('grp'), scenarioId: s.ids.scenario, position: 9, title: 'x' };
      await assert.rejects(t.prisma.alternativeGroup.create({ data: { ...group, kind: 'rental', stayId: s.ids.stay, rentalId: s.car.id } }), /AlternativeGroup_target_check/);
      await assert.rejects(t.prisma.alternativeGroup.create({ data: { ...group, kind: 'stay', rentalId: s.car.id } }), /AlternativeGroup_kind_check/);
      await assert.rejects(t.prisma.alternativeGroup.create({ data: { ...group, kind: 'transport', rentalId: s.car.id } }), /AlternativeGroup_kind_check/);
      await t.prisma.alternativeGroup.create({ data: { ...group, kind: 'rental', rentalId: s.car.id } });
    });

    it('a rental has a known price mode, whole places and its drop-off on or after the pick-up', async () => {
      const s = await withRental();
      const base = { id: newId('rnt'), scenarioId: s.ids.scenario, position: 5, name: 'x', pickupDate: new Date('2027-10-05'), dropoffDate: new Date('2027-10-06'), priceAmount: 1, priceCurrency: 'EUR' };
      await assert.rejects(t.prisma.rental.create({ data: { ...base, priceMode: 'week' } }), /Rental_priceMode_check/);
      await assert.rejects(t.prisma.rental.create({ data: { ...base, dropoffDate: new Date('2027-10-04') } }), /Rental_dates_check/);
      await assert.rejects(t.prisma.rental.create({ data: { ...base, pickupName: 'Lisbon' } }), /Rental_pickup_check/);
      await assert.rejects(t.prisma.rental.create({ data: { ...base, priceOriginalAmount: 5, priceOriginalCurrency: 'EUR', priceExchangeRate: 1 } }), /Rental_original_price_check/);
      await t.prisma.rental.create({ data: base });
    });
  });
});
