import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bookPlan, newId, planRecord, scenarioRecord, seedTrip, tripRecord } from './fixtures';
import { startApp, TestApp } from './helpers';

/** Each user only reads and changes their own trips: anything else is 404 (or an id conflict), and nothing changes. */
describe('isolation between users', () => {
  let t: TestApp;
  before(async () => (t = await startApp()));
  after(() => t.close());

  it('another user can neither read nor change a trip or anything in it', async () => {
    const ana = await seedTrip(t);
    const { payment } = await bookPlan(t, ana);
    const ben = await seedTrip(t);
    const snapshot = async () => ({
      trip: (await t.request('GET', ana.base, { token: ana.token })).body,
      scenarios: (await t.request('GET', `${ana.base}/scenarios`, { token: ana.token })).body,
      plans: (await t.request('GET', `${ana.scenarioPath}/plans`, { token: ana.token })).body,
      expenses: (await t.request('GET', `${ana.base}/expenses`, { token: ana.token })).body,
    });
    const before = await snapshot();

    assert.deepEqual((await t.request('GET', '/trips', { token: ben.token })).body.map((x: { id: string }) => x.id), [ben.ids.trip]);

    const attempts: [string, string, unknown?][] = [
      ['GET', ana.base],
      ['PUT', ana.base, { ...ana.trip, name: 'Taken over' }],
      ['DELETE', `${ana.base}?removeBookings=true`],
      ['GET', `${ana.base}/scenarios`],
      ['PUT', ana.scenarioPath, { ...ana.scenario, name: 'Taken over' }],
      ['DELETE', `${ana.scenarioPath}?removeBookings=true`],
      ['POST', `${ana.scenarioPath}/duplicate`, { name: 'Copy' }],
      ['GET', `${ana.scenarioPath}/plans`],
      ['PUT', `${ana.scenarioPath}/plans/${ana.ids.plan}`, { ...ana.plan, title: 'Taken over' }],
      ['PUT', `${ana.scenarioPath}/plans/order`, { planIds: [ana.ids.plan] }],
      ['DELETE', `${ana.scenarioPath}/plans/${ana.ids.plan}?removeBookings=true`],
      ['GET', `${ana.base}/expenses`],
      ['PUT', `${ana.base}/expenses/${payment.id}`, { ...payment, concept: 'Taken over' }],
      ['DELETE', `${ana.base}/expenses/${payment.id}`],
    ];
    for (const [method, path, body] of attempts) {
      const res = await t.request(method, path, { token: ben.token, body });
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal(res.body.code, 'tripNotFound', `${method} ${path}`);
    }
    assert.deepEqual(await snapshot(), before, "Ana's data did not change");
  });

  it("another user cannot reuse a trip's records from their own trip", async () => {
    const ana = await seedTrip(t);
    await bookPlan(t, ana);
    const ben = await seedTrip(t);
    const before = (await t.request('GET', `${ana.scenarioPath}/plans`, { token: ana.token })).body;

    // Ana's scenario id under Ben's trip.
    const foreignScenario = await t.request('PUT', `${ben.base}/scenarios/${ana.ids.scenario}`, { token: ben.token, body: { ...ana.scenario, destinations: [], stays: [], alternativeGroups: [] } });
    assert.equal(foreignScenario.status, 404);
    assert.equal(foreignScenario.body.code, 'scenarioNotFound');

    // Ana's plan id, destination id and trip id taken for Ben's records.
    const foreignPlan = await t.request('PUT', `${ben.scenarioPath}/plans/${ana.ids.plan}`, { token: ben.token, body: planRecord(ana.ids.plan) });
    assert.equal(foreignPlan.status, 409);
    assert.equal(foreignPlan.body.code, 'idConflict');
    const foreignDestination = scenarioRecord(ben.ids.scenario, { destination: ana.ids.destination, stay: newId('sty'), group: newId('grp'), options: [newId('alt'), newId('alt')] });
    const res = await t.request('PUT', ben.scenarioPath, { token: ben.token, body: foreignDestination });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'idConflict');
    const foreignTrip = await t.request('PUT', `/trips/${ana.ids.trip}`, { token: ben.token, body: tripRecord(ana.ids.trip, 'scn_x') });
    assert.equal(foreignTrip.status, 404);

    // A booking of Ben's that points at Ana's plan or scenario.
    const booking = { id: newId('res'), scenarioId: ana.ids.scenario, targetType: 'item', targetId: ana.ids.plan, provider: 'X', amount: { amount: 1, currency: 'EUR' }, createdAt: '2026-11-29T11:00:00.000Z' };
    const foreignBooking = await t.request('PUT', ben.base, { token: ben.token, body: { ...ben.trip, reservations: [booking] } });
    assert.equal(foreignBooking.status, 400);
    assert.equal(foreignBooking.body.code, 'referenceNotFound');
    const foreignTarget = await t.request('PUT', ben.base, { token: ben.token, body: { ...ben.trip, reservations: [{ ...booking, scenarioId: ben.ids.scenario }] } });
    assert.equal(foreignTarget.body.code, 'referenceNotFound');

    // Preferences cannot point at Ana's trip either.
    const prefs = await t.request('PUT', '/users/me/preferences', { token: ben.token, body: { currentTripId: ana.ids.trip, rates: null, sidebarCollapsed: false } });
    assert.equal(prefs.status, 404);

    assert.deepEqual((await t.request('GET', `${ana.scenarioPath}/plans`, { token: ana.token })).body, before);
  });
});
