import { useSyncExternalStore } from 'react';
import type { Trip } from './types';

// Les voyages restent sur l'appareil tant qu'il n'y a pas de comptes.
const KEY = 'flighttrip.trips.v1';

function read(): Trip[] {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
let trips = read();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function write(next: Trip[]) {
  localStorage.setItem(KEY, JSON.stringify(next)); // lève une erreur si l'espace manque
  trips = next;
  emit();
}
addEventListener('storage', (e) => {
  if (e.key === KEY) { trips = read(); emit(); }
});

export const useTrips = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => trips);

export const saveTrip = (trip: Trip) =>
  write(trips.some((t) => t.id === trip.id) ? trips.map((t) => (t.id === trip.id ? trip : t)) : [trip, ...trips]);
export const deleteTrip = (id: string) => write(trips.filter((t) => t.id !== id));

/** Met à jour un voyage s'il existe encore. Un échec de stockage n'est pas bloquant ici. */
export function patchTrip(id: string, patch: Partial<Trip>) {
  const next = trips.map((t) => (t.id === id ? { ...t, ...patch } : t));
  try {
    write(next);
  } catch {
    trips = next;
    emit();
  }
}
