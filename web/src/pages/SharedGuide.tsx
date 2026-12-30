import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Icon } from '../components/Icon';
import { Picture } from '../components/Picture';
import { fullDate, plural } from '../lib/format';
import { coverOf, daysOf, placesOf } from '../lib/guide';
import { useShowOnGlobe } from '../lib/scene';
import { openShared } from '../lib/share';
import { saveGuide } from '../lib/store';
import type { Guide } from '../lib/types';

/** Carnet reçu par lien : aperçu, puis copie dans les carnets de cet appareil. Aucun compte nécessaire. */
export function SharedGuide({ id }: { id: string }) {
  useShowOnGlobe([], false);
  const [, go] = useLocation();
  const [guide, setGuide] = useState<Guide | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const key = location.hash.slice(1);
    if (!key) { setError('Ce lien est incomplet : demande à son auteur de te le renvoyer en entier.'); return; }
    openShared(id, key).then(setGuide).catch((e) => setError((e as Error).message));
  }, [id]);

  const keep = () => {
    if (!guide) return;
    try {
      saveGuide(guide);
      go(`/carnet/${guide.id}`, { replace: true });
    } catch {
      setError('Impossible d’enregistrer : le stockage de ce navigateur est plein ou bloqué.');
    }
  };
  return (
    <main className="panel">
      <Link href="/" className="back"><Icon name="back" />Mes voyages</Link>
      {error ? <><h1>Carnet indisponible</h1><p className="warning" role="alert">{error}</p></> : !guide ? <p className="lead">Ouverture du carnet…</p> : (
        <>
          <p className="muted">Carnet de route partagé avec toi</p>
          <h1>{guide.name}</h1>
          <Picture photo={coverOf(guide)} alt="" large />
          <p className="lead">
            {plural(daysOf(guide), 'jour')}, {plural(placesOf(guide).length, 'lieu').replace(/lieus$/, 'lieux')}
            {guide.start && <>, à partir du {fullDate(guide.start)}</>}
          </p>
          <ol className="shared-steps">{guide.steps.map((s) => <li key={s.id}>{s.title}</li>)}</ol>
          <button className="button" onClick={keep}><Icon name="book" />Ajouter à mes carnets</button>
          <p className="note">Tu en reçois une copie : tes changements ne modifient pas le carnet de son auteur.</p>
        </>
      )}
    </main>
  );
}
