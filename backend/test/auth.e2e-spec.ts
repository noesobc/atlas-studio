import { JwtService } from '@nestjs/jwt';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { register, startApp, TestApp } from './helpers';

describe('auth', () => {
  let t: TestApp;
  before(async () => (t = await startApp()));
  after(() => t.close());

  describe('register', () => {
    it('creates the account, returns a token and stores only a PBKDF2 hash', async () => {
      const res = await t.request('POST', '/auth/register', { body: { name: '  Ana López ', email: ' Ana@Example.COM ', password: 'correct horse battery' } });
      assert.equal(res.status, 201);
      assert.equal(res.body.tokenType, 'Bearer');
      assert.ok(res.body.accessToken);
      assert.equal(res.body.reactivated, false);
      assert.deepEqual(Object.keys(res.body.user).sort(), ['createdAt', 'email', 'id', 'name']);
      assert.equal(res.body.user.email, 'ana@example.com');
      assert.equal(res.body.user.name, 'Ana López');

      const row = await t.prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
      assert.equal(row.passwordAlgorithm, 'PBKDF2-SHA256');
      assert.equal(row.passwordIterations, 600_000);
      assert.equal(Buffer.from(row.passwordSalt, 'base64').length, 16);
      assert.equal(Buffer.from(row.passwordHash, 'base64').length, 32);
      assert.ok(!JSON.stringify(row).includes('correct horse battery'));
    });

    it('rejects an email that is already taken, whatever its case', async () => {
      const { email } = await register(t);
      const res = await t.request('POST', '/auth/register', { body: { name: 'Other', email: email.toUpperCase(), password: 'another password' } });
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'emailTaken');
    });

    it('explains invalid data with the same codes as the app', async () => {
      const cases: [object, string][] = [
        [{ name: 'Ana', email: 'ana@example.com', password: 'short' }, 'weakPassword'],
        [{ name: 'Ana', email: 'not-an-email', password: 'long enough' }, 'invalidEmail'],
        [{ name: '   ', email: 'blank@example.com', password: 'long enough' }, 'nameRequired'],
        [{ name: 'Ana', email: 'extra@example.com', password: 'long enough', admin: true }, 'validation'],
      ];
      for (const [body, code] of cases) {
        const res = await t.request('POST', '/auth/register', { body });
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.equal(res.body.code, code);
      }
    });
  });

  describe('login', () => {
    it('signs in with the right password, ignoring email case and spaces', async () => {
      const { email, password, user } = await register(t);
      const res = await t.request('POST', '/auth/login', { body: { email: `  ${email.toUpperCase()} `, password } });
      assert.equal(res.status, 200);
      assert.equal(res.body.user.id, user.id);
      assert.equal(res.body.reactivated, false);
      const me = await t.request('GET', '/auth/me', { token: res.body.accessToken });
      assert.equal(me.status, 200);
      assert.deepEqual(me.body, user);
    });

    it('gives the same answer for an unknown email and a wrong password', async () => {
      const { email } = await register(t);
      const wrongPassword = await t.request('POST', '/auth/login', { body: { email, password: 'wrong password' } });
      const unknownEmail = await t.request('POST', '/auth/login', { body: { email: 'nobody@example.com', password: 'wrong password' } });
      assert.equal(wrongPassword.status, 401);
      assert.deepEqual(wrongPassword, unknownEmail);
      assert.equal(wrongPassword.body.code, 'invalidCredentials');
    });

    it('reactivates a deactivated account', async () => {
      const { email, password, token } = await register(t);
      assert.equal((await t.request('POST', '/users/me/deactivate', { token, body: { password } })).status, 204);
      assert.equal((await t.request('GET', '/auth/me', { token })).status, 401);

      const res = await t.request('POST', '/auth/login', { body: { email, password } });
      assert.equal(res.status, 200);
      assert.equal(res.body.reactivated, true);
      assert.equal((await t.request('GET', '/auth/me', { token: res.body.accessToken })).status, 200);
      assert.equal((await t.request('POST', '/auth/login', { body: { email, password } })).body.reactivated, false);
    });
  });

  describe('access tokens', () => {
    it('are required everywhere except register, login and health', async () => {
      for (const [method, path] of [['GET', '/auth/me'], ['GET', '/users/me'], ['GET', '/users/me/preferences'], ['DELETE', '/users/me']]) {
        const res = await t.request(method, path);
        assert.equal(res.status, 401, `${method} ${path}`);
        assert.equal(res.body.code, 'notSignedIn');
      }
      assert.equal((await t.request('GET', '/health')).status, 200);
    });

    it('are rejected when malformed, signed with another secret, unsigned or expired', async () => {
      const { user } = await register(t);
      const jwt = t.app.get(JwtService);
      const base64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const tokens = {
        garbage: 'not-a-token',
        otherSecret: await new JwtService({ secret: 'some-other-secret-with-enough-characters!!' }).signAsync({ sub: user.id }),
        unsigned: `${base64({ alg: 'none', typ: 'JWT' })}.${base64({ sub: user.id })}.`,
        expired: await jwt.signAsync({ sub: user.id }, { expiresIn: -10 }),
        unknownUser: await jwt.signAsync({ sub: 'usr_does_not_exist' }),
      };
      for (const [kind, token] of Object.entries(tokens)) {
        const res = await t.request('GET', '/auth/me', { token });
        assert.equal(res.status, 401, kind);
        assert.equal(res.body.code, 'notSignedIn', kind);
      }
      const wrongScheme = await fetch(`${await t.app.getUrl()}/api/auth/me`, { headers: { authorization: `Basic ${tokens.otherSecret}` } });
      assert.equal(wrongScheme.status, 401);
    });
  });
});
