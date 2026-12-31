import { Link, useLocation } from 'wouter';
import { Icon } from '../components/Icon';
import { CitySearch } from '../components/CitySearch';
import { Install } from '../components/Install';
import { daysLeft, isMember, useAccount } from '../lib/account';
import { Picture } from '../components/Picture';
import { fullDate, plural, price } from '../lib/format';
import { useShowOnGlobe } from '../lib/scene';
import { coverOf, daysOf, placesOf } from '../lib/guide';
import { useGuides, useTrips } from '../lib/store';
import { chosenTotal, nightsOf, quoteMatches } from '../lib/trip';
import type { City } from '../lib/types';
import { startDraft } from './Planner';

export function Home() {
  const trips = useTrips();
  const guides = useGuides();
  const some = trips.length + guides.length > 0;
  const [, go] = useLocation();
  useShowOnGlobe([], false);
  const begin = (c: City) => { startDraft([c]); go('/nouveau'); };
  const me = useAccount();

  return (
    <main className="panel">
      <h1>{some ? 'Tes voyages' : 'D’où pars-tu ?'}</h1>
      {!some && (
        <>
          <p className="lead">Choisis ta ville de départ, ajoute tes étapes : FlightTrip trouve l’ordre le plus court et suit le prix des vols.</p>
          <CitySearch label="Ville de départ" taken={[]} onPick={begin} />
          <Link href="/carnet/nouveau" className="install"><Icon name="book" /><span><strong>Pas besoin de vol ?</strong><br />Prépare un carnet de route jour par jour, avec les lieux à voir et une carte.</span></Link>
        </>
      )}
      {some && (
        <>
          <ul className="trips">
            {guides.map((g) => (
              <li key={g.id}>
                <Link href={`/carnet/${g.id}`} className="trip">
                  <Picture photo={coverOf(g)} alt="" large />
                  <h2>{g.name}</h2>
                  <p>Carnet de route, {plural(daysOf(g), 'jour')}, {placesOf(g).length > 1 ? `${placesOf(g).length} lieux` : `${placesOf(g).length} lieu`}</p>
                  {g.start && <p className="muted">{fullDate(g.start)}</p>}
                </Link>
              </li>
            ))}
            {trips.map((t) => {
              const cover = t.stops.slice(1).find((s) => s.city.photo) ?? t.stops[0];
              return (
                <li key={t.id}>
                  <Link href={`/voyage/${t.id}`} className="trip">
                    <Picture photo={cover.city.photo} alt="" large />
                    <h2>{t.name}</h2>
                    <p>{t.stops.map((s) => s.city.name.replace(/ \(.*/, '')).join(' · ')}</p>
                    <p className="muted">{fullDate(t.start)}, {plural(nightsOf(t), 'nuit')}</p>
                    {t.quote && chosenTotal(t) !== null && quoteMatches(t) && <p><b>{price(chosenTotal(t)!)}</b>{t.quote.demo && <small> prix fictif</small>}</p>}
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link href="/nouveau" className="button" onClick={() => startDraft([])}>Nouveau voyage en avion</Link>
          <Link href="/carnet/nouveau" className="secondary"><Icon name="book" />Nouveau carnet de route</Link>
        </>
      )}
      <Install />
      {me?.enabled && <AccountCard />}
      <Link href="/aide" className="secondary"><Icon name="help" />Aide et questions fréquentes</Link>
      <footer>{isMember(me)
        ? 'Tes voyages et tes carnets sont enregistrés sur cet appareil et copiés sur le serveur pour la synchronisation.'
        : 'Tes voyages et tes carnets sont enregistrés sur cet appareil.'} Si tu actives une alerte, le serveur garde le nom et les vols du voyage concerné. Villes : GeoNames. Lieux : Wikipédia. Photos : Wikimedia Commons.</footer>
    </main>
  );
}

/** Essai, compte ou rien : une ligne vers la page Compte. */
function AccountCard() {
  const user = useAccount()?.user;
  if (!user) {
    return (
      <Link href="/compte" className="install"><Icon name="sync" /><span><strong>Essai gratuit de 7 jours</strong><br />Tes voyages sur tous tes appareils, le partage des carnets par lien et les alertes de prix.</span></Link>
    );
  }
  if (user.kind === 'trial' && !user.active) {
    return <Link href="/compte" className="install warning"><Icon name="user" /><span><strong>Ton essai est terminé</strong><br />La synchronisation est en pause. Crée ton compte pour la reprendre.</span></Link>;
  }
  return (
    <Link href="/compte" className="secondary"><Icon name="user" />
      {user.kind === 'trial' ? `Essai : encore ${daysLeft(user)} jour${daysLeft(user) > 1 ? 's' : ''}` : 'Mon compte'}
    </Link>
  );
}
