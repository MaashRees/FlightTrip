import { useEffect, useSyncExternalStore } from 'react';
import { ApiError, createShare, deleteShare, readShare, updateShare } from './api';
import { parseGuide } from './guide';
import type { Guide } from './types';

/* Partage d'un carnet par lien, chiffré dans le navigateur (AES-GCM, clé de 256 bits).
   Le serveur ne reçoit que le carnet chiffré. La clé est dans le lien, après le # :
   les navigateurs n'envoient jamais cette partie au serveur. */

type Link = { id: string; key: string; updatedAt: number; expiresAt: number };
const LINKS = 'flighttrip.links.v1'; // clés des liens créés sur cet appareil, jamais synchronisées

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
// btoa n'accepte pas d'énormes listes d'arguments : découpage par paquets
const b64big = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const readLinks = (): Record<string, Link> => {
  try { return JSON.parse(localStorage.getItem(LINKS) ?? '{}') ?? {}; } catch { return {}; }
};
let version = 0; // change à chaque écriture : les pages ouvertes relisent le lien
const listeners = new Set<() => void>();
const writeLinks = (all: Record<string, Link>) => {
  localStorage.setItem(LINKS, JSON.stringify(all));
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export const linkOf = (guideId: string): Link | null => readLinks()[guideId] ?? null;
/** Le lien du carnet, tenu à jour quand il change (mise à jour automatique comprise). */
export function useLink(guideId: string): Link | null {
  useSyncExternalStore(subscribe, () => version);
  return linkOf(guideId);
}
export const urlOf = (link: Link) => `${location.origin}/partage/${link.id}#${link.key}`;

async function encrypt(guide: Guide, key: Uint8Array<ArrayBuffer>): Promise<string> {
  const { updatedAt, ...shared } = guide;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const body = new TextEncoder().encode(JSON.stringify(shared));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, body));
  return `v1.${b64(iv)}.${b64big(sealed)}`;
}

/** Crée le lien du carnet, ou met à jour son contenu s'il existe déjà. */
export async function publish(guide: Guide): Promise<Link> {
  const links = readLinks();
  const known = links[guide.id];
  const key = known ? unb64(known.key) : crypto.getRandomValues(new Uint8Array(32));
  const startedAt = Date.now(); // un changement fait pendant l'envoi sera renvoyé ensuite
  const data = await encrypt(guide, key);
  // Lien retiré pendant l'envoi (« Retirer le lien », carnet supprimé) : on n'en refait pas un.
  const retired = () => !!known && readLinks()[guide.id]?.id !== known.id;
  let saved;
  try {
    saved = known ? await updateShare(known.id, data) : await createShare(data);
  } catch (e) {
    if (!known || !(e instanceof ApiError && e.status === 404) || retired()) throw e;
    saved = await createShare(data); // lien expiré ou retiré sur le serveur : on en refait un
  }
  const link = { id: saved.id, key: b64(key), updatedAt: startedAt, expiresAt: saved.expires_at * 1000 };
  if (retired()) {
    if (saved.id !== known!.id) await deleteShare(saved.id).catch(() => {});
    throw new Error('Le lien a été retiré.');
  }
  writeLinks({ ...readLinks(), [guide.id]: link });
  return link;
}

/** Retire le lien du carnet. Il disparaît d'abord de cet appareil, pour qu'un envoi en cours
 *  ne le refasse pas ; s'il ne peut pas être coupé sur le serveur, il revient. */
export async function unpublish(guideId: string) {
  const link = linkOf(guideId);
  if (!link) return;
  clearTimeout(timers.get(guideId));
  timers.delete(guideId);
  const links = readLinks();
  delete links[guideId];
  writeLinks(links);
  try {
    await deleteShare(link.id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return; // déjà retiré ou expiré
    if (!readLinks()[guideId]) writeLinks({ ...readLinks(), [guideId]: link });
    throw e;
  }
}

/** Ouvre un carnet reçu par lien. Il passe par le même tri qu'un fichier reçu. */
export async function openShared(id: string, key: string): Promise<Guide> {
  const { data } = await readShare(id);
  const [version, iv, sealed] = data.split('.');
  if (version !== 'v1' || !iv || !sealed) throw new Error('Ce lien n’est pas un carnet FlightTrip.');
  try {
    const cryptoKey = await crypto.subtle.importKey('raw', unb64(key), 'AES-GCM', false, ['decrypt']);
    const body = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, cryptoKey, unb64(sealed));
    return parseGuide(JSON.parse(new TextDecoder().decode(body)));
  } catch {
    throw new Error('Ce lien est incomplet : demande à son auteur de te le renvoyer en entier.');
  }
}

/* Mise à jour automatique : quelques secondes après un changement du carnet (fait ici, ou sur un
   autre appareil puis synchronisé), le lien créé sur cet appareil reçoit la nouvelle version. */
const WAIT_MS = 4000;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const outdated = (g: Guide) => {
  const link = linkOf(g.id);
  return !!link && (g.updatedAt ?? 0) > link.updatedAt;
};

function schedule(guides: Guide[]) {
  for (const g of guides) {
    if (!outdated(g)) continue;
    clearTimeout(timers.get(g.id));
    timers.set(g.id, setTimeout(() => {
      timers.delete(g.id);
      if (navigator.onLine && outdated(g)) publish(g).catch(() => { /* réessayé au prochain changement ou au retour du réseau */ });
    }, WAIT_MS));
  }
}

/** À placer une fois dans l'application. `member` : essai ou compte actif, sinon rien n'est envoyé. */
export function useAutoShare(guides: Guide[], member: boolean) {
  useEffect(() => { if (member) schedule(guides); }, [guides, member]);
  useEffect(() => {
    if (!member) return;
    const again = () => schedule(guides);
    addEventListener('online', again);
    return () => removeEventListener('online', again);
  }, [guides, member]);
}
