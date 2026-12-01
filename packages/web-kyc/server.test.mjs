import assert from "node:assert/strict";
import test from "node:test";
import { handleFlowRequest } from "./server.ts";

const origin = "https://uvse-admin.example.test";
const api = "https://uvse-api.example.test";
const scope = "00000000-0000-4000-8000-000000000001";
const subject = "00000000-0000-4000-8000-000000000002";
const asset = "00000000-0000-4000-8000-000000000003";
const proof = "a".repeat(43);
const bearer = "b".repeat(43);
const expires = "2099-12-01T00:00:00Z";
const options = { origin, api, key: "1".repeat(64), allowLoopback: false };

function request(path, { method = "GET", body, headers = {}, cookie, requestOrigin = origin } = {}) {
  const h = new Headers(headers);
  if (cookie) h.set("Cookie", cookie);
  if (method !== "GET") h.set("Origin", requestOrigin);
  if (body && !h.has("Content-Type")) h.set("Content-Type", "application/json");
  return new Request(origin + "/api/flow/" + path, { method, headers: h,
    body: typeof body === "string" || body instanceof Uint8Array ? body : body && JSON.stringify(body) });
}

function handle(audience, path, optionsForRequest, fetchImpl) {
  return handleFlowRequest(request(path, optionsForRequest), path.split("?")[0].split("/"), audience,
    { ...options, fetchImpl });
}

const forbiddenFetch = async () => { assert.fail("a rejected request must not reach FastAPI"); };
const reviewer = () => Response.json({ audience: "admin", capabilities: ["kyc.review"], organization_id: scope });

async function login(audience = "admin") {
  let cookie;
  const steps = [
    ["login", { email: "fixture@example.test", password: "synthetic password" },
      { challenge_token: proof, expires_at: expires }],
    ["login/totp", { code: "123456" }, { proof_token: proof, expires_at: expires,
      preview: { contexts: [], missing_gates: [], next_cursor: null } }],
    ["login/complete", { context: { kind: audience === "admin" ? "admin_assignment" : "membership", id: scope } },
      { access_token: bearer, refresh_token: "private refresh token", purpose: "business", audience,
        expires_at: expires }],
  ];
  for (const [path, body, result] of steps) {
    const response = await handle(audience, path, { method: "POST", cookie, body }, async (target, init) => {
      assert.equal(target.origin, api);
      assert.equal(target.pathname, `/api/v1/auth/${path}`);
      assert.equal(JSON.parse(init.body).audience, audience);
      assert.equal(init.redirect, "error");
      return Response.json(result);
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    const cookieHeader = response.headers.get("Set-Cookie");
    assert.match(cookieHeader, new RegExp(`^__Host-uvse-${audience}-flow=`));
    assert.match(cookieHeader, /HttpOnly/);
    assert.match(cookieHeader, /Secure/);
    assert.match(cookieHeader, /SameSite=Strict/);
    cookie = cookieHeader.split(";")[0];
    const browserData = await response.text();
    assert.doesNotMatch(browserData + cookie, new RegExp(`${proof}|${bearer}|private refresh token`));
  }
  return cookie;
}

test("blocks foreign-origin login, caller-provided bearer, and unlisted routes", async () => {
  const body = { email: "fixture@example.test", password: "test" };
  assert.equal((await handle("admin", "login", { method: "POST", body, requestOrigin: "https://elsewhere.example.test" }, forbiddenFetch)).status, 403);
  assert.equal((await handle("client", "kyc", { headers: { Authorization: `Bearer ${bearer}` } }, forbiddenFetch)).status, 401);
  assert.equal((await handle("admin", "queue/export", {}, forbiddenFetch)).status, 404);
});

test("browser login hides challenge, proof, access and refresh credentials and binds its audience", async () => {
  const cookie = await login();
  const rebranded = cookie.replace("uvse-admin-flow", "uvse-client-flow");
  assert.equal((await handle("client", "kyc", { cookie: rebranded }, forbiddenFetch)).status, 401);
});

test("review queue defaults to the authenticated organization and requires review capability", async () => {
  const cookie = await login();
  const paths = [];
  const response = await handle("admin", "queue", { cookie }, async (target, init) => {
    paths.push(target.pathname + target.search);
    assert.equal(new Headers(init.headers).get("Authorization"), `Bearer ${bearer}`);
    if (paths.length === 1) return Response.json({ audience: "admin", capabilities: ["kyc.review"], organization_id: scope });
    return Response.json({ cases: [] });
  });
  assert.equal(response.status, 200);
  assert.deepEqual(paths, ["/api/v1/auth/session?audience=admin", `/api/v1/admin/kyc/pending?organization_id=${scope}`]);
  let calls = 0;
  const denied = await handle("admin", "queue", { cookie }, async () => {
    calls++;
    return Response.json({ audience: "admin", capabilities: [], organization_id: scope });
  });
  assert.equal(denied.status, 403);
  assert.equal(calls, 1);
});

test("reviewers can load scoped directory pages and request a descendant queue", async () => {
  const cookie = await login();
  const path = `queue/scopes?cursor=${scope}`;
  const response = await handle("admin", path, { cookie }, async (target, init) => {
    if (target.pathname === "/api/v1/auth/session") return reviewer();
    assert.equal(target.pathname + target.search, `/api/v1/admin/community?cursor=${scope}`);
    assert.equal(new Headers(init.headers).get("Authorization"), `Bearer ${bearer}`);
    return Response.json({
      organizations: [{ id: subject, name: "Fixture KYC group", kind: "group", contact_email: "private@example.test" }],
      next_cursor: asset,
    });
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), {
    organizations: [{ id: subject, name: "Fixture KYC group" }], next_cursor: asset,
  });
  const queue = await handle("admin", `queue?organization_id=${subject}`, { cookie }, async target => {
    if (target.pathname === "/api/v1/auth/session") return reviewer();
    assert.equal(target.pathname + target.search, `/api/v1/admin/kyc/pending?organization_id=${subject}`);
    return Response.json({ cases: [{ subject_id: asset }] });
  });
  assert.equal(queue.status, 200);
  assert.deepEqual(await queue.json(), { cases: [{ subject_id: asset }] });
});

test("scope overrides retain FastAPI authorization and reject malformed query input", async () => {
  const cookie = await login();
  const denied = await handle("admin", `queue?organization_id=${subject}`, { cookie }, async target => {
    if (target.pathname === "/api/v1/auth/session") return reviewer();
    assert.equal(target.pathname + target.search, `/api/v1/admin/kyc/pending?organization_id=${subject}`);
    return Response.json({ message: "private upstream error" }, { status: 403 });
  });
  assert.equal(denied.status, 403);
  assert.doesNotMatch(await denied.text(), /private upstream error/);
  for (const path of ["queue?organization_id=bad", `queue?organization_id=${scope}&organization_id=${subject}`,
    "queue?limit=100", "queue/scopes?cursor=bad", `queue/scopes?cursor=${scope}&limit=100`]) {
    assert.equal((await handle("admin", path, { cookie }, forbiddenFetch)).status, 400);
  }
  assert.equal((await handle("client", "queue/scopes", {}, forbiddenFetch)).status, 404);
  const withoutCapability = await handle("admin", "queue/scopes", { cookie }, async target => {
    assert.equal(target.pathname, "/api/v1/auth/session");
    return Response.json({ audience: "admin", capabilities: [], organization_id: scope });
  });
  assert.equal(withoutCapability.status, 403);
});

test("same-origin document viewing redacts all storage-specific headers", async () => {
  const cookie = await login();
  const response = await handle("admin", `documents/${asset}`, { cookie }, async (target) => {
    if (target.pathname === "/api/v1/auth/session") return reviewer();
    assert.equal(target.pathname, `/api/v1/kyc/admin/documents/${asset}`);
    return new Response("%PDF synthetic", { headers: {
      "Content-Type": "application/pdf", "X-Sanity-Item": "private", "Set-Cookie": "upstream=secret",
      "Content-Disposition": 'attachment; filename="private-certificate.pdf"',
    } });
  });
  assert.equal(await response.text(), "%PDF synthetic");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(response.headers.get("X-Sanity-Item"), null);
  assert.equal(response.headers.get("Content-Disposition"), 'inline; filename="identity-document.pdf"');
  assert.match(response.headers.get("Content-Security-Policy"), /sandbox/);
});

test("a direct document URL still requires a current Web reviewer role", async () => {
  const cookie = await login();
  const response = await handle("admin", `documents/${asset}`, { cookie }, async target => {
    assert.equal(target.pathname, "/api/v1/auth/session");
    return Response.json({ audience: "admin", capabilities: [], organization_id: scope });
  });
  assert.equal(response.status, 403);
});

test("Client routes only accept supported evidence and preserve expected revisions", async () => {
  const cookie = await login("client");
  const file = new TextEncoder().encode("%PDF synthetic");
  assert.equal((await handle("client", "kyc/documents/unknown?expected_revision=2", {
    method: "PUT", cookie, body: file, headers: { "Content-Type": "application/pdf" },
  }, forbiddenFetch)).status, 404);
  const response = await handle("client", "kyc/documents/national_id_combined?expected_revision=2", {
    method: "PUT", cookie, body: file, headers: { "Content-Type": "application/pdf" },
  }, async (url, init) => {
    assert.equal(url.pathname, "/api/v1/kyc/client/documents/national_id_combined");
    assert.equal(url.search, "?expected_revision=2");
    assert.equal(new Headers(init.headers).get("Content-Type"), "application/pdf");
    assert.deepEqual(new Uint8Array(init.body), file);
    return Response.json({ status: "not_submitted", revision: 3 });
  });
  assert.equal(response.status, 200);
  const oversized = await handle("client", "kyc/documents/passport?expected_revision=2", {
    method: "PUT", cookie, body: new Uint8Array(4 * 1024 * 1024 + 1), headers: { "Content-Type": "image/png" },
  }, forbiddenFetch);
  assert.equal(oversized.status, 413);
});

test("FastAPI decision denials retain their status and discard raw upstream details", async () => {
  const cookie = await login();
  const response = await handle("admin", `queue/${subject}/review`, {
    method: "POST", cookie, body: { expected_revision: 3, decision: "verified", reason_code: "manual_review" },
  }, async (target, init) => {
    if (target.pathname === "/api/v1/auth/session") return reviewer();
    assert.equal(target.pathname, `/api/v1/admin/kyc/${subject}/review`);
    assert.deepEqual(JSON.parse(init.body), { expected_revision: 3, decision: "verified", reason_code: "manual_review" });
    return Response.json({ error: { code: "kyc_access_denied", message: "private upstream diagnostic" } }, { status: 403 });
  });
  assert.equal(response.status, 403);
  assert.doesNotMatch(await response.text(), /private upstream diagnostic/);
});
