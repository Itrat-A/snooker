// Lets the app install and open without internet. Raise the number when files in lib/, icons/ or img/ change.
const CACHE = "snooker-4";
const FILES = ["./", "index.html", "game.js", "config.js", "manifest.webmanifest", "lib/three.min.js", "lib/archivo.woff2", "img/cloth.webp", "img/floor.webp", "img/room.webp", "img/table.webp", "img/ball.webp", "img/shadow.png", "img/geo.js", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("snooker-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // match data always goes straight to the database
  const save = r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; };
  const fixed = /\/(lib|icons|img)\//.test(url.pathname);
  e.respondWith(fixed
    ? caches.match(e.request).then(hit => hit || fetch(e.request).then(save))
    : fetch(e.request, { cache: "no-cache" }).then(save).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
