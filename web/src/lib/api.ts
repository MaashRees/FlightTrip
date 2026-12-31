import { filtersKey } from './trip';
import type { City, Filters, Leg, Quote } from './types';

/** Refus du serveur. `code` dit pourquoi, quand le serveur le précise (paused, visitor_quota…). */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error(navigator.onLine ? 'Le serveur ne répond pas. Réessaie dans un instant.' : 'Tu es hors ligne. Reconnecte-toi pour continuer.');
  }
  if (!res.ok) {
    // Le serveur explique ses refus en clair ; les erreurs de format (422) restent techniques
    const body = await res.json().catch(() => null);
    const detail = res.status < 500 && typeof body?.detail === 'string' ? body.detail : null;
    throw new ApiError(detail ?? `Le serveur a refusé la demande (code ${res.status}).`, res.status, body?.code);
  }
  return res.json();
}
// L'en-tête X-FlightTrip prouve que la demande vient de l'application, pas d'un autre site
const send = (method: string, body?: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json', 'X-FlightTrip': '1' },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const post = (body: unknown) => send('POST', body);

export const searchCities = (q: string, signal: AbortSignal) =>
  call<City[]>(`/api/cities?q=${encodeURIComponent(q)}`, { signal });

export const optimize = (city_ids: number[], round_trip: boolean) =>
  call<{ city_ids: number[]; km_before: number; km_after: number }>('/api/routes/optimize', post({ city_ids, round_trip }));

const legsIn = (legs: Leg[], choices: (string | null)[] = []) =>
  legs.map((l, i) => ({ from_id: l.from.city.id, to_id: l.to.city.id, date: l.date, choice: choices[i] ?? null }));
const filtersIn = (f: Filters) => ({
  adults: f.adults, children: f.children ?? 0, infants: f.infants ?? 0, sort: f.sort ?? 'price', cabin: f.cabin, max_stops: f.maxStops, hours: f.hours, max_hours: f.maxHours,
  cabin_bag: f.cabinBag, checked_bag: f.checkedBag,
});

/** Prix des vols. `asked` garde les filtres demandés, pour savoir plus tard si ce prix leur correspond. */
export const fetchQuote = (legs: Leg[], filters: Filters, choices: (string | null)[] = []) =>
  call<Quote>('/api/quotes', post({ legs: legsIn(legs, choices), filters: filtersIn(filters) }))
    .then((q) => ({ ...q, asked: filtersKey(filters) }));

export type AlertState = { on: false } | { on: true; name: string; below: number | null; legs: string; filters?: string; choices?: string };

export const alertKey = () => call<{ key: string | null }>('/api/alerts/key');
export const alertStatus = (endpoint: string, trip_id: string) =>
  call<AlertState>('/api/alerts/status', post({ endpoint, trip_id }));
export const alertOff = (endpoint: string, trip_id: string) =>
  call<AlertState>('/api/alerts/off', post({ endpoint, trip_id }));
export const alertOn = (sub: PushSubscription, trip_id: string, name: string, legs: Leg[], filters: Filters,
  choices: (string | null)[], confirm: boolean) =>
  call<AlertState>('/api/alerts/on', post({
    subscription: sub.toJSON(), trip_id, name, confirm, legs: legsIn(legs, choices), filters: filtersIn(filters),
  }));

/** Auteur et licence de chaque photo, demandés en une fois à Wikimedia Commons. */
export async function photoCredits(files: string[]): Promise<Record<string, string>> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*', prop: 'imageinfo', iiprop: 'extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName', titles: files.map((f) => `File:${f}`).join('|'),
  });
  const out: Record<string, string> = {};
  try {
    const data = await call<any>(`https://commons.wikimedia.org/w/api.php?${q}`);
    for (const page of data.query.pages) {
      const meta = page.imageinfo?.[0]?.extmetadata ?? {};
      const html = new DOMParser().parseFromString(meta.Artist?.value ?? '', 'text/html');
      const author = html.body.textContent?.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, ' ').trim().slice(0, 60);
      const text = [author, meta.LicenseShortName?.value].filter(Boolean).join(', ');
      if (text) out[page.title.replace(/^File:/, '')] = text;
    }
  } catch {
    // Le lien vers la page Commons, qui porte ces informations, reste affiché.
  }
  return out;
}

/* Comptes : essai, connexion, appareils, synchronisation, liens de partage */

export type User = {
  id: string; kind: 'trial' | 'account'; email: string | null; active: boolean;
  /** Essai : fin de l'essai et date d'effacement, en secondes. */
  trial_ends_at?: number; deleted_at?: number;
};
export type Me = { enabled: boolean; user: User | null };
export type Change = { kind: 'trip' | 'guide'; id: string; updated_at: number; data: object | null };
export type SyncResult = {
  rev: number; more: boolean; changes: Change[];
  /** Tout est renvoyé : l'appareil avait manqué des suppressions déjà oubliées par le serveur. */
  full?: boolean;
  /** Éléments que le compte n'a pas pris. */
  rejected?: { kind: 'trip' | 'guide'; id: string; code: string }[];
  /** Heure retenue par le serveur quand celle de l'appareil était en avance. */
  stored?: { kind: 'trip' | 'guide'; id: string; updated_at: number }[];
};

export const getMe = () => call<Me>('/api/me');
export const startTrial = () => call<Me>('/api/trial', post({}));
export const deleteMe = () => call<Me>('/api/me', send('DELETE'));
export const logoutCall = () => call<{ url: string }>('/auth/logout', post({}));
export const deviceCode = () => call<{ code: string; expires_at: number }>('/api/devices/code', post({}));
export const joinDevice = (code: string) => call<Me>('/api/devices/join', post({ code }));
export const syncCall = (since: number, changes: Change[]) => call<SyncResult>('/api/sync', post({ since, changes }));
export const createShare = (data: string) => call<{ id: string; expires_at: number }>('/api/shares', post({ data }));
export const updateShare = (id: string, data: string) =>
  call<{ id: string; expires_at: number }>(`/api/shares/${encodeURIComponent(id)}`, send('PUT', { data }));
export const deleteShare = (id: string) => call<{ ok: true }>(`/api/shares/${encodeURIComponent(id)}`, send('DELETE'));
export const readShare = (id: string) =>
  call<{ data: string; updated_at: number; expires_at: number }>(`/api/shares/${encodeURIComponent(id)}`);
