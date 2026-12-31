import { filtersText } from '../lib/format';
import { hasFilters } from '../lib/trip';
import type { Filters } from '../lib/types';
import { Icon } from './Icon';

/** Filtres des vols d'un voyage : voyageurs, classe, escales, heure de départ, durée, bagages. */
export function FlightFilters({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch });
  const number = (v: string) => (v === '' ? null : Number(v));
  return (
    <details className="filters" open={hasFilters(value)}>
      <summary>
        <span><strong>Filtres des vols</strong><small>{hasFilters(value) ? filtersText(value) : 'Aucun : le moins cher, à toute heure'}</small></span>
      </summary>
      <div className="fields">
        <div className="filter-row">
          <span id="voyageurs">Voyageurs</span>
          <div className="stepper" role="group" aria-labelledby="voyageurs">
            <button type="button" className="ghost" aria-label="Un voyageur de moins" disabled={value.adults <= 1} onClick={() => set({ adults: value.adults - 1 })}><Icon name="minus" /></button>
            <span aria-live="polite">{value.adults}<small> {value.adults > 1 ? 'adultes' : 'adulte'}</small></span>
            <button type="button" className="ghost" aria-label="Un voyageur de plus" disabled={value.adults >= 9} onClick={() => set({ adults: value.adults + 1 })}><Icon name="plus" /></button>
          </div>
        </div>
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
      <p className="note">Les filtres valent pour tous les vols du voyage. Avec plusieurs voyageurs ou des bagages, les prix affichés sont ceux du groupe, bagages compris.</p>
    </details>
  );
}
