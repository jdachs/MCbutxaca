// MCbutxaca v2.11 service worker: primer xarxa, si no hi ha xarxa tira de la memoria cau
const CACHE = "mcbutxaca-v2.11";
const FILES = ["./", "index.html", "app.js", "manifest.json", "icon-192.png", "icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(fetch(e.request.url, { cache: "no-store" }).then((r) => {
    const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r;
  }).catch(() => caches.match(e.request)));
});
