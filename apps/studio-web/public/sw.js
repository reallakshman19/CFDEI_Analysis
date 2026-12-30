// This cache belongs only to this application's registration scope and exact build.
const scope = new URL(self.registration.scope);
const prefix = "cfdei-analysis:" + encodeURIComponent(scope.href) + ":";
const version = "__CFDEI_DIST_VERSION__";
const CACHE_NAME = prefix + version;
const shell = new Set(["./", "./index.html", "./manifest.webmanifest"].map(p => new URL(p, scope).href));
self.addEventListener("install", event => {
  // Do not install the unversioned source worker by accident.
  event.waitUntil((async () => {
    if (!/^[a-f0-9]{64}$/.test(version)) throw new Error("Unversioned CFDEI build");
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...shell].map(url => new Request(url, {cache: "reload"})));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Never touch the legacy global cache: another application may own it.
    await Promise.all(keys.filter(k => k.startsWith(prefix) && k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== scope.origin || !url.href.startsWith(scope.href)) return;
  if (req.cache === "no-store" || req.cache === "reload") return;
  const relative = url.pathname.slice(scope.pathname.length);
  // Only Vite content-fingerprinted resources are immutable. Never intercept API,
  // runtime manifests, query variants or requests for a different app.
  const immutable = !url.search && /^assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(relative);
  const isShell = shell.has(url.href);
  if (!immutable && !isShell) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (immutable) {
      const hit = await cache.match(req);
      if (hit) return hit;
    }
    try {
      const response = await fetch(req, isShell ? {cache: "no-store"} : undefined);
      if (response.ok && response.type === "basic" && !response.redirected) {
        // A newer online shell must not be written under an older build identity.
        // The installed shell is retained for the current worker's offline fallback.
        if (immutable) await cache.put(req, response.clone());
      }
      return response;
    } catch (err) {
      const hit = await cache.match(req);
      if (hit) return hit;
      throw err;
    }
  })());
});
