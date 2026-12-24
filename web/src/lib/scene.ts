import { useEffect, useSyncExternalStore } from 'react';
import type { City, Pin } from './types';

/** Ce que le globe affiche. Les pages le décrivent, le globe s'adapte. */
export type Scene = {
  cities: Pin[]; roundTrip: boolean; flying: boolean;
  /** Carnet de route : tous les lieux dans l'ordre, sur la carte routière détaillée. */
  track: Pin[] | null;
};
const empty: Scene = { cities: [], roundTrip: false, flying: false, track: null };

let scene = empty;
const listeners = new Set<() => void>();
export function setScene(patch: Partial<Scene>) {
  scene = { ...scene, ...patch };
  listeners.forEach((l) => l());
}
export const useScene = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => scene);

export function useShowOnGlobe(cities: City[], roundTrip: boolean) {
  const key = cities.map((c) => c.id).join() + roundTrip;
  useEffect(() => setScene({ cities, roundTrip, flying: false, track: null }), [key]);
}

const pinKey = (p: Pin) => `${p.id}:${p.name}:${p.lat}:${p.lng}`;
export function useShowOnMap(pins: Pin[], track: Pin[]) {
  const key = [...pins, null, ...track].map((p) => p && pinKey(p)).join();
  useEffect(() => setScene({ cities: pins, roundTrip: false, flying: false, track }), [key]);
}
