/* Mustang Mood Ratings: service worker.
 *
 * App shell (HTML, CSS, JS, fonts, icons): precached and served from the
 * cache, so the app opens with no connection.
 * Ratings (data/ratings.json): network first; when the network fails or
 * stalls, the last saved copy is served, marked X-TMM-Source: cache so
 * the page can show its Offline badge.
 *
 * BUILD is stamped with the commit id by the deploy workflow. Every
 * deploy therefore installs a new worker, which is what makes the app
 * say "New ratings available - tap to refresh."
 */
const BUILD = "__BUILD__";
const SHELL = "tmm-shell-" + BUILD;
const DATA = "tmm-data";
const NETWORK_TIMEOUT_MS = 6000;

const SHELL_FILES = [
  "./",
  "index.html",
  "app.css",
  "print.css",
  "app.js",
  "playoff.js",
  "data/playoff.json",
  "manifest.webmanifest",
  "fonts/archivo.woff2",
  "fonts/source-sans-3.woff2",
  "fonts/ibm-plex-mono-400.woff2",
  "fonts/ibm-plex-mono-500.woff2",
  "fonts/ibm-plex-mono-600.woff2",
  "icons/favicon-32-v2.png",
  "icons/logo-wordmark.png",
  "icons/apple-touch-icon-v2.png",
  "icons/icon-192-v2.png",
  "icons/icon-512-v2.png",
  "icons/maskable-192-v2.png",
  "icons/maskable-512-v2.png",
];

const scoped = path => new URL(path, self.registration.scope).href;
const RATINGS = () => scoped("data/ratings.json");

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    // cache: "reload" skips the browser's HTTP cache, so a new worker
    // never precaches last deploy's files.
    await shell.addAll(SHELL_FILES.map(u => new Request(u, { cache: "reload" })));
    // Save the ratings too, so the very first visit already works offline.
    try {
      const res = await fetch(RATINGS(), { cache: "no-store" });
      if (res.ok) await (await caches.open(DATA)).put(RATINGS(), res);
    } catch (e) { /* the page will fetch them */ }
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("tmm-shell-") && key !== SHELL) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function markCached(res) {
  const headers = new Headers(res.headers);
  headers.set("X-TMM-Source", "cache");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function ratings(event) {
  const cache = await caches.open(DATA);
  const network = fetch(event.request.url, { cache: "no-store" }).then(async res => {
    if (!res.ok) throw new Error("HTTP " + res.status);
    await cache.put(RATINGS(), res.clone());
    return res;
  });
  // Let a slow download finish and refresh the saved copy even if the
  // page has already been answered from it.
  event.waitUntil(network.catch(() => {}));

  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("timeout")), NETWORK_TIMEOUT_MS));
  try {
    return await Promise.race([network, timeout]);
  } catch (e) {
    const saved = await cache.match(RATINGS());
    if (saved) return markCached(saved);
    return network;                      // nothing saved: wait it out or fail
  }
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.href.split(/[?#]/)[0] === RATINGS()) {
    event.respondWith(ratings(event));
    return;
  }

  const page = url.href.split(/[?#]/)[0];
  if (req.mode === "navigate" && (page === scoped("./") || page === scoped("index.html"))) {
    event.respondWith((async () => {
      const shell = await caches.open(SHELL);
      return (await shell.match(scoped("index.html"))) || fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    const shell = await caches.open(SHELL);
    return (await shell.match(req, { ignoreSearch: true })) || fetch(req);
  })());
});
