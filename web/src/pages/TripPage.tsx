import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { AlertToggle } from '../components/AlertToggle';
import { Credit } from '../components/Credit';
import { Icon } from '../components/Icon';
import { Picture } from '../components/Picture';
import { PriceChart } from '../components/PriceChart';
import { fetchQuote, photoCredits } from '../lib/api';
import { FlightLeg } from '../components/FlightLeg';
import { country, dayMonth, filtersText, SORTS, fullDate, km, plural, price } from '../lib/format';
import { distanceKm } from '../lib/geo';
import { setScene, useScene, useShowOnGlobe } from '../lib/scene';
import { fromTrip } from '../lib/guide';
import { deleteTrip, patchTrip, saveGuide, useTrips } from '../lib/store';
import { addDays, choicesKey, choicesOf, filtersKey, filtersOf, hasFilters, legKey, peopleOf, legsOf, nightsOf, pickFlight, quoteMatches, today } from '../lib/trip';
import { dropAlert } from '../lib/push';
import type { Trip } from '../lib/types';

export function TripPage({ id }: { id: string }) {
  const trip = useTrips().find((t) => t.id === id);
  if (!trip) return <main className="panel"><h1>Voyage introuvable</h1><p className="lead">Il a été supprimé, ou créé sur un autre appareil.</p><Link href="/" className="button">Voir mes voyages</Link></main>;
  return <Details trip={trip} />;
}

function Details({ trip }: { trip: Trip }) {
  const [, go] = useLocation();
  const { flying } = useScene();
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const legs = legsOf(trip);
  const quote = quoteMatches(trip) ? trip.quote : undefined;
  const past = trip.start < today();
  const signature = legs.map((l) => `${l.from.city.id}-${l.to.city.id}-${l.date}`).join();
  const filters = filtersOf(trip);
  const asked = filtersKey(filters);
  const choices = choicesOf(trip, legs);
  const chosen = choicesKey(choices);
  useShowOnGlobe(trip.stops.map((s) => s.city), trip.roundTrip);

  useEffect(() => {
    let live = true;
    setError('');
    fetchQuote(legs, filters, choices).then((quote) => live && patchTrip(trip.id, { quote }, false)).catch((e) => live && setError(e.message));
    const files = trip.stops.flatMap((s) => (s.city.photo ? [s.city.photo.file] : []));
    if (files.some((f) => !trip.credits?.[f])) {
      photoCredits(files).then((credits) => patchTrip(trip.id, { credits: { ...trip.credits, ...credits } }, false));
    }
    return () => { live = false; };
  }, [trip.id, signature, asked, chosen]);

  const history = quote?.history ?? [];
  const low = history.length > 1 ? history.reduce((a, b) => (b.total < a.total ? b : a)) : undefined;
  const totalKm = legs.reduce((n, l) => n + distanceKm(l.from.city, l.to.city), 0);
  const missing = quote?.legs.filter((l) => !l.offer) ?? [];
  const picked = quote?.legs.map((l) => pickFlight(l, trip.choices?.[legKey(l)])) ?? [];
  const known = picked.reduce((n, p) => n + (p.offer?.price ?? 0), 0);
  const anyChosen = picked.some((p) => p.chosen);
  const choose = (l: { from: number; to: number; date: string }, id: string | null) => {
    const choices = { ...trip.choices };
    if (id) choices[legKey(l)] = id; else delete choices[legKey(l)];
    patchTrip(trip.id, { choices });
  };
  const end = addDays(trip.start, nightsOf(trip));
  const seen = history.at(-1)?.date;

  return (
    <main className="panel">
      <Link href="/" className="back"><Icon name="back" />Mes voyages</Link>
      <h1>{trip.name}</h1>
      <p className="lead">Du {dayMonth(trip.start)} au {fullDate(end)}, {plural(nightsOf(trip), 'nuit')}, {km(totalKm)}</p>
      <button className="button" disabled={flying} onClick={() => { setScene({ flying: true }); scrollTo(0, 0); }}>
        <Icon name="play" />Survoler le voyage
      </button>
      {past && <p className="warning">La date de départ est passée. Modifie le voyage pour choisir une nouvelle date.</p>}

      <section aria-labelledby="prix">
        <h2 id="prix">Prix des vols</h2>
        <p className="note filters-line">
          {hasFilters(filters) ? `Filtres : ${filtersText(filters)}.` : 'Sans filtre : le vol le moins cher de chaque jour.'}{' '}
          <Link href={`/voyage/${trip.id}/modifier`}>{hasFilters(filters) ? 'Changer les filtres' : 'Ajouter des filtres'}</Link>
        </p>
        {quote ? (
          <>
            {quote.demo && <p className="demo"><b>Prix fictifs.</b> Ils servent à essayer l’application : ne réserve rien d’après ces montants.</p>}
            {missing.length < legs.length && (
              <p className="total">{price(known)}<small>{peopleOf(filters) > 1 ? `pour ${peopleOf(filters)} voyageurs` : 'par personne'}, {missing.length ? `${legs.length - missing.length} vols sur ${legs.length}` : plural(legs.length, 'vol')}</small></p>
            )}
            {anyChosen && <p className="note">Total avec les vols que tu as choisis. La courbe et l’alerte les suivent aussi, tant qu’ils sont proposés.</p>}
            {missing.length > 0 && <p className="warning">{missing.some((l) => l.problem === 'error')
              ? 'Kiwi.com n’a pas répondu pour tous les vols. Rouvre ce voyage dans quelques minutes.'
              : missing.every((l) => l.problem === 'later')
                ? 'Les vols à plus d’un an ne sont pas encore en vente : leur prix apparaîtra plus tard.'
                : 'Certains vols n’ont pas été trouvés : le total est incomplet. Essaie une autre date.'}</p>}
            {low ? (
              <>
                <PriceChart data={history} />
                <p className="note">
                  {quote.total !== null && (low.total < quote.total
                    ? `Au plus bas le ${dayMonth(low.date)} : ${price(quote.total - low.total)} de moins qu’aujourd’hui.`
                    : 'C’est le prix le plus bas depuis le début du suivi.')}
                  {seen && seen < today() && ` Dernier relevé le ${dayMonth(seen)}.`}
                </p>
              </>
            ) : quote.total !== null && <p className="note">Le suivi commence aujourd’hui : la courbe apparaîtra dès demain.</p>}
            {!quote.demo && !past && <AlertToggle trip={trip} legs={legs} signature={signature} filters={quote.filters ?? ''} />}
            {!quote.demo && <p className="note">{(filters.sort ?? 'price') === 'price' ? 'Prix les plus bas trouvés' : `Vol ${SORTS[filters.sort!]} trouvé`} sur Kiwi.com {peopleOf(filters) > 1 ? `pour ${peopleOf(filters)} voyageurs` : 'pour un adulte'}{filters.cabinBag || filters.checkedBag ? ', bagages demandés compris' : ''}.{!filters.cabinBag && quote.legs.some((l) => l.offer && !l.offer.cabin_bag) && ' Certains ne comprennent qu’un petit sac, sans bagage cabine.'} Horaires en heure locale. Vérifie toujours le prix avant de réserver.</p>}
          </>
        ) : !error && <p className="note">Recherche des vols, quelques secondes…</p>}
        {error && <p className="note" role="status">{error}{quote && ' Les derniers prix connus sont affichés.'}{/essai gratuit/.test(error) && <> <Link href="/compte">Commencer l’essai</Link></>}</p>}
      </section>

      <section aria-labelledby="etapes">
        <h2 id="etapes">Étapes</h2>
        <ol className="timeline">
          <li className="flight origin"><Icon name="play" /><div><strong>Départ de {trip.stops[0].city.name}</strong></div></li>
          {legs.map((l, i) => {
            const back = trip.roundTrip && i === legs.length - 1;
            return (
              <li key={i}>
                <FlightLeg date={l.date} q={quote?.legs[i]} choice={quote?.legs[i] && trip.choices?.[legKey(quote.legs[i])]} onChoose={(id) => quote?.legs[i] && choose(quote.legs[i], id)} sort={filters.sort} />
                {back ? <p className="return">Retour à <strong>{l.to.city.name}</strong></p> : (
                  <article className="city">
                    {l.to.city.photo && <Picture photo={l.to.city.photo} alt={`Vue de ${l.to.city.name}`} large />}
                    <h3>{l.to.city.name}<small>{country(l.to.city.cc)}</small></h3>
                    <p>{plural(l.to.nights, 'nuit')}, du {dayMonth(l.date)} au {dayMonth(addDays(l.date, l.to.nights))}</p>
                    {l.to.city.photo && <Credit photo={l.to.city.photo} text={trip.credits?.[l.to.city.photo.file]} />}
                  </article>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="actions">
        <Link href={`/voyage/${trip.id}/modifier`} className="secondary"><Icon name="edit" />Modifier</Link>
        <button className="secondary" onClick={() => {
          const guide = fromTrip(trip);
          try { saveGuide(guide); go(`/carnet/${guide.id}`); } catch { setError('Impossible d’enregistrer : le stockage de ce navigateur est plein ou bloqué.'); }
        }}><Icon name="book" />Créer le carnet de route</button>
        {confirming
          ? <><button className="danger" onClick={() => { dropAlert(trip.id); deleteTrip(trip.id); go('/'); }}>Supprimer définitivement</button><button className="secondary" onClick={() => setConfirming(false)}>Garder</button></>
          : <button className="secondary" onClick={() => setConfirming(true)}><Icon name="trash" />Supprimer</button>}
      </div>
    </main>
  );
}
