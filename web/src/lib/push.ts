import { alertKey, alertOff } from './api';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** À appeler depuis un clic : le navigateur demande alors l'autorisation. */
export async function subscribe(): Promise<PushSubscription> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Les notifications sont bloquées. Autorise-les pour FlightTrip dans les réglages de ton appareil.');
  }
  const { key } = await alertKey();
  if (!key) throw new Error('Les alertes ne sont pas disponibles sur ce serveur.');
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error('L’application finit de s’installer. Recharge la page, puis réessaie.');
  const wanted = bytes(key);
  const old = await reg.pushManager.getSubscription();
  if (old) {
    const used = new Uint8Array(old.options.applicationServerKey ?? new ArrayBuffer(0));
    if (used.length === wanted.length && used.every((b, i) => b === wanted[i])) return old;
    await old.unsubscribe(); // abonnement lié à une ancienne clé du serveur
  }
  try {
    return await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  } catch {
    throw new Error('Ce navigateur n’a pas pu s’abonner aux notifications.');
  }
}

/** Coupe l'alerte d'un voyage supprimé. Sans réseau, elle s'éteindra à la date de départ. */
export async function dropAlert(tripId: string) {
  try {
    const sub = await currentSubscription();
    if (sub) await alertOff(sub.endpoint, tripId);
  } catch { /* rien à montrer : le voyage est supprimé */ }
}
