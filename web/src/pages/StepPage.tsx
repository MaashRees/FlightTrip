import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Credit } from '../components/Credit';
import { Icon } from '../components/Icon';
import { Picture } from '../components/Picture';
import { PlaceFinder } from '../components/PlaceFinder';
import { dayMonth } from '../lib/format';
import { datesOf, directions, mapsLink, onMap, siteOf } from '../lib/guide';
import { useShowOnMap } from '../lib/scene';
import { patchGuide, useGuides } from '../lib/store';
import type { Guide, Place, Step } from '../lib/types';

export function StepPage({ id, step }: { id: string; step: string }) {
  const guide = useGuides().find((g) => g.id === id);
  const at = guide?.steps.findIndex((s) => s.id === step) ?? -1;
  if (!guide || at < 0) return <main className="panel"><h1>Étape introuvable</h1><Link href={guide ? `/carnet/${id}` : '/'} className="button">{guide ? 'Voir le carnet' : 'Voir mes voyages'}</Link></main>;
  return <Details key={step} guide={guide} at={at} />;
}

function Details({ guide, at }: { guide: Guide; at: number }) {
  const [, go] = useLocation();
  const step = guide.steps[at];
  const fresh = !step.places.length && !step.note;
  const [editing, setEditing] = useState(fresh);
  const [lost, setLost] = useState(false);
  const change = (fn: (s: Step) => Partial<Step>) => setLost(!patchGuide(guide.id, (g) => ({
    ...g, steps: g.steps.map((s) => (s.id === step.id ? { ...s, ...fn(s) } : s)),
  })));
  const changePlace = (id: string, patch: Partial<Place>) => change((s) => ({ places: s.places.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const move = (i: number, by: number) => change((s) => {
    const places = [...s.places];
    [places[i], places[i + by]] = [places[i + by], places[i]];
    return { places };
  });

  const { label, from, to, now } = datesOf(guide)[at];
  const located = step.places.filter(onMap);
  useShowOnMap(located, located);
  const route = directions(step.places);
  // Une étape vide explore autour de la précédente
  const around = located.at(-1) ?? guide.steps.slice(0, at).flatMap((s) => s.places).filter(onMap).at(-1) ?? null;
  const [before, after] = [guide.steps[at - 1], guide.steps[at + 1]];

  return (
    <main className="panel">
      <Link href={`/carnet/${guide.id}`} className="back"><Icon name="back" />{guide.name}</Link>
      <div>
        <p className="when">{label}{from && `, ${dayMonth(from)}${to !== from ? ` au ${dayMonth(to!)}` : ''}`}{now && <b> Aujourd’hui</b>}</p>
        <h1>{step.title}</h1>
      </div>
      {lost && <p className="warning" role="alert">Ce navigateur n’a plus de place : tes derniers changements seront perdus à la fermeture.</p>}
      {editing ? (
        <div className="fields edit">
          <label>Titre<input value={step.title} maxLength={80} onChange={(e) => change(() => ({ title: e.target.value }))} onBlur={(e) => { if (!e.target.value.trim()) change(() => ({ title: 'Étape' })); }} /></label>
          <div className="summary">
            <span id="duree">Durée</span>
            <div className="stepper" role="group" aria-labelledby="duree">
              <button className="ghost" aria-label="Un jour de moins" disabled={step.days <= 1} onClick={() => change((s) => ({ days: s.days - 1 }))}><Icon name="minus" /></button>
              <span aria-live="polite">{step.days}<small> {step.days > 1 ? 'jours' : 'jour'}</small></span>
              <button className="ghost" aria-label="Un jour de plus" disabled={step.days >= 365} onClick={() => change((s) => ({ days: s.days + 1 }))}><Icon name="plus" /></button>
            </div>
          </div>
          <label>Notes<textarea rows={3} maxLength={3000} value={step.note ?? ''} placeholder="Programme, horaires, réservations…" onChange={(e) => change(() => ({ note: e.target.value }))} /></label>
          <label>Où dormir<input value={step.night ?? ''} maxLength={120} placeholder="Camping, hôtel, chez un ami…" onChange={(e) => change(() => ({ night: e.target.value }))} /></label>
        </div>
      ) : (
        <>
          {step.note && <p className="lead story">{step.note}</p>}
          {step.night && <p className="night"><b>Nuit</b> {step.night}</p>}
        </>
      )}
      {route && <a className="secondary" href={route} target="_blank" rel="noreferrer"><Icon name="route" />Itinéraire dans Google Maps</a>}

      <ol className="places">
        {step.places.map((p, i) => (
          <li key={p.id} className={p.done ? 'done' : undefined}>
            {p.photo && <Picture photo={p.photo} alt={`Vue de ${p.name}`} large />}
            <h2>{onMap(p) && <b className="num">{located.indexOf(p as any) + 1}</b>}{p.name}{p.option && <small className="tag">option</small>}</h2>
            {editing ? (
              <>
                <input aria-label={`Note sur ${p.name}`} value={p.note ?? ''} maxLength={1000} placeholder="Note" onChange={(e) => changePlace(p.id, { note: e.target.value })} />
                <div className="place-tools">
                  <label className="check"><input type="checkbox" checked={!!p.option} onChange={(e) => changePlace(p.id, { option: e.target.checked })} />Option</label>
                  <button className="ghost" disabled={i === 0} aria-label={`Avancer ${p.name}`} onClick={() => move(i, -1)}><Icon name="up" /></button>
                  <button className="ghost" disabled={i === step.places.length - 1} aria-label={`Reculer ${p.name}`} onClick={() => move(i, 1)}><Icon name="down" /></button>
                  <button className="ghost" aria-label={`Retirer ${p.name}`} onClick={() => change((s) => ({ places: s.places.filter((x) => x.id !== p.id) }))}><Icon name="trash" /></button>
                </div>
              </>
            ) : (
              <>
                {p.note && <p>{p.note}</p>}
                <div className="place-tools">
                  <label className="check"><input type="checkbox" checked={!!p.done} onChange={(e) => changePlace(p.id, { done: e.target.checked })} />Vu</label>
                  <a href={mapsLink(p)} target="_blank" rel="noreferrer">Google Maps</a>
                  {p.link && <a href={p.link} target="_blank" rel="noreferrer noopener">En savoir plus <small>({siteOf(p.link)})</small></a>}
                </div>
              </>
            )}
            {p.photo && <Credit photo={p.photo} text={guide.credits?.[p.photo.file]} />}
          </li>
        ))}
      </ol>

      {step.places.length < 60 && <PlaceFinder around={around} taken={step.places.map((p) => p.name)} onAdd={(p) => change((s) => ({ places: [...s.places, p] }))} />}

      <div className="actions">
        <button className="secondary" onClick={() => setEditing(!editing)}><Icon name={editing ? 'check' : 'edit'} />{editing ? 'Terminer' : 'Modifier'}</button>
        {editing && guide.steps.length > 1 && (
          <button className="secondary" onClick={() => {
            if (step.places.length && !confirm(`Supprimer l’étape « ${step.title} » et ses lieux ?`)) return;
            go(`/carnet/${guide.id}`, { replace: true });
            patchGuide(guide.id, (g) => ({ ...g, steps: g.steps.filter((s) => s.id !== step.id) }));
          }}><Icon name="trash" />Supprimer l’étape</button>
        )}
      </div>
      <nav className="around" aria-label="Autres étapes">
        {before && <Link href={`/carnet/${guide.id}/${before.id}`}><small>Avant</small><strong>{before.title}</strong></Link>}
        {after && <Link href={`/carnet/${guide.id}/${after.id}`} className="after"><small>Ensuite</small><strong>{after.title}</strong></Link>}
      </nav>
    </main>
  );
}
