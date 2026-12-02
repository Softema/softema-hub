'use client';
/* New client workspace (agency administrators only). The server checks the role again; nothing here grants anything. */
import React, { useState } from 'react';
import { toast } from 'sonner';
import { type AgencyDto, WORKSPACE_NAME, type WorkspaceDto } from '@softema/shared';
import { Btn, Field, Modal, Pick } from '../ui';
import { FormError } from '../kit-core';
import { ApiFailure, message, useCreateWorkspace } from './api';

export function CreateWorkspaceDialog({ open, agencies, onClose, onCreated }: { open: boolean; agencies: AgencyDto[]; onClose: () => void; onCreated: (w: WorkspaceDto) => void }) {
  const create = useCreateWorkspace();
  const [agencyId, setAgencyId] = useState(agencies[0]?.id ?? '');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const reset = () => { setName(''); setError(''); setFields({}); };
  const close = () => { if (create.isPending) return; reset(); onClose(); };
  const agency = agencies.find(a => a.id === agencyId);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (clean.length < WORKSPACE_NAME.min) { setFields({ name: `Název musí mít aspoň ${WORKSPACE_NAME.min} znaky.` }); return; }
    create.mutate({ agencyId, name: clean }, {
      onSuccess: w => { toast.success(`Prostor ${w.name} je založený. Do týmu pozvete lidi v sekci Tým.`); reset(); onCreated(w); },
      onError: err => { setFields(err instanceof ApiFailure ? err.fields ?? {} : {}); setError(err instanceof ApiFailure && err.fields?.name ? '' : message(err)); },
    });
  };
  return (
    <Modal open={open} onClose={close} title="Nový klientský prostor" desc="Prostor má vlastní kontakty, segmenty a tým. Vidí ho správci agentury a ti, koho do něj pozvete.">
      <form onSubmit={submit} noValidate>
        <fieldset disabled={create.isPending} className="contents">
          <div className="stack">
            {agencies.length > 1
              ? <Field label="Agentura"><Pick label="Agentura" className="full" value={agencyId} onChange={setAgencyId} options={agencies.map(a => [a.id, a.name] as [string, string])} /></Field>
              : <p className="small muted">Agentura: <strong>{agency?.name}</strong></p>}
            <Field label="Název prostoru" hint={fields.name ?? `Například jméno klienta. ${WORKSPACE_NAME.min} až ${WORKSPACE_NAME.max} znaků, v agentuře jedinečný.`}>
              <input value={name} onChange={e => { setName(e.target.value); setError(''); setFields({}); }} placeholder="Např. Kavárna U Lípy" maxLength={WORKSPACE_NAME.max + 20} aria-invalid={!!fields.name || undefined} autoComplete="off" autoFocus required />
            </Field>
            <FormError>{error}</FormError>
          </div>
          <div className="form-actions"><Btn type="button" onClick={close}>Zrušit</Btn><Btn primary type="submit" aria-busy={create.isPending}>{create.isPending ? 'Zakládám…' : 'Založit prostor'}</Btn></div>
        </fieldset>
      </form>
    </Modal>
  );
}
