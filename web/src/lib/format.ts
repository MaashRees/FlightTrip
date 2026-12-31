const regions = new Intl.DisplayNames('fr', { type: 'region' });
export const country = (cc: string) => regions.of(cc) ?? cc;

const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const price = (n: number) => euro.format(n);
const cents = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Un montant du budget : avec ses centimes s'il en a (120,50 €), sinon en euros ronds. */
export const money = (n: number) => (Math.abs(n - Math.round(n)) < 0.005 ? price(Math.round(n)) : cents.format(n));

const num = new Intl.NumberFormat('fr-FR');
export const km = (n: number) => `${num.format(Math.round(n))} km`;

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const make = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...o });
  return (iso: string) => f.format(at(iso));
};
export const dayMonth = make({ day: 'numeric', month: 'short' });
export const fullDate = make({ day: 'numeric', month: 'long', year: 'numeric' });

export const duration = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
export const stopsLabel = (n: number) => (n === 0 ? 'Direct' : plural(n, 'escale'));

/** Heure locale d'un horaire Kiwi ('2027-03-01T18:15:00'), sans conversion de fuseau. */
export const clock = (iso: string) => iso.slice(11, 16);
/** Jours entre deux horaires locaux : un vol qui arrive le lendemain donne 1. */
export const dayShift = (from: string, to: string) =>
  Math.round((Date.parse(`${to.slice(0, 10)}T12:00:00Z`) - Date.parse(`${from.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
/** Minutes entre deux horaires locaux du même aéroport (une escale). */
export const minutesBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}Z`) - Date.parse(`${from}Z`)) / 60_000);

const CABINS = { M: 'économique', W: 'économique premium', C: 'affaires', F: 'première' } as const;
const HOURS = { any: '', morning: 'départ le matin', afternoon: 'départ l’après-midi', evening: 'départ le soir' } as const;

/** Les filtres d'un voyage, en une ligne. */
/** Le vol proposé pour chaque trajet, selon le tri choisi. */
export const SORTS = { price: 'le moins cher', quality: 'le meilleur compromis', duration: 'le plus rapide' } as const;

export function filtersText(f: import('./types').Filters): string {
  return [
    (f.sort ?? 'price') !== 'price' && `vol ${SORTS[f.sort!]}`,
    plural(f.adults, 'adulte'),
    f.children && plural(f.children, 'enfant'),
    f.infants && plural(f.infants, 'bébé'),
    f.cabin !== 'M' && `classe ${CABINS[f.cabin]}`,
    f.maxStops === 0 ? 'vols directs' : f.maxStops !== null && `${plural(f.maxStops, 'escale')} au plus`,
    HOURS[f.hours],
    f.maxHours && `${f.maxHours} h de vol au plus`,
    f.cabinBag && 'bagage cabine',
    f.checkedBag && 'bagage en soute',
  ].filter(Boolean).join(', ');
}
