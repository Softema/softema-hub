/* CSV import (zadání 8.2): the browser parses the file and sends batches; this service validates every row again,
   deduplicates by e-mail and writes a whole batch in a few statements, so thousands of contacts import quickly. */
import { Inject, Injectable } from '@nestjs/common';
import { type PrismaClient, type TenantTx, withTenant } from '@softema/db';
import { type ImportCheckDto, type ImportResultDto, type ImportRowError, type importBatchSchema, importRowSchema, importSource, normalizeEmail, normalizeSearch } from '@softema/shared';
import type { z } from 'zod';
import type { Actor } from '../common/guards';
import { APP_DB } from '../tokens';
import { fieldsOf, workspaceFieldNames } from './contacts.service';

type Row = z.output<typeof importRowSchema>;
type Batch = z.output<typeof importBatchSchema>;
type TagRef = { id: string; nameNormalized: string };
const FILL = [['phone', 'telefon'], ['company', 'firma'], ['city', 'město']] as const;
/** Our schemas carry Czech messages; zod's own ones (unknown key, wrong type) are replaced. */
const rowError = (i: z.core.$ZodIssue | undefined) =>
  !i ? 'Neplatný řádek.' : i.code === 'unrecognized_keys' ? 'Řádek obsahuje nepovolené pole.' : i.code === 'invalid_type' ? `Neplatná hodnota${i.path.length ? ` (${i.path.join('.')})` : ''}.` : i.message;

@Injectable()
export class ImportService {
  constructor(@Inject(APP_DB) private readonly db: PrismaClient) {}

  /** Which of the given e-mails already belong to a live contact of the workspace (for the preview). */
  check(actor: Actor, emails: string[]): Promise<ImportCheckDto> {
    const wanted = [...new Set(emails.map(normalizeEmail).filter(Boolean))];
    if (!wanted.length) return Promise.resolve({ existing: [] });
    return withTenant(this.db, actor, async tx => {
      const rows = await tx.contact.findMany({ where: { workspaceId: actor.workspaceId, deletedAt: null, emailNormalized: { in: wanted } }, select: { emailNormalized: true } });
      return { existing: rows.map(r => r.emailNormalized) };
    });
  }

  async run(actor: Actor, input: Batch): Promise<ImportResultDto> {
    const errors: ImportRowError[] = [];
    const rows: Row[] = [];
    const seen = new Set<string>();
    let skipped = 0;
    input.rows.forEach((raw, i) => {
      const line = typeof (raw as { line?: unknown } | null)?.line === 'number' ? (raw as { line: number }).line : i + 1;
      const r = importRowSchema.safeParse(raw);
      if (!r.success) { errors.push({ line, error: rowError(r.error.issues[0]) }); return; }
      const key = normalizeEmail(r.data.email);
      if (seen.has(key)) { skipped++; return; }
      seen.add(key); rows.push(r.data);
    });
    if (!rows.length) return { created: 0, updated: 0, unchanged: 0, skipped, errors };

    const result = await withTenant(this.db, actor, async tx => {
      const ws = actor.workspaceId;
      const source = importSource(input.fileName);
      await this.canonicalFields(tx, ws, rows);
      const tagsOf = await this.tags(tx, ws, rows, input.tags);
      const existing = await tx.contact.findMany({
        where: { workspaceId: ws, deletedAt: null, emailNormalized: { in: [...seen] } },
        select: { id: true, emailNormalized: true, phone: true, company: true, city: true, customFields: true, version: true, tags: { select: { tagId: true } } },
      });
      const byEmail = new Map(existing.map(c => [c.emailNormalized, c]));
      const fresh = rows.filter(r => !byEmail.has(normalizeEmail(r.email)));
      const matched = rows.filter(r => byEmail.has(normalizeEmail(r.email)));

      /* New contacts */
      let created = 0;
      if (fresh.length) {
        const made = await tx.contact.createManyAndReturn({
          data: fresh.map(r => ({ workspaceId: ws, name: r.name, email: r.email, emailNormalized: normalizeEmail(r.email), phone: r.phone, company: r.company, city: r.city, stage: r.stage ?? 'lead', source, ownerUserId: actor.userId, customFields: r.customFields })),
          // A contact created meanwhile (another import, a colleague) is left alone instead of failing the batch.
          skipDuplicates: true, select: { id: true, emailNormalized: true },
        });
        created = made.length; skipped += fresh.length - made.length;
        const rowOf = new Map(fresh.map(r => [normalizeEmail(r.email), r]));
        const links = made.flatMap(c => tagsOf(rowOf.get(c.emailNormalized)!).map(t => ({ workspaceId: ws, contactId: c.id, tagId: t.id })));
        if (links.length) await tx.contactTag.createMany({ data: links, skipDuplicates: true });
        if (made.length) {
          await tx.activity.createMany({ data: made.map(c => ({ workspaceId: ws, contactId: c.id, actorUserId: actor.userId, type: 'contact', payload: { title: 'Kontakt přidán do databáze', detail: `Zdroj: ${source}` } })) });
          await tx.auditLog.createMany({ data: made.map(c => ({ workspaceId: ws, actorUserId: actor.userId, action: 'import.create', entity: 'contact', entityId: c.id, changedFields: [] })) });
        }
      }

      /* Contacts that already exist: skip, or fill in what is empty (never overwrite) */
      let updated = 0, unchanged = 0;
      if (input.duplicates === 'skip') skipped += matched.length;
      else if (matched.length) {
        const plans = matched.map(r => {
          const c = byEmail.get(normalizeEmail(r.email))!;
          const filled = FILL.filter(([k]) => !c[k] && r[k]);
          const before = fieldsOf(c.customFields);
          const known = new Set(Object.keys(before).map(normalizeSearch));
          const added = Object.entries(r.customFields).filter(([k, v]) => v && !known.has(normalizeSearch(k)));
          const have = new Set(c.tags.map(t => t.tagId));
          const newTags = tagsOf(r).filter(t => !have.has(t.id));
          const next = { phone: c.phone, company: c.company, city: c.city };
          for (const [k] of filled) next[k] = r[k];
          return { r, c, next, filled, added, customFields: { ...before, ...Object.fromEntries(added) }, newTags, rowChange: filled.length > 0 || added.length > 0 };
        });
        const written = new Set<string>();
        const toWrite = plans.filter(p => p.rowChange);
        if (toWrite.length) {
          const payload = JSON.stringify(toWrite.map(p => ({ id: p.c.id, version: p.c.version, phone: p.next.phone, company: p.next.company, city: p.next.city, custom_fields: p.customFields })));
          // One statement for the batch; the version condition keeps a concurrent edit from being overwritten.
          const res = await tx.$queryRaw<{ id: string }[]>`
            update hub.contact c set phone = v.phone, company = v.company, city = v.city, custom_fields = v.custom_fields, version = c.version + 1, updated_at = now()
            from jsonb_to_recordset(${payload}::jsonb) as v(id uuid, version int, phone text, company text, city text, custom_fields jsonb)
            where c.id = v.id and c.workspace_id = ${ws}::uuid and c.deleted_at is null and c.version = v.version
            returning c.id::text as id`;
          for (const x of res) written.add(x.id);
        }
        for (const p of toWrite) if (!written.has(p.c.id)) errors.push({ line: p.r.line, error: 'Kontakt mezitím upravil někdo jiný, řádek jsme přeskočili.' });
        const done = plans.filter(p => (p.rowChange ? written.has(p.c.id) : p.newTags.length > 0));
        const links = done.flatMap(p => p.newTags.map(t => ({ workspaceId: ws, contactId: p.c.id, tagId: t.id })));
        if (links.length) await tx.contactTag.createMany({ data: links, skipDuplicates: true });
        if (done.length) {
          // Names of what was filled in, never the values (zadání 6.7).
          const what = (p: (typeof done)[number]) => [...p.filled.map(([, label]) => label), ...p.added.map(([k]) => k), ...(p.newTags.length ? ['štítky'] : [])];
          await tx.activity.createMany({ data: done.map(p => ({ workspaceId: ws, contactId: p.c.id, actorUserId: actor.userId, type: 'contact', payload: { title: 'Kontakt doplněn importem', detail: `Doplněno: ${what(p).join(', ')} · ${source}` } })) });
          await tx.auditLog.createMany({ data: done.map(p => ({ workspaceId: ws, actorUserId: actor.userId, action: 'import.update', entity: 'contact', entityId: p.c.id, changedFields: [...p.filled.map(([k]) => k), ...(p.added.length ? ['customFields'] : []), ...(p.newTags.length ? ['tags'] : [])] })) });
        }
        updated = done.length;
        unchanged = plans.filter(p => !p.rowChange && !p.newTags.length).length;
      }
      return { created, updated, unchanged };
    }, { timeoutMs: 30_000 });
    return { ...result, skipped, errors: errors.sort((a, b) => a.line - b.line) };
  }

  /** One spelling per custom field: existing workspace names win, a new name keeps the first spelling in the batch. */
  private async canonicalFields(tx: TenantTx, workspaceId: string, rows: Row[]) {
    if (!rows.some(r => Object.keys(r.customFields).length)) return;
    const known = new Map((await workspaceFieldNames(tx, workspaceId)).map(n => [normalizeSearch(n), n]));
    for (const r of rows) {
      r.customFields = Object.fromEntries(Object.entries(r.customFields).map(([k, v]) => {
        const n = normalizeSearch(k);
        if (!known.has(n)) known.set(n, k);
        return [known.get(n)!, v];
      })) as Record<string, string>;
    }
  }

  /** Creates the missing workspace tags of the batch once and returns the tags of a row (its own plus the extra ones). */
  private async tags(tx: TenantTx, workspaceId: string, rows: Row[], extra: string[]) {
    const names = new Map<string, string>();
    for (const t of [...extra, ...rows.flatMap(r => r.tags)]) { const n = normalizeSearch(t); if (n && !names.has(n)) names.set(n, t.trim()); }
    if (names.size) await tx.tag.createMany({ data: [...names].map(([nameNormalized, name]) => ({ workspaceId, name, nameNormalized })), skipDuplicates: true });
    const found = names.size ? await tx.tag.findMany({ where: { workspaceId, nameNormalized: { in: [...names.keys()] } }, select: { id: true, nameNormalized: true } }) : [];
    const byName = new Map(found.map(t => [t.nameNormalized, t]));
    const extraNorm = extra.map(normalizeSearch);
    return (r: Row): TagRef[] => [...new Set([...r.tags.map(normalizeSearch), ...extraNorm])].map(n => byName.get(n)).filter((t): t is TagRef => !!t);
  }
}
