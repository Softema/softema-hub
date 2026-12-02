// Drops all application data (fictional only). Refuses anything but a local database (local-only.ts).
import pg from 'pg';
import { required } from './env';
import { assertLocalDatabase } from './local-only';

await assertLocalDatabase('db:reset');
const client = new pg.Client({ connectionString: required('DATABASE_OWNER_URL') });
await client.connect();
await client.query('drop schema if exists hub cascade; drop table if exists public._prisma_migrations;');
await client.end();
console.log('Lokální data byla smazána.');
