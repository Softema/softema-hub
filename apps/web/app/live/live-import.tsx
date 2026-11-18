'use client';
/* CSV import over the API (zadání 8.2). The file is read and mapped in the browser; e-mails are checked against the
   workspace before anything is written; rows go to the server in batches, which validates and deduplicates them again. */
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Download, FileUp, RefreshCw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { CONTACT_STAGES, CUSTOM_FIELDS, IMPORT_LIMITS, type ImportResultDto, type ImportRowError, type ImportRowInput, importRowSchema, importSource, normalizeEmail, normalizeSearch, STAGE_LABEL } from '@softema/shared';
import { fmt, plural } from '@/lib/hub/format';
import { withQuery } from '../hash-route';
import { Avatar, Badge, Btn, Field, PageHead, Pick } from '../ui';
import { download, FormError, Notice, parseCsv, readCsvFile, Section, toCsv } from '../kit-core';
import { message, useContactImport } from './api';
import { useLive, useLiveRoute } from './live-state';
import './live-import.css';

type MapKey = 'ignore' | 'name' | 'firstName' | 'lastName' | 'email' | 'phone' | 'company' | 'city' | 'tags' | 'stage' | 'custom';
const MAP_LABEL: Record<MapKey, string> = { ignore: 'Neimportovat', name: 'Jméno a příjmení', firstName: 'Křestní jméno', lastName: 'Příjmení', email: 'E-mail', phone: 'Telefon', company: 'Firma', city: 'Město', tags: 'Štítky', stage: 'Fáze', custom: 'Vlastní pole' };
/** Column guess from the header, with or without diacritics. Unknown columns become custom fields. */
const guess = (h: string): MapKey => {
  const n = normalizeSearch(h).replace(/[^a-z]/g, '');
  if (/^(email|mail|emailovaadresa|epost)$/.test(n)) return 'email';
  if (/^(jmenoaprijmeni|celejmeno|name|fullname|jmeno|kontakt)$/.test(n)) return 'name';
  if (/^(krestnijmeno|firstname)$/.test(n)) return 'firstName';
  if (/^(prijmeni|lastname|surname)$/.test(n)) return 'lastName';
  if (/^(telefon|tel|phone|mobil|telefonnicislo)$/.test(n)) return 'phone';
  if (/^(firma|spolecnost|company|organizace)$/.test(n)) return 'company';
  if (/^(mesto|city|obec)$/.test(n)) return 'city';
  if (/^(stitky|stitek|tags|tag)$/.test(n)) return 'tags';
  if (/^(faze|stage)$/.test(n)) return 'stage';
  return 'custom';
};
const stageOf = (v: string) => CONTACT_STAGES.find(s => normalizeSearch(STAGE_LABEL[s]) === normalizeSearch(v) || s === normalizeSearch(v));
const fieldName = (head: string, i: number) => (head.trim() || `Sloupec ${i + 1}`).slice(0, CUSTOM_FIELDS.name);
const SAMPLE = 'Jméno a příjmení;E-mail;Firma;Město;Štítky;Obor\nJana Ukázková;jana.ukazkova@posta.example;Ukázka Studio;Brno;Newsletter, Webinář;Design\nPetr Smyšlený;petr@smysleny.example;Smyšlený a syn;Praha;Newsletter;Stavebnictví\nNeplatný řádek;bez-zavinace;;;;\n';
/** Exported lists are opened in Excel: a cell starting with = + - @ would run as a formula. */
const safeCell = (v: unknown) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };

type Row = { input: ImportRowInput; email: string; error?: string; dup?: 'file' | 'existing' };
type Progress = { done: number; total: number; result: ImportResultDto; failedAt?: number; error?: string };
const STEPS = ['Soubor', 'Mapování sloupců', 'Kontrola', 'Hotovo'];
const empty = (): ImportResultDto => ({ created: 0, updated: 0, unchanged: 0, skipped: 0, errors: [] });

export function LiveImport() {
  const { workspace } = useLive();
  const { go } = useLiveRoute();
  const api = useContactImport(workspace.id);
  const [step, setStep] = useState(1);
  const [file, setFile] = useState({ name: '', encoding: '' });
  const [text, setText] = useState('');
  const [header, setHeader] = useState(true);
  const [map, setMap] = useState<MapKey[]>([]);
  const [opts, setOpts] = useState({ tags: 'Import', duplicates: 'skip' as 'skip' | 'update' });
  const [existing, setExisting] = useState<Set<string> | null>(null);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState('');
  const running = !!progress && progress.done < progress.total && progress.failedAt === undefined;

  // Leaving mid-way (closing the tab) would drop the mapping, or stop an import halfway.
  const dirty = (step > 1 && step < 4) || running;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const table = useMemo(() => parseCsv(text), [text]);
  const heads = useMemo(() => (header ? table[0] ?? [] : (table[0] ?? []).map((_, k) => `Sloupec ${k + 1}`)), [header, table]);
  const body = useMemo(() => (header ? table.slice(1) : table), [header, table]);
  const rows: Row[] = useMemo(() => {
    const seen = new Set<string>();
    return body.map((cells, k) => {
      const get = (key: MapKey) => cells.filter((_, i) => map[i] === key).join(' ').trim();
      const custom = Object.fromEntries(cells.map((v, i) => (map[i] === 'custom' && v ? [fieldName(heads[i] ?? '', i), v] : null)).filter((x): x is [string, string] => !!x));
      const input: ImportRowInput = {
        line: k + (header ? 2 : 1),
        name: get('name') || `${get('firstName')} ${get('lastName')}`.trim(),
        email: get('email'), phone: get('phone'), company: get('company'), city: get('city'),
        tags: get('tags').split(/[,|]/).map(t => t.trim()).filter(Boolean),
        stage: stageOf(get('stage')), customFields: custom,
      };
      const row: Row = { input, email: normalizeEmail(input.email) };
      const v = importRowSchema.safeParse(input);
      if (!v.success) row.error = v.error.issues[0]?.message ?? 'Neplatný řádek.';
      else if (seen.has(row.email)) row.dup = 'file';
      else { seen.add(row.email); if (existing?.has(row.email)) row.dup = 'existing'; }
      return row;
    });
  }, [body, map, header, heads, existing]);
  const valid = rows.filter(r => !r.error && r.dup !== 'file');
  const fresh = valid.filter(r => !r.dup), dupes = valid.filter(r => r.dup === 'existing');
  const invalid = rows.filter(r => r.error), inFile = rows.filter(r => r.dup === 'file');
  const toSend = opts.duplicates === 'update' ? valid : fresh;
  const source = importSource(file.name);

  const load = (t: string, name: string, encoding = '') => {
    const parsed = parseCsv(t);
    if (!parsed.length) return setError('Soubor neobsahuje žádná data.');
    if (parsed.length > IMPORT_LIMITS.rows + 1) return setError(`Najednou lze importovat nejvýše ${fmt(IMPORT_LIMITS.rows)} řádků. Rozdělte soubor na menší části.`);
    setText(t); setFile({ name, encoding }); setError(''); setExisting(null);
    setMap(parsed[0].map(h => guess(h)));
  };
  const pick = async (f: File) => {
    if (f.size > IMPORT_LIMITS.fileBytes) return setError('Soubor je větší než 5 MB. Rozdělte ho na menší části.');
    try { const r = await readCsvFile(f); load(r.text, f.name, r.encoding); } catch { setError('Soubor se nepodařilo přečíst.'); }
  };
  const toMapping = () => {
    if (!table.length) return setError('Nahrajte soubor CSV nebo vložte data.');
    if (map.length !== heads.length) setMap(heads.map(h => (header ? guess(h) : 'ignore')));
    setStep(2); setError('');
  };
  const toCheck = async () => {
    if (!map.includes('email')) return setError('Přiřaďte sloupec s e-mailem.');
    if (!map.includes('name') && !map.includes('firstName') && !map.includes('lastName')) return setError('Přiřaďte sloupec se jménem.');
    setChecking(true); setError('');
    try {
      const emails = [...new Set(rows.filter(r => !r.error).map(r => r.email))];
      setExisting(new Set((await api.check(emails)).existing));
      setStep(3);
    } catch (e) { setError(`Kontrolu se nepodařilo provést. ${message(e)}`); }
    finally { setChecking(false); }
  };

  /** Sends the batches one after another; on a failure it stops and can continue from the failed batch. */
  const run = async (from = 0, base = empty()) => {
    const batches: ImportRowInput[][] = [];
    for (let i = 0; i < toSend.length; i += IMPORT_LIMITS.batch) batches.push(toSend.slice(i, i + IMPORT_LIMITS.batch).map(r => r.input));
    const tags = opts.tags.split(',').map(t => t.trim()).filter(Boolean);
    let acc = base;
    setProgress({ done: from, total: batches.length, result: acc });
    for (let b = from; b < batches.length; b++) {
      try {
        const r = await api.batch({ rows: batches[b], tags, duplicates: opts.duplicates, fileName: file.name });
        acc = { created: acc.created + r.created, updated: acc.updated + r.updated, unchanged: acc.unchanged + r.unchanged, skipped: acc.skipped + r.skipped, errors: [...acc.errors, ...r.errors] };
        setProgress({ done: b + 1, total: batches.length, result: acc });
      } catch (e) {
        setProgress({ done: b, total: batches.length, result: acc, failedAt: b, error: message(e) });
        await api.refresh();
        return;
      }
    }
    await api.refresh();
    setStep(4);
    toast.success(`Import dokončen: ${plural(acc.created, 'nový kontakt', 'nové kontakty', 'nových kontaktů')}.`);
  };

  const allErrors: ImportRowError[] = [...invalid.map(r => ({ line: r.input.line, error: r.error! })), ...(progress?.result.errors ?? [])].sort((a, b) => a.line - b.line);
  const byLine = new Map(rows.map(r => [r.input.line, r.input]));
  const exportErrors = () => download('chyby-importu.csv', toCsv([['Řádek', 'Chyba', 'Jméno', 'E-mail'], ...allErrors.map(e => [e.line, e.error, byLine.get(e.line)?.name ?? '', byLine.get(e.line)?.email ?? ''].map(safeCell))]));
  const restart = () => { setStep(1); setText(''); setFile({ name: '', encoding: '' }); setProgress(null); setExisting(null); setError(''); };
  const back = () => { if (running) return; if (dirty && !window.confirm('Import není dokončený. Opravdu odejít?')) return; go('kontakty'); };

  return (
    <div className="page">
      <button type="button" className="back-link" onClick={back} disabled={running}><ArrowLeft size={15} aria-hidden />Zpět na kontakty</button>
      <PageHead title="Import kontaktů" desc={`Do prostoru ${workspace.name}. Kontakty uvidí všichni členové prostoru.`} />
      <ol className="stepper" aria-label="Kroky importu">{STEPS.map((s, k) => <li key={s} aria-current={step === k + 1 ? 'step' : undefined} className={step > k + 1 ? 'done' : ''}><span>{step > k + 1 ? <Check size={14} aria-hidden /> : k + 1}</span>{s}</li>)}</ol>

      {step === 1 && (
        <Section title="1. Nahrajte soubor CSV" desc="Oddělovač středník, čárka nebo tabulátor. Kódování UTF-8 i Windows-1250 (export z Excelu) se pozná samo.">
          <div className="sec-body stack">
            <label className="drop-area">
              <FileUp aria-hidden />
              <strong>{file.name || 'Vyberte soubor CSV'}</strong>
              <span className="muted small">{table.length ? `${plural(body.length, 'řádek', 'řádky', 'řádků')} · ${plural(heads.length, 'sloupec', 'sloupce', 'sloupců')}${file.encoding ? ` · ${file.encoding}` : ''}` : `nejvýše ${fmt(IMPORT_LIMITS.rows)} řádků a 5 MB, nebo vložte data níže`}</span>
              <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ''; }} />
            </label>
            <Field label="Nebo vložte obsah CSV"><textarea rows={6} value={text} onChange={e => { setText(e.target.value); setFile({ name: '', encoding: '' }); setExisting(null); setMap(parseCsv(e.target.value)[0]?.map(h => guess(h)) ?? []); }} placeholder={SAMPLE} /></Field>
            <label className="check-row"><input type="checkbox" checked={header} onChange={e => setHeader(e.target.checked)} />První řádek obsahuje názvy sloupců</label>
            <FormError>{error}</FormError>
            <div className="form-actions import-actions"><Btn onClick={() => download('vzor-importu.csv', SAMPLE)}><Download aria-hidden />Stáhnout vzor</Btn><Btn primary onClick={toMapping} disabled={!table.length}>Pokračovat<ArrowRight aria-hidden /></Btn></div>
          </div>
        </Section>
      )}

      {step === 2 && (
        <Section title="2. Přiřaďte sloupce" desc="Nepřiřazené sloupce se uloží jako vlastní pole (lze změnit na Neimportovat). Fáze: Lead, Zájemce nebo Klient.">
          <div className="table-scroll">
            <table className="hub-table map-table">
              <thead><tr><th>Sloupec v souboru</th><th>Ukázka hodnot</th><th>Pole v Softema Hubu</th></tr></thead>
              <tbody>
                {heads.map((h, i) => (
                  <tr key={i}>
                    <td><strong>{h || `Sloupec ${i + 1}`}</strong></td>
                    <td className="muted small wrap">{body.slice(0, 3).map(r => r[i]).filter(Boolean).join(' · ') || '—'}</td>
                    <td><Pick value={map[i] ?? 'ignore'} onChange={v => { setMap(m => { const next = [...m]; next[i] = v as MapKey; return next; }); setError(''); }} options={(Object.keys(MAP_LABEL) as MapKey[]).map(k => [k, k === 'custom' ? `Vlastní pole „${fieldName(h, i)}“` : MAP_LABEL[k]] as [string, string])} label={`Pole pro sloupec ${h || i + 1}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sec-body"><FormError>{error}</FormError><div className="form-actions import-actions"><Btn onClick={() => setStep(1)} disabled={checking}><ArrowLeft aria-hidden />Zpět</Btn><Btn primary onClick={() => void toCheck()} aria-busy={checking} disabled={checking}>{checking ? 'Kontroluji…' : 'Zkontrolovat data'}{!checking && <ArrowRight aria-hidden />}</Btn></div></div>
        </Section>
      )}

      {step === 3 && (
        <div className="split">
          <Section title="3. Kontrola a nastavení" desc={`${file.name || 'Vložená data'} · ${plural(rows.length, 'řádek', 'řádky', 'řádků')}`}>
            <div className="sec-body stack">
              <div className="import-stats">
                <div><strong>{fmt(fresh.length)}</strong><span>nových kontaktů</span></div>
                <div><strong>{fmt(dupes.length)}</strong><span>už v databázi</span></div>
                <div><strong>{fmt(inFile.length)}</strong><span>duplicit v souboru</span></div>
                <div className={invalid.length ? 'bad' : ''}><strong>{fmt(invalid.length)}</strong><span>chybných řádků</span></div>
              </div>
              <fieldset disabled={!!progress} className="contents">
                {dupes.length > 0 && <Field label="Kontakty, které už existují (podle e-mailu)" hint="Doplnění vyplní jen prázdné údaje, chybějící vlastní pole a štítky. Nic nepřepíše."><Pick value={opts.duplicates} onChange={v => setOpts({ ...opts, duplicates: v as 'skip' | 'update' })} options={[['skip', 'Přeskočit'], ['update', 'Doplnit prázdné údaje a štítky']]} className="full" label="Existující kontakty" /></Field>}
                <Field label="Štítky pro všechny importované" hint="Oddělte čárkou."><input value={opts.tags} onChange={e => setOpts({ ...opts, tags: e.target.value })} /></Field>
              </fieldset>
              <Notice>Evidence GDPR souhlasů zatím chybí, přibude v jednom z dalších kroků. Importované kontakty zatím souhlas zaznamenaný nemají.</Notice>
              {invalid.length > 0 && (
                <div className="error-list">
                  <h3>Chybné řádky se nenaimportují</h3>
                  <ul>{invalid.slice(0, 8).map(r => <li key={r.input.line}>Řádek {r.input.line}: {r.error}</li>)}</ul>
                  {invalid.length > 8 && <p className="small muted">a dalších {fmt(invalid.length - 8)}</p>}
                  <Btn onClick={exportErrors}><Download aria-hidden />Stáhnout seznam chyb</Btn>
                </div>
              )}
              {progress && (
                <div className="stack-sm" role="status" aria-live="polite">
                  <progress max={progress.total} value={progress.done} className="import-progress" aria-label="Průběh importu" />
                  <p className="small muted">{progress.failedAt === undefined ? `Importuji… dávka ${fmt(Math.min(progress.done + 1, progress.total))} z ${fmt(progress.total)}` : `Uloženo ${fmt(progress.done)} z ${fmt(progress.total)} dávek.`}</p>
                </div>
              )}
              {progress?.failedAt !== undefined && (
                <Notice tone="warn">Import se zastavil: {progress.error} Dosud uložené kontakty zůstaly ({fmt(progress.result.created)} nových). Pokračování naváže tam, kde se skončilo; nic se nezaloží dvakrát.
                  <div className="mt-2"><Btn onClick={() => void run(progress.failedAt, progress.result)}><RefreshCw aria-hidden />Pokračovat v importu</Btn></div>
                </Notice>
              )}
              <div className="form-actions import-actions">
                <Btn onClick={() => setStep(2)} disabled={!!progress}><ArrowLeft aria-hidden />Zpět k mapování</Btn>
                <Btn primary onClick={() => void run()} disabled={!toSend.length || !!progress} aria-busy={running}><Upload aria-hidden />{running ? 'Importuji…' : `Importovat ${plural(toSend.length, 'kontakt', 'kontakty', 'kontaktů')}`}</Btn>
              </div>
            </div>
          </Section>
          <Section title="Náhled" desc="Prvních 8 platných řádků" className="sticky-side">
            <ul className="mini-list sec-body">
              {valid.slice(0, 8).map(r => <li key={r.input.line}><span className="mini-row"><Avatar name={r.input.name} size="sm" /><span>{r.input.name}<small>{r.input.email}{r.input.company ? ` · ${r.input.company}` : ''}</small></span>{r.dup === 'existing' ? <Badge tone="blue">Existuje</Badge> : <Badge tone="green">Nový</Badge>}</span></li>)}
              {!valid.length && <li className="muted">Žádný platný řádek.</li>}
            </ul>
          </Section>
        </div>
      )}

      {step === 4 && progress && (
        <Section title="Import je hotový">
          <div className="sec-body stack">
            <div className="import-stats">
              <div><strong>{fmt(progress.result.created)}</strong><span>vytvořeno</span></div>
              <div><strong>{fmt(progress.result.updated)}</strong><span>doplněno</span></div>
              <div><strong>{fmt(progress.result.skipped + progress.result.unchanged + inFile.length + (opts.duplicates === 'skip' ? dupes.length : 0))}</strong><span>přeskočeno</span></div>
              <div className={allErrors.length ? 'bad' : ''}><strong>{fmt(allErrors.length)}</strong><span>chybných</span></div>
            </div>
            {allErrors.length > 0 && <div className="error-list"><h3>Nenaimportované řádky</h3><ul>{allErrors.slice(0, 8).map(e => <li key={`${e.line}-${e.error}`}>Řádek {e.line}: {e.error}</li>)}</ul>{allErrors.length > 8 && <p className="small muted">a dalších {fmt(allErrors.length - 8)}</p>}<Btn onClick={exportErrors}><Download aria-hidden />Stáhnout seznam chyb</Btn></div>}
            <p className="muted">Kontakty jsou uložené v databázi prostoru {workspace.name}. Duplicitní e-maily jsme nezaložili znovu.</p>
            <div className="form-actions import-actions">
              <Btn onClick={restart}>Importovat další soubor</Btn>
              <Btn primary onClick={() => go(withQuery('kontakty', { zdroj: source }))}>Zobrazit importované kontakty</Btn>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}
