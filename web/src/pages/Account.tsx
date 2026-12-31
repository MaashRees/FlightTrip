import { useState } from 'react';
import { Link } from 'wouter';
import { Icon } from '../components/Icon';
import { beginTrial, daysLeft, deleteAccount, refreshAccount, signIn, signOut, syncNow, Unsynced, useAccount, useAccountUnreachable, useSync } from '../lib/account';
import { deviceCode } from '../lib/api';
import { fullDate } from '../lib/format';
import { useShowOnGlobe } from '../lib/scene';

const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

export function Account() {
  useShowOnGlobe([], false);
  const me = useAccount();
  const unreachable = useAccountUnreachable();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const connexion = new URLSearchParams(location.search).get('connexion');
  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  const user = me?.user;
  return (
    <main className="panel">
      <Link href="/" className="back"><Icon name="back" />Mes voyages</Link>
      <h1>{user?.kind === 'account' ? 'Mon compte' : user ? 'Essai gratuit' : 'Compte'}</h1>
      {connexion === 'echec' && <p className="warning" role="alert">La connexion n’a pas abouti. Réessaie dans un instant.</p>}
      {connexion === 'trop' && <p className="warning" role="alert">Trop de tentatives de connexion depuis cette connexion internet. Réessaie dans quelques minutes.</p>}
      {error && <p className="warning" role="alert">{error}</p>}

      {!me && !unreachable && <p className="lead">Chargement…</p>}
      {!me && unreachable && (
        <>
          <p className="lead">
            {navigator.onLine
              ? 'Le serveur ne répond pas pour l’instant : la page Compte en a besoin.'
              : 'Pas de connexion internet : la page Compte en a besoin.'}
            {' '}Tes voyages et tes carnets restent sur cet appareil.
          </p>
          <button className="secondary" onClick={() => refreshAccount()}>Réessayer</button>
        </>
      )}
      {me && !me.enabled && <p className="lead">Les comptes ne sont pas activés sur ce serveur. Tout marche sans compte, sur cet appareil.</p>}

      {me?.enabled && !user && (
        <>
          <p className="lead">Sans compte, tout marche sur cet appareil. L’essai gratuit de 7 jours, puis un compte, ajoutent :</p>
          <ul className="perks">
            <li>tes voyages et carnets sur tous tes appareils ;</li>
            <li>le partage d’un carnet par lien ;</li>
            <li>les alertes quand le prix d’un voyage baisse ;</li>
            <li>plus de recherches de prix chaque jour.</li>
          </ul>
          <button className="button" disabled={busy} onClick={run(beginTrial)}>Commencer l’essai gratuit</button>
          <p className="note">L’essai commence d’un clic, sans e-mail. Pour le garder au-delà de 7 jours, crée ton compte avec Google ou ton e-mail.</p>
          <button className="secondary" onClick={() => signIn('/compte')}><Icon name="user" />J’ai déjà un compte : me connecter</button>
        </>
      )}

      {user?.kind === 'trial' && (user.active ? (
        <p className="lead">Encore {daysLeft(user)} jour{daysLeft(user) > 1 ? 's' : ''} d’essai, jusqu’au {fullDate(isoDay(user.trial_ends_at!))}. Crée ton compte pour tout garder ensuite.</p>
      ) : (
        <p className="warning">Ton essai est terminé : synchronisation, liens de partage et alertes sont en pause. Tes voyages restent sur cet appareil. Crée ton compte pour tout reprendre ; sans compte, les copies du serveur seront effacées le {fullDate(isoDay(user.deleted_at!))}.</p>
      ))}
      {user?.kind === 'trial' && (
        <button className="button" onClick={() => signIn('/compte')}><Icon name="user" />Créer mon compte</button>
      )}
      {user?.kind === 'account' && <p className="lead">{user.email ? <>Connecté avec <b>{user.email}</b>.</> : 'Connecté.'} Tes voyages et tes carnets sont synchronisés sur tous tes appareils.</p>}

      {user?.active && <SyncLine />}
      {user?.active && <AddDevice />}

      {user && (
        <section aria-labelledby="quitter" className="part">
          <h2 id="quitter">{user.kind === 'account' ? 'Se déconnecter ou partir' : 'Quitter l’essai'}</h2>
          {user.kind === 'account' && <SignOut />}
          <DeleteAccount kind={user.kind} busy={busy} onDelete={run(deleteAccount)} />
          {user.kind === 'account' && <p className="note">Se déconnecter retire tes voyages et tes carnets de cet appareil : ils restent dans ton compte et reviennent quand tu te reconnectes. Supprimer le compte les laisse sur cet appareil.</p>}
          {user.kind === 'trial' && <p className="note">Tes voyages et tes carnets restent sur cet appareil.</p>}
        </section>
      )}
    </main>
  );
}

function SyncLine() {
  const sync = useSync();
  const time = sync.at ? new Date(sync.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <div className="sync-line">
      <p className="note" role="status">
        {sync.state === 'syncing' ? 'Synchronisation…'
          : sync.state === 'error' ? `Synchronisation impossible : ${sync.message}`
          : time ? `Synchronisé à ${time}.${sync.message ? ` ${sync.message}` : ''}` : 'Pas encore synchronisé.'}
      </p>
      <button className="secondary" onClick={() => syncNow()} disabled={sync.state === 'syncing'}><Icon name="sync" />Synchroniser</button>
    </div>
  );
}

function SignOut() {
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState('');
  const [error, setError] = useState('');
  const go = (force: boolean) => async () => {
    setBusy(true);
    setError('');
    try {
      await signOut(force);
    } catch (e) {
      if (e instanceof Unsynced) setLeft(e.message);
      else setError((e as Error).message);
      setBusy(false);
    }
  };
  if (left) {
    return (
      <div className="edit">
        <p>{left} Si tu te déconnectes maintenant, ce qui n’a pas été envoyé sera perdu : la déconnexion retire tes voyages et tes carnets de cet appareil.</p>
        <div className="actions">
          <button className="danger" disabled={busy} onClick={go(true)}>Me déconnecter quand même</button>
          <button className="secondary" onClick={() => setLeft('')}>Rester connecté</button>
        </div>
      </div>
    );
  }
  return (
    <>
      {error && <p className="warning" role="alert">{error}</p>}
      <button className="secondary" disabled={busy} onClick={go(false)}>{busy ? 'Un instant…' : 'Me déconnecter de cet appareil'}</button>
    </>
  );
}

function AddDevice() {
  const [link, setLink] = useState<{ url: string; until: number } | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const make = async () => {
    setError('');
    try {
      const { code, expires_at } = await deviceCode();
      setLink({ url: `${location.origin}/appareil#${code}`, until: expires_at * 1000 });
    } catch (e) { setError((e as Error).message); }
  };
  const send = async () => {
    if (!link) return;
    if (navigator.share) {
      try { return await navigator.share({ title: 'FlightTrip', url: link.url }); } catch { /* annulé */ }
    }
    await navigator.clipboard?.writeText(link.url);
    setCopied(true);
  };
  return (
    <section aria-labelledby="appareil" className="part">
      <h2 id="appareil">Ajouter un appareil</h2>
      <p className="note">Ouvre ce lien sur ton autre appareil (téléphone, ordinateur). Il marche une seule fois, pendant 10 minutes. Ne l’envoie qu’à toi-même : il donne accès à tes voyages.</p>
      {error && <p className="warning" role="alert">{error}</p>}
      {link ? (
        <>
          <input className="link-field" readOnly value={link.url} aria-label="Lien pour ajouter un appareil" onFocus={(e) => e.target.select()} />
          <button className="secondary" onClick={send}><Icon name="share" />{copied ? 'Lien copié' : 'Envoyer ou copier le lien'}</button>
        </>
      ) : <button className="secondary" onClick={make}><Icon name="phone" />Créer le lien</button>}
    </section>
  );
}

function DeleteAccount({ kind, busy, onDelete }: { kind: 'trial' | 'account'; busy: boolean; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return <button className="secondary" onClick={() => setConfirming(true)}><Icon name="trash" />{kind === 'account' ? 'Supprimer mon compte' : 'Arrêter l’essai'}</button>;
  }
  return (
    <div className="edit">
      <p>Le serveur efface tout ce qu’il garde : copies de tes voyages et carnets, liens de partage, alertes. Rien ne pourra être récupéré.</p>
      <div className="actions">
        <button className="danger" disabled={busy} onClick={onDelete}>Tout effacer</button>
        <button className="secondary" onClick={() => setConfirming(false)}>Garder</button>
      </div>
    </div>
  );
}
