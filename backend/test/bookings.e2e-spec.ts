import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bookPlan, bookStay, expectOk, newId, seedTrip } from './fixtures';
import { startApp, TestApp } from './helpers';

/** The booking rules of @atlas/domain, applied by the API. */
describe('booking rules', () => {
  let t: TestApp;
  before(async () => (t = await startApp()));
  after(() => t.close());

  const count = async (where: { tripId: string }) => ({ bookings: await t.prisma.reservation.count({ where }), payments: await t.prisma.payment.count({ where }) });

  describe('bookings are only deleted with explicit confirmation', () => {
    it('a booked plan', async () => {
      const s = await seedTrip(t);
      await bookPlan(t, s);
      const path = `${s.scenarioPath}/plans/${s.ids.plan}`;
      const refused = await t.request('DELETE', path, { token: s.token });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.code, 'bookingExists');
      assert.deepEqual(await count({ tripId: s.ids.trip }), { bookings: 1, payments: 1 });

      assert.equal((await t.request('DELETE', `${path}?removeBookings=true`, { token: s.token })).status, 204);
      assert.deepEqual(await count({ tripId: s.ids.trip }), { bookings: 0, payments: 0 });
      assert.deepEqual((await t.request('GET', s.base, { token: s.token })).body.reservations, []);
    });

    it('a booked stay removed from the scenario', async () => {
      const s = await seedTrip(t);
      await bookStay(t, s);
      const withoutStay = { ...s.scenario, stays: [], alternativeGroups: [] };
      const refused = await t.request('PUT', s.scenarioPath, { token: s.token, body: withoutStay });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.code, 'bookingExists');
      assert.equal((await t.request('GET', `${s.base}/scenarios`, { token: s.token })).body[0].stays.length, 1, 'nothing changed');

      assert.equal((await t.request('PUT', `${s.scenarioPath}?removeBookings=true`, { token: s.token, body: withoutStay })).status, 200);
      assert.deepEqual(await count({ tripId: s.ids.trip }), { bookings: 0, payments: 0 });
    });

    it('a booked option removed from its comparison', async () => {
      const s = await seedTrip(t);
      const { reservation } = await bookStay(t, s);
      // The booking points at the option that is not the chosen one; dropping only that option still orphans it.
      await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [{ ...reservation, alternativeId: s.ids.options[1] }] } });
      const [group] = s.scenario.alternativeGroups;
      const withoutOption = { ...s.scenario, alternativeGroups: [{ ...group, alternatives: [group.alternatives[0]] }] };
      const refused = await t.request('PUT', s.scenarioPath, { token: s.token, body: withoutOption });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.code, 'bookingExists');
      assert.equal((await t.request('GET', `${s.base}/scenarios`, { token: s.token })).body[0].alternativeGroups[0].alternatives.length, 2, 'nothing changed');

      assert.equal((await t.request('PUT', `${s.scenarioPath}?removeBookings=true`, { token: s.token, body: withoutOption })).status, 200);
      assert.equal(await t.prisma.reservation.count({ where: { tripId: s.ids.trip } }), 0);
    });

    it('a scenario with bookings', async () => {
      const s = await seedTrip(t);
      await bookPlan(t, s);
      const other = newId('scn');
      await t.request('PUT', `${s.base}/scenarios/${other}`, { token: s.token, body: { ...s.scenario, id: other, destinations: [], stays: [], alternativeGroups: [] } });
      const refused = await t.request('DELETE', s.scenarioPath, { token: s.token });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.code, 'bookingExists');
      assert.equal((await t.request('DELETE', `${s.scenarioPath}?removeBookings=true`, { token: s.token })).status, 204);
      assert.deepEqual(await count({ tripId: s.ids.trip }), { bookings: 0, payments: 0 });
    });

    it('a trip with bookings', async () => {
      const s = await seedTrip(t);
      await bookStay(t, s);
      const refused = await t.request('DELETE', s.base, { token: s.token });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.code, 'bookingExists');
      assert.equal((await t.request('DELETE', `${s.base}?removeBookings=true`, { token: s.token })).status, 204);
      assert.equal(await t.prisma.scenario.count({ where: { tripId: s.ids.trip } }), 0);
      assert.deepEqual(await count({ tripId: s.ids.trip }), { bookings: 0, payments: 0 });
    });

    it('removing a booking record from the trip deletes its payments', async () => {
      const s = await seedTrip(t);
      await bookPlan(t, s);
      assert.equal((await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [] } })).status, 200);
      assert.deepEqual((await t.request('GET', `${s.base}/expenses`, { token: s.token })).body, []);
      assert.equal((await t.request('GET', `${s.scenarioPath}/plans`, { token: s.token })).body.length, 1, 'the plan stays');
    });
  });

  describe('a booked option cannot change', () => {
    it('refuses another chosen option while the stay is booked, and allows it after removing the booking', async () => {
      const s = await seedTrip(t);
      await bookStay(t, s);
      const [group] = s.scenario.alternativeGroups;
      const switched = { ...s.scenario, alternativeGroups: [{ ...group, selectedAlternativeId: s.ids.options[1] }] };
      const refused = await t.request('PUT', s.scenarioPath, { token: s.token, body: switched });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.code, 'optionLocked');

      await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [] } });
      const allowed = await t.request('PUT', s.scenarioPath, { token: s.token, body: switched });
      assert.equal(allowed.status, 200);
      assert.equal(allowed.body.alternativeGroups[0].selectedAlternativeId, s.ids.options[1]);
    });
  });

  describe('converting a booked plan into a stay', () => {
    it('moves the booking and its payments in the order the app writes them', async () => {
      const s = await seedTrip(t);
      const { reservation, payment } = await bookPlan(t, s);
      // 1. The trip again, the booking still on the plan (the app's first save).
      await expectOk(t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [reservation] } }));
      // 2. The scenario with the new stay.
      const stayId = newId('sty');
      const stay = { id: stayId, destinationId: s.ids.destination, name: 'Hotel from a plan', checkIn: '2027-10-05', checkOut: '2027-10-07', nightlyRate: { amount: 179, currency: 'EUR' }, priceMode: 'total', rooms: 1 };
      await expectOk(t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, stays: [...s.scenario.stays, stay] } }));
      // 3. The trip with the booking on the stay.
      const moved = { ...reservation, targetType: 'stay', targetId: stayId };
      await expectOk(t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations: [moved] } }));
      // 4. The plan, now without a booking: no removeBookings needed.
      const deleted = await t.request('DELETE', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token });
      assert.equal(deleted.status, 204);

      const trip = (await t.request('GET', s.base, { token: s.token })).body;
      assert.deepEqual(
        trip.reservations.map((r: { id: string; targetType: string; targetId: string }) => [r.id, r.targetType, r.targetId]),
        [[reservation.id, 'stay', stayId]],
      );
      const expenses = (await t.request('GET', `${s.base}/expenses`, { token: s.token })).body;
      assert.deepEqual(expenses.map((e: { id: string }) => e.id), [payment.id]);
    });
  });

  describe('duplicating a scenario', () => {
    it('copies route, stays, plans and comparisons with new ids, never bookings or payments', async () => {
      const s = await seedTrip(t);
      // A comparison on the plan too, so the copy must point at the copied plan.
      const planGroup = {
        id: newId('grp'),
        kind: 'transport',
        title: 'Flight',
        targetId: s.ids.plan,
        selectedAlternativeId: 'alt_tap_' + s.ids.plan,
        alternatives: [{ id: 'alt_tap_' + s.ids.plan, title: 'TP 1015', provider: 'TAP', details: 'Direct', price: { amount: 89.5, currency: 'EUR' } }],
      };
      assert.equal((await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...s.scenario, alternativeGroups: [...s.scenario.alternativeGroups, planGroup] } })).status, 200);
      await bookPlan(t, s);
      const before = await count({ tripId: s.ids.trip });

      const res = await t.request('POST', `${s.scenarioPath}/duplicate`, { token: s.token, body: { name: 'Main (copy)' } });
      assert.equal(res.status, 201);
      const copy = res.body;
      assert.equal(copy.name, 'Main (copy)');
      assert.equal(copy.sourceScenarioId, s.ids.scenario);
      assert.notEqual(copy.id, s.ids.scenario);
      assert.equal(copy.items.length, 1);
      assert.notEqual(copy.items[0].id, s.ids.plan);
      assert.equal(copy.items[0].destinationId, copy.destinations[0].id);
      assert.notEqual(copy.destinations[0].id, s.ids.destination);
      const copiedPlanGroup = copy.alternativeGroups.find((g: { kind: string }) => g.kind === 'transport');
      assert.equal(copiedPlanGroup.targetId, copy.items[0].id);
      assert.equal(copy.alternativeGroups.find((g: { kind: string }) => g.kind === 'stay').targetId, copy.stays[0].id);

      assert.deepEqual(await count({ tripId: s.ids.trip }), before, 'no booking or payment copied');
      assert.equal(await t.prisma.reservation.count({ where: { scenarioId: copy.id } }), 0);
      const scenarios = (await t.request('GET', `${s.base}/scenarios`, { token: s.token })).body;
      assert.deepEqual(scenarios.map((x: { id: string }) => x.id), [s.ids.scenario, copy.id]);
    });
  });

  describe('bookings point inside the trip', () => {
    it('refuses unknown targets, foreign options and two bookings of the same plan', async () => {
      const s = await seedTrip(t);
      const booking = { id: newId('res'), scenarioId: s.ids.scenario, targetType: 'item', targetId: s.ids.plan, provider: 'TAP', amount: { amount: 1, currency: 'EUR' }, createdAt: '2026-11-29T11:00:00.000Z' };
      const cases: [unknown[], number, string][] = [
        [[{ ...booking, targetId: 'itm_unknown' }], 400, 'referenceNotFound'],
        [[{ ...booking, targetType: 'stay' }], 400, 'referenceNotFound'],
        [[{ ...booking, scenarioId: 'scn_unknown' }], 400, 'referenceNotFound'],
        [[{ ...booking, alternativeId: s.ids.options[0] }], 400, 'referenceNotFound'], // an option of the stay, not of this plan
        [[booking, { ...booking, id: newId('res') }], 400, 'validation'],
      ];
      for (const [reservations, status, code] of cases) {
        const res = await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, reservations } });
        assert.equal(res.status, status, JSON.stringify(reservations));
        assert.equal(res.body.code, code);
      }
      assert.equal(await t.prisma.reservation.count({ where: { tripId: s.ids.trip } }), 0, 'nothing saved by the refused requests');
    });
  });
});
