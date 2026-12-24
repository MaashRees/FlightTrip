import { Link, useLocation } from 'wouter';
import { CitySearch } from '../components/CitySearch';
import { Install } from '../components/Install';
import { Picture } from '../components/Picture';
import { fullDate, plural, price } from '../lib/format';
import { useShowOnGlobe } from '../lib/scene';
import { useTrips } from '../lib/store';
import { nightsOf, quoteMatches } from '../lib/trip';
import type { City } from '../lib/types';
import { startDraft } from './Planner';

export function Home() {
  const trips = useTrips();
  const [, go] = useLocation();
  useShowOnGlobe([], false);
  const begin = (c: City) => { startDraft([c]); go('/nouveau'); };

  return (
    <main className="panel">
      <h1>{trips.length ? 'Tes voyages' : 'D’où pars-tu ?'}</h1>
      {!trips.length && (
        <>
          <p className="lead">Choisis ta ville de départ, ajoute tes étapes : FlightTrip trouve l’ordre le plus court et suit le prix des vols.</p>
          <CitySearch label="Ville de départ" taken={[]} onPick={begin} />
        </>
      )}
      {trips.length > 0 && (
        <>
          <ul className="trips">
            {trips.map((t) => {
              const cover = t.stops.slice(1).find((s) => s.city.photo) ?? t.stops[0];
              return (
                <li key={t.id}>
                  <Link href={`/voyage/${t.id}`} className="trip">
                    <Picture photo={cover.city.photo} alt="" large />
                    <h2>{t.name}</h2>
                    <p>{t.stops.map((s) => s.city.name.replace(/ \(.*/, '')).join(' · ')}</p>
                    <p className="muted">{fullDate(t.start)}, {plural(nightsOf(t), 'nuit')}</p>
                    {t.quote && t.quote.total !== null && quoteMatches(t) && <p><b>{price(t.quote.total)}</b>{t.quote.demo && <small> prix fictif</small>}</p>}
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link href="/nouveau" className="button" onClick={() => startDraft([])}>Nouveau voyage</Link>
        </>
      )}
      <Install />
      <footer>Tes voyages sont enregistrés sur cet appareil. Si tu actives une alerte, le serveur garde le nom et les vols du voyage concerné. Villes : GeoNames. Photos : Wikimedia Commons.</footer>
    </main>
  );
}
