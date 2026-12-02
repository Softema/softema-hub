// The database owner (bypasses RLS, changes the schema) never reaches the running API. Only the one-off "ops" service
// and the backup scripts get it, from deploy/.env.owner. Checks the API config, the deploy files and owner-env.sh.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config';

const DEPLOY = resolve(import.meta.dirname, '../../../deploy');
const read = (f: string) => readFileSync(join(DEPLOY, f), 'utf8');
const FAKE_OWNER = 'postgresql://postgres:tajne-heslo-vlastnika@db.example.invalid:5432/postgres';
const production = {
  NODE_ENV: 'production', WEB_ORIGIN: 'https://hub.example', DATABASE_APP_URL: 'postgresql://a@x/db', DATABASE_AUTH_URL: 'postgresql://b@x/db',
  BETTER_AUTH_SECRET: 'x'.repeat(40), HUB_PROXY_SECRET: 'y'.repeat(40),
};

describe('konfigurace API', () => {
  it('v produkci API s vlastníkem databáze nenastartuje', () => {
    assert.throws(() => loadConfig({ ...production, DATABASE_OWNER_URL: FAKE_OWNER }), /nesmí dostat DATABASE_OWNER_URL/);
  });
  it('prázdná hodnota (jak ji nastaví compose) i chybějící projde', () => {
    assert.doesNotThrow(() => loadConfig({ ...production, DATABASE_OWNER_URL: '' }));
    assert.doesNotThrow(() => loadConfig(production));
  });
  it('lokální vývoj a testy vlastníka mít smějí (migrace, seed)', () => {
    assert.doesNotThrow(() => loadConfig({ ...production, NODE_ENV: 'development', DATABASE_OWNER_URL: FAKE_OWNER }));
  });
});

/** The block of one service in compose.yml: the lines indented under "  <name>:". */
function service(name: string) {
  const lines = read('compose.yml').split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.ok(start >= 0, `služba ${name} v compose.yml`);
  const end = lines.findIndex((l, i) => i > start && /^ {0,2}\S/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

describe('nasazení (deploy/)', () => {
  it('běžící API dostane vlastníka vždy prázdného a nečte .env.owner', () => {
    const api = service('api');
    assert.match(api, /^ {6}DATABASE_OWNER_URL: ""$/m);
    assert.doesNotMatch(api, /\.env\.owner/);
    assert.doesNotMatch(api, /profiles:/, 'API startuje s docker compose up');
  });
  it('vlastníka má jen jednorázová služba ops mimo docker compose up, bez portů a Traefiku', () => {
    const ops = service('ops');
    assert.match(ops, /profiles: \[ops\]/);
    assert.match(ops, /path: \.env\.owner/);
    assert.match(ops, /restart: "no"/);
    assert.doesNotMatch(ops, /ports:|traefik|DATABASE_OWNER_URL: ""/);
  });
  it('šablona .env pro API vlastníka neobsahuje, šablona .env.owner ano', () => {
    assert.doesNotMatch(read('.env.example'), /^DATABASE_OWNER_URL=/m);
    assert.match(read('.env.owner.example'), /^DATABASE_OWNER_URL=/m);
  });
  it('zálohy a kontrola obnovy berou vlastníka jen přes owner-env.sh a mají platnou syntaxi', () => {
    for (const f of ['backup.sh', 'restore-check.sh', 'owner-env.sh']) {
      assert.equal(spawnSync('bash', ['-n', join(DEPLOY, f)]).status, 0, `bash -n ${f}`);
    }
    for (const f of ['backup.sh', 'restore-check.sh']) {
      const s = read(f);
      assert.match(s, /\. \.\/owner-env\.sh/, f);
      assert.match(s, /owner=\$\(owner_env\)/, f);
      assert.doesNotMatch(s, /grep[^\n]*DATABASE_OWNER_URL[^\n]*\.env\)/, `${f} nečte vlastníka přímo z .env`);
    }
  });
});

describe('owner-env.sh', () => {
  /** Runs owner_env in a scratch deploy folder with the given files. */
  function ownerEnv(files: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), 'softema-owner-'));
    try {
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
      const r = spawnSync('bash', ['-c', `set -euo pipefail; cd "$1"; . "$2"; owner_env`, '_', dir, join(DEPLOY, 'owner-env.sh')], { encoding: 'utf8' });
      return { status: r.status, out: r.stdout, err: r.stderr };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  it('bere vlastníka z .env.owner, i když starý .env ještě nějakého má', () => {
    const r = ownerEnv({ '.env.owner': `DATABASE_APP_PASSWORD=x\nDATABASE_OWNER_URL=${FAKE_OWNER}\n`, '.env': 'DATABASE_OWNER_URL=postgresql://stary@x/db\n' });
    assert.equal(r.status, 0); assert.equal(r.out, `DATABASE_OWNER_URL=${FAKE_OWNER}\n`); assert.equal(r.err, '');
  });
  it('do přepnutí serveru použije .env a varuje, hodnotu ale nevypíše do logu', () => {
    const r = ownerEnv({ '.env': `WEB_ORIGIN=https://hub.example\nDATABASE_OWNER_URL=${FAKE_OWNER}\n` });
    assert.equal(r.status, 0); assert.equal(r.out, `DATABASE_OWNER_URL=${FAKE_OWNER}\n`);
    assert.match(r.err, /VAROVÁNÍ: .*deploy\/\.env\.owner/); assert.doesNotMatch(r.err, /tajne-heslo/);
  });
  it('bez vlastníka skončí chybou; prázdný .env.owner se nenahradí starým .env', () => {
    const cases: Record<string, string>[] = [{}, { '.env': 'WEB_ORIGIN=https://hub.example\n' }, { '.env.owner': 'DATABASE_OWNER_URL=\n', '.env': `DATABASE_OWNER_URL=${FAKE_OWNER}\n` }];
    for (const files of cases) {
      const r = ownerEnv(files);
      assert.notEqual(r.status, 0, JSON.stringify(Object.keys(files))); assert.equal(r.out, ''); assert.match(r.err, /CHYBA: DATABASE_OWNER_URL chybí/); assert.doesNotMatch(r.err, /tajne-heslo/);
    }
  });
});
