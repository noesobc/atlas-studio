import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { newId, planRecord, scenarioRecord, seedTrip, tripRecord } from './fixtures';
import { register, startApp, TestApp } from './helpers';

describe('trips and their resources', () => {
  let t: TestApp;
  before(async () => (t = await startApp()));
  after(() => t.close());

  describe('trips', () => {
    it('creates, reads, replaces and deletes a trip', async () => {
      const { token, user } = await register(t);
      const id = newId('trp');
      const trip = tripRecord(id, newId('scn'), { coverImage: 'https://images.example.com/lisbon.jpg' });

      const created = await t.request('PUT', `/trips/${id}`, { token, body: trip });
      assert.equal(created.status, 200);
      assert.deepEqual(created.body, { ...trip, ownerId: user.id });
      assert.deepEqual((await t.request('GET', '/trips', { token })).body, [created.body]);
      assert.deepEqual((await t.request('GET', `/trips/${id}`, { token })).body, created.body);

      const task = { id: newId('tsk'), title: 'Buy travel insurance', done: true };
      const replaced = await t.request('PUT', `/trips/${id}`, { token, body: { ...trip, name: 'Lisbon', status: 'confirmed', tasks: [task], budget: { target: 2000, categoryLimits: {} } } });
      assert.equal(replaced.status, 200);
      assert.equal(replaced.body.name, 'Lisbon');
      assert.deepEqual(replaced.body.tasks, [task]);
      assert.deepEqual(replaced.body.budget, { target: 2000, categoryLimits: {} });

      assert.equal((await t.request('DELETE', `/trips/${id}`, { token })).status, 204);
      assert.equal((await t.request('GET', `/trips/${id}`, { token })).status, 404);
      assert.deepEqual((await t.request('GET', '/trips', { token })).body, []);
    });

    it('validates the trip with the domain values and the same error format', async () => {
      const { token } = await register(t);
      const id = newId('trp');
      const cases: [Record<string, unknown>, string][] = [
        [{ currency: 'XYZ' }, 'validation'],
        [{ status: 'cancelled' }, 'validation'],
        [{ startDate: '2027-13-40' }, 'validation'],
        [{ id: 'another-id' }, 'validation'],
        [{ reservations: [{ id: 'r1' }] }, 'validation'],
      ];
      for (const [patch, code] of cases) {
        const res = await t.request('PUT', `/trips/${id}`, { token, body: { ...tripRecord(id, 'scn_x'), ...patch } });
        assert.equal(res.status, 400, JSON.stringify(patch));
        assert.equal(res.body.code, code);
        assert.ok(Array.isArray(res.body.errors));
      }
    });
  });

  describe('scenarios', () => {
    it('round-trips a scenario and appends new ones', async () => {
      const s = await seedTrip(t);
      const list = await t.request('GET', `${s.base}/scenarios`, { token: s.token });
      assert.deepEqual(list.body, [s.scenario]);

      const second = scenarioRecord(newId('scn'), { destination: newId('dst'), stay: newId('sty'), group: newId('grp'), options: [newId('alt'), newId('alt')] }, { name: 'Comfort' });
      assert.equal((await t.request('PUT', `${s.base}/scenarios/${second.id}`, { token: s.token, body: second })).status, 200);
      const names = (await t.request('GET', `${s.base}/scenarios`, { token: s.token })).body.map((x: { name: string }) => x.name);
      assert.deepEqual(names, ['Main', 'Comfort']);
    });

    it('clears the destination of plans when the destination is removed, as the app does', async () => {
      const s = await seedTrip(t);
      const route = { ...s.scenario, destinations: [{ id: newId('dst'), name: 'Sintra', lat: 38.8, lng: -9.39 }], stays: [], alternativeGroups: [] };
      assert.equal((await t.request('PUT', s.scenarioPath, { token: s.token, body: route })).status, 200);
      const [plan] = (await t.request('GET', `${s.scenarioPath}/plans`, { token: s.token })).body;
      assert.equal(plan.destinationId, undefined);
    });

    it('refuses references that do not exist in the scenario', async () => {
      const s = await seedTrip(t);
      const badStay = { ...s.scenario, stays: [{ ...s.scenario.stays[0], destinationId: 'dst_nowhere' }] };
      const res1 = await t.request('PUT', s.scenarioPath, { token: s.token, body: badStay });
      assert.equal(res1.status, 400);
      assert.equal(res1.body.code, 'referenceNotFound');

      const optionId = newId('alt');
      const onUnsavedPlan = {
        id: newId('grp'),
        kind: 'transport',
        title: 'Flight',
        targetId: 'itm_not_saved',
        selectedAlternativeId: optionId,
        alternatives: [{ ...s.scenario.alternativeGroups[0].alternatives[0], id: optionId }],
      };
      const res2 = await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, alternativeGroups: [...s.scenario.alternativeGroups, onUnsavedPlan] } });
      assert.equal(res2.status, 400);
      assert.equal(res2.body.code, 'referenceNotFound');
    });

    it('keeps how a stay is priced: per night or in total, and per room', async () => {
      const s = await seedTrip(t);
      const stays = async () => (await t.request('GET', `${s.base}/scenarios`, { token: s.token })).body[0].stays;
      // Stays saved without them (older clients) are per night, one room.
      const { priceMode: _mode, rooms: _rooms, ...older } = s.scenario.stays[0];
      assert.equal((await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, stays: [older] } })).status, 200);
      const [plain] = await stays();
      assert.equal(plain.priceMode, 'night');
      assert.equal(plain.rooms, 1);

      const perRoom = { ...s.scenario.stays[0], priceMode: 'night', rooms: 2 };
      assert.equal((await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, stays: [perRoom] } })).status, 200);
      assert.equal((await stays())[0].rooms, 2);

      // A total is the price of the whole stay: it is kept with one room.
      const total = { ...s.scenario.stays[0], priceMode: 'total', rooms: 2 };
      assert.equal((await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, stays: [total] } })).status, 200);
      const [saved] = await stays();
      assert.equal(saved.priceMode, 'total');
      assert.equal(saved.rooms, 1);

      for (const bad of [{ priceMode: 'week' }, { rooms: 0 }, { rooms: 1.5 }, { rooms: 1000 }]) {
        const res = await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, stays: [{ ...s.scenario.stays[0], ...bad }] } });
        assert.equal(res.status, 400, JSON.stringify(bad));
      }
    });

    it('keeps at least one scenario and moves the trip to another one when deleting', async () => {
      const s = await seedTrip(t);
      const last = await t.request('DELETE', s.scenarioPath, { token: s.token });
      assert.equal(last.status, 409);
      assert.equal(last.body.code, 'lastScenario');

      const second = scenarioRecord(newId('scn'), { destination: newId('dst'), stay: newId('sty'), group: newId('grp'), options: [newId('alt'), newId('alt')] });
      await t.request('PUT', `${s.base}/scenarios/${second.id}`, { token: s.token, body: second });
      assert.equal((await t.request('DELETE', s.scenarioPath, { token: s.token })).status, 204);
      const trip = (await t.request('GET', s.base, { token: s.token })).body;
      assert.equal(trip.activeScenarioId, second.id);
      assert.equal(trip.primaryScenarioId, second.id);
      assert.equal((await t.request('DELETE', s.scenarioPath, { token: s.token })).status, 204, 'deleting again is a no-op');
    });
  });

  describe('plans', () => {
    it('creates, updates, reorders and deletes plans', async () => {
      const s = await seedTrip(t);
      const plans = `${s.scenarioPath}/plans`;
      assert.deepEqual((await t.request('GET', plans, { token: s.token })).body, [s.plan]);

      const dinner = planRecord(newId('itm'), { type: 'food', title: 'Dinner in Alfama', transportMode: undefined, origin: undefined, subtitle: undefined, startZone: undefined, endZone: undefined });
      delete (dinner as Record<string, unknown>).transportMode;
      delete (dinner as Record<string, unknown>).origin;
      delete (dinner as Record<string, unknown>).subtitle;
      delete (dinner as Record<string, unknown>).startZone;
      delete (dinner as Record<string, unknown>).endZone;
      assert.deepEqual((await t.request('PUT', `${plans}/${dinner.id}`, { token: s.token, body: dinner })).body, dinner);
      const edited = await t.request('PUT', `${plans}/${s.plan.id}`, { token: s.token, body: { ...s.plan, quantity: 3 } });
      assert.equal(edited.body.quantity, 3);

      const reordered = await t.request('PUT', `${plans}/order`, { token: s.token, body: { planIds: [dinner.id, s.plan.id] } });
      assert.deepEqual(reordered.body.map((p: { id: string }) => p.id), [dinner.id, s.plan.id]);
      const badOrder = await t.request('PUT', `${plans}/order`, { token: s.token, body: { planIds: [dinner.id] } });
      assert.equal(badOrder.status, 400);
      assert.equal(badOrder.body.code, 'validation');

      assert.equal((await t.request('DELETE', `${plans}/${dinner.id}`, { token: s.token })).status, 204);
      assert.equal((await t.request('DELETE', `${plans}/${dinner.id}`, { token: s.token })).status, 204, 'deleting again is a no-op');
      assert.deepEqual((await t.request('GET', plans, { token: s.token })).body.map((p: { id: string }) => p.id), [s.plan.id]);
    });

    it('keeps a journey placed in a leg by hand (pinnedLeg), and omits it when false', async () => {
      const s = await seedTrip(t);
      const plans = `${s.scenarioPath}/plans`;
      const destinationId = s.scenario.destinations[0].id;
      const id = newId('itm');
      const bus = { id, type: 'transport', transportMode: 'bus', title: 'Bus to the coast', date: s.trip.startDate, startTime: '09:00', destinationId, pinnedLeg: true, cost: { amount: 12, currency: 'EUR' }, quantity: 1 };
      const saved = await t.request('PUT', `${plans}/${id}`, { token: s.token, body: bus });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.pinnedLeg, true);
      // Read back, as after reloading.
      assert.equal((await t.request('GET', plans, { token: s.token })).body.find((p: { id: string }) => p.id === id).pinnedLeg, true);

      // Unpinned (or older clients that never send it): not returned.
      const { pinnedLeg: _pinned, ...plain } = bus;
      assert.equal('pinnedLeg' in (await t.request('PUT', `${plans}/${id}`, { token: s.token, body: { ...plain, pinnedLeg: false } })).body, false);
      assert.equal('pinnedLeg' in (await t.request('PUT', `${plans}/${id}`, { token: s.token, body: plain })).body, false);

      const bad = await t.request('PUT', `${plans}/${id}`, { token: s.token, body: { ...bus, pinnedLeg: 'yes' } });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.code, 'validation');
    });

    it('keeps the budget category of a general expense and refuses an unknown one', async () => {
      const s = await seedTrip(t);
      const plans = `${s.scenarioPath}/plans`;
      // A city tax with no date, counted as a stay cost.
      const id = newId('itm');
      const tax = { id, type: 'other', title: 'City tax', category: 'stay', cost: { amount: 4, currency: 'EUR' }, quantity: 6 };
      const saved = await t.request('PUT', `${plans}/${id}`, { token: s.token, body: tax });
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body, tax);
      assert.equal((await t.request('GET', plans, { token: s.token })).body.find((p: { id: string }) => p.id === id).category, 'stay');

      // Without a category (older clients and every dated plan), none is returned.
      const { category: _category, ...plain } = tax;
      assert.deepEqual((await t.request('PUT', `${plans}/${id}`, { token: s.token, body: plain })).body, plain);

      for (const category of ['hotel', '', 7]) {
        const res = await t.request('PUT', `${plans}/${id}`, { token: s.token, body: { ...tax, category } });
        assert.equal(res.status, 400, JSON.stringify(category));
        assert.equal(res.body.code, 'validation');
      }
    });

    it('keeps the legs of a journey with stops and refuses invalid ones', async () => {
      const s = await seedTrip(t);
      const plans = `${s.scenarioPath}/plans`;
      const madrid = { name: 'Madrid', lat: 40.4168, lng: -3.7038 };
      const zurich = { name: 'Zurich', lat: 47.4582, lng: 8.5555 };
      const tokyo = { name: 'Tokyo', lat: 35.772, lng: 140.3929 };
      const legs = [
        { from: madrid, to: zurich, departDate: '2027-05-01', departTime: '05:55', departZone: 'Europe/Madrid', arriveDate: '2027-05-01', arriveTime: '08:00', arriveZone: 'Europe/Zurich', carrier: 'Swiss', number: 'LX 2027', leaveAirport: true },
        { from: zurich, to: tokyo, departDate: '2027-05-01', departTime: '20:00', departZone: 'Europe/Zurich', arriveDate: '2027-05-02', arriveTime: '15:45', arriveZone: 'Asia/Tokyo' },
      ];
      const id = newId('itm');
      const flight = {
        id,
        type: 'transport',
        title: 'Madrid → Tokyo',
        date: '2027-05-01',
        startTime: '05:55',
        endTime: '15:45',
        endDate: '2027-05-02',
        startZone: 'Europe/Madrid',
        endZone: 'Asia/Tokyo',
        origin: madrid,
        location: tokyo,
        cost: { amount: 640, currency: 'EUR' },
        quantity: 1,
        transportMode: 'flight',
        segments: legs,
      };
      const saved = await t.request('PUT', `${plans}/${id}`, { token: s.token, body: flight });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      assert.deepEqual(saved.body, flight);
      assert.deepEqual((await t.request('GET', plans, { token: s.token })).body.find((p: { id: string }) => p.id === id).segments, legs);

      // Back to a direct flight: the legs are gone.
      const { segments: _segments, ...direct } = flight;
      assert.deepEqual((await t.request('PUT', `${plans}/${id}`, { token: s.token, body: direct })).body, direct);

      const nine = Array.from({ length: 9 }, () => legs[0]);
      const invalid = [
        nine,
        [legs[0]],
        [{ ...legs[0], departTime: '25:00' }, legs[1]],
        [{ ...legs[0], arriveZone: 'Mars/Olympus' }, legs[1]],
        [{ ...legs[0], departDate: '1 May' }, legs[1]],
        [{ ...legs[0], to: { name: 'Zurich' } }, legs[1]],
        [{ ...legs[0], leaveAirport: 'yes' }, legs[1]],
      ];
      for (const segments of invalid) {
        const res = await t.request('PUT', `${plans}/${id}`, { token: s.token, body: { ...flight, segments } });
        assert.equal(res.status, 400, JSON.stringify(segments).slice(0, 120));
        assert.equal(res.body.code, 'validation');
      }
      // "transfer" was retired (a car now): only the current modes are accepted.
      const retired = await t.request('PUT', `${plans}/${id}`, { token: s.token, body: { ...direct, transportMode: 'transfer' } });
      assert.equal(retired.status, 400);
      assert.equal((await t.request('PUT', `${plans}/${id}`, { token: s.token, body: { ...direct, transportMode: 'car' } })).status, 200);
    });

    it('refuses a destination of another scenario and an unknown scenario', async () => {
      const s = await seedTrip(t);
      const res = await t.request('PUT', `${s.scenarioPath}/plans/${newId('itm')}`, { token: s.token, body: planRecord('x', { destinationId: 'dst_elsewhere' }) });
      assert.equal(res.status, 400); // body id differs from the URL
      const id = newId('itm');
      const wrongDestination = await t.request('PUT', `${s.scenarioPath}/plans/${id}`, { token: s.token, body: planRecord(id, { destinationId: 'dst_elsewhere' }) });
      assert.equal(wrongDestination.body.code, 'referenceNotFound');
      const noScenario = await t.request('GET', `${s.base}/scenarios/scn_missing/plans`, { token: s.token });
      assert.equal(noScenario.status, 404);
      assert.equal(noScenario.body.code, 'scenarioNotFound');
    });
  });

  describe('expenses', () => {
    it('saves payments of the trip bookings only', async () => {
      const s = await seedTrip(t);
      const reservation = { id: newId('res'), scenarioId: s.ids.scenario, targetType: 'item', targetId: s.ids.plan, provider: 'TAP', amount: { amount: 179, currency: 'EUR' }, createdAt: '2026-11-29T11:00:00.000Z' };
      await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [reservation] } });

      const later = { id: newId('pay'), reservationId: reservation.id, concept: 'Balance', amount: { amount: 79, currency: 'EUR' }, dueDate: '2027-09-15', dueLabel: 'Before departure' };
      const sooner = { id: newId('pay'), reservationId: reservation.id, concept: 'Deposit', amount: { amount: 100, currency: 'EUR' }, dueDate: '2027-08-01', paidAt: '2026-11-29T12:00:00.000Z' };
      for (const p of [later, sooner]) assert.deepEqual((await t.request('PUT', `${s.base}/expenses/${p.id}`, { token: s.token, body: p })).body, p);
      assert.deepEqual((await t.request('GET', `${s.base}/expenses`, { token: s.token })).body, [sooner, later]);

      const id = newId('pay');
      const orphan = await t.request('PUT', `${s.base}/expenses/${id}`, { token: s.token, body: { ...later, id, reservationId: 'res_unknown' } });
      assert.equal(orphan.status, 400);
      assert.equal(orphan.body.code, 'referenceNotFound');

      assert.equal((await t.request('DELETE', `${s.base}/expenses/${later.id}`, { token: s.token })).status, 204);
      assert.deepEqual((await t.request('GET', `${s.base}/expenses`, { token: s.token })).body, [sooner]);
    });
  });
});
