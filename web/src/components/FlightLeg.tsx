import { clock, dayMonth, dayShift, duration, minutesBetween, price, SORTS, stopsLabel } from '../lib/format';
import { flightId, pickFlight } from '../lib/trip';
import type { Filters, Offer, QuoteLeg } from '../lib/types';

type Sort = NonNullable<Filters['sort']>;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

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

/** Ce qui distingue un autre vol de celui proposé (all[0]). */
function tags(o: Offer, all: Offer[]): string[] {
  const t: string[] = [];
  if (o.price === Math.min(...all.map((x) => x.price)) && o.price < all[0].price) t.push('Le moins cher');
  if (o.duration_min === Math.min(...all.map((x) => x.duration_min)) && o.duration_min <= all[0].duration_min - 30) t.push('Le plus rapide');
  if (o.stops === 0 && all[0].stops > 0) t.push('Direct');
  const dep = all.map((x) => x.departure ?? '').filter(Boolean).sort();
  if (o.departure && o.departure === dep[0]) t.push('Le plus tôt');
  if (o.departure && o.departure === dep.at(-1) && dep.length > 1) t.push('Le plus tard');
  return t;
}

/** Un autre vol possible, avec son écart de prix et le bouton pour le prendre. */
function Option({ a, shown, day, tags: t, onChoose, proposed, sort }:
  { a: Offer; shown: Offer; day: string; tags: string[]; onChoose: (id: string | null) => void; proposed: boolean; sort: Sort }) {
  const diff = a.price - shown.price;
  return (
    <li>
      <div className="option-head">
        {a.departure && a.departure.slice(0, 10) !== day && <span className="flight-date">{dayMonth(a.departure.slice(0, 10))}</span>}
        <Times o={a} />
        <b>{price(a.price)}{diff !== 0 && <small> {diff > 0 ? '+' : '−'}{price(Math.abs(diff))}</small>}</b>
      </div>
      {(proposed || t.length > 0) && <div className="option-tags">{proposed && <span className="tag">{cap(SORTS[sort])}</span>}{t.filter((x) => !proposed || x.toLowerCase() !== SORTS[sort]).map((x) => <span key={x} className="tag">{x}</span>)}</div>}
      <p>
        {duration(a.duration_min)}, {stopsLabel(a.stops).toLowerCase()}{a.from_iata && `, ${a.from_iata} → ${a.to_iata}`}, {a.airlines.join(', ')}{flights(a) && <small> ({flights(a)})</small>}
        {layovers(a).length > 0 && <><br />{layovers(a).join(' ; ')}</>}
        {bags(a) && <><br />{bags(a)}</>}
        {a.url && <><br /><a href={a.url} target="_blank" rel="noreferrer">Voir ce vol sur Kiwi.com</a></>}
      </p>
      <button type="button" className="secondary choose" onClick={() => onChoose(proposed ? null : flightId(a))}>
        {proposed ? `Reprendre ${SORTS[sort]}` : 'Choisir ce vol'}
      </button>
    </li>
  );
}

/** Un vol du voyage : horaires, escales, compagnies, bagages, lien, et les autres vols possibles.
 *  Le vol affiché est celui choisi, s'il y en a un, sinon celui proposé selon le tri (le moins cher par défaut). */
export function FlightLeg({ date, q, choice, onChoose, sort = 'price' }:
  { date: string; q?: QuoteLeg; choice?: string; onChoose: (id: string | null) => void; sort?: Sort }) {
  const cheapest = q?.offer ?? null;
  const { offer: o, chosen, lost } = pickFlight(q, choice);
  const day = o?.departure?.slice(0, 10) ?? date;
  const stops = o ? layovers(o) : [];
  const notShown = (a: Offer) => !o || flightId(a) !== flightId(o);
  const options = cheapest ? [...(chosen ? [cheapest] : []), ...(cheapest.options ?? [])].filter(notShown) : [];
  const others = (cheapest?.others ?? []).filter(notShown);
  const all = cheapest ? [cheapest, ...(cheapest.options ?? []), ...(cheapest.others ?? [])] : [];
  const item = (a: Offer, i: number, t: string[]) =>
    <Option key={i} a={a} shown={o!} day={day} tags={t} onChoose={onChoose} sort={sort} proposed={!!cheapest && flightId(a) === flightId(cheapest)} />;
  return (
    <div className="flight">
      <span className="flight-date">{dayMonth(day)}</span>
      {o ? <Times o={o} /> : null}
      <span>{o ? `${duration(o.duration_min)}, ${stopsLabel(o.stops).toLowerCase()}` : q?.problem === 'none' ? 'Aucun vol trouvé' : q?.problem === 'later' ? 'Pas encore en vente' : q?.problem ? 'Prix indisponible' : 'Vol'}</span>
      {o && <b>{price(o.price)}</b>}
      {o && o.from_iata && (
        <span className="flight-more">
          {chosen && <><span className="tag chosen">Vol choisi</span><br /></>}
          {o.from_iata} → {o.to_iata}, {o.airlines.join(', ')}{flights(o) && <small> ({flights(o)})</small>}
          {stops.length > 0 && <><br />{stops.join(' ; ')}</>}
          {bags(o) && <><br />{bags(o)}</>}
          {day !== date && <em> Rien trouvé le {dayMonth(date)}, voici le {dayMonth(day)}.</em>}
          {lost && <em> Le vol que tu avais choisi n’est plus proposé : voici {SORTS[sort]}.</em>}
          {o.url && <><br /><a href={o.url} target="_blank" rel="noreferrer">Voir ce vol sur Kiwi.com</a></>}
        </span>
      )}
      {o && options.length + others.length > 0 && (
        <details className="options">
          <summary>{options.length + others.length > 1 ? `Voir ${options.length + others.length} autres vols` : 'Voir un autre vol'}</summary>
          <ul>{options.map((a, i) => item(a, i, tags(a, all)))}</ul>
          {others.length > 0 && (
            <details className="more-options">
              <summary>{others.length > 1 ? `Encore ${others.length} vols` : 'Encore un vol'}</summary>
              <ul>{others.map((a, i) => item(a, i, []))}</ul>
            </details>
          )}
        </details>
      )}
    </div>
  );
}
