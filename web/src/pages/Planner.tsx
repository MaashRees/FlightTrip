import { useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Link, useLocation } from 'wouter';
import { CitySearch } from '../components/CitySearch';
import { Icon } from '../components/Icon';
import { Picture } from '../components/Picture';
import { optimize } from '../lib/api';
import { country, km, plural } from '../lib/format';
import { distanceKm } from '../lib/geo';
import { useShowOnGlobe } from '../lib/scene';
import { saveTrip, useTrips } from '../lib/store';
import { addDays, filtersOf, hasFilters, today } from '../lib/trip';
import { FlightFilters } from '../components/FlightFilters';
import type { City, Stop, Trip } from '../lib/types';

const MAX = 20;
let draft: City[] = [];
export const startDraft = (cities: City[]) => { draft = cities; };

export function Planner({ id }: { id?: string }) {
  const existing = useTrips().find((t) => t.id === id);
  if (id && !existing) return <main className="panel"><h1>Voyage introuvable</h1><Link href="/" className="button">Voir mes voyages</Link></main>;
  return <Editor key={id ?? 'nouveau'} existing={existing} />;
}

function Editor({ existing }: { existing?: Trip }) {
  const [, go] = useLocation();
  const [stops, setStops] = useState<Stop[]>(existing?.stops ?? draft.map((city) => ({ city, nights: 7 })));
  const [roundTrip, setRoundTrip] = useState(existing?.roundTrip ?? true);
  const [start, setStart] = useState(existing?.start ?? addDays(today(), 60));
  const [name, setName] = useState(existing?.name ?? '');
  const [filters, setFilters] = useState(filtersOf(existing ?? {}));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const cities = stops.map((s) => s.city);
  useShowOnGlobe(cities, roundTrip);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const path = roundTrip && cities.length > 1 ? [...cities, cities[0]] : cities;
  const total = path.slice(1).reduce((n, c, i) => n + distanceKm(path[i], c), 0);

  const change = (next: Stop[]) => { setStops(next); setMessage(''); };
  const shorten = async () => {
    setBusy(true);
    try {
      const r = await optimize(cities.map((c) => c.id), roundTrip);
      setStops(r.city_ids.map((cid) => stops.find((s) => s.city.id === cid)!));
      const saved = r.km_before - r.km_after;
      setMessage(saved > 0 ? `Trajet raccourci de ${km(saved)}.` : 'Cet ordre est déjà le plus court trouvé.');
    } catch (e) {
      setMessage((e as Error).message);
    }
    setBusy(false);
  };
  const save = () => {
    const far = cities.slice(1).map((c) => c.name.replace(/ \(.*/, ''));
    const auto = far.length > 2 ? `${far[0]}, ${far[1]} et ${plural(far.length - 2, 'autre')}` : far.join(' et ');
    const trip: Trip = {
      ...existing, id: existing?.id ?? crypto.randomUUID?.() ?? String(Date.now()),
      name: name.trim() || auto, start, roundTrip, stops, filters: hasFilters(filters) ? filters : undefined,
    };
    try {
      saveTrip(trip);
      go(`/voyage/${trip.id}`, { replace: !!existing });
    } catch {
      setMessage('Impossible d’enregistrer : le stockage de ce navigateur est plein ou bloqué.');
    }
  };

  return (
    <main className="panel">
      <Link href={existing ? `/voyage/${existing.id}` : '/'} className="back"><Icon name="back" />{existing ? 'Annuler' : 'Mes voyages'}</Link>
      <h1>{existing ? 'Modifier le voyage' : 'Nouveau voyage'}</h1>

      {stops.length < MAX
        ? <CitySearch label={stops.length ? 'Ajouter une étape' : 'Ville de départ'} taken={cities.map((c) => c.id)} onPick={(city) => change([...stops, { city, nights: 7 }])} />
        : <p className="note">Un voyage compte {MAX} villes au maximum.</p>}

      {stops.length > 0 && (
        <DndContext
          sensors={sensors} collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const at = (x: unknown) => stops.findIndex((s) => s.city.id === x);
            change(arrayMove(stops, at(active.id), at(over.id)));
          }}
        >
          <SortableContext items={cities.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            <ol className="stops">
              {stops.map((s, i) => (
                <StopRow
                  key={s.city.id} stop={s} index={i}
                  onNights={(nights) => change(stops.map((o) => (o === s ? { ...s, nights } : o)))}
                  onRemove={() => change(stops.filter((o) => o !== s))}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      {stops.length > 1 && (
        <>
          <div className="summary">
            <span><b>{km(total)}</b> au total</span>
            {stops.length > 2 && <button className="secondary" onClick={shorten} disabled={busy}><Icon name="route" />{busy ? 'Calcul…' : 'Raccourcir le trajet'}</button>}
          </div>
          <p role="status" className="note">{message}</p>
          <label className="check"><input type="checkbox" checked={roundTrip} onChange={(e) => { setRoundTrip(e.target.checked); setMessage(''); }} />Revenir à {cities[0].name}</label>
          <div className="fields">
            <label>Date de départ<input type="date" value={start} min={today()} max={addDays(today(), 3 * 366)} required onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
            <label>Nom du voyage<input value={name} maxLength={60} placeholder="Mon tour du monde" onChange={(e) => setName(e.target.value)} /></label>
          </div>
          <FlightFilters value={filters} onChange={setFilters} />
          <button className="button" onClick={save}>{existing ? 'Enregistrer' : 'Créer le voyage'}</button>
        </>
      )}
      {stops.length === 1 && <p className="note">Ajoute au moins une étape pour créer le voyage.</p>}
    </main>
  );
}

function StopRow({ stop, index, onNights, onRemove }: { stop: Stop; index: number; onNights: (n: number) => void; onRemove: () => void }) {
  const { city, nights } = stop;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: city.id });
  return (
    <li ref={setNodeRef} className={isDragging ? 'stop dragging' : 'stop'} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <button ref={setActivatorNodeRef} className="ghost grip" {...attributes} {...listeners} aria-label={`Déplacer ${city.name}`}><Icon name="grip" /></button>
      <Picture photo={city.photo} alt="" />
      <div className="stop-name"><strong>{city.name}</strong><small>{index ? country(city.cc) : `Départ, ${country(city.cc)}`}</small></div>
      {index > 0 && (
        <div className="stepper" role="group" aria-label={`Nuits à ${city.name}`}>
          <button className="ghost" aria-label="Une nuit de moins" disabled={nights <= 1} onClick={() => onNights(nights - 1)}><Icon name="minus" /></button>
          <span aria-live="polite">{nights}<small> {nights > 1 ? 'nuits' : 'nuit'}</small></span>
          <button className="ghost" aria-label="Une nuit de plus" disabled={nights >= 180} onClick={() => onNights(nights + 1)}><Icon name="plus" /></button>
        </div>
      )}
      <button className="ghost" aria-label={`Retirer ${city.name}`} onClick={onRemove}><Icon name="close" /></button>
    </li>
  );
}
