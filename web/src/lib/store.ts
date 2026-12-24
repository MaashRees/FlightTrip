import { useSyncExternalStore } from 'react';
import type { Guide, Trip } from './types';

// Voyages et carnets restent sur l'appareil tant qu'il n'y a pas de comptes.
function collection<T extends { id: string }>(key: string) {
  const read = (): T[] => {
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };
  let all = read();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const write = (next: T[]) => {
    localStorage.setItem(key, JSON.stringify(next)); // lève une erreur si l'espace manque
    all = next;
    emit();
  };
  addEventListener('storage', (e) => {
    if (e.key === key) { all = read(); emit(); }
  });
  return {
    use: () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => all),
    save: (one: T) => write(all.some((t) => t.id === one.id) ? all.map((t) => (t.id === one.id ? one : t)) : [one, ...all]),
    remove: (id: string) => write(all.filter((t) => t.id !== id)),
    /** Modifie un élément s'il existe encore. Renvoie faux si le navigateur n'a pas pu l'enregistrer. */
    patch: (id: string, change: (one: T) => T): boolean => {
      const next = all.map((t) => (t.id === id ? change(t) : t));
      try {
        write(next);
        return true;
      } catch {
        all = next;
        emit();
        return false;
      }
    },
  };
}

const trips = collection<Trip>('flighttrip.trips.v1');
export const useTrips = trips.use;
export const saveTrip = trips.save;
export const deleteTrip = trips.remove;
export const patchTrip = (id: string, patch: Partial<Trip>) => trips.patch(id, (t) => ({ ...t, ...patch }));

const guides = collection<Guide>('flighttrip.guides.v1');
export const useGuides = guides.use;
export const deleteGuide = guides.remove;
export const patchGuide = guides.patch;
export function saveGuide(guide: Guide) {
  guides.save(guide);
  navigator.storage?.persist?.().catch(() => {}); // évite que le navigateur efface le carnet pour gagner de la place
}
