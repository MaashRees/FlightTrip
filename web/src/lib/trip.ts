import type { Filters, Leg, Offer, QuoteLeg, Trip } from './types';

export const DEFAULT_FILTERS: Filters = {
  adults: 1, children: 0, infants: 0, sort: 'price', cabin: 'M', maxStops: null, hours: 'any', maxHours: null,
  cabinBag: false, checkedBag: false,
};
export const filtersOf = (trip: Pick<Trip, 'filters'>): Filters => ({ ...DEFAULT_FILTERS, ...trip.filters });
/** Texte stable des filtres, pour savoir si un prix enregistré leur correspond. */
export const filtersKey = (f: Filters) => {
  const key: unknown[] = [f.adults, f.cabin, f.maxStops, f.hours, f.maxHours, f.cabinBag, f.checkedBag];
  // ajoutés ensuite : seulement s'ils servent, pour que les prix déjà enregistrés restent valables
  if (f.children || f.infants || (f.sort ?? 'price') !== 'price') key.push(f.children ?? 0, f.infants ?? 0, f.sort ?? 'price');
  return JSON.stringify(key);
};
/** Tous les voyageurs, bébés compris. */
export const peopleOf = (f: Filters) => f.adults + (f.children ?? 0) + (f.infants ?? 0);
export const hasFilters = (f: Filters) => filtersKey(f) !== filtersKey(DEFAULT_FILTERS);

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Date locale du téléphone, pas UTC : près de minuit elles diffèrent. */
export function today(): string {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** Les vols du voyage. La ville de départ ne compte pas de nuits. */
export function legsOf(trip: Pick<Trip, 'stops' | 'start' | 'roundTrip'>): Leg[] {
  const { stops, roundTrip } = trip;
  if (stops.length < 2) return [];
  const legs: Leg[] = [];
  let date = trip.start;
  for (let i = 1; i < stops.length; i++) {
    legs.push({ from: stops[i - 1], to: stops[i], date });
    date = addDays(date, stops[i].nights);
  }
  if (roundTrip) legs.push({ from: stops[stops.length - 1], to: stops[0], date });
  return legs;
}

export const nightsOf = (trip: Pick<Trip, 'stops'>) =>
  trip.stops.slice(1).reduce((n, s) => n + s.nights, 0);

/** Un prix enregistré ne vaut que pour les vols pour lesquels il a été demandé. */
export function quoteMatches(trip: Trip): boolean {
  const legs = legsOf(trip);
  const q = trip.quote;
  return !!q && q.legs.length === legs.length &&
    (q.asked ?? filtersKey(DEFAULT_FILTERS)) === filtersKey(filtersOf(trip)) &&
    q.legs.every((l, i) => l.from === legs[i].from.city.id && l.to === legs[i].to.city.id && l.date === legs[i].date);
}

/** Repère d'un vol, stable d'un jour à l'autre quand son prix change. */
export const flightId = (o: Offer) =>
  [o.departure, o.arrival, (o.segments ?? []).map((s) => s.flight).join('+') || o.airlines.join('+')].join('|');
export const legKey = (l: { from: number; to: number; date: string }) => `${l.from}-${l.to}-${l.date}`;

/** Le vol retenu pour un trajet : celui choisi s'il est encore proposé, sinon le moins cher. */
export function pickFlight(q: QuoteLeg | undefined, choice: string | undefined):
  { offer: Offer | null; chosen: boolean; lost: boolean } {
  const cheapest = q?.offer ?? null;
  if (!cheapest || !choice || choice === flightId(cheapest)) return { offer: cheapest, chosen: false, lost: false };
  const found = [...(cheapest.options ?? []), ...(cheapest.others ?? [])].find((o) => flightId(o) === choice);
  return found ? { offer: found, chosen: true, lost: false } : { offer: cheapest, chosen: false, lost: true };
}

/** Total avec les vols choisis ; null s'il manque un prix. */
export function chosenTotal(trip: Trip): number | null {
  const q = trip.quote;
  if (!q || q.total === null) return null;
  return q.legs.reduce((n, l) => n + (pickFlight(l, trip.choices?.[legKey(l)]).offer?.price ?? 0), 0);
}

/** Vol choisi pour chaque trajet du voyage (null : celui proposé). */
export const choicesOf = (trip: Trip, legs: Leg[]): (string | null)[] =>
  legs.map((l) => trip.choices?.[legKey({ from: l.from.city.id, to: l.to.city.id, date: l.date })] ?? null);
/** Les choix en un texte, comme le serveur les note pour une alerte ('' sans choix). */
export const choicesKey = (choices: (string | null)[]) => (choices.some(Boolean) ? choices.map((c) => c ?? '').join('|') : '');
