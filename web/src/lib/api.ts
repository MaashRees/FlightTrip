import type { City, Leg, Quote } from './types';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error(navigator.onLine ? 'Le serveur ne répond pas. Réessaie dans un instant.' : 'Tu es hors ligne. Reconnecte-toi pour continuer.');
  }
  if (!res.ok) throw new Error(`Le serveur a refusé la demande (code ${res.status}).`);
  return res.json();
}
const post = (body: unknown): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export const searchCities = (q: string, signal: AbortSignal) =>
  call<City[]>(`/api/cities?q=${encodeURIComponent(q)}`, { signal });

export const optimize = (city_ids: number[], round_trip: boolean) =>
  call<{ city_ids: number[]; km_before: number; km_after: number }>('/api/routes/optimize', post({ city_ids, round_trip }));

export const fetchQuote = (legs: Leg[]) =>
  call<Quote>('/api/quotes', post({
    legs: legs.map((l) => ({ from_id: l.from.city.id, to_id: l.to.city.id, date: l.date })),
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
