import { filtersText } from '../lib/format';
import { hasFilters } from '../lib/trip';
import type { Filters } from '../lib/types';
import { Icon } from './Icon';

/** Filtres des vols d'un voyage : vol proposé, voyageurs, classe, escales, heure de départ, durée, bagages. */
export function FlightFilters({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch });
  const number = (v: string) => (v === '' ? null : Number(v));
  return (
    <details className="filters" open={hasFilters(value)}>
      <summary>
        <span><strong>Filtres des vols</strong><small>{hasFilters(value) ? filtersText(value) : 'Aucun : le moins cher, à toute heure'}</small></span>
      </summary>
      <div className="fields">
        <label>Vol proposé pour chaque trajet
          <select value={value.sort ?? 'price'} onChange={(e) => set({ sort: e.target.value as Filters['sort'] })}>
            <option value="price">Le moins cher</option>
            <option value="quality">Le meilleur compromis prix et durée</option>
            <option value="duration">Le plus rapide</option>
          </select>
        </label>
        <Counter label="Adultes" hint="12 ans et plus" one="adulte" many="adultes" value={value.adults} min={1} max={9 - (value.children ?? 0)}
          onChange={(adults) => set({ adults, infants: Math.min(value.infants ?? 0, adults) })} />
        <Counter label="Enfants" hint="2 à 11 ans" one="enfant" many="enfants" value={value.children ?? 0} min={0} max={9 - value.adults}
          onChange={(children) => set({ children })} />
        <Counter label="Bébés" hint="moins de 2 ans, sur les genoux" one="bébé" many="bébés" value={value.infants ?? 0} min={0} max={Math.min(4, value.adults)}
          onChange={(infants) => set({ infants })} />
        <label>Classe
          <select value={value.cabin} onChange={(e) => set({ cabin: e.target.value as Filters['cabin'] })}>
            <option value="M">Économique</option>
            <option value="W">Économique premium</option>
            <option value="C">Affaires</option>
            <option value="F">Première</option>
          </select>
        </label>
        <label>Escales
          <select value={value.maxStops ?? ''} onChange={(e) => set({ maxStops: number(e.target.value) })}>
            <option value="">Peu importe</option>
            <option value="0">Vols directs seulement</option>
            <option value="1">1 escale au plus</option>
            <option value="2">2 escales au plus</option>
          </select>
        </label>
        <label>Heure de départ
          <select value={value.hours} onChange={(e) => set({ hours: e.target.value as Filters['hours'] })}>
            <option value="any">Peu importe</option>
            <option value="morning">Le matin (5 h – 12 h)</option>
            <option value="afternoon">L’après-midi (12 h – 18 h)</option>
            <option value="evening">Le soir (après 18 h)</option>
          </select>
        </label>
        <label>Durée de chaque vol
          <select value={value.maxHours ?? ''} onChange={(e) => set({ maxHours: number(e.target.value) })}>
            <option value="">Peu importe</option>
            {[3, 6, 12, 18, 24].map((h) => <option key={h} value={h}>{h} h au plus</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={value.cabinBag} onChange={(e) => set({ cabinBag: e.target.checked })} />Bagage cabine compris</label>
        <label className="check"><input type="checkbox" checked={value.checkedBag} onChange={(e) => set({ checkedBag: e.target.checked })} />Bagage en soute compris</label>
      </div>
      <p className="note">Les filtres valent pour tous les vols du voyage. Avec plusieurs voyageurs ou des bagages, les prix affichés sont ceux du groupe, bagages compris. Le meilleur compromis compte 15 € par heure de voyage en moins et par voyageur : un vol un peu plus cher mais bien plus court passe devant.</p>
    </details>
  );
}

/** Un nombre de voyageurs, avec ses boutons − et +. */
function Counter({ label, hint, one, many, value, min, max, onChange }:
  { label: string; hint: string; one: string; many: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const id = `nb-${one}`;
  return (
    <div className="filter-row">
      <span id={id}>{label}<small> {hint}</small></span>
      <div className="stepper" role="group" aria-labelledby={id}>
        <button type="button" className="ghost" aria-label={`Un ${one} de moins`} disabled={value <= min} onClick={() => onChange(value - 1)}><Icon name="minus" /></button>
        <span aria-live="polite">{value}<small> {value > 1 ? many : one}</small></span>
        <button type="button" className="ghost" aria-label={`Un ${one} de plus`} disabled={value >= max} onClick={() => onChange(value + 1)}><Icon name="plus" /></button>
      </div>
    </div>
  );
}
