import { useSyncExternalStore } from 'react';
import { ApiError, deleteMe, getMe, logoutCall, startTrial, syncCall, type Change, type Me, type User } from './api';
import { collections, deletedSince, onLocalChange } from './store';

/* Compte de cet appareil et synchronisation de ses voyages et carnets. */

export type SyncState = { state: 'idle' | 'syncing' | 'done' | 'error' | 'paused'; at?: number; message?: string };
type Saved = { user: string; rev: number; pushedAt: number };

const SAVED = 'flighttrip.sync.v1';
const BATCH = 50;

let me: Me | null = null;
let sync: SyncState = { state: 'idle' };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export const useAccount = () => useSyncExternalStore(subscribe, () => me);
export const useSync = () => useSyncExternalStore(subscribe, () => sync);
/** Essai en cours ou compte définitif : synchronisation, liens, alertes. */
export const isMember = (m: Me | null) => !!m?.user?.active;
export const daysLeft = (u: User) => Math.max(0, Math.ceil(((u.trial_ends_at ?? 0) * 1000 - Date.now()) / 86_400_000));

function setMe(next: Me) {
  me = next;
  if (!isMember(next)) sync = next.user ? { state: 'paused' } : { state: 'idle' };
  emit();
}

const load = (user: string): Saved => {
  try {
    const s = JSON.parse(localStorage.getItem(SAVED) ?? 'null');
    if (s && s.user === user && Number.isFinite(s.rev) && Number.isFinite(s.pushedAt)) return s;
  } catch { /* état illisible : tout renvoyer */ }
  return { user, rev: 0, pushedAt: 0 };
};

export async function refreshAccount() {
  try {
    setMe(await getMe());
    if (isMember(me)) await syncNow();
  } catch {
    // hors ligne : l'application marche sans compte
  }
}

let running: Promise<void> | null = null;
let again = false;

/** Envoie ce qui a changé ici, puis reçoit ce qui a changé ailleurs. */
export async function syncNow(): Promise<void> {
  if (!me?.user?.active) return;
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      await syncOnce(me!.user!.id);
    } while (again && me?.user?.active);
  })().finally(() => { running = null; });
  return running;
}

async function syncOnce(user: string) {
  const saved = load(user);
  const startedAt = Date.now();
  sync = { ...sync, state: 'syncing' };
  emit();
  const pending: Change[] = [
    ...collections.trip.changedSince(saved.pushedAt).map((t) => ({ kind: 'trip' as const, id: t.id, updated_at: t.updatedAt ?? 1, data: t })),
    ...collections.guide.changedSince(saved.pushedAt).map((g) => ({ kind: 'guide' as const, id: g.id, updated_at: g.updatedAt ?? 1, data: g })),
    ...deletedSince(saved.pushedAt).map((d) => ({ kind: d.kind, id: d.id, updated_at: d.at, data: null })),
  ];
  try {
    let since = saved.rev, more = false;
    do {
      const result = await syncCall(since, pending.splice(0, BATCH));
      for (const c of result.changes) collections[c.kind].applyRemote(c.id, c.data as any, c.updated_at);
      since = result.rev;
      more = result.more;
    } while (pending.length || more);
    localStorage.setItem(SAVED, JSON.stringify({ user, rev: since, pushedAt: startedAt }));
    sync = { state: 'done', at: Date.now() };
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'paused' || e.status === 401)) {
      await getMe().then(setMe).catch(() => {});
      return;
    }
    sync = { state: 'error', at: sync.at, message: (e as Error).message };
  }
  emit();
}

export async function beginTrial() {
  setMe(await startTrial());
  await syncNow();
}

/** Connexion ou création du compte définitif, chez Auth0. Revient sur `back` ensuite. */
export const signIn = (back = location.pathname) => { location.href = `/auth/login?next=${encodeURIComponent(back)}`; };

export async function signOut() {
  const { url } = await logoutCall();
  localStorage.removeItem(SAVED);
  location.href = url; // Auth0 ferme aussi sa session, puis revient sur /compte
}

export async function deleteAccount() {
  setMe(await deleteMe());
  localStorage.removeItem(SAVED);
}

/** Après l'ajout de cet appareil à un compte. */
export async function joined(next: Me) {
  setMe(next);
  await syncNow();
}

// Synchronise quelques secondes après chaque modification, et au retour sur l'application.
let timer: ReturnType<typeof setTimeout> | undefined;
onLocalChange(() => {
  if (!isMember(me)) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, 3000);
});
let lastVisible = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || Date.now() - lastVisible < 30_000) return;
  lastVisible = Date.now();
  if (isMember(me)) syncNow();
});
addEventListener('online', () => { if (isMember(me)) syncNow(); });
