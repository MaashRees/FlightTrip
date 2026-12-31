import { useSyncExternalStore } from 'react';
import { ApiError, deleteMe, getMe, logoutCall, startTrial, syncCall, type Change, type Me, type User } from './api';
import { dropAlert } from './push';
import { collections, deletedSince, forgetEverything, onLocalChange, onRemoteRemove } from './store';

/* Compte de cet appareil et synchronisation de ses voyages et carnets. */

export type SyncState = { state: 'idle' | 'syncing' | 'done' | 'error' | 'paused'; at?: number; message?: string };
/** `kept` : éléments que le compte n'a pas pris (trop gros, compte plein), restés seulement ici. */
type Saved = { user: string; rev: number; pushedAt: number; kept?: string[] };

const SAVED = 'flighttrip.sync.v1';
const BATCH = 50;                  // éléments par envoi, comme le serveur
const BATCH_BYTES = 6_000_000;     // le serveur refuse un envoi de plus de 8 Mo
const MAX_ITEM_BYTES = 400_000;    // au-delà, le serveur refuse l'élément : inutile de l'envoyer
const utf8 = new TextEncoder();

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

/** Le serveur n'a pas répondu et on ne sait pas encore où en est le compte (hors ligne, en général). */
let unreachable = false;
export const useAccountUnreachable = () => useSyncExternalStore(subscribe, () => unreachable);

export async function refreshAccount() {
  if (unreachable) {
    unreachable = false;
    emit();
  }
  try {
    setMe(await getMe());
    if (isMember(me)) await syncNow();
  } catch {
    // hors ligne : l'application marche sans compte ; la page Compte le dit
    if (!me) {
      unreachable = true;
      emit();
    }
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
  const pending: { change: Change; bytes: number }[] = [
    ...collections.trip.changedSince(saved.pushedAt).map((t) => ({ kind: 'trip' as const, id: t.id, updated_at: t.updatedAt ?? 1, data: t })),
    ...collections.guide.changedSince(saved.pushedAt).map((g) => ({ kind: 'guide' as const, id: g.id, updated_at: g.updatedAt ?? 1, data: g })),
    ...deletedSince(saved.pushedAt).map((d) => ({ kind: d.kind, id: d.id, updated_at: d.at, data: null })),
  ].map((change) => ({ change, bytes: change.data ? utf8.encode(JSON.stringify(change.data)).length : 0 }));
  const sent = new Map(pending.map(({ change: c }) => [`${c.kind}:${c.id}`, c.updated_at]));
  const kept = new Set((saved.kept ?? []).filter((k) => !sent.has(k) && exists(k)));
  for (const p of pending) if (p.bytes > MAX_ITEM_BYTES) kept.add(`${p.change.kind}:${p.change.id}`);
  const queue = pending.filter((p) => p.bytes <= MAX_ITEM_BYTES);
  try {
    let since = saved.rev, more = false;
    let seen: Set<string> | null = null; // tout renvoyé par le serveur : ce qui n'y est pas a été supprimé
    do {
      const batch: Change[] = [];
      let bytes = 0;
      while (queue.length && batch.length < BATCH && (!batch.length || bytes + queue[0].bytes <= BATCH_BYTES)) {
        const next = queue.shift()!;
        batch.push(next.change);
        bytes += next.bytes;
      }
      const result = await syncCall(since, batch);
      if (result.full) seen = new Set();
      for (const r of result.rejected ?? []) kept.add(`${r.kind}:${r.id}`);
      for (const s of result.stored ?? []) {
        const at = sent.get(`${s.kind}:${s.id}`);
        if (at !== undefined) collections[s.kind].restamp(s.id, at, s.updated_at);
      }
      for (const c of result.changes) {
        seen?.add(`${c.kind}:${c.id}`);
        collections[c.kind].applyRemote(c.id, c.data as any, c.updated_at);
      }
      since = result.rev;
      more = result.more;
    } while (queue.length || more);
    if (seen) {
      for (const kind of ['trip', 'guide'] as const) {
        for (const one of collections[kind].list()) {
          const key = `${kind}:${one.id}`;
          if (!seen.has(key) && !kept.has(key) && (one.updatedAt ?? 1) <= saved.pushedAt) collections[kind].forget(one.id);
        }
      }
    }
    localStorage.setItem(SAVED, JSON.stringify({ user, rev: since, pushedAt: startedAt, kept: [...kept] }));
    sync = kept.size
      ? { state: 'done', at: Date.now(), message: `${kept.size} voyage${kept.size > 1 ? 's ou carnets restent' : ' ou carnet reste'} seulement sur cet appareil : trop gros, ou plus de place dans le compte.` }
      : { state: 'done', at: Date.now() };
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'paused' || e.status === 401)) {
      await getMe().then(setMe).catch(() => {});
      return;
    }
    sync = { state: 'error', at: sync.at, message: (e as Error).message };
  }
  emit();
}

function exists(key: string) {
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  return (kind === 'trip' || kind === 'guide') && collections[kind].list().some((t) => t.id === id);
}

/** Modifications pas encore arrivées sur le serveur. */
function unsynced(): number {
  if (!me?.user) return 0;
  const saved = load(me.user.id);
  return collections.trip.changedSince(saved.pushedAt).length + collections.guide.changedSince(saved.pushedAt).length
    + deletedSince(saved.pushedAt).length + (saved.kept?.filter(exists).length ?? 0);
}

/** Déconnexion refusée tant que des modifications n'ont pas atteint le compte, sauf `force`. */
export class Unsynced extends Error {}

export async function beginTrial() {
  setMe(await startTrial());
  await syncNow();
}

/** Connexion ou création du compte définitif, chez Auth0. Revient sur `back` ensuite. */
export const signIn = (back = location.pathname) => { location.href = `/auth/login?next=${encodeURIComponent(back)}`; };

/** Se déconnecter retire de l'appareil les voyages et carnets du compte : sur un appareil partagé,
 *  la personne suivante ne les voit pas, et ils ne partent pas dans son compte à elle. */
export async function signOut(force = false) {
  if (!force) {
    await syncNow();
    const left = unsynced();
    if (left) throw new Unsynced(`${left} modification${left > 1 ? 's' : ''} n’${left > 1 ? 'ont' : 'a'} pas pu être envoyée${left > 1 ? 's' : ''} à ton compte.`);
  }
  const { url } = await logoutCall();
  await Promise.all(collections.trip.list().map((t) => dropAlert(t.id)));
  forgetEverything();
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
addEventListener('online', () => {
  if (!me) refreshAccount();
  else if (isMember(me)) syncNow();
});
// Un voyage supprimé sur un autre appareil : son alerte s'arrête aussi ici.
onRemoteRemove((kind, id) => { if (kind === 'trip') dropAlert(id); });
