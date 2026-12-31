import { clock, dayMonth, dayShift, duration, minutesBetween, price, stopsLabel } from '../lib/format';
import type { Offer, QuoteLeg } from '../lib/types';

/** Heures de départ et d'arrivée, avec « +1 » quand le vol arrive le lendemain. */
function Times({ o }: { o: Offer }) {
  if (!o.departure || !o.arrival) return null;
  const shift = dayShift(o.departure, o.arrival);
  return (
    <span className="flight-times">
      {clock(o.departure)} → {clock(o.arrival)}{shift > 0 && <sup title={`Arrivée ${shift > 1 ? `${shift} jours` : 'le lendemain'}`}>+{shift}</sup>}
    </span>
  );
}

/** Où et combien de temps on attend entre deux avions. */
function layovers(o: Offer): string[] {
  const s = o.segments ?? [];
  return s.slice(1).flatMap((next, i) => {
    const prev = s[i];
    if (!prev.arrival || !next.departure) return [];
    const wait = minutesBetween(prev.arrival, next.departure);
    const where = prev.to === next.from ? next.from : `${prev.to} puis ${next.from}`;
    return [`escale à ${where}, ${duration(wait)}${wait >= 6 * 60 && dayShift(prev.arrival, next.departure) > 0 ? ' (nuit)' : ''}`];
  });
}

function bags(o: Offer): string | null {
  if (!o.bags) return o.cabin_bag ? 'Bagage cabine compris' : null;
  const { cabin, checked } = o.bags;
  if (checked) return cabin ? 'Bagage cabine et soute compris' : 'Bagage en soute compris';
  return cabin ? 'Bagage cabine compris' : 'Petit sac seulement, sans bagage cabine';
}

const flights = (o: Offer) => (o.segments ?? []).map((s) => s.flight).filter(Boolean).join(', ');

/** Ce qui distingue un autre vol du moins cher. */
function tags(o: Offer, all: Offer[]): string[] {
  const t: string[] = [];
  if (o.duration_min === Math.min(...all.map((x) => x.duration_min)) && o.duration_min <= all[0].duration_min - 30) t.push('Le plus rapide');
  if (o.stops === 0 && all[0].stops > 0) t.push('Direct');
  const dep = all.map((x) => x.departure ?? '').filter(Boolean).sort();
  if (o.departure && o.departure === dep[0]) t.push('Le plus tôt');
  if (o.departure && o.departure === dep.at(-1) && dep.length > 1) t.push('Le plus tard');
  return t;
}

/** Un vol du voyage : horaires, escales, compagnies, bagages, lien, et les autres vols possibles. */
export function FlightLeg({ date, q }: { date: string; q?: QuoteLeg }) {
  const o = q?.offer;
  const day = o?.departure?.slice(0, 10) ?? date;
  const options = o?.options ?? [];
  const stops = o ? layovers(o) : [];
  return (
    <div className="flight">
      <span className="flight-date">{dayMonth(day)}</span>
      {o ? <Times o={o} /> : null}
      <span>{o ? `${duration(o.duration_min)}, ${stopsLabel(o.stops).toLowerCase()}` : q?.problem === 'none' ? 'Aucun vol trouvé' : q?.problem === 'later' ? 'Pas encore en vente' : q?.problem ? 'Prix indisponible' : 'Vol'}</span>
      {o && <b>{price(o.price)}</b>}
      {o && o.from_iata && (
        <span className="flight-more">
          {o.from_iata} → {o.to_iata}, {o.airlines.join(', ')}{flights(o) && <small> ({flights(o)})</small>}
          {stops.length > 0 && <><br />{stops.join(' ; ')}</>}
          {bags(o) && <><br />{bags(o)}</>}
          {day !== date && <em> Rien trouvé le {dayMonth(date)}, voici le {dayMonth(day)}.</em>}
          {o.url && <><br /><a href={o.url} target="_blank" rel="noreferrer">Voir ce vol sur Kiwi.com</a></>}
        </span>
      )}
      {o && options.length > 0 && (
        <details className="options">
          <summary>{options.length > 1 ? `Voir ${options.length} autres vols` : 'Voir un autre vol'}</summary>
          <ul>
            {options.map((a, i) => (
              <li key={i}>
                <div className="option-head">
                  {a.departure && a.departure.slice(0, 10) !== day && <span className="flight-date">{dayMonth(a.departure.slice(0, 10))}</span>}
                  <Times o={a} />
                  <b>{price(a.price)}{a.price > o.price && <small> +{price(a.price - o.price)}</small>}</b>
                </div>
                <div className="option-tags">{tags(a, [o, ...options]).map((t) => <span key={t} className="tag">{t}</span>)}</div>
                <p>
                  {duration(a.duration_min)}, {stopsLabel(a.stops).toLowerCase()}{a.from_iata && `, ${a.from_iata} → ${a.to_iata}`}, {a.airlines.join(', ')}
                  {layovers(a).length > 0 && <><br />{layovers(a).join(' ; ')}</>}
                  {bags(a) && <><br />{bags(a)}</>}
                  {a.url && <><br /><a href={a.url} target="_blank" rel="noreferrer">Voir ce vol sur Kiwi.com</a></>}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
