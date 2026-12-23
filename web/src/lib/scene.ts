import { useEffect, useSyncExternalStore } from 'react';
import type { City } from './types';

/** Ce que le globe affiche. Les pages le décrivent, le globe s'adapte. */
export type Scene = { cities: City[]; roundTrip: boolean; flying: boolean };
const empty: Scene = { cities: [], roundTrip: false, flying: false };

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
  useEffect(() => setScene({ cities, roundTrip, flying: false }), [key]);
}
