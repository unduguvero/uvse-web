import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const apps = [
  { appId: "uvse-admin", appPath: "apps/admin" },
  { appId: "uvse-client", appPath: "apps/client" },
  { appId: "uvse-studio", appPath: "apps/studio" },
];

for (const { appId, appPath } of apps) {
  test(`${appId} caches only its offline shell and never intercepts API or mutations`, async () => {
    const source = await readFile(`${appPath}/public/sw.js`, "utf8");
    const otherAppId = apps.find((app) => app.appId !== appId).appId;
    const listeners = new Map();
    const added = [];
    const deleted = [];
    const opened = [];
    const cacheNames = [
      `${appId}-test-old-release`,
      `${appId}-production-keep`,
      `${otherAppId}-test-keep`,
      "unrelated-cache",
    ];
    const offlineShell = { url: "/offline.html" };
    const cache = {
      add: async (url) => {
        added.push(url);
      },
      match: async (url) => (url === "/offline.html" ? offlineShell : undefined),
    };
    let skipWaitingCalls = 0;
    let claimCalls = 0;

    const workerUrl = new URL(
      `https://uvse.test/sw.js?environment=test&release=${appId}-release-1`,
    );
    const worker = {
      location: workerUrl,
      clients: {
        claim: async () => {
          claimCalls += 1;
        },
      },
      addEventListener: (type, listener) => listeners.set(type, listener),
      skipWaiting: async () => {
        skipWaitingCalls += 1;
      },
    };
    const caches = {
      open: async (name) => {
        opened.push(name);
        return cache;
      },
      keys: async () => cacheNames,
      delete: async (name) => {
        deleted.push(name);
      },
    };

    runInNewContext(source, {
      URL,
      Response,
      caches,
      fetch: async () => {
        throw new Error("offline");
      },
      self: worker,
    });

    let installPromise;
    listeners.get("install")({ waitUntil: (promise) => (installPromise = promise) });
    await installPromise;
    assert.deepEqual(added, ["/offline.html"]);
    assert.deepEqual(opened, [`${appId}-test-${appId}-release-1`]);
    assert.equal(skipWaitingCalls, 0);

    let activatePromise;
    listeners.get("activate")({
      waitUntil: (promise) => (activatePromise = promise),
    });
    await activatePromise;
    assert.deepEqual(deleted, [`${appId}-test-old-release`]);
    assert.equal(claimCalls, 1);

    let updatePromise;
    listeners.get("message")({
      data: { type: "ACTIVATE_UPDATE" },
      waitUntil: (promise) => (updatePromise = promise),
    });
    await updatePromise;
    assert.equal(skipWaitingCalls, 1);

    for (const request of [
      {
        method: "GET",
        mode: "cors",
        url: "https://uvse.test/api/private-records",
      },
      {
        method: "GET",
        mode: "navigate",
        url: "https://uvse.test/api/private-records",
      },
      {
        method: "POST",
        mode: "navigate",
        url: "https://uvse.test/finance/submit",
      },
    ]) {
      let intercepted = false;
      listeners.get("fetch")({
        request,
        respondWith: () => {
          intercepted = true;
        },
      });
      assert.equal(intercepted, false);
    }

    let navigationResponse;
    listeners.get("fetch")({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://uvse.test/dashboard",
      },
      respondWith: (promise) => (navigationResponse = promise),
    });
    assert.equal(await navigationResponse, offlineShell);
    assert.deepEqual(opened, [
      `${appId}-test-${appId}-release-1`,
      `${appId}-test-${appId}-release-1`,
    ]);
  });
}

test("UVSE Studio install manifest opens the mounted Studio route", async () => {
  const manifest = await readFile("apps/studio/app/manifest.ts", "utf8");
  assert.match(manifest, /start_url:\s*"\/studio"/);
});

test("UVSE Client PWA metadata uses the approved product identity", async () => {
  const [manifest, layout] = await Promise.all([
    readFile("apps/client/app/manifest.ts", "utf8"),
    readFile("apps/client/app/layout.tsx", "utf8"),
  ]);
  assert.match(manifest, /name:\s*"Undugu Vero"/);
  assert.match(manifest, /short_name:\s*"UVSE"/);
  assert.match(layout, /title:\s*"Undugu Vero"/);
  assert.match(layout, /applicationName:\s*"UVSE"/);
  assert.match(layout, /title:\s*"UVSE"/);
  assert.doesNotMatch(`${manifest}\n${layout}`, /Undugu Vero Client|UVSE Client/);
});
