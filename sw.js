// Change ce numéro à chaque nouvelle version : l'appli installée se met à jour toute seule.
const CACHE = "veille-v3";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Toujours la dernière version depuis internet (sans cache du navigateur), copie gardée pour le hors-ligne
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const key = url.pathname.endsWith("offres.json") ? "offres.json" : req;
  e.respondWith(fetch(req, { cache: "no-store" })
    .then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return r; })
    .catch(() => caches.match(key, { ignoreSearch: true }).then(m => m || caches.match("index.html"))));
});

// Notification reçue : on l'affiche et on met le chiffre rouge sur l'icône
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  const n = Number(d.badge) || 1;
  const badge = (self.navigator && self.navigator.setAppBadge) ? self.navigator.setAppBadge(n).catch(() => {}) : Promise.resolve();
  e.waitUntil(Promise.all([badge, self.registration.showNotification(d.title || "Veille de nuit", {
    body: d.body || "Du nouveau dans tes offres.", icon: "icon-192.png", badge: "icon-192.png", tag: "veille-offres", renotify: true, data: { url: d.url || "./" }
  })]));
});
// Appui sur la notification : on ouvre l'appli
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => {
    for (const c of l) { if ("focus" in c) return c.focus(); }
    return self.clients.openWindow((e.notification.data && e.notification.data.url) || "./");
  }));
});
