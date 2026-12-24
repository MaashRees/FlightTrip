import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Icon } from '../components/Icon';
import { Picture } from '../components/Picture';
import iceland from '../data/islande.json';
import { emptyGuide, parseGuide, readGuideFile } from '../lib/guide';
import { useShowOnGlobe } from '../lib/scene';
import { saveGuide } from '../lib/store';
import type { Guide, Photo } from '../lib/types';

const cover = iceland.steps[2].places[0].photo as Photo;
const places = iceland.steps.reduce((n, s) => n + s.places.length, 0);

export function GuideNew() {
  const [, go] = useLocation();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  useShowOnGlobe([], false);
  const open = (g: Guide) => {
    try {
      saveGuide(g);
      go(`/carnet/${g.id}`, { replace: true });
    } catch {
      setError('Impossible d’enregistrer : le stockage de ce navigateur est plein ou bloqué.');
    }
  };
  return (
    <main className="panel">
      <Link href="/" className="back"><Icon name="back" />Mes voyages</Link>
      <h1>Nouveau carnet de route</h1>
      <p className="lead">Un voyage jour par jour : lieux à voir, nuits, budget, affaires à prendre. Aucun vol nécessaire, et les dates peuvent attendre.</p>
      {error && <p className="warning" role="alert">{error}</p>}
      <section aria-labelledby="modele">
        <h2 id="modele">Partir d’un modèle</h2>
        <button className="trip model" onClick={() => open(parseGuide(iceland))}>
          <Picture photo={cover} alt="" large />
          <strong>{iceland.name}</strong>
          <span className="muted">{iceland.steps.length} jours en van ou en voiture, {places} lieux à voir</span>
        </button>
      </section>
      <section aria-labelledby="vide">
        <h2 id="vide">Partir de zéro</h2>
        <form className="fields" onSubmit={(e) => { e.preventDefault(); open(emptyGuide(name.trim() || 'Mon carnet')); }}>
          <label>Nom du carnet<input value={name} maxLength={60} placeholder="Un an en Asie" onChange={(e) => setName(e.target.value)} /></label>
          <button className="button">Créer un carnet vide</button>
        </form>
      </section>
      <section aria-labelledby="recu">
        <h2 id="recu">J’ai reçu un carnet</h2>
        <p className="note">Ouvre le fichier envoyé par un ami, ou depuis un autre de tes appareils. <Link href="/aide">Comment partager un carnet ?</Link></p>
        <label className="secondary file">
          <Icon name="book" />Ouvrir un carnet
          <input type="file" accept=".json,application/json" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try { open(await readGuideFile(file)); } catch (err) { setError((err as Error).message); scrollTo(0, 0); }
          }} />
        </label>
      </section>
    </main>
  );
}
