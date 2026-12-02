// Guard for scripts that write fictional data or drop data (seed, setup, reset): local databases only.
//
// Two layers, both before the first write:
// 1. Configuration, without connecting: NODE_ENV=production, or any database URL that does not point to this
//    computer (localhost, 127.0.0.1, ::1, a Unix socket).
// 2. The database actually reached, read-only. A tunnel (ssh -L 5433:remote:5432) looks like 127.0.0.1, so the
//    server itself is checked: roles of a managed cloud (Supabase, AWS RDS, Google Cloud SQL, Azure) or any account
//    outside the fictional `.example` domain mean it is not a disposable local database.
// Limit: a tunnel to a self-hosted server that has no such roles and no real accounts yet cannot be told apart.
import pg from 'pg';

const URLS = ['DATABASE_OWNER_URL', 'DATABASE_APP_URL', 'DATABASE_AUTH_URL'] as const;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const CLOUD_ROLES = ['supabase_admin', 'supabase_auth_admin', 'supabase_storage_admin', 'authenticator', 'rds_superuser', 'rdsadmin', 'cloudsqlsuperuser', 'azure_pg_admin', 'azuresu'];

/** Problems visible from the configuration alone. The URLs are never printed, they contain passwords. */
export function configProblems(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  if (env.NODE_ENV === 'production') out.push('NODE_ENV je production');
  for (const name of URLS) {
    const value = env[name];
    if (!value) continue;
    let url: URL;
    try { url = new URL(value); } catch { out.push(`${name} není platná adresa databáze`); continue; }
    // libpq/pg: ?host= wins over the host part, an empty host falls back to PGHOST, a path is a Unix socket.
    const host = (url.searchParams.get('host') || url.hostname || env.PGHOST || 'localhost').toLowerCase();
    if (!host.startsWith('/') && !LOOPBACK.has(host)) out.push(`${name} míří na server ${host}, ne na tento počítač`);
  }
  return out;
}

/** Problems visible on the connected server. Only reads. */
export async function serverProblems(client: pg.Client): Promise<string[]> {
  const out: string[] = [];
  const roles = (await client.query<{ rolname: string }>('select rolname from pg_roles where rolname = any($1)', [CLOUD_ROLES])).rows.map(r => r.rolname);
  if (roles.length) out.push(`databáze má role cloudové služby (${roles.join(', ')})`);
  const hasUsers = (await client.query<{ ok: boolean }>(`select to_regclass('hub."user"') is not null as ok`)).rows[0]?.ok;
  if (hasUsers) {
    const real = (await client.query<{ n: number }>(`select count(*)::int as n from hub."user" where email !~* '\\.example$'`)).rows[0]?.n ?? 0;
    if (real) out.push(`databáze obsahuje ${real} účtů mimo smyšlenou doménu .example`);
  }
  return out;
}

/** Throws before anything is written when the target may not be a disposable local database. */
export async function assertLocalDatabase(script: string, env: NodeJS.ProcessEnv = process.env) {
  const problems = configProblems(env);
  if (!problems.length) {
    if (!env.DATABASE_OWNER_URL) throw new Error('Chybí proměnná DATABASE_OWNER_URL. Spusťte pnpm setup:env.');
    const client = new pg.Client({ connectionString: env.DATABASE_OWNER_URL, connectionTimeoutMillis: 10_000 });
    await client.connect();
    try { problems.push(...await serverProblems(client)); } finally { await client.end(); }
  }
  if (problems.length) {
    throw new Error(`${script} smí běžet jen proti lokální vývojové nebo testovací databázi. Nic se nezapsalo.\n- ${problems.join('\n- ')}`);
  }
}

// `tsx scripts/local-only.ts <name>`: the first step of db:setup and db:reset, before migrations.
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  await import('./env');
  await assertLocalDatabase(process.argv[2] ?? 'Skript');
}
