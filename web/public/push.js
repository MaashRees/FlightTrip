// Notifications, ajoutées au service worker généré par Workbox.
self.addEventListener('push', (event) => {
  let m = {};
  try { m = event.data.json(); } catch { /* message vide : texte par défaut */ }
  event.waitUntil(self.registration.showNotification(m.title || 'FlightTrip', {
    body: m.body || 'Le prix d’un voyage a changé.',
    icon: '/icon-192.png', tag: m.tag, renotify: !!m.tag, lang: 'fr', data: { url: m.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    return open.navigate(url.href);
  })());
});
