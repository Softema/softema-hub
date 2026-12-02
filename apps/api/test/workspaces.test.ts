// Agency administrators create client workspaces in the app (migration 0005). Fictional data on the throwaway database.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createClient, withTenant } from '@softema/db';
import { Client, type Ctx, linkToken, start, uniqueEmail, USERS, WORKSPACE_A as A } from './helpers';

const AGENCY = '10000000-0000-4000-8000-000000000001';
const PASSWORD = 'Heslo-pro-test-prostoru-2026';
let ctx: Ctx;
const created: string[] = [];
before(async () => { ctx = await start({ AUTH_RATE_LIMIT_MAX: '1000' }); });
after(async () => {
  // Leave the seed as it was: later files count the agency's workspaces.
  if (created.length) {
    await ctx.ownerDb.contact.deleteMany({ where: { workspaceId: { in: created } } });
    await ctx.ownerDb.auditLog.deleteMany({ where: { workspaceId: { in: created } } });
    await ctx.ownerDb.workspace.deleteMany({ where: { id: { in: created } } });
  }
  await ctx.close();
});
const suffix = () => Date.now().toString(36);
async function create(c: Client, name: string, agencyId = AGENCY) {
  const r = await c.post('/api/v1/workspaces', { agencyId, name });
  if (r.status === 201) created.push(r.body.id);
  return r;
}

describe('založení prostoru správcem agentury', () => {
  it('/me ukáže správci agentury jeho agenturu, ostatním žádnou', async () => {
    assert.deepEqual((await (await ctx.as('admin')).get('/api/v1/me')).body.agencies, [{ id: AGENCY, name: 'Softema (ukázka)' }]);
    for (const u of ['manager', 'member', 'outsider'] as const) assert.deepEqual((await (await ctx.as(u)).get('/api/v1/me')).body.agencies, [], u);
  });

  it('založí prostor, upraví mezery v názvu, zapíše audit a ukáže ho v /me', async () => {
    const admin = await ctx.as('admin');
    const name = `Klient Gama ${suffix()}`;
    const r = await create(admin, `  ${name.replace(' ', '   ')}  `);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual({ ...r.body, id: undefined }, { id: undefined, name, kind: 'client', role: 'agency_admin' });
    const me = (await admin.get('/api/v1/me')).body;
    assert.ok(me.workspaces.some((w: { id: string; name: string; role: string }) => w.id === r.body.id && w.name === name && w.role === 'agency_admin'));
    const row = await ctx.ownerDb.workspace.findUniqueOrThrow({ where: { id: r.body.id } });
    assert.equal(row.agencyId, AGENCY); assert.equal(row.kind, 'client'); assert.equal(row.name, name);
    assert.equal(await ctx.ownerDb.auditLog.count({ where: { workspaceId: r.body.id, action: 'workspace.create', actorUserId: 'seed-admin' } }), 1);
    // A new workspace starts empty and works like any other.
    assert.deepEqual((await admin.get(`/api/v1/workspaces/${r.body.id}/contacts`)).body.items, []);
    assert.equal((await admin.post(`/api/v1/workspaces/${r.body.id}/contacts`, { name: 'Gama kontakt', email: uniqueEmail('gama') })).status, 201);
  });

  it('duplicitní název v agentuře odmítne bez ohledu na velikost písmen a mezery', async () => {
    const admin = await ctx.as('admin');
    const name = `Klient Delta ${suffix()}`;
    assert.equal((await create(admin, name)).status, 201);
    for (const same of [name.toUpperCase(), ` ${name.replace(/ /g, '  ')} `, 'prostor alfa']) {
      const r = await create(admin, same);
      assert.equal(r.status, 409, same); assert.equal(r.body.code, 'DUPLICATE_NAME'); assert.ok(r.body.fields.name);
    }
  });

  it('dvě stejná souběžná odeslání založí prostor jen jednou', async () => {
    const admin = await ctx.as('admin');
    const name = `Klient Souběh ${suffix()}`;
    const statuses = (await Promise.all([create(admin, name), create(admin, name)])).map(r => r.status).sort();
    assert.deepEqual(statuses, [201, 409]);
    assert.equal(await ctx.ownerDb.workspace.count({ where: { agencyId: AGENCY, name } }), 1);
  });

  it('neplatný vstup odmítne s chybou u pole', async () => {
    const admin = await ctx.as('admin');
    const bad: [unknown, string][] = [
      [{ agencyId: AGENCY, name: '' }, 'name'], [{ agencyId: AGENCY, name: '   X  ' }, 'name'], [{ agencyId: AGENCY, name: 'x'.repeat(81) }, 'name'],
      [{ agencyId: AGENCY, name: 'Klient\u0007zvonek' }, 'name'], [{ agencyId: AGENCY, name: 42 }, 'name'],
      [{ name: 'Bez agentury' }, 'agencyId'], [{ agencyId: 'neni-uuid', name: 'Klient' }, 'agencyId'],
      [{ agencyId: AGENCY, name: 'Klient', kind: 'internal' }, '_'],
    ];
    for (const [body, field] of bad) {
      const r = await admin.post('/api/v1/workspaces', body);
      assert.equal(r.status, 422, JSON.stringify(body)); assert.equal(r.body.code, 'VALIDATION_FAILED'); assert.ok(r.body.fields[field], `${JSON.stringify(body)} → ${JSON.stringify(r.body.fields)}`);
    }
  });
});

describe('kdo prostor založit nesmí', () => {
  it('správce prostoru, člen ani správce cizího prostoru prostor nezaloží', async () => {
    for (const u of ['manager', 'outsider'] as const) {
      const r = await create(await ctx.as(u), `Cizí pokus ${u} ${suffix()}`);
      assert.equal(r.status, 403, u); assert.equal(r.body.code, 'FORBIDDEN', u);
    }
    const r = await create(await ctx.as('member'), `Pokus člena ${suffix()}`);
    assert.equal(r.status, 403);
  });

  it('správce agentury nezaloží prostor jiné (i neexistující) agentuře', async () => {
    const r = await create(await ctx.as('admin'), `Jiná agentura ${suffix()}`, '10000000-0000-4000-8000-0000000000ff');
    assert.equal(r.status, 403); assert.equal(r.body.code, 'FORBIDDEN');
  });

  it('správce agentury bez zapnutého 2FA dostane TWO_FACTOR_REQUIRED', async () => {
    const email = uniqueEmail('agentura-bez-2fa');
    await (await ctx.as('manager')).post(`/api/v1/workspaces/${A}/invitations`, { email, role: 'member' });
    const token = linkToken(ctx.mail.last(email)?.text);
    assert.equal((await new Client(ctx.base).post('/api/v1/invitations/accept', { token, name: 'Agentura Bez Dvoufázového', password: PASSWORD })).status, 200);
    const user = await ctx.ownerDb.user.findFirstOrThrow({ where: { email }, select: { id: true } });
    await ctx.ownerDb.agencyMembership.create({ data: { agencyId: AGENCY, userId: user.id } });
    try {
      const c = new Client(ctx.base); await c.signIn(email, PASSWORD);
      assert.equal((await c.get('/api/v1/me')).body.user.twoFactorRequired, true, 'správce agentury musí mít 2FA');
      const r = await create(c, `Bez 2FA ${suffix()}`);
      assert.equal(r.status, 403); assert.equal(r.body.code, 'TWO_FACTOR_REQUIRED');
    } finally { await ctx.ownerDb.agencyMembership.delete({ where: { agencyId_userId: { agencyId: AGENCY, userId: user.id } } }); }
  });

  it('bez session 401, z cizího původu 403', async () => {
    assert.equal((await new Client(ctx.base).post('/api/v1/workspaces', { agencyId: AGENCY, name: 'Anonym' })).status, 401);
    const admin = await ctx.as('admin');
    const r = await admin.req('POST', '/api/v1/workspaces', { agencyId: AGENCY, name: 'Cizí původ' }, { origin: 'https://zlo.example' });
    assert.equal(r.status, 403); assert.equal(r.body.code, 'BAD_ORIGIN');
  });
});

describe('oddělení nového prostoru', () => {
  it('člen ani správce jiného prostoru nový prostor neuvidí ani se k jeho datům nedostane', async () => {
    const admin = await ctx.as('admin');
    const ws = (await create(admin, `Klient Tajný ${suffix()}`)).body.id as string;
    const contact = (await admin.post(`/api/v1/workspaces/${ws}/contacts`, { name: 'Tajný kontakt', email: uniqueEmail('tajny') })).body.id as string;
    for (const u of ['manager', 'member', 'outsider'] as const) {
      const c = await ctx.as(u);
      assert.ok(!(await c.get('/api/v1/me')).body.workspaces.some((w: { id: string }) => w.id === ws), `${u}: /me`);
      for (const path of [`/api/v1/workspaces/${ws}/contacts`, `/api/v1/workspaces/${ws}/contacts/${contact}`, `/api/v1/workspaces/${ws}/members`]) {
        assert.equal((await c.get(path)).status, 404, `${u}: ${path}`);
      }
    }
  });

  it('RLS: aplikační role prostor nevloží přímo a cizí uživatel ho v databázi nevidí', async () => {
    const app = createClient(process.env.DATABASE_APP_URL!, 1);
    try {
      await assert.rejects(() => withTenant(app, { userId: 'seed-admin' }, tx => tx.$executeRaw`insert into hub.workspace (agency_id, name) values (${AGENCY}::uuid, 'Přímý zápis')`), /permission denied/);
      const ws = created[0]!;
      for (const userId of ['seed-manager', 'seed-member', 'seed-outsider']) {
        assert.equal(await withTenant(app, { userId }, tx => tx.workspace.count({ where: { id: ws } })), 0, userId);
        const [{ r }] = await withTenant(app, { userId }, tx => tx.$queryRaw<{ r: { status: string } }[]>`select hub.create_workspace(${AGENCY}::uuid, ${'Přes funkci ' + userId}) r`);
        assert.equal(r.status, 'forbidden', userId);
      }
      assert.equal(await withTenant(app, { userId: 'seed-admin' }, tx => tx.workspace.count({ where: { id: ws } })), 1);
      const [{ r }] = await withTenant(app, { userId: '' }, tx => tx.$queryRaw<{ r: { status: string } }[]>`select hub.create_workspace(${AGENCY}::uuid, 'Bez uživatele') r`);
      assert.equal(r.status, 'forbidden', 'bez uživatele v kontextu');
    } finally { await app.$disconnect(); }
  });
});
