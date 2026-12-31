// EatMaxing service worker: aplikace funguje i offline (naposledy stazena data).
const CACHE = "eatmaxing-v4.26";
const DATA = "eatmaxing-data";            // velka data (foods.json) se nemazou pri nove verzi appky
const SHELL = ["./", "index.html", "manifest.webmanifest", "i18n/sk.js", "i18n/en.js", "icon-192.png", "icon-512.png",
  "fonts/inter-latin.woff2", "fonts/inter-latin-ext.woff2", "fonts/spacegrotesk-latin.woff2", "fonts/spacegrotesk-latin-ext.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  const key = new URL(req.url);
  key.search = "";                       // deals.json?123 -> deals.json
  // Databaze potravin (1,6 MB): hned z pameti telefonu, na pozadi se jen zepta, jestli je nova verze.
  if (key.pathname.endsWith("/foods.json")) {
    e.respondWith(caches.open(DATA).then((c) => c.match(key.href).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) {
          const v = (h) => h.get("etag") || h.get("last-modified"), et = v(res.headers), old = hit && v(hit.headers);
          if (!hit || !et || et !== old) return c.put(key.href, res.clone()).then(() => res);
        }
        return res;
      });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net;
    })));
    return;
  }
  // Ostatni: nejdriv sit (aby se vzdy zobrazila nejnovejsi cena), pri vypadku cache.
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key.href, copy)); }
        return res;
      })
      .catch(() => caches.match(key.href).then((r) => r || caches.match("index.html")))
  );
});
