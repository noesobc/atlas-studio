import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { register, startApp, TestApp } from './helpers';

const RATES = { EUR: 1, USD: 1.08, GBP: 0.85, JPY: 162, CHF: 0.95, DKK: 7.46, MXN: 18.5, MDL: 19.2 };

/** Inserts a trip with a scenario, plan, booking and payment owned by `ownerId`. */
async function insertTrip(t: TestApp, id: string, ownerId: string): Promise<void> {
  const now = new Date();
  const day = new Date('2027-05-01T00:00:00Z');
  await t.prisma.trip.create({ data: { id, ownerId, name: 'Lisbon', country: 'Portugal', startDate: day, endDate: day, travelers: 2, currency: 'EUR', budgetTarget: 1000, status: 'planning', activeScenarioId: `${id}-s`, primaryScenarioId: `${id}-s`, createdAt: now, updatedAt: now } });
  await t.prisma.scenario.create({ data: { id: `${id}-s`, tripId: id, position: 0, name: 'Main', description: '', createdAt: now } });
  await t.prisma.itineraryItem.create({ data: { id: `${id}-i`, scenarioId: `${id}-s`, position: 0, type: 'activity', title: 'Tram 28', costAmount: 3, costCurrency: 'EUR', quantity: 2 } });
  await t.prisma.reservation.create({ data: { id: `${id}-r`, tripId: id, scenarioId: `${id}-s`, itineraryItemId: `${id}-i`, provider: 'Carris', amount: 6, currency: 'EUR', createdAt: now } });
  await t.prisma.payment.create({ data: { id: `${id}-p`, tripId: id, reservationId: `${id}-r`, concept: 'Tickets', amount: 6, currency: 'EUR' } });
}

describe('users/me', () => {
  let t: TestApp;
  before(async () => (t = await startApp()));
  after(() => t.close());

  it('shows and edits the profile', async () => {
    const { token, user } = await register(t, 'Ana');
    assert.deepEqual((await t.request('GET', '/users/me', { token })).body, user);

    const avatar = 'data:image/webp;base64,UklGRhIAAABXRUJQ';
    const edited = await t.request('PATCH', '/users/me', { token, body: { name: ' Ana María ', email: 'ANA.MARIA@example.com', avatar } });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.name, 'Ana María');
    assert.equal(edited.body.email, 'ana.maria@example.com');
    assert.equal(edited.body.avatar, avatar);

    const removed = await t.request('PATCH', '/users/me', { token, body: { avatar: null } });
    assert.equal(removed.body.avatar, undefined);
    assert.equal(removed.body.name, 'Ana María');

    assert.equal((await t.request('PATCH', '/users/me', { token, body: { name: '' } })).body.code, 'nameRequired');
    assert.equal((await t.request('PATCH', '/users/me', { token, body: { avatar: 'javascript:alert(1)' } })).status, 400);
  });

  it('refuses an email that belongs to another account', async () => {
    const other = await register(t);
    const { token } = await register(t);
    const res = await t.request('PATCH', '/users/me', { token, body: { email: other.email } });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'emailTaken');
  });

  it('changes the password only with the current one', async () => {
    const { token, email, password } = await register(t);
    const wrong = await t.request('PUT', '/users/me/password', { token, body: { currentPassword: 'not it', newPassword: 'a new password' } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.code, 'wrongPassword');
    assert.equal((await t.request('PUT', '/users/me/password', { token, body: { currentPassword: password, newPassword: 'short' } })).body.code, 'weakPassword');

    const changed = await t.request('PUT', '/users/me/password', { token, body: { currentPassword: password, newPassword: 'a new password' } });
    assert.equal(changed.status, 200);
    assert.ok(changed.body.accessToken);
    assert.equal((await t.request('POST', '/auth/login', { body: { email, password } })).status, 401);
    assert.equal((await t.request('POST', '/auth/login', { body: { email, password: 'a new password' } })).status, 200);
  });

  it('ends the sessions opened before a password change, keeping the one that changed it', async () => {
    const { token: here, email, password } = await register(t);
    const elsewhere = (await t.request('POST', '/auth/login', { body: { email, password } })).body.accessToken as string;
    // Token times have whole seconds: let one pass so both tokens are older than the change.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const changed = await t.request('PUT', '/users/me/password', { token: here, body: { currentPassword: password, newPassword: 'a new password' } });
    assert.equal(changed.status, 200);

    for (const old of [here, elsewhere]) {
      const res = await t.request('GET', '/users/me', { token: old });
      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'notSignedIn');
    }
    assert.equal((await t.request('GET', '/users/me', { token: changed.body.accessToken })).status, 200);
    const fresh = await t.request('POST', '/auth/login', { body: { email, password: 'a new password' } });
    assert.equal((await t.request('GET', '/users/me', { token: fresh.body.accessToken })).status, 200);
  });

  it('keeps preferences, with defaults until they are saved', async () => {
    const { token } = await register(t);
    assert.deepEqual((await t.request('GET', '/users/me/preferences', { token })).body, { currentTripId: null, rates: null, sidebarCollapsed: false });

    const saved = await t.request('PUT', '/users/me/preferences', { token, body: { currentTripId: null, rates: RATES, sidebarCollapsed: true } });
    assert.equal(saved.status, 200);
    assert.deepEqual((await t.request('GET', '/users/me/preferences', { token })).body, { currentTripId: null, rates: RATES, sidebarCollapsed: true });

    const badRates = await t.request('PUT', '/users/me/preferences', { token, body: { currentTripId: null, rates: { ...RATES, USD: -1 }, sidebarCollapsed: true } });
    assert.equal(badRates.status, 400);
    const missing = await t.request('PUT', '/users/me/preferences', { token, body: { rates: null } });
    assert.equal(missing.status, 400);
  });

  it('asks for the password to deactivate or delete the account', async () => {
    const { token } = await register(t);
    for (const [method, path] of [['POST', '/users/me/deactivate'], ['DELETE', '/users/me']]) {
      const res = await t.request(method, path, { token, body: { password: 'not it' } });
      assert.equal(res.status, 403, path);
      assert.equal(res.body.code, 'wrongPassword');
    }
    assert.equal((await t.request('GET', '/users/me', { token })).status, 200);
  });

  describe('isolation between users', () => {
    it('each token only reaches its own account, preferences and trips', async () => {
      const ana = await register(t, 'Ana');
      const ben = await register(t, 'Ben');
      await insertTrip(t, 'trip-ana', ana.user.id);
      await insertTrip(t, 'trip-ben', ben.user.id);

      assert.equal((await t.request('GET', '/users/me', { token: ana.token })).body.id, ana.user.id);
      assert.equal((await t.request('GET', '/users/me', { token: ben.token })).body.id, ben.user.id);

      await t.request('PATCH', '/users/me', { token: ana.token, body: { name: 'Ana renamed' } });
      await t.request('PUT', '/users/me/preferences', { token: ana.token, body: { currentTripId: 'trip-ana', rates: null, sidebarCollapsed: true } });
      assert.equal((await t.request('GET', '/users/me', { token: ben.token })).body.name, 'Ben');
      assert.deepEqual((await t.request('GET', '/users/me/preferences', { token: ben.token })).body, { currentTripId: null, rates: null, sidebarCollapsed: false });

      const foreignTrip = await t.request('PUT', '/users/me/preferences', { token: ana.token, body: { currentTripId: 'trip-ben', rates: null, sidebarCollapsed: false } });
      assert.equal(foreignTrip.status, 404);
      assert.equal(foreignTrip.body.code, 'tripNotFound');
    });

    it('deleting an account removes its trips in cascade and nobody else’s', async () => {
      const ana = await register(t, 'Ana');
      const ben = await register(t, 'Ben');
      await insertTrip(t, 'trip-ana-2', ana.user.id);
      await insertTrip(t, 'trip-ben-2', ben.user.id);
      await t.request('PUT', '/users/me/preferences', { token: ana.token, body: { currentTripId: 'trip-ana-2', rates: RATES, sidebarCollapsed: false } });

      assert.equal((await t.request('DELETE', '/users/me', { token: ana.token, body: { password: ana.password } })).status, 204);

      assert.equal((await t.request('GET', '/users/me', { token: ana.token })).status, 401);
      assert.equal((await t.request('POST', '/auth/login', { body: { email: ana.email, password: ana.password } })).status, 401);
      assert.equal(await t.prisma.trip.count({ where: { id: 'trip-ana-2' } }), 0);
      assert.equal(await t.prisma.scenario.count({ where: { tripId: 'trip-ana-2' } }), 0);
      assert.equal(await t.prisma.payment.count({ where: { tripId: 'trip-ana-2' } }), 0);
      assert.equal(await t.prisma.preferences.count({ where: { userId: ana.user.id } }), 0);

      assert.equal(await t.prisma.trip.count({ where: { id: 'trip-ben-2' } }), 1);
      assert.equal(await t.prisma.payment.count({ where: { tripId: 'trip-ben-2' } }), 1);
      assert.equal((await t.request('GET', '/users/me', { token: ben.token })).status, 200);
    });
  });
});
