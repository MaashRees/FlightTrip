import { useEffect, useState } from 'react';
import { alertOff, alertOn, alertStatus, type AlertState } from '../lib/api';
import { price } from '../lib/format';
import { currentSubscription, pushSupported, subscribe } from '../lib/push';
import { choicesKey, choicesOf, filtersOf } from '../lib/trip';
import type { Leg, Trip } from '../lib/types';
import { Icon } from './Icon';
import { installed, isApple } from './Install';
import { Link } from 'wouter';
import { isMember, useAccount } from '../lib/account';

/** `signature` : les vols du voyage. `filters` : ses filtres, tels que le serveur les note. */
export function AlertToggle({ trip, legs, signature, filters }: { trip: Trip; legs: Leg[]; signature: string; filters: string }) {
  const [state, setState] = useState<AlertState>({ on: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const me = useAccount();
  const chosen = choicesKey(choicesOf(trip, legs)); // l'alerte suit les vols choisis

  // État réel sur le serveur. Si le voyage a changé depuis, l'alerte suit.
  useEffect(() => {
    let live = true;
    (async () => {
      const sub = await currentSubscription();
      if (!sub) return;
      let s = await alertStatus(sub.endpoint, trip.id);
      if (s.on && (s.legs !== signature || (s.filters ?? '') !== filters || (s.choices ?? '') !== chosen || s.name !== trip.name)) {
        // En cas d'échec, l'alerte reste affichée comme active : on peut toujours la couper
        s = await alertOn(sub, trip.id, trip.name, legs, filtersOf(trip), choicesOf(trip, legs), false).catch(() => s);
      }
      if (live) setState(s);
    })().catch(() => {}); // hors ligne : le bouton reste utilisable plus tard
    return () => { live = false; };
  }, [trip.id, trip.name, signature, filters, chosen]);

  if (!pushSupported()) {
    return isApple && !installed()
      ? <p className="note">Pour être prévenu des baisses de prix, installe d’abord FlightTrip : touche Partager, puis « Sur l’écran d’accueil ».</p>
      : null;
  }
  // Avec les comptes, une nouvelle alerte demande l'essai ou un compte ; une alerte déjà active se coupe toujours
  if (me?.enabled && !isMember(me) && !state.on) {
    return (
      <p className="note">
        Pour être prévenu des baisses de prix, {me.user ? 'crée ton compte : ton essai est terminé.' : 'commence l’essai gratuit de 7 jours.'}{' '}
        <Link href="/compte">{me.user ? 'Créer mon compte' : 'Commencer l’essai'}</Link>
      </p>
    );
  }
  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      if (state.on) {
        const sub = await currentSubscription();
        setState(sub ? await alertOff(sub.endpoint, trip.id) : { on: false });
      } else {
        setState(await alertOn(await subscribe(), trip.id, trip.name, legs, filtersOf(trip), choicesOf(trip, legs), true));
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="alert">
      <button className="secondary" onClick={toggle} disabled={busy}>
        <Icon name="bell" />{busy ? 'Un instant…' : state.on ? 'Couper l’alerte' : 'M’alerter si le prix baisse'}
      </button>
      <p className="note" role="status">
        {error || (state.on && (state.below ? `Alerte active : notification à ${price(state.below)} ou moins.` : 'Alerte active dès que tous les vols auront un prix.'))}
      </p>
    </div>
  );
}
