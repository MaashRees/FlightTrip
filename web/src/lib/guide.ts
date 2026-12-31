import { clock, dayMonth, dayShift } from './format';
import { addDays, filtersOf, legKey, legsOf, peopleOf, pickFlight, quoteMatches, today } from './trip';
import type { Guide, Offer, Photo, Place, Step, Trip } from './types';

export const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const onMap = (p: Place): p is Place & { lat: number; lng: number } => p.lat !== null && p.lng !== null;
export const placesOf = (g: Guide) => g.steps.flatMap((s) => s.places);
export const daysOf = (g: Guide) => g.steps.reduce((n, s) => n + s.days, 0);
export const coverOf = (g: Guide) => placesOf(g).find((p) => p.photo)?.photo ?? null;

export type StepDates = { label: string; from: string | null; to: string | null; now: boolean };
/** Numéros de jours et dates de chaque étape. */
export function datesOf(g: Guide): StepDates[] {
  let day = 1;
  return g.steps.map((s) => {
    const first = day, last = day + s.days - 1;
    day += s.days;
    const from = g.start && addDays(g.start, first - 1), to = g.start && addDays(g.start, last - 1);
    return {
      label: first === last ? `J${first}` : `J${first} à J${last}`, from, to,
      now: !!from && !!to && from <= today() && today() <= to,
    };
  });
}

export const emptyStep = (title = 'Nouvelle étape'): Step => ({ id: newId(), title, days: 1, places: [] });
export const emptyGuide = (name: string): Guide => ({
  id: newId(), name, start: null, people: 1, steps: [emptyStep('Première étape')], items: [], costs: [],
});

/** Un vol en une ligne : jour, horaires, aéroports, compagnies et numéros de vol. */
function flightLine(o: Offer, date: string): string {
  const day = o.departure?.slice(0, 10) ?? date;
  const times = o.departure && o.arrival
    ? ` ${clock(o.departure)} → ${clock(o.arrival)}${dayShift(o.departure, o.arrival) > 0 ? ` (+${dayShift(o.departure, o.arrival)})` : ''}` : '';
  const numbers = (o.segments ?? []).map((x) => x.flight).filter(Boolean).join(', ');
  const where = o.from_iata ? `, ${o.from_iata} → ${o.to_iata}` : '';
  return `${dayMonth(day)}${times}${where}, ${o.airlines.join(', ')}${numbers ? ` (${numbers})` : ''}`;
}

/** Heure et numéros du vol, pour le retrouver au moment de réserver : « (22:20, VY8131) ». */
function bookingHint(o: Offer): string {
  const numbers = (o.segments ?? []).map((x) => x.flight).filter(Boolean).join(', ');
  const parts = [o.departure && clock(o.departure), numbers || o.airlines.join(', ')].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

/** Un voyage en avion devient un carnet : une étape par ville. Les vols retenus (choisis, sinon
 *  ceux proposés) vont dans les notes des étapes, le budget et la liste « À préparer ». */
export function fromTrip(trip: Trip): Guide {
  const quote = quoteMatches(trip) ? trip.quote : undefined;
  const flights = legsOf(trip).map((leg, i) => {
    const q = quote?.legs[i];
    return { leg, offer: pickFlight(q, q && trip.choices?.[legKey(q)]).offer };
  });
  const route = ({ leg }: (typeof flights)[number]) => `${leg.from.city.name} → ${leg.to.city.name}`;
  const note = (label: string, f: (typeof flights)[number] | undefined) =>
    f?.offer ? `${label} : ${flightLine(f.offer, f.leg.date)}.` : '';
  const last = trip.stops.length - 1;
  return {
    ...emptyGuide(trip.name), start: trip.start, credits: trip.credits, people: peopleOf(filtersOf(trip)),
    steps: trip.stops.slice(1).map(({ city, nights }, i) => ({
      id: newId(), title: city.name, days: nights,
      note: [note('Vol aller', flights[i]), i + 1 === last && trip.roundTrip ? note('Vol retour', flights[i + 1]) : '']
        .filter(Boolean).join('\n') || undefined,
      places: [{ id: newId(), name: city.name, lat: city.lat, lng: city.lng, photo: city.photo }],
    })),
    items: flights.map((f) => ({
      id: newId(), done: false,
      text: `Réserver le vol ${route(f)} du ${dayMonth(f.offer?.departure?.slice(0, 10) ?? f.leg.date)}${f.offer ? bookingHint(f.offer) : ''}`,
    })),
    costs: flights.flatMap((f) => (f.offer ? [{ id: newId(), label: `Vol ${route(f)}`, amount: f.offer.price }] : [])),
  };
}

/** Itinéraire routier réel, calculé par Google Maps. */
export function directions(places: Place[]): string | null {
  const pts = places.filter(onMap).slice(0, 11).map((p) => `${p.lat},${p.lng}`);
  if (pts.length < 2) return null;
  const q = new URLSearchParams({ api: '1', travelmode: 'driving', origin: pts[0], destination: pts[pts.length - 1] });
  if (pts.length > 2) q.set('waypoints', pts.slice(1, -1).join('|'));
  return `https://www.google.com/maps/dir/?${q}`;
}
/** Nom du site d'un lien, affiché à côté : un carnet reçu peut pointer vers n'importe où. */
export function siteOf(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
export const mapsLink = (p: Place) =>
  `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: onMap(p) ? `${p.lat},${p.lng}` : p.name })}`;

/* Un carnet reçu en fichier vient de n'importe où : on ne garde que ce qu'on connaît. */
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, max) : []);
const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
const url = (v: unknown, start: string) => (typeof v === 'string' && v.startsWith(start) && v.length < 1500 ? v : '');

function cleanPhoto(v: any): Photo | null {
  if (!v || typeof v !== 'object') return null;
  const [small, large, original] = [v.small, v.large, v.original].map((u) => url(u, 'https://upload.wikimedia.org/'));
  const page = url(v.page, 'https://commons.wikimedia.org/'), file = text(v.file, 300);
  return small && large && original && page && file ? { file, small, large, original, page } : null;
}

export function parseGuide(raw: unknown): Guide {
  const g = raw as any;
  const name = text(g?.name, 80);
  if (!name || !Array.isArray(g.steps)) throw new Error('Ce fichier n’est pas un carnet FlightTrip.');
  const steps: Step[] = list(g.steps, 200).map((s) => ({
    id: newId(), title: text(s.title, 80) || 'Étape', days: Math.round(num(s.days, 1, 365) ?? 1),
    note: text(s.note, 3000), night: text(s.night, 120),
    places: list(s.places, 60).filter((p) => text(p.name, 120)).map((p) => {
      const lat = num(p.lat, -90, 90), lng = num(p.lng, -180, 180);
      const located = lat !== null && lng !== null;
      return {
        id: newId(), name: text(p.name, 120), lat: located ? lat : null, lng: located ? lng : null,
        note: text(p.note, 1000), photo: cleanPhoto(p.photo), link: url(p.link, 'https://') || undefined,
        option: p.option === true, done: p.done === true,
      };
    }),
  }));
  const credits: Record<string, string> = {};
  if (g.credits && typeof g.credits === 'object') {
    for (const [k, v] of Object.entries(g.credits).slice(0, 1000)) if (text(v, 200)) credits[k] = text(v, 200);
  }
  return {
    id: newId(), name, people: Math.round(num(g.people, 1, 50) ?? 1), credits,
    start: /^\d{4}-\d{2}-\d{2}$/.test(g.start) && !Number.isNaN(Date.parse(g.start)) ? g.start : null,
    steps: steps.length ? steps : [emptyStep('Première étape')],
    items: list(g.items, 300).filter((i) => text(i.text, 200)).map((i) => ({ id: newId(), text: text(i.text, 200), done: i.done === true })),
    costs: list(g.costs, 200).filter((c) => text(c.label, 80)).map((c) => ({ id: newId(), label: text(c.label, 80), amount: num(c.amount, 0, 1e7) ?? 0 })),
  };
}

export async function readGuideFile(file: File): Promise<Guide> {
  if (file.size > 3_000_000) throw new Error('Ce fichier est trop gros pour être un carnet.');
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Ce fichier n’est pas un carnet FlightTrip.');
  }
  return parseGuide(data);
}

/** Envoie le carnet par le menu de partage du téléphone, sinon le télécharge. */
export async function shareGuide(guide: Guide) {
  const slug = guide.name.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'carnet';
  const file = new File([JSON.stringify(guide, null, 1)], `${slug}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file], title: guide.name });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // annulé
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
