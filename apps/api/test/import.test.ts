// CSV import over the API (zadání 8.2): validation per row, deduplication by e-mail, fill-in of existing contacts,
// batches, permissions and tenant isolation. Fictional data only.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type Ctx, start, WORKSPACE_A as A, WORKSPACE_B as B } from './helpers';

let ctx: Ctx;
before(async () => { ctx = await start(); });
after(async () => { await ctx.close(); });
const url = (ws: string) => `/api/v1/workspaces/${ws}/contacts/import`;
let n = 0;
const mail = (tag = 'imp') => `${tag}-${Date.now().toString(36)}-${++n}@import-test.example`;

describe('import kontaktů z CSV', () => {
  it('založí platné řádky, chybné vrátí s číslem řádku a duplicitu v dávce přeskočí', async () => {
    const m = await ctx.as('member');
    const [a, b] = [mail(), mail()];
    const r = await m.post(url(A), {
      fileName: 'veletrh.csv', tags: ['Veletrh 2026'],
      rows: [
        { line: 2, name: 'Jana Importovaná', email: a.toUpperCase(), company: 'Žluťoučký kůň s.r.o.', city: 'Brno', tags: ['Newsletter'], stage: 'prospect', customFields: { Obor: 'Design' } },
        { line: 3, name: 'Petr Druhý', email: b },
        { line: 4, name: 'Bez zavináče', email: 'neplatny-email' },
        { line: 5, name: '', email: mail() },
        { line: 6, name: 'Jana znovu', email: a },
        { line: 7, name: 'Cizí pole', email: mail(), workspaceId: B },
      ],
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual({ ...r.body, errors: undefined }, { created: 2, updated: 0, unchanged: 0, skipped: 1, errors: undefined });
    assert.deepEqual(r.body.errors.map((e: any) => e.line), [4, 5, 7]);
    assert.match(r.body.errors[0].error, /platný e-mail/);
    assert.match(r.body.errors[1].error, /jméno/);
    assert.match(r.body.errors[2].error, /nepovolené pole/);

    const list = (await m.get(`/api/v1/workspaces/${A}/contacts?q=${encodeURIComponent('Jana Importovaná')}`)).body;
    const c = (await m.get(`/api/v1/workspaces/${A}/contacts/${list.items[0].id}`)).body;
    assert.equal(c.email, a.toUpperCase()); assert.equal(c.stage, 'prospect'); assert.equal(c.source, 'Import CSV: veletrh.csv');
    assert.equal(c.owner.id, 'seed-member');
    assert.deepEqual(c.tags.map((t: any) => t.name).sort(), ['Newsletter', 'Veletrh 2026']);
    assert.deepEqual(c.customFields, { Obor: 'Design' });
    const act = (await m.get(`/api/v1/workspaces/${A}/contacts/${c.id}/activities`)).body.items;
    assert.equal(act[0].title, 'Kontakt přidán do databáze'); assert.equal(act[0].detail, 'Zdroj: Import CSV: veletrh.csv');
    assert.equal((await ctx.ownerDb.auditLog.count({ where: { entityId: c.id, action: 'import.create' } })), 1);
  });

  it('kontrola předem najde existující e-maily bez ohledu na velikost písmen', async () => {
    const m = await ctx.as('member');
    const a = mail();
    await m.post(url(A), { rows: [{ line: 2, name: 'Existující', email: a }] });
    const r = await m.post(`${url(A)}/check`, { emails: [a.toUpperCase(), mail(), ''] });
    assert.equal(r.status, 200); assert.deepEqual(r.body, { existing: [a] });
  });

  it('existující kontakt: výchozí je přeskočit, doplnění vyplní jen prázdné a nic nepřepíše', async () => {
    const m = await ctx.as('member');
    const a = mail();
    await m.post(url(A), { rows: [{ line: 2, name: 'Původní Jméno', email: a, company: 'Původní firma', customFields: { Obor: 'Původní obor' } }] });
    const again = { line: 2, name: 'Jiné Jméno', email: a, company: 'Jiná firma', phone: '+420 777 123 456', tags: ['Doplněno'], customFields: { obor: 'Jiný obor', Region: 'Morava' } };

    const skip = await m.post(url(A), { rows: [again] });
    assert.deepEqual({ ...skip.body, errors: [] }, { created: 0, updated: 0, unchanged: 0, skipped: 1, errors: [] });

    const fill = await m.post(url(A), { rows: [again], duplicates: 'update', fileName: 'doplneni.csv' });
    assert.deepEqual(fill.body, { created: 0, updated: 1, unchanged: 0, skipped: 0, errors: [] });
    const id = (await m.get(`/api/v1/workspaces/${A}/contacts?q=${encodeURIComponent(a)}`)).body.items[0].id;
    const c = (await m.get(`/api/v1/workspaces/${A}/contacts/${id}`)).body;
    assert.equal(c.name, 'Původní Jméno'); assert.equal(c.company, 'Původní firma'); assert.equal(c.phone, '+420 777 123 456');
    assert.deepEqual(c.customFields, { Obor: 'Původní obor', Region: 'Morava' });
    assert.deepEqual(c.tags.map((t: any) => t.name), ['Doplněno']);
    assert.equal(c.version, 2);
    const act = (await m.get(`/api/v1/workspaces/${A}/contacts/${id}/activities`)).body.items[0];
    assert.equal(act.title, 'Kontakt doplněn importem'); assert.equal(act.detail, 'Doplněno: telefon, Region, štítky · Import CSV: doplneni.csv');

    const third = await m.post(url(A), { rows: [again], duplicates: 'update' });
    assert.deepEqual(third.body, { created: 0, updated: 0, unchanged: 1, skipped: 0, errors: [] }, 'opakovaný import nic nezmění');
  });

  it('dávka 250 řádků projde najednou, větší odmítne', async () => {
    const m = await ctx.as('member');
    const rows = Array.from({ length: 250 }, (_, i) => ({ line: i + 2, name: `Hromadný Kontakt ${i}`, email: mail('bulk'), company: 'Firma s dlouhým názvem '.repeat(8).trim(), city: 'Olomouc', tags: ['Hromadný import'], customFields: { Poznámka: 'x'.repeat(300) } }));
    const t0 = Date.now();
    const r = await m.post(url(A), { rows });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300)); assert.equal(r.body.created, 250);
    assert.ok(Date.now() - t0 < 15_000, 'dávka má být rychlá');
    const big = await m.post(url(A), { rows: [...rows, rows[0]] });
    assert.equal(big.status, 422); assert.match(big.body.message, /nejvýše 250/);
  });

  it('cizí prostor: import ani kontrola nejdou, data zůstanou v prostoru volajícího', async () => {
    const o = await ctx.as('outsider');
    assert.equal((await o.post(url(A), { rows: [{ line: 2, name: 'Vetřelec', email: mail() }] })).status, 404);
    assert.equal((await o.post(`${url(A)}/check`, { emails: ['x@y.cz'] })).status, 404);
    const e = mail();
    assert.equal((await o.post(url(B), { rows: [{ line: 2, name: 'V prostoru B', email: e }] })).body.created, 1);
    const inA = await ctx.ownerDb.contact.count({ where: { workspaceId: A, emailNormalized: e } });
    assert.equal(inA, 0);
  });
});
