const regions = new Intl.DisplayNames('fr', { type: 'region' });
export const country = (cc: string) => regions.of(cc) ?? cc;

const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const price = (n: number) => euro.format(n);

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
