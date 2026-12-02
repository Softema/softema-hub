// db:seed, db:setup and db:reset refuse anything but a disposable local database, before their first write.
// A tunnel to a remote database looks like 127.0.0.1, so it is simulated with a separate local database that
// carries what a real one would: a real account, or the roles of a managed cloud. Fictional data only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { createClient } from '@softema/db';
import { configProblems } from '../../../packages/db/scripts/local-only';

const GUARD_DB = 'softema_hub_guard_test';
const swap = (url: string, db: string) => { const u = new URL(url); u.pathname = `/${db}`; return u.href; };
const owner = createClient(process.env.DATABASE_OWNER_URL!, 1);
const env = (over: Record<string, string> = {}) => ({
  ...process.env, NODE_ENV: 'test',
  DATABASE_OWNER_URL: swap(process.env.DATABASE_OWNER_URL!, GUARD_DB),
  DATABASE_APP_URL: swap(process.env.DATABASE_APP_URL!, GUARD_DB),
  DATABASE_AUTH_URL: swap(process.env.DATABASE_AUTH_URL!, GUARD_DB),
  ...over,
});
function run(script: 'seed' | 'setup' | 'reset', e: NodeJS.ProcessEnv) {
  const args = script === 'seed' ? ['--filter', '@softema/db', 'exec', 'tsx', 'scripts/seed.ts'] : ['--filter', '@softema/db', 'run', script];
  const r = spawnSync('pnpm', args, { env: e, encoding: 'utf8', shell: process.platform === 'win32' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const REFUSED = /smí běžet jen proti lokální vývojové nebo testovací databázi\. Nic se nezapsalo\./;

let guard: ReturnType<typeof createClient>;
before(async () => {
  await owner.$executeRawUnsafe(`drop database if exists ${GUARD_DB} with (force)`);
  await owner.$executeRawUnsafe(`create database ${GUARD_DB}`);
  guard = createClient(env().DATABASE_OWNER_URL, 1);
});
after(async () => {
  await guard.$disconnect();
  await owner.$executeRawUnsafe(`drop database if exists ${GUARD_DB} with (force)`);
  await owner.$disconnect();
});
/** Tables in the guard database: nothing may appear after a refused run. */
const tables = async () => (await guard.$queryRawUnsafe<{ t: string }[]>(`select table_schema || '.' || table_name as t from information_schema.tables where table_schema not in ('pg_catalog', 'information_schema') order by 1`)).map(r => r.t);

describe('konfigurace (bez připojení)', () => {
  it('lokální adresy projdou, vzdálené ne', () => {
    const local = (u: string) => configProblems({ DATABASE_OWNER_URL: u });
    for (const u of ['postgresql://u:p@127.0.0.1:5433/db', 'postgresql://u:p@localhost/db', 'postgresql://u:p@[::1]:5432/db', 'postgresql:///db?host=/var/run/postgresql']) assert.deepEqual(local(u), [], u);
    for (const u of ['postgresql://u:p@db.abcdefgh.supabase.co:5432/postgres', 'postgresql://u:p@aws-0-eu-west-1.pooler.supabase.com:6543/postgres', 'postgresql://u:p@10.0.0.5/db', 'postgresql://u:p@127.0.0.1/db?host=db.remote.example']) assert.equal(local(u).length, 1, u);
    assert.equal(configProblems({ DATABASE_OWNER_URL: 'postgresql:///db', PGHOST: 'db.remote.example' }).length, 1, 'PGHOST');
    assert.match(local('postgresql://u:p@/db')[0] ?? '', /není platná adresa/, 'nečitelná adresa se odmítne');
  });
  it('hláška neobsahuje heslo z adresy', () => {
    const [p] = configProblems({ DATABASE_APP_URL: 'postgresql://hub_app:tajne-heslo@db.remote.example/db' });
    assert.ok(p && !p.includes('tajne-heslo'));
  });
});

describe('odmítnutí před prvním zápisem', () => {
  it('seed na vzdálený server se odmítne ještě před připojením', () => {
    const r = run('seed', env({ DATABASE_OWNER_URL: 'postgresql://u:p@db.produkce.invalid:5432/postgres' }));
    assert.notEqual(r.status, 0); assert.match(r.out, REFUSED); assert.match(r.out, /DATABASE_OWNER_URL míří na server db\.produkce\.invalid/);
  });
  it('seed s NODE_ENV=production se odmítne i proti lokální adrese', async () => {
    const r = run('seed', env({ NODE_ENV: 'production' }));
    assert.notEqual(r.status, 0); assert.match(r.out, REFUSED);
    assert.deepEqual(await tables(), []);
  });
  it('tunel na databázi se skutečnými účty: seed, setup i reset nic nezapíšou', async () => {
    await guard.$executeRawUnsafe('create schema hub');
    await guard.$executeRawUnsafe('create table hub."user" (id text primary key, email text not null)');
    await guard.$executeRawUnsafe(`insert into hub."user" values ('real-1', 'jana.novakova@firma.cz')`);
    const before = await tables();
    for (const script of ['seed', 'setup', 'reset'] as const) {
      const r = run(script, env());
      assert.notEqual(r.status, 0, script); assert.match(r.out, REFUSED, script); assert.match(r.out, /1 účtů mimo smyšlenou doménu/, script);
      assert.deepEqual(await tables(), before, `${script}: žádná nová tabulka ani migrace`);
      assert.deepEqual(await guard.$queryRawUnsafe('select id, email from hub."user"'), [{ id: 'real-1', email: 'jana.novakova@firma.cz' }], script);
    }
    await guard.$executeRawUnsafe('drop schema hub cascade');
  });
  it('tunel do Supabase (role cloudu) se odmítne i v prázdné databázi', async () => {
    await owner.$executeRawUnsafe('create role supabase_admin nologin');
    try {
      const r = run('setup', env());
      assert.notEqual(r.status, 0); assert.match(r.out, REFUSED); assert.match(r.out, /role cloudové služby \(supabase_admin\)/);
      assert.deepEqual(await tables(), []);
    } finally { await owner.$executeRawUnsafe('drop role if exists supabase_admin'); }
  });
});
