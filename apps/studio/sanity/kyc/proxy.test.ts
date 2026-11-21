import assert from "node:assert/strict";
import test from "node:test";
import { proxyKycRequest } from "./proxy";

const studioOrigin = "https://studio.example.test";
const apiBaseUrl = "https://api.example.test";
const organizationId = "00000000-0000-4000-8000-000000000001";
const subjectId = "00000000-0000-4000-8000-000000000002";
const bearer = `Bearer ${"T".repeat(43)}`;

function makeRequest(
  path: string,
  options: RequestInit & { origin?: string; fetchSite?: string } = {},
) {
  const { origin, fetchSite, ...init } = options;
  const headers = new Headers(options.headers);
  if (origin !== undefined) headers.set("Origin", origin);
  if (fetchSite !== undefined) headers.set("Sec-Fetch-Site", fetchSite);
  return new Request(`${studioOrigin}/api/uvse/kyc/${path}`, { ...init, headers });
}

test("rejects routes outside the allowlist without calling FastAPI", async () => {
  let called = false;
  const response = await proxyKycRequest(
    makeRequest("admin/kyc/private/export", { method: "GET", headers: { Authorization: bearer } }),
    ["admin", "kyc", "private", "export"],
    { apiBaseUrl, fetchImpl: async () => { called = true; return Response.json({}); } },
  );
  assert.equal(response.status, 404);
  assert.equal(called, false);
});

test("requires same-origin requests for sensitive review mutations", async () => {
  let called = false;
  const response = await proxyKycRequest(
    makeRequest(`admin/kyc/${subjectId}/review`, {
      method: "POST",
      headers: { Authorization: bearer, "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "verified", expected_revision: 3, reason_code: "documents_match" }),
      origin: "https://attacker.example.test",
    }),
    ["admin", "kyc", subjectId, "review"],
    { apiBaseUrl, fetchImpl: async () => { called = true; return Response.json({}); } },
  );
  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test("validates pending queue scope and forwards only its allowlisted query", async () => {
  let called = false;
  const invalid = await proxyKycRequest(
    makeRequest(`admin/kyc/pending?organization_id=${organizationId}&debug=true`, {
      method: "GET",
      headers: { Authorization: bearer, "Sec-Fetch-Site": "same-origin" },
    }),
    ["admin", "kyc", "pending"],
    { apiBaseUrl, fetchImpl: async () => { called = true; return Response.json({ cases: [] }); } },
  );
  assert.equal(invalid.status, 400);
  assert.equal(called, false);

  const valid = makeRequest(`admin/kyc/pending?organization_id=${organizationId}&limit=20`, {
    method: "GET",
    headers: { Authorization: bearer, "Sec-Fetch-Site": "same-origin" },
  });
  const response = await proxyKycRequest(valid, ["admin", "kyc", "pending"], {
    apiBaseUrl,
    fetchImpl: async (input, init) => {
      called = true;
      assert.equal(new URL(String(input)).pathname, "/api/v1/admin/kyc/pending");
      assert.equal(new URL(String(input)).search, `?organization_id=${organizationId}&limit=20`);
      assert.equal(new Headers(init?.headers).get("Authorization"), bearer);
      assert.equal(init?.cache, "no-store");
      return Response.json({ cases: [] });
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store, private");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(called, true);
});

test("requires an in-memory bearer session on reviewer routes", async () => {
  const response = await proxyKycRequest(
    makeRequest(`admin/kyc/${subjectId}`, { method: "GET" }),
    ["admin", "kyc", subjectId],
    { apiBaseUrl, fetchImpl: async () => Response.json({}) },
  );
  assert.equal(response.status, 401);
});

test("passes only the private document MIME types and uses a synthetic inline name", async () => {
  const response = await proxyKycRequest(
    makeRequest("kyc/admin/documents/00000000-0000-4000-8000-000000000003", {
      method: "GET",
      headers: { Authorization: bearer, "Sec-Fetch-Site": "same-origin" },
    }),
    ["kyc", "admin", "documents", "00000000-0000-4000-8000-000000000003"],
    {
      apiBaseUrl,
      fetchImpl: async (_input, init) => {
        assert.match(new Headers(init?.headers).get("Accept") ?? "", /application\/pdf/);
        return new Response(new Uint8Array([37, 80, 68, 70, 45]), {
          headers: { "Content-Type": "application/pdf", "Content-Length": "5" },
        });
      },
    },
  );
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.equal(response.headers.get("Content-Disposition"), 'inline; filename="kyc-document.pdf"');
  assert.equal(response.headers.get("Cache-Control"), "no-store, private");
  assert.equal(response.headers.get("Content-Security-Policy"), "default-src 'none'; sandbox");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([37, 80, 68, 70, 45]));
});

test("forwards explicit manual KRA checker attestation through the fixed API origin", async () => {
  const body = {
    decision: "verified",
    expected_revision: 4,
    reason_code: "kra_pin_checker_active",
    manual_check_completed: true,
  };
  const response = await proxyKycRequest(
    makeRequest(`admin/kyc/${subjectId}/kra-pin-review`, {
      method: "POST",
      headers: {
        Authorization: bearer,
        "Content-Type": "application/json",
        Origin: studioOrigin,
      },
      body: JSON.stringify(body),
    }),
    ["admin", "kyc", subjectId, "kra-pin-review"],
    {
      apiBaseUrl,
      fetchImpl: async (input, init) => {
        assert.equal(String(input), `${apiBaseUrl}/api/v1/admin/kyc/${subjectId}/kra-pin-review`);
        const requestBody = init?.body;
        assert.ok(requestBody instanceof ArrayBuffer);
        assert.deepEqual(JSON.parse(new TextDecoder().decode(requestBody)), body);
        return Response.json({ status: "pending_verification", revision: 5 });
      },
    },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "pending_verification", revision: 5 });
});

test("rejects API base URLs with credentials, paths, queries, or non-local HTTP", async () => {
  const response = await proxyKycRequest(
    makeRequest("auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: studioOrigin },
      body: JSON.stringify({ audience: "admin" }),
    }),
    ["auth", "login"],
    { apiBaseUrl: "http://api.example.test/unsafe" },
  );
  assert.equal(response.status, 503);
});
