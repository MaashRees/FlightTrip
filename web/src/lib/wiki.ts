import { distanceKm } from './geo';
import type { Photo } from './types';

/** Lieux à voir, tirés de Wikipédia en français. Le navigateur l'interroge directement, sans clé. */
export type Found = { name: string; about: string; lat: number; lng: number; photo: Photo | null; link: string; km?: number };

const SIGHT = /temple|sanctuaire|mus[ée]e|parc|jardin|ch[âa]teau|palais|tour\b|gratte-ciel|quartier|arrondissement|pont\b|march[ée]|[ée]glise|cath[ée]drale|basilique|chapelle|mosqu[ée]e|synagogue|pagode|monast|abbaye|monument|statue|sculpture|fontaine|place\b|th[ée][âa]tre|op[ée]ra|salle de concert|cascade|chutes?\b|lac\b|glacier|volcan|crat[èe]re|montagne|mont\b|sommet|plage|[îi]les?\b|cap\b|p[ée]ninsule|falaise|canyon|gorge|grotte|for[êe]t|r[ée]serve|geyser|source|phare|fort\b|forteresse|citadelle|ruines|site |arch[ée]olog|baie|vall[ée]e|d[ée]sert|observatoire|aquarium|zoo|village|localit[ée]|belv[ée]d|rocher|rocheux|pics?\b|fjord|lagon|cimeti[èe]re|g[ée]oparc|[ée]comus|faille|lave|arche/i;
const NOT_SIGHT = /entreprise|soci[ée]t[ée]|\bgare\b|\bstation\b(?! (?:baln|therm|de ski))|m[ée]tro|\bjeux\b|olympi|[ée]dition|minist|ambassade|universit|facult|[ée]cole|lyc[ée]e|studio|label|cha[îi]ne de|club|stade|h[ôo]pital|accident|bataille|r[ée]bellion|r[ée]volte|guerre|attentat|incendie|bombard|\bempire (?!state)|pr[ée]fecture|\blignes?\b|autoroute|a[ée]roport|compagnie|journal|banque|bourse|tribunal|prison|commune|division/i;

function photoOf(image?: { source: string; width: number }): Photo | null {
  const m = image?.source.split('?')[0].match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/(\w\/\w\w)\/([^/]+\.(?:jpe?g|png|webp))$/i);
  if (!m) return null; // image propre à Wikipédia, dessin ou logo
  const [original, base, dir, name] = m;
  // Commons refuse d'agrandir : une petite image est servie telle quelle
  const size = (w: number) => (image!.width > w ? `${base}/thumb/${dir}/${name}/${w}px-${name}` : original);
  return {
    file: decodeURIComponent(name).replace(/_/g, ' '), original, small: size(500), large: size(960),
    page: `https://commons.wikimedia.org/wiki/File:${name}`,
  };
}

async function query(search: string, extra: Record<string, string>, signal: AbortSignal): Promise<Found[]> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'search', gsrsearch: search,
    gsrnamespace: '0', prop: 'coordinates|pageimages|description', colimit: 'max', piprop: 'original',
    pilicense: 'free', pilimit: 'max', ...extra,
  });
  const res = await fetch(`https://fr.wikipedia.org/w/api.php?${q}`, { signal });
  if (!res.ok) throw new Error(String(res.status));
  const pages: any[] = (await res.json()).query?.pages ?? [];
  return pages.sort((a, b) => a.index - b.index).filter((p) => p.coordinates?.[0]).map((p) => ({
    name: p.title.replace(/ \([^)]*\)$/, ''), about: p.description ?? '',
    lat: p.coordinates[0].lat, lng: p.coordinates[0].lon, photo: photoOf(p.original),
    link: `https://fr.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
  }));
}

function explain(e: any): Error {
  if (e.name === 'AbortError') return e;
  if (!navigator.onLine) return new Error('Tu es hors ligne. Reconnecte-toi pour chercher des lieux.');
  return new Error(e.message === '429' ? 'Wikipédia reçoit trop de demandes. Réessaie dans une minute.' : 'Wikipédia ne répond pas. Réessaie dans un instant.');
}

export const searchPlaces = (text: string, signal: AbortSignal) =>
  query(text, { gsrlimit: '12' }, signal).catch((e) => { throw explain(e); });

/** Les lieux les plus connus autour d'un point, du plus cité au moins cité. */
export async function nearby(at: { lat: number; lng: number }, radius: number, signal: AbortSignal): Promise<Found[]> {
  const search = `nearcoord:${radius}km,${at.lat},${at.lng}`;
  const parts = await Promise.allSettled(['0', '50', '100'].map((gsroffset) =>
    query(search, { gsrlimit: '50', gsroffset, gsrsort: 'incoming_links_desc' }, signal)));
  const ok = parts.flatMap((p) => (p.status === 'fulfilled' ? [p.value] : []));
  if (!ok.length) throw explain((parts[0] as PromiseRejectedResult).reason);
  const seen = new Set<string>();
  return ok.flat().filter((f) => {
    const words = `${f.name} ${f.about}`;
    if (seen.has(f.name) || !SIGHT.test(words) || NOT_SIGHT.test(words)) return false;
    seen.add(f.name);
    return true;
  }).map((f) => ({ ...f, km: distanceKm(at, f) }));
}
