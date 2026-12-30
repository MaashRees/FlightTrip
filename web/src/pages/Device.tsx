import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Icon } from '../components/Icon';
import { joined, useAccount } from '../lib/account';
import { joinDevice } from '../lib/api';
import { useShowOnGlobe } from '../lib/scene';

/** Ouverture du lien « Ajouter un appareil ». Rien ne se fait sans un clic : un lien piégé
 *  pourrait sinon copier les voyages de cet appareil dans le compte de quelqu'un d'autre. */
export function Device() {
  useShowOnGlobe([], false);
  const [, go] = useLocation();
  const me = useAccount();
  const [code] = useState(() => {
    const found = location.hash.slice(1);
    if (found) history.replaceState(null, '', location.pathname); // le code ne reste pas dans l'historique
    return found;
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const join = async () => {
    setBusy(true);
    setError('');
    try {
      await joined(await joinDevice(code));
      go('/compte', { replace: true });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <main className="panel">
      <Link href="/" className="back"><Icon name="back" />Mes voyages</Link>
      <h1>Ajouter cet appareil</h1>
      {!code ? <p className="lead">Ce lien est incomplet. Crée un nouveau lien depuis la page Compte de ton autre appareil.</p> : (
        <>
          <p className="lead">Cet appareil va rejoindre ton essai ou ton compte FlightTrip. Les voyages et les carnets des deux appareils seront réunis.</p>
          <p className="warning">Continue seulement si tu as créé ce lien toi-même, sur un de tes appareils. Tout ce que contient cet appareil sera copié dans le compte du lien.</p>
          {me?.user && <p className="note">Cet appareil est déjà relié à un essai ou un compte : il passera sur celui du lien.</p>}
          {error && <p className="warning" role="alert">{error}</p>}
          <button className="button" disabled={busy} onClick={join}>{busy ? 'Un instant…' : 'Relier cet appareil'}</button>
          <Link href="/" className="secondary">Annuler</Link>
        </>
      )}
    </main>
  );
}
