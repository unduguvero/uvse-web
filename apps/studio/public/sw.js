const APP_ID = "uvse-studio";
const OFFLINE_URL = "/offline.html";
const SAFE_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const scriptUrl = new URL(self.location.href);
const environment = scriptUrl.searchParams.get("environment") || "invalid";
const release = scriptUrl.searchParams.get("release") || "invalid";
const cacheEnvironment = SAFE_LABEL.test(environment) ? environment : "invalid";
const cacheRelease = SAFE_LABEL.test(release) ? release : "invalid";
const cachePrefix = `${APP_ID}-${cacheEnvironment}-`;
const cacheName = `${cachePrefix}${cacheRelease}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(cacheName).then((cache) => cache.add(OFFLINE_URL)),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE_UPDATE") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") {
    return;
  }

  const requestUrl = new URL(request.url);
  if (
    requestUrl.origin !== self.location.origin ||
    requestUrl.pathname.startsWith("/api/")
  ) {
    return;
  }

  event.respondWith(
    fetch(request).catch(async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(OFFLINE_URL)) ?? Response.error();
    }),
  );
});
