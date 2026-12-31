import type { Filters, Leg, Trip } from './types';

export const DEFAULT_FILTERS: Filters = {
  adults: 1, cabin: 'M', maxStops: null, hours: 'any', maxHours: null, cabinBag: false, checkedBag: false,
};
export const filtersOf = (trip: Pick<Trip, 'filters'>): Filters => ({ ...DEFAULT_FILTERS, ...trip.filters });
/** Texte stable des filtres, pour savoir si un prix enregistré leur correspond. */
export const filtersKey = (f: Filters) =>
  JSON.stringify([f.adults, f.cabin, f.maxStops, f.hours, f.maxHours, f.cabinBag, f.checkedBag]);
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
