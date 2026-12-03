import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { newId, planRecord, seedTrip, tripRecord } from './fixtures';
import { register, startApp, type TestApp } from './helpers';

const BUILT_IN = { EUR: 1, USD: 1.08, GBP: 0.85, JPY: 162, CHF: 0.95, DKK: 7.46, MXN: 19.6, MDL: 19.5 };

/** Users can add any ISO 4217 currency with its rate; the ones in use cannot be removed. */
describe('currencies', () => {
  let t: TestApp;
  before(async () => {
    t = await startApp();
  });
  after(() => t.close());

  const savePrefs = (token: string, rates: Record<string, number> | null) =>
    t.request('PUT', '/users/me/preferences', { token, body: { currentTripId: null, rates, sidebarCollapsed: false } });
  const prefs = async (token: string) => (await t.request('GET', '/users/me/preferences', { token })).body;

  it('keeps any ISO 4217 currency with its rate, next to the built-in ones', async () => {
    const { token } = await register(t);
    const rates = { ...BUILT_IN, RON: 4.97, KRW: 1480.25 };
    const saved = await savePrefs(token, rates);
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.rates, rates);
    assert.deepEqual((await prefs(token)).rates, rates);

    // Changing a rate.
    assert.equal((await savePrefs(token, { ...rates, RON: 5.01 })).status, 200);
    assert.equal((await prefs(token)).rates.RON, 5.01);
  });

  it('refuses codes that are not ISO 4217, rates that are not positive and too many currencies', async () => {
    const { token } = await register(t);
    for (const rates of [{ ABC: 2 }, { ron: 4.97 }, { RONX: 4.97 }, { RON: 0 }, { RON: -1 }, { RON: '4.97' }, [1, 2]]) {
      const res = await savePrefs(token, rates as unknown as Record<string, number>);
      assert.equal(res.status, 400, JSON.stringify(rates));
      assert.equal(res.body.code, 'validation');
    }
    const many = Object.fromEntries(Intl.supportedValuesOf('currency').slice(0, 101).map((code) => [code, 1]));
    assert.equal((await savePrefs(token, many)).status, 400);
    assert.deepEqual((await prefs(token)).rates, null, 'nothing was saved');
  });

  it('prices trips and plans in any ISO 4217 currency, and refuses other codes', async () => {
    const s = await seedTrip(t);
    const roTrip = await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, currency: 'RON' } });
    assert.equal(roTrip.status, 200);
    const plan = await t.request('PUT', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token, body: { ...s.plan, cost: { amount: 120, currency: 'KRW' } } });
    assert.equal(plan.status, 200);
    assert.equal((await t.request('GET', s.base, { token: s.token })).body.currency, 'RON');
    const plans = (await t.request('GET', `${s.scenarioPath}/plans`, { token: s.token })).body;
    assert.equal(plans.find((p: { id: string }) => p.id === s.ids.plan).cost.currency, 'KRW');

    for (const currency of ['ABC', 'ron', 'EURO']) {
      const badTrip = await t.request('PUT', s.base, { token: s.token, body: { ...s.trip, currency } });
      assert.equal(badTrip.status, 400, currency);
      const badPlan = await t.request('PUT', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token, body: { ...s.plan, cost: { amount: 1, currency } } });
      assert.equal(badPlan.status, 400, currency);
    }
  });

  it('refuses to remove an added currency while a trip, plan or anything else uses it', async () => {
    const s = await seedTrip(t);
    const withRon = { ...BUILT_IN, RON: 4.97 };
    assert.equal((await savePrefs(s.token, withRon)).status, 200);

    // A plan priced in RON keeps RON.
    await t.request('PUT', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token, body: { ...s.plan, cost: { amount: 300, currency: 'RON' } } });
    for (const rates of [BUILT_IN, null]) {
      const res = await savePrefs(s.token, rates);
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'currencyInUse');
      assert.match(res.body.message, /RON/);
    }
    assert.deepEqual((await prefs(s.token)).rates, withRon, 'nothing changed');

    // So does a trip in RON, even after the plan goes.
    await t.request('DELETE', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token });
    const roTripId = newId('trp');
    const roScenarioId = newId('scn');
    await t.request('PUT', `/trips/${roTripId}`, { token: s.token, body: tripRecord(roTripId, roScenarioId, { currency: 'RON' }) });
    assert.equal((await savePrefs(s.token, BUILT_IN)).status, 409);

    // Once nothing uses it, it can go. Leaving out a built-in currency is always fine: it uses its default.
    await t.request('DELETE', `/trips/${roTripId}`, { token: s.token });
    const { USD: _usd, ...withoutUsd } = BUILT_IN;
    const removed = await savePrefs(s.token, withoutUsd);
    assert.equal(removed.status, 200);
    assert.deepEqual((await prefs(s.token)).rates, withoutUsd);
  });

  it('keeps a price entered in another currency, with the rate, next to the converted one', async () => {
    const s = await seedTrip(t);
    const original = { amount: 25, currency: 'USD', rate: 0.9259259259 };
    const saved = await t.request('PUT', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token, body: { ...s.plan, cost: { amount: 23.15, currency: 'EUR' }, costOriginal: original } });
    assert.equal(saved.status, 200);
    const plan = (await t.request('GET', `${s.scenarioPath}/plans`, { token: s.token })).body.find((p: { id: string }) => p.id === s.ids.plan);
    assert.deepEqual(plan.cost, { amount: 23.15, currency: 'EUR' });
    assert.deepEqual(plan.costOriginal, original);

    // The stay's price per night too.
    const scenario = s.scenario;
    const stay = { ...scenario.stays[0], nightlyRate: { amount: 100, currency: 'EUR' }, nightlyRateOriginal: { amount: 95, currency: 'CHF', rate: 1.0526315789 } };
    assert.equal((await t.request('PUT', s.scenarioPath, { token: s.token, body: { ...scenario, stays: [stay] } })).status, 200);
    const scenarios = (await t.request('GET', `${s.base}/scenarios`, { token: s.token })).body;
    assert.deepEqual(scenarios[0].stays[0].nightlyRateOriginal, stay.nightlyRateOriginal);

    // Saved again without it (back to the trip's currency): it goes away.
    await t.request('PUT', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token, body: { ...s.plan, cost: { amount: 30, currency: 'EUR' } } });
    const again = (await t.request('GET', `${s.scenarioPath}/plans`, { token: s.token })).body.find((p: { id: string }) => p.id === s.ids.plan);
    assert.equal(again.costOriginal, undefined);

    // A rate must be positive, and the currency an ISO 4217 code.
    for (const bad of [{ ...original, rate: 0 }, { ...original, rate: -1 }, { ...original, currency: 'ABC' }, { amount: 25, currency: 'USD' }]) {
      const res = await t.request('PUT', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token, body: { ...s.plan, costOriginal: bad } });
      assert.equal(res.status, 400, JSON.stringify(bad));
    }
  });

  it('counts the currency a price was entered in as in use', async () => {
    const s = await seedTrip(t);
    assert.equal((await savePrefs(s.token, { ...BUILT_IN, RON: 4.97 })).status, 200);
    await t.request('PUT', `${s.scenarioPath}/plans/${s.ids.plan}`, { token: s.token, body: { ...s.plan, cost: { amount: 20.12, currency: 'EUR' }, costOriginal: { amount: 100, currency: 'RON', rate: 0.2012 } } });
    const res = await savePrefs(s.token, BUILT_IN);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'currencyInUse');
  });

  it('checks the use among your own trips only', async () => {
    const ana = await seedTrip(t);
    const ben = await register(t);
    // Ana prices a plan in RON; Ben can still add and remove RON.
    await savePrefs(ana.token, { ...BUILT_IN, RON: 4.97 });
    await t.request('PUT', `${ana.scenarioPath}/plans/${ana.ids.plan}`, { token: ana.token, body: { ...planRecord(ana.ids.plan, { destinationId: ana.ids.destination }), cost: { amount: 1, currency: 'RON' } } });
    assert.equal((await savePrefs(ben.token, { ...BUILT_IN, RON: 5 })).status, 200);
    assert.equal((await savePrefs(ben.token, BUILT_IN)).status, 200);
    assert.equal((await savePrefs(ana.token, BUILT_IN)).status, 409);
  });
});
