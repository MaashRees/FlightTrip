import { useSyncExternalStore } from 'react';
import type { Guide, Trip } from './types';

// Voyages et carnets restent sur l'appareil. Avec un compte, ils sont aussi synchronisés :
// chaque élément porte l'heure de sa dernière modification (`updatedAt`), et une suppression
// laisse une trace datée, pour que la version la plus récente l'emporte sur tous les appareils.

export type Kind = 'trip' | 'guide';
type Stamped = { id: string; updatedAt?: number };

const DELETED = 'flighttrip.deleted.v1';
const readDeleted = (): Record<string, number> => {
  try {
    const data = JSON.parse(localStorage.getItem(DELETED) ?? '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
};
const writeDeleted = (all: Record<string, number>) => {
  try { localStorage.setItem(DELETED, JSON.stringify(all)); } catch { /* plein : la suppression ne sera pas synchronisée */ }
};

const localChanges = new Set<() => void>();
/** Prévient à chaque modification faite sur cet appareil (pas à l'arrivée d'une synchronisation). */
export const onLocalChange = (fn: () => void) => (localChanges.add(fn), () => void localChanges.delete(fn));
const changed = () => localChanges.forEach((fn) => fn());

function collection<T extends Stamped>(key: string, kind: Kind) {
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
  const stamp = (one: T): T => ({ ...one, updatedAt: Date.now() });
  addEventListener('storage', (e) => {
    if (e.key === key) { all = read(); emit(); }
  });
  return {
    use: () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => all),
    save: (one: T) => {
      const next = stamp(one);
      write(all.some((t) => t.id === one.id) ? all.map((t) => (t.id === one.id ? next : t)) : [next, ...all]);
      changed();
    },
    remove: (id: string) => {
      write(all.filter((t) => t.id !== id));
      writeDeleted({ ...readDeleted(), [`${kind}:${id}`]: Date.now() });
      changed();
    },
    /** Modifie un élément s'il existe encore. Renvoie faux si le navigateur n'a pas pu l'enregistrer. */
    patch: (id: string, change: (one: T) => T): boolean => {
      const next = all.map((t) => (t.id === id ? stamp(change(t)) : t));
      try {
        write(next);
        return true;
      } catch {
        all = next;
        emit();
        return false;
      } finally {
        changed();
      }
    },
    /** Éléments modifiés sur cet appareil après `since` (millisecondes). */
    changedSince: (since: number): T[] => all.filter((t) => (t.updatedAt ?? 1) > since),
    /** Version reçue d'un autre appareil : gardée seulement si elle est plus récente. */
    applyRemote: (id: string, data: T | null, at: number) => {
      const local = all.find((t) => t.id === id);
      const deletedAt = readDeleted()[`${kind}:${id}`] ?? 0;
      if ((local?.updatedAt ?? 0) >= at || deletedAt >= at) return;
      const next = data === null
        ? all.filter((t) => t.id !== id)
        : local ? all.map((t) => (t.id === id ? { ...data, id, updatedAt: at } : t)) : [{ ...data, id, updatedAt: at }, ...all];
      try { write(next); } catch { /* plein : réessayé à la prochaine synchronisation */ }
    },
  };
}

const trips = collection<Trip>('flighttrip.trips.v1', 'trip');
export const useTrips = trips.use;
export const saveTrip = trips.save;
export const deleteTrip = trips.remove;
export const patchTrip = (id: string, patch: Partial<Trip>) => trips.patch(id, (t) => ({ ...t, ...patch }));

const guides = collection<Guide>('flighttrip.guides.v1', 'guide');
export const useGuides = guides.use;
export const deleteGuide = guides.remove;
export const patchGuide = guides.patch;
export function saveGuide(guide: Guide) {
  guides.save(guide);
  navigator.storage?.persist?.().catch(() => {}); // évite que le navigateur efface le carnet pour gagner de la place
}

/** Pour la synchronisation : ce qui a changé ici, et l'application de ce qui vient d'ailleurs. */
export const collections = { trip: trips, guide: guides } as const;
export function deletedSince(since: number): { kind: Kind; id: string; at: number }[] {
  return Object.entries(readDeleted()).flatMap(([k, at]) => {
    const [kind, id] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)];
    return (kind === 'trip' || kind === 'guide') && at > since ? [{ kind, id, at }] : [];
  });
}
