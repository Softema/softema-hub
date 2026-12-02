// Timeline of a contact page by page: every event exactly once, newest first, even when many share one timestamp
// (bulk actions and imports write them in one transaction). Fictional data on the throwaway database.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type Ctx, start, uniqueEmail, WORKSPACE_A as A, WORKSPACE_B as B } from './helpers';

let ctx: Ctx;
before(async () => { ctx = await start({ AUTH_RATE_LIMIT_MAX: '1000' }); });
after(async () => { await ctx.close(); });
const base = `/api/v1/workspaces/${A}/contacts`;

/** A contact with `same` events sharing one created_at and `spread` events one minute apart, all older than "now". */
async function longHistory(same: number, spread: number) {
  const m = await ctx.as('member');
  const c = (await m.post(base, { name: 'Dlouhá historie', email: uniqueEmail('historie') })).body;
  const row = (i: number, createdAt?: Date) => ({ workspaceId: A, contactId: c.id, actorUserId: 'seed-member', type: 'note', payload: { title: `Událost ${i}`, detail: '' }, ...(createdAt ? { createdAt } : {}) });
  const t0 = Date.now() - 3 * 86_400_000;
  await ctx.ownerDb.activity.createMany({ data: Array.from({ length: same }, (_, i) => row(i, new Date(t0))) });
  await ctx.ownerDb.activity.createMany({ data: Array.from({ length: spread }, (_, i) => row(same + i, new Date(t0 - (i + 1) * 60_000))) });
  return c.id as string;
}
async function allPages(id: string) {
  const m = await ctx.as('member');
  const ids: string[] = []; let cursor: string | null = null; let pages = 0;
  do {
    const r: { status: number; body: { items: { id: string }[]; nextCursor: string | null } } = await m.get(`${base}/${id}/activities${cursor ? `?cursor=${cursor}` : ''}`);
    assert.equal(r.status, 200);
    assert.ok(r.body.items.length <= 50, 'stránka má nejvýše 50 událostí');
    ids.push(...r.body.items.map(a => a.id)); cursor = r.body.nextCursor; pages++;
    assert.ok(pages < 20, 'stránkování skončí');
  } while (cursor);
  return { ids, pages };
}

describe('stránkování časové osy', () => {
  it('projde dlouhou historii bez vynechání a zdvojení, ve stejném pořadí jako databáze', async () => {
    const id = await longHistory(130, 25);
    const { ids, pages } = await allPages(id);
    const expected = (await ctx.ownerDb.activity.findMany({ where: { contactId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } })).map(a => a.id);
    assert.equal(expected.length, 156, '130 + 25 + vytvoření kontaktu');
    assert.equal(new Set(ids).size, ids.length, 'žádná událost dvakrát');
    assert.deepEqual(ids, expected);
    assert.equal(pages, 4);
  });

  it('přesně 50 událostí: jedna stránka, žádný další kurzor', async () => {
    const id = await longHistory(49, 0);
    const r = await (await ctx.as('member')).get(`${base}/${id}/activities`);
    assert.equal(r.body.items.length, 50); assert.equal(r.body.nextCursor, null);
  });

  it('nová událost mezi stránkami neposune další stránku', async () => {
    const id = await longHistory(60, 0);
    const m = await ctx.as('member');
    const first = (await m.get(`${base}/${id}/activities`)).body;
    assert.equal((await m.post(`${base}/${id}/notes`, { body: 'Mezitím přidaná poznámka' })).status, 201);
    const second = (await m.get(`${base}/${id}/activities?cursor=${first.nextCursor}`)).body;
    const all = [...first.items, ...second.items].map((a: { id: string }) => a.id);
    assert.equal(new Set(all).size, 61, 'první stránka + zbytek, nic dvakrát ani navíc');
    assert.equal(second.nextCursor, null);
  });

  it('neplatný kurzor nebo kurzor jiného kontaktu odmítne místo návratu na začátek', async () => {
    const id = await longHistory(55, 0), other = await longHistory(55, 0);
    const m = await ctx.as('member');
    const foreign = (await m.get(`${base}/${other}/activities`)).body.nextCursor;
    for (const cursor of ['neni-uuid', '00000000-0000-4000-8000-000000000000', foreign]) {
      const r = await m.get(`${base}/${id}/activities?cursor=${cursor}`);
      assert.equal(r.status, 422, cursor); assert.equal(r.body.code, 'VALIDATION_FAILED');
    }
  });

  it('člen cizího prostoru časovou osu nenačte ani s platným kurzorem', async () => {
    const id = await longHistory(55, 0);
    const cursor = (await (await ctx.as('member')).get(`${base}/${id}/activities`)).body.nextCursor;
    const o = await ctx.as('outsider');
    assert.equal((await o.get(`${base}/${id}/activities?cursor=${cursor}`)).status, 404);
    assert.equal((await o.get(`/api/v1/workspaces/${B}/contacts/${id}/activities?cursor=${cursor}`)).status, 404);
  });
});
