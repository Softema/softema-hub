/** Client of the local API. Every request reports failure explicitly: nothing here assumes a write succeeded. */
import { keepPreviousData, QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ActivityPageDto, type ApiErrorBody, type ContactBulkInput, type ContactBulkResultDto, type ContactCreateInput, type ContactDetailDto, type ContactDto, type ContactListDto, type ContactUpdateInput, type ErrorCode, type ImportBatchInput, type ImportCheckDto, type ImportResultDto, type InvitationAcceptedDto, type InvitationAcceptInput, type InvitationCreateInput, type InvitationDto, type InvitationPreviewDto, type MeDto, type MemberDto, type NoteDto, PASSWORD_MIN, type SegmentCreateInput, type SegmentDto, type SegmentMatch, type SegmentPreviewDto, type SegmentRule, type SegmentUpdateInput, type SessionDto, type TagDto, type WorkspaceCreateInput, type WorkspaceDto, type WorkspaceRole } from '@softema/shared';

export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: ErrorCode | 'NETWORK' | 'AUTH', message: string, readonly fields?: Record<string, string>) { super(message); }
}
const UNAVAILABLE = 'Server je dočasně nedostupný.';
const outcome = (write: boolean) => (write ? ' Změna se neuložila.' : '');

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const write = !!init?.method && init.method !== 'GET';
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { ...init, headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers } });
  } catch { throw new ApiFailure(0, 'NETWORK', `Nepodařilo se spojit se serverem.${outcome(write)}`); }
  if (res.status === 204) return undefined as T;
  let body: unknown = null;
  try { body = await res.json(); } catch { /* proxy error page */ }
  if (res.ok) return body as T;
  const e = body as Partial<ApiErrorBody> | null;
  if (res.status === 401) { window.location.assign('/prihlaseni'); }
  if (!e?.code) throw new ApiFailure(res.status, 'SERVICE_UNAVAILABLE', `${UNAVAILABLE}${outcome(write)}`);
  throw new ApiFailure(res.status, e.code, e.message ?? `${UNAVAILABLE}${outcome(write)}`, e.fields);
}
const send = <T,>(method: string, path: string, body?: unknown) => request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
export const message = (e: unknown) => (e instanceof ApiFailure ? e.message : UNAVAILABLE);

/** Better-Auth answers `{ code, message }` in English; the user sees Czech. */
const AUTH_MESSAGES: Record<string, string> = {
  INVALID_PASSWORD: 'Nesprávné heslo.',
  INVALID_CODE: 'Kód není platný. Zadejte aktuální kód z aplikace.',
  INVALID_TOKEN: 'Odkaz je neplatný, už byl použit nebo vypršel. Požádejte o nový.',
  PASSWORD_TOO_SHORT: `Heslo musí mít aspoň ${PASSWORD_MIN} znaků.`,
  PASSWORD_TOO_LONG: 'Heslo může mít nejvýše 128 znaků.',
  TOTP_ALREADY_ENABLED: 'Dvoufázové ověření už máte zapnuté.',
  ACCOUNT_TEMPORARILY_LOCKED: 'Kvůli opakovaným chybným kódům je ověření na 15 minut zamčené.',
};
/** Calls a Better-Auth endpoint through the same origin. Throws ApiFailure with a Czech message. */
export async function authCall<T = unknown>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new ApiFailure(0, 'NETWORK', 'Nepodařilo se spojit se serverem. Změna se neuložila.'); }
  const data = await res.json().catch(() => null) as (T & { code?: string }) | null;
  if (res.ok) return data as T;
  if (res.status === 429) throw new ApiFailure(429, 'AUTH', 'Příliš mnoho pokusů. Zkuste to prosím za chvíli.');
  if (res.status === 401 && !data?.code) { window.location.assign('/prihlaseni'); }
  throw new ApiFailure(res.status, 'AUTH', (data?.code && AUTH_MESSAGES[data.code]) || (res.status >= 500 ? `${UNAVAILABLE} Změna se neuložila.` : 'Požadavek se nepodařilo provést. Zkontrolujte zadané údaje.'));
}
export async function signOut() { await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); window.location.assign('/prihlaseni'); }

export const createQueryClient = () => new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: true, retry: (n, e) => n < 2 && !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) } },
});

const ws = (id: string) => `/workspaces/${id}`;
export interface ListParams { q?: string; stage?: string; tag?: string; source?: string; sort?: string; page?: number }
const qs = (p: ListParams) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '') u.set(k, String(v)); const s = u.toString(); return s ? `?${s}` : ''; };

/**
 * The web is deployed by Vercel on every push, the API on the VPS only on request: an older API answers /me without
 * `agencies`. Treated as none, so the app keeps working and simply offers no workspace creation until the API is updated.
 */
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: async () => { const me = await request<MeDto>('/me'); return { ...me, agencies: me.agencies ?? [] }; } });
/** A new client workspace of an agency (agency administrators only). Refreshes /me, so the switcher lists it. */
export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: WorkspaceCreateInput) => send<WorkspaceDto>('POST', '/workspaces', v), onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }) });
}
export const useContacts = (w: string, p: ListParams) => useQuery({ queryKey: ['contacts', w, p], queryFn: () => request<ContactListDto>(`${ws(w)}/contacts${qs(p)}`), placeholderData: keepPreviousData });
export const useContact = (w: string, id: string) => useQuery({ queryKey: ['contact', w, id], queryFn: () => request<ContactDetailDto>(`${ws(w)}/contacts/${id}`) });
/**
 * Timeline page by page (50 events each, newest first). Each next page starts after the last event already shown,
 * so events added meanwhile never shift it. A refetch after a write reloads from the top and re-derives the cursors.
 */
export const useActivities = (w: string, id: string) => useInfiniteQuery({
  queryKey: ['activities', w, id],
  queryFn: ({ pageParam }) => request<ActivityPageDto>(`${ws(w)}/contacts/${id}/activities${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`),
  initialPageParam: null as string | null,
  getNextPageParam: last => last.nextCursor,
});
export const useTags = (w: string) => useQuery({ queryKey: ['tags', w], queryFn: () => request<TagDto[]>(`${ws(w)}/tags`) });
export const useCustomFieldNames = (w: string) => useQuery({ queryKey: ['custom-fields', w], queryFn: () => request<string[]>(`${ws(w)}/custom-fields`) });
export const useSegments = (w: string) => useQuery({ queryKey: ['segments', w], queryFn: () => request<SegmentDto[]>(`${ws(w)}/segments`) });
export const useSegment = (w: string, id: string | undefined) => useQuery({ queryKey: ['segment', w, id], queryFn: () => request<SegmentDto>(`${ws(w)}/segments/${id}`), enabled: !!id });
/** Live count of the rules being edited; evaluated on the server over all contacts, never over a loaded page. */
export const useSegmentPreview = (w: string, v: { match: SegmentMatch; rules: SegmentRule[] }) =>
  useQuery({ queryKey: ['segment-preview', w, v], queryFn: () => send<SegmentPreviewDto>('POST', `${ws(w)}/segments/preview`, v), placeholderData: keepPreviousData });
export function useSegmentMutations(w: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['segments', w] }), qc.invalidateQueries({ queryKey: ['segment', w] })]);
  return {
    create: useMutation({ mutationFn: (v: SegmentCreateInput) => send<SegmentDto>('POST', `${ws(w)}/segments`, v), onSuccess: refresh }),
    update: useMutation({ mutationFn: ({ id, ...v }: SegmentUpdateInput & { id: string }) => send<SegmentDto>('PATCH', `${ws(w)}/segments/${id}`, v), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => send<void>('DELETE', `${ws(w)}/segments/${id}`), onSuccess: refresh }),
  };
}
export const useMembers = (w: string) => useQuery({ queryKey: ['members', w], queryFn: () => request<MemberDto[]>(`${ws(w)}/members`) });
export const useInvitations = (w: string, enabled: boolean) => useQuery({ queryKey: ['invitations', w], queryFn: () => request<InvitationDto[]>(`${ws(w)}/invitations`), enabled });

export function useTeamMutations(w: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['members', w] }), qc.invalidateQueries({ queryKey: ['invitations', w] })]);
  return {
    invite: useMutation({ mutationFn: (v: InvitationCreateInput) => send<InvitationDto>('POST', `${ws(w)}/invitations`, v), onSuccess: refresh }),
    revoke: useMutation({ mutationFn: (id: string) => send<void>('DELETE', `${ws(w)}/invitations/${id}`), onSuccess: refresh }),
    setRole: useMutation({ mutationFn: (v: { userId: string; role: WorkspaceRole }) => send<MemberDto[]>('PATCH', `${ws(w)}/members/${encodeURIComponent(v.userId)}`, { role: v.role }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (userId: string) => send<void>('DELETE', `${ws(w)}/members/${encodeURIComponent(userId)}`), onSuccess: refresh }),
  };
}

/** Signed-in devices of the current user. The list never contains session tokens. */
export const useSessions = () => useQuery({ queryKey: ['sessions'], queryFn: () => request<SessionDto[]>('/me/sessions') });
export function useSessionMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['sessions'] });
  return {
    revoke: useMutation({ mutationFn: (id: string) => send<void>('DELETE', `/me/sessions/${encodeURIComponent(id)}`), onSuccess: refresh }),
    revokeOthers: useMutation({ mutationFn: () => send<{ revoked: number }>('DELETE', '/me/sessions'), onSuccess: refresh }),
  };
}

/** Opened from the e-mail link, often without a session. The token goes in the body, never into a URL. */
export const previewInvitation = (token: string) => send<InvitationPreviewDto>('POST', '/invitations/preview', { token });
export const acceptInvitation = (v: InvitationAcceptInput) => send<InvitationAcceptedDto>('POST', '/invitations/accept', v);

/** CSV import: which e-mails already exist, then the rows in batches. `refresh` reloads lists once at the end. */
export function useContactImport(w: string) {
  const qc = useQueryClient();
  return {
    check: (emails: string[]) => send<ImportCheckDto>('POST', `${ws(w)}/contacts/import/check`, { emails }),
    batch: (v: ImportBatchInput) => send<ImportResultDto>('POST', `${ws(w)}/contacts/import`, v),
    refresh: () => Promise.all([qc.invalidateQueries({ queryKey: ['contacts', w] }), qc.invalidateQueries({ queryKey: ['tags', w] }), qc.invalidateQueries({ queryKey: ['custom-fields', w] })]),
  };
}

/** Writes refresh what they touched from the server; the screen never shows a state the server did not confirm. */
export function useContactMutations(w: string, id?: string) {
  const qc = useQueryClient();
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['contacts', w] }), qc.invalidateQueries({ queryKey: ['tags', w] }), qc.invalidateQueries({ queryKey: ['custom-fields', w] }), qc.invalidateQueries({ queryKey: ['segments', w] }), ...(id ? [qc.invalidateQueries({ queryKey: ['contact', w, id] }), qc.invalidateQueries({ queryKey: ['activities', w, id] })] : [])]); };
  const base = `${ws(w)}/contacts/${id}`;
  return {
    refresh,
    create: useMutation({ mutationFn: (v: ContactCreateInput) => send<ContactDetailDto>('POST', `${ws(w)}/contacts`, v), onSuccess: refresh }),
    /** Also refreshes after a failure: the server applies all or nothing, but the list may be stale either way. */
    bulk: useMutation({ mutationFn: (v: ContactBulkInput) => send<ContactBulkResultDto>('POST', `${ws(w)}/contacts/bulk`, v), onSettled: refresh }),
    update: useMutation({ mutationFn: (v: ContactUpdateInput) => send<ContactDto>('PATCH', base, v), onSuccess: refresh }),
    remove: useMutation({ mutationFn: () => send<void>('DELETE', base) }),
    addTag: useMutation({ mutationFn: (name: string) => send<TagDto>('POST', `${base}/tags`, { name }), onSuccess: refresh }),
    removeTag: useMutation({ mutationFn: (tagId: string) => send<void>('DELETE', `${base}/tags/${tagId}`), onSuccess: refresh }),
    addNote: useMutation({ mutationFn: (body: string) => send<NoteDto>('POST', `${base}/notes`, { body }), onSuccess: refresh }),
    updateNote: useMutation({ mutationFn: (v: { id: string; body: string }) => send<NoteDto>('PATCH', `${base}/notes/${v.id}`, { body: v.body }), onSuccess: refresh }),
    removeNote: useMutation({ mutationFn: (noteId: string) => send<void>('DELETE', `${base}/notes/${noteId}`), onSuccess: refresh }),
  };
}
