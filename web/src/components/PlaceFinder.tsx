import { useEffect, useId, useState } from 'react';
import { km } from '../lib/format';
import { newId } from '../lib/guide';
import { nearby, searchPlaces, type Found } from '../lib/wiki';
import type { Place } from '../lib/types';
import { Icon } from './Icon';
import { Picture } from './Picture';

const RADII = [10, 30, 80];

/** Trouver un lieu par son nom, ou explorer ce qu'il y a autour de l'étape. */
export function PlaceFinder({ around, taken, onAdd }: {
  around: { name: string; lat: number; lng: number } | null; taken: string[]; onAdd: (p: Place) => void;
}) {
  const id = useId();
  const [q, setQ] = useState('');
  const [radius, setRadius] = useState(0); // 0 : pas d'exploration en cours
  const [found, setFound] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(12);
  const text = q.trim();
  const exploring = text.length < 3 && radius > 0 && !!around;
  const key = text.length >= 3 ? text : exploring ? `${radius}:${around!.lat}:${around!.lng}` : '';

  useEffect(() => {
    setError(''); setFound(null); setShown(12); setBusy(!!key);
    if (!key) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      (exploring ? nearby(around!, radius, ctl.signal) : searchPlaces(text, ctl.signal))
        .then(setFound).catch((e) => { if (e.name !== 'AbortError') setError(e.message); })
        .finally(() => { if (!ctl.signal.aborted) setBusy(false); });
    }, exploring ? 0 : 450);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [key]);

  const add = (f: Found) => onAdd({ id: newId(), name: f.name, lat: f.lat, lng: f.lng, note: f.about && f.about[0].toUpperCase() + f.about.slice(1), photo: f.photo, link: f.link });

  return (
    <div className="search finder">
      <label htmlFor={id}>Ajouter un lieu</label>
      <div className="search-box">
        <Icon name="search" />
        <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cascade, musée, camping…" autoComplete="off" enterKeyHint="search" maxLength={100} />
        {q && <button type="button" className="ghost" aria-label="Effacer la recherche" onClick={() => setQ('')}><Icon name="close" /></button>}
      </div>
      {around && text.length < 3 && (
        <div className="chips" role="group" aria-label={`Explorer autour de ${around.name}`}>
          <span><Icon name="compass" />Autour de {around.name}</span>
          {RADII.map((r) => <button key={r} aria-pressed={radius === r} onClick={() => setRadius(radius === r ? 0 : r)}>{r} km</button>)}
        </div>
      )}
      <p role="status" className="note">
        {error || (busy ? 'Recherche des lieux…' : found?.length === 0 ? (exploring ? 'Rien de connu dans ce rayon. Essaie plus large.' : 'Aucun lieu trouvé sous ce nom.') : '')}
      </p>
      {found && found.length > 0 && (
        <ul className="finds">
          {found.slice(0, shown).map((f) => {
            const has = taken.includes(f.name);
            return (
              <li key={f.link}>
                <Picture photo={f.photo} alt="" />
                <div>
                  <strong>{f.name}</strong>
                  {f.about && <p>{f.about}</p>}
                  <p>{f.km !== undefined && <>{f.km < 1 ? 'Sur place' : `À ${km(f.km)}`}. </>}<a href={f.link} target="_blank" rel="noreferrer">Lire sur Wikipédia</a></p>
                </div>
                <button className="ghost add" disabled={has} aria-label={has ? `${f.name} est déjà dans l’étape` : `Ajouter ${f.name}`} onClick={() => add(f)}><Icon name={has ? 'check' : 'plus'} /></button>
              </li>
            );
          })}
        </ul>
      )}
      {found && found.length > shown && <button className="secondary" onClick={() => setShown(shown + 12)}>Voir plus de lieux</button>}
      {text.length >= 3 && !busy && (
        <button className="secondary" onClick={() => { onAdd({ id: newId(), name: text, lat: null, lng: null }); setQ(''); }}>
          <Icon name="plus" />Ajouter « {text} » sans carte
        </button>
      )}
    </div>
  );
}
