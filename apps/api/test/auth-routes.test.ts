// Better-Auth over HTTP: only the endpoints the web calls are reachable, and the session token never appears in a
// response body (only in the HttpOnly cookie). Fictional data on the throwaway test database.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PUBLIC_AUTH_PATHS } from '../src/auth/auth';
import { Client, type Ctx, linkToken, start, uniqueEmail, USERS, WORKSPACE_A as A } from './helpers';

const PASSWORD = 'Heslo-pro-test-cest-2026';
let ctx: Ctx;
before(async () => { ctx = await start({ AUTH_RATE_LIMIT_MAX: '1000' }); });
after(async () => { await ctx.close(); });

/** Fails if any value anywhere in the body equals the session token from the cookie jar. */
function assertNoToken(c: Client, body: unknown) {
  const cookie = [...c.jar].find(([k]) => k.endsWith('better-auth.session_token'))?.[1];
  assert.ok(cookie, 'přihlášení nastavilo session cookie');
  const token = decodeURIComponent(cookie).split('.')[0];
  assert.ok(!JSON.stringify(body).includes(token), 'token session není v těle odpovědi');
  assert.equal((body as Record<string, unknown>)?.token, undefined);
}

describe('povolené cesty Better-Auth', () => {
  it('každá cesta, kterou web volá, je dostupná', async () => {
    for (const path of PUBLIC_AUTH_PATHS) {
      const r = await new Client(ctx.base).post(`/api/auth${path}`, {});
      assert.notEqual(r.status, 404, path);
    }
  });

  it('ostatní cesty, metody a jiné zápisy cest vrací 404, i s platnou session', async () => {
    const c = await ctx.as('member');
    const blocked: [string, string][] = [
      ['GET', '/get-session'], ['POST', '/get-session'], ['GET', '/list-sessions'], ['GET', '/list-accounts'],
      ['POST', '/sign-up/email'], ['POST', '/sign-in/social'], ['POST', '/update-user'], ['POST', '/update-session'],
      ['POST', '/verify-password'], ['POST', '/revoke-sessions'], ['POST', '/revoke-session'], ['POST', '/revoke-other-sessions'],
      ['POST', '/delete-user'], ['POST', '/change-email'], ['POST', '/two-factor/get-totp-uri'], ['POST', '/two-factor/send-otp'],
      ['GET', '/reset-password/abc'], ['GET', '/ok'], ['GET', '/callback/google'],
      ['GET', '/sign-in/email'], ['POST', '/Sign-In/email'], ['POST', '/sign-in/email/'], ['POST', '/sign%2Din/email'],
    ];
    for (const [method, path] of blocked) {
      const r = await c.req(method, `/api/auth${path}`, method === 'GET' ? undefined : {});
      assert.equal(r.status, 404, `${method} ${path}`);
    }
    assert.equal((await c.get('/api/v1/me')).status, 200, 'chráněné API dál funguje');
  });
});

describe('token session jen v HttpOnly cookie', () => {
  it('přihlášení heslem: tělo bez tokenu, cookie platí pro API', async () => {
    const c = new Client(ctx.base);
    const r = await c.signIn(USERS.member);
    assert.equal(r.status, 200);
    assert.equal(r.body.user.email, USERS.member);
    assertNoToken(c, r.body);
    assert.equal((await c.get('/api/v1/me')).status, 200);
  });

  it('přihlášení s 2FA: první krok bez session, ověření kódu bez tokenu v těle', async () => {
    const c = new Client(ctx.base);
    const first = await c.signIn(USERS.admin);
    assert.deepEqual(first.body, { twoFactorRedirect: true, twoFactorMethods: first.body.twoFactorMethods });
    assert.equal((await c.get('/api/v1/me')).status, 401);
    const r = await c.signInFully(USERS.admin);
    assert.equal(r.status, 200);
    assertNoToken(c, r.body);
    assert.equal((await c.get(`/api/v1/workspaces/${A}/contacts`)).status, 200);
  });

  it('změna hesla s odhlášením ostatních: tělo bez tokenu, nová session platí, stará ne', async () => {
    const email = uniqueEmail('heslo');
    await (await ctx.as('manager')).post(`/api/v1/workspaces/${A}/invitations`, { email, role: 'member' });
    const token = linkToken(ctx.mail.last(email)?.text);
    assert.equal((await new Client(ctx.base).post('/api/v1/invitations/accept', { token, name: 'Heslo Testovací', password: PASSWORD })).status, 200);
    const other = new Client(ctx.base); await other.signIn(email, PASSWORD);
    const c = new Client(ctx.base); await c.signIn(email, PASSWORD);
    const r = await c.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}-nove`, revokeOtherSessions: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assertNoToken(c, r.body);
    assert.equal((await c.get('/api/v1/me')).status, 200);
    assert.equal((await other.get('/api/v1/me')).status, 401);
  });
});

it('session se při používání API dál prodlužuje', async () => {
  const c = new Client(ctx.base);
  await c.signIn(USERS.member);
  const id = (await c.get('/api/v1/me/sessions')).body.find((s: { current: boolean }) => s.current).id as string;
  // Pretend the session was created 11 hours ago: past updateAge (1 h), one hour before it expires (12 h).
  const soon = new Date(Date.now() + 60 * 60 * 1000);
  await ctx.ownerDb.session.update({ where: { id }, data: { expiresAt: soon, updatedAt: new Date(Date.now() - 11 * 60 * 60 * 1000) } });
  assert.equal((await c.get('/api/v1/me')).status, 200);
  const { expiresAt } = await ctx.ownerDb.session.findUniqueOrThrow({ where: { id }, select: { expiresAt: true } });
  assert.ok(expiresAt.getTime() > Date.now() + 11 * 60 * 60 * 1000, `prodlouženo do ${expiresAt.toISOString()}`);
});
