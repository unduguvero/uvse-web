import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type Audience = "client" | "admin";
type Stage = "totp" | "selection" | "business";
type Flow = { stage: Stage; token: string; expires: number };
type Options = { origin?: string; api?: string; key?: string; allowLoopback: boolean; fetchImpl?: typeof fetch };
type QueryRule = "revision" | "upload";
type Route = { target: string; body?: "json" | "evidence" | "avatar"; output?: "document" | "avatar"; query?: QueryRule };

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const IMAGE_TYPES = ["image/jpeg", "image/png"];
const EVIDENCE_TYPES = ["application/pdf", ...IMAGE_TYPES];
const EVIDENCE_KINDS = new Set(["national_id_front", "national_id_back", "national_id_combined", "passport", "kra_pin_certificate"]);
const MAX_JSON = 16 * 1024;
const MAX_IMAGE = 4 * 1024 * 1024;
const MAX_PDF = 10 * 1024 * 1024;
const FAILURE = {
  400: "Check the information entered and try again.",
  401: "Sign in again to continue.",
  403: "The request was denied for this account or workspace.",
  404: "This item is unavailable.",
  409: "This record changed. Refresh the page before trying again.",
  413: "The selected file is too large.",
  415: "The selected file type is unsupported.",
  422: "FastAPI could not validate the information or evidence provided.",
  429: "Too many requests. Wait a moment before trying again.",
  502: "The service could not complete the request.",
  503: "The service is unavailable.",
} as const;

class Rejected extends Error {
  readonly status: keyof typeof FAILURE;
  constructor(status: keyof typeof FAILURE) {
    super(FAILURE[status]);
    this.status = status;
  }
}

function privateHeaders() {
  return new Headers({
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
  });
}

function fail(status: keyof typeof FAILURE) {
  return Response.json({ error: { message: FAILURE[status] } }, { status, headers: privateHeaders() });
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Rejected(502);
  return value as Record<string, unknown>;
}

function configuredOrigin(value: string | undefined, allowLoopback: boolean) {
  if (!value) throw new Rejected(503);
  const url = new URL(value);
  const local = allowLoopback && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Rejected(503);
  }
  return url;
}

function flowCookies(origin: URL, audience: Audience, configKey: string | undefined) {
  if (!configKey || !/^[0-9a-f]{64}$/i.test(configKey)) throw new Rejected(503);
  const key = Buffer.from(configKey, "hex");
  const aad = Buffer.from(`uvse-web:v1:${origin.origin}:${audience}`);
  const secure = origin.protocol === "https:";
  const name = `${secure ? "__Host-" : ""}uvse-${audience}-flow`;
  const attributes = `Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;

  return {
    read(request: Request, stage: Stage): Flow {
      const entry = request.headers.get("cookie")?.split(";").map(part => part.trim()).find(part => part.startsWith(`${name}=`));
      if (!entry) throw new Rejected(401);
      try {
        const bytes = Buffer.from(entry.slice(name.length + 1), "base64url");
        if (bytes.byteLength < 29 || bytes.byteLength > 512) throw new Error();
        const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
        decipher.setAAD(aad);
        decipher.setAuthTag(bytes.subarray(12, 28));
        const value = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
        const flow = JSON.parse(value.toString()) as Flow;
        if (flow.stage !== stage || !TOKEN.test(flow.token) || !Number.isFinite(flow.expires) || flow.expires <= Date.now()) {
          throw new Error();
        }
        return flow;
      } catch {
        throw new Rejected(401);
      }
    },
    seal(stage: Stage, token: unknown, expiresAt: unknown) {
      const expires = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
      if (typeof token !== "string" || !TOKEN.test(token) || !Number.isFinite(expires) || expires <= Date.now()) {
        throw new Rejected(502);
      }
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(aad);
      const encoded = Buffer.concat([cipher.update(JSON.stringify({ stage, token, expires })), cipher.final()]);
      const value = Buffer.concat([iv, cipher.getAuthTag(), encoded]).toString("base64url");
      const maxAge = Math.max(1, Math.floor((expires - Date.now()) / 1000));
      return `${name}=${value}; Max-Age=${maxAge}; ${attributes}`;
    },
    clear: `${name}=; Max-Age=0; ${attributes}`,
  };
}

function mediaType(headers: Headers) {
  return headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

async function readBytes(message: Request | Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = message.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    if (Number(message.headers.get("content-length") ?? 0) > limit) throw new Rejected(413);
    for (let entry = await reader.read(); !entry.done; entry = await reader.read()) {
      total += entry.value.byteLength;
      if (total > limit) throw new Rejected(413);
      chunks.push(entry.value);
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return result;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function inputJson(request: Request) {
  if (mediaType(request.headers) !== "application/json") throw new Rejected(415);
  const bytes = await readBytes(request, MAX_JSON);
  try { return record(JSON.parse(new TextDecoder().decode(bytes))); } catch { throw new Rejected(400); }
}

function clientRoute(path: string, method: string): Route | null {
  if (path === "profile" && method === "GET") return { target: "client/home" };
  if (path === "profile" && method === "PUT") return { target: "client/profile", body: "json" };
  if (path === "profile/avatar" && method === "GET") return { target: "client/profile/avatar" };
  if (path === "profile/avatar" && method === "PUT") return { target: "client/profile/avatar", body: "avatar" };
  if (path === "profile/avatar" && method === "DELETE") return { target: "client/profile/avatar", query: "revision" };
  const avatar = /^profile\/avatar\/([^/]+)$/.exec(path)?.[1];
  if (method === "GET" && avatar && UUID.test(avatar)) return { target: `client/${path}`, output: "avatar" };
  if (path === "kyc" && method === "GET") return { target: "kyc/client" };
  if (path === "kyc/submit" && method === "POST") return { target: "kyc/client/submit", body: "json" };
  const document = /^kyc\/documents\/([^/]+)$/.exec(path)?.[1];
  if (document && method === "PUT" && EVIDENCE_KINDS.has(document)) {
    return { target: `kyc/client/documents/${document}`, body: "evidence", query: "upload" };
  }
  if (document && method === "DELETE" && UUID.test(document)) {
    return { target: `kyc/client/documents/${document}`, query: "revision" };
  }
  return null;
}

function adminRoute(path: string, method: string): Route | null {
  const subject = /^queue\/([^/]+)(?:\/(review|kra-pin-review))?$/.exec(path);
  if (subject?.[1] && UUID.test(subject[1])) {
    if (method === "GET" && !subject[2]) return { target: `admin/kyc/${subject[1]}` };
    if (method === "POST" && subject[2]) return { target: `admin/kyc/${subject[1]}/${subject[2]}`, body: "json" };
  }
  const document = /^documents\/([^/]+)$/.exec(path)?.[1];
  if (method === "GET" && document && UUID.test(document)) return { target: `kyc/admin/documents/${document}`, output: "document" };
  return null;
}

function validateQuery(incoming: URLSearchParams, rule?: QueryRule) {
  if (!rule && incoming.size) throw new Rejected(400);
  if (!rule) return;
  const keys = [...incoming.keys()];
  const revision = incoming.get("expected_revision") ?? "";
  if (keys.length !== new Set(keys).size || !/^[0-9]{1,12}$/.test(revision)) throw new Rejected(400);
  if (keys.some(key => key !== "expected_revision" && (rule !== "upload" || key !== "replace_submission"))) throw new Rejected(400);
  const replace = incoming.get("replace_submission");
  if (replace !== null && replace !== "true" && replace !== "false") throw new Rejected(400);
}

function safePreview(value: unknown) {
  const preview = record(value);
  if (!Array.isArray(preview.contexts) || !Array.isArray(preview.missing_gates)) throw new Rejected(502);
  const contexts = preview.contexts.map(item => {
    const { reference, role, organization_name } = record(item);
    const { kind, id } = record(reference);
    if (typeof id !== "string" || !UUID.test(id) || typeof kind !== "string" || typeof role !== "string") throw new Rejected(502);
    return { reference: { kind, id }, role, organization_name: typeof organization_name === "string" ? organization_name : null };
  });
  return { contexts, setup_required: preview.missing_gates.length !== 0, next_cursor: preview.next_cursor ?? null };
}

function upstreamStatus(response: Response) {
  if (response.ok) return;
  void response.body?.cancel();
  throw new Rejected(Object.hasOwn(FAILURE, response.status) ? response.status as keyof typeof FAILURE : 502);
}

export async function handleFlowRequest(request: Request, parts: readonly string[], audience: Audience, options: Options): Promise<Response> {
  try {
    const origin = configuredOrigin(options.origin, options.allowLoopback);
    const api = configuredOrigin(options.api, options.allowLoopback);
    const cookie = flowCookies(origin, audience, options.key);
    const method = request.method;
    const incomingOrigin = request.headers.get("origin");
    const fetchSite = request.headers.get("sec-fetch-site");
    if ((incomingOrigin && incomingOrigin !== origin.origin) || (method !== "GET" && incomingOrigin !== origin.origin) ||
        (fetchSite && !["same-origin", "none"].includes(fetchSite))) throw new Rejected(403);
    const path = parts.join("/");
    const query = new URL(request.url).searchParams;

    async function call(target: string, type: string, body?: BodyInit, token?: string, methodOverride = method) {
      const headers = new Headers({ Accept: "application/json, application/pdf, image/png, image/jpeg" });
      if (body && type) headers.set("Content-Type", type);
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await (options.fetchImpl ?? fetch)(new URL(`/api/v1/${target}`, api), {
        method: methodOverride, headers, body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
      });
      upstreamStatus(response);
      return response;
    }

    async function session(token: string) {
      const response = await call(`auth/session?audience=${audience}`, "", undefined, token, "GET");
      const data = record(await response.json());
      if (data.audience !== audience || !Array.isArray(data.capabilities)) throw new Rejected(403);
      const scope = data.organization_id;
      const reviewScope = audience === "admin" && data.capabilities.includes("kyc.review") && typeof scope === "string" && UUID.test(scope) ? scope : null;
      return { reviewScope, name: typeof data.organization_name === "string" ? data.organization_name : null };
    }

    const headers = privateHeaders();
    if (method === "POST" && ["login", "login/totp", "login/contexts", "login/complete"].includes(path)) {
      validateQuery(query);
      const body = await inputJson(request);
      let payload: Record<string, unknown>;
      switch (path) {
        case "login": payload = { audience, email: body.email, password: body.password }; break;
        case "login/totp": payload = { audience, challenge_token: cookie.read(request, "totp").token, code: body.code }; break;
        case "login/contexts": payload = { audience, proof_token: cookie.read(request, "selection").token, cursor: body.cursor }; break;
        default: payload = { audience, proof_token: cookie.read(request, "selection").token, context: body.context }; break;
      }
      const data = record(await (await call(`auth/${path}`, "application/json", JSON.stringify(payload))).json());
      if (path === "login") {
        headers.set("Set-Cookie", cookie.seal("totp", data.challenge_token, data.expires_at));
        return Response.json({ stage: "totp" }, { headers });
      }
      if (path === "login/totp") {
        headers.set("Set-Cookie", cookie.seal("selection", data.proof_token, data.expires_at));
        return Response.json(safePreview(data.preview), { headers });
      }
      if (path === "login/contexts") return Response.json(safePreview(data), { headers });
      if (data.audience !== audience || data.purpose !== "business") throw new Rejected(502);
      headers.set("Set-Cookie", cookie.seal("business", data.access_token, data.expires_at));
      return Response.json({ stage: "business" }, { headers });
    }

    if (path === "logout" && method === "POST") {
      validateQuery(query);
      headers.set("Set-Cookie", cookie.clear);
      try {
        const token = cookie.read(request, "business").token;
        await call("auth/logout", "application/json", JSON.stringify({ audience }), token);
      } catch (error) {
        if (!(error instanceof Rejected && error.status === 401)) {
          return Response.json({ error: { message: "Browser session cleared. Server sign-out could not be confirmed." } }, { status: 502, headers });
        }
      }
      return new Response(null, { status: 204, headers });
    }

    if (method === "GET" && (path === "session" || (audience === "admin" && ["queue", "queue/scopes"].includes(path)))) {
      const queryKey = path === "queue/scopes" ? "cursor" : "organization_id";
      const value = query.get(queryKey);
      if (query.size && (path === "session" || query.size !== 1 || value === null || !UUID.test(value))) {
        throw new Rejected(400);
      }
      const { token } = cookie.read(request, "business");
      const { reviewScope, name } = await session(token);
      if (path === "session") return Response.json({ can_review: reviewScope !== null, organization_name: name }, { headers });
      if (!reviewScope) throw new Rejected(403);
      if (path === "queue/scopes") {
        const listing = await call(`admin/community${value ? `?cursor=${value}` : ""}`, "", undefined, token);
        const { organizations, next_cursor } = record(await listing.json());
        if (!Array.isArray(organizations) || (next_cursor !== null && (typeof next_cursor !== "string" || !UUID.test(next_cursor)))) {
          throw new Rejected(502);
        }
        const options = organizations.flatMap(item => {
          const { id, name } = record(item);
          if (typeof id !== "string" || !UUID.test(id) || typeof name !== "string") throw new Rejected(502);
          return id === reviewScope ? [] : [{ id, name }];
        });
        return Response.json({ organizations: options, next_cursor }, { headers });
      }
      const queue = await call(`admin/kyc/pending?organization_id=${value ?? reviewScope}`, "", undefined, token);
      return Response.json(await queue.json(), { headers });
    }

    const route = audience === "client" ? clientRoute(path, method) : adminRoute(path, method);
    if (!route) throw new Rejected(404);
    validateQuery(query, route.query);
    const { token } = cookie.read(request, "business");
    if (audience === "admin" && !(await session(token)).reviewScope) throw new Rejected(403);
    const target = route.target + (query.size ? `?${query}` : "");
    let body: BodyInit | undefined;
    let type = "";
    if (route.body === "json") {
      body = JSON.stringify(await inputJson(request));
      type = "application/json";
    } else if (route.body === "evidence") {
      type = mediaType(request.headers);
      if (!EVIDENCE_TYPES.includes(type) || (path.endsWith("/national_id_combined") && type !== "application/pdf")) throw new Rejected(415);
      body = (await readBytes(request, type === "application/pdf" ? MAX_PDF : MAX_IMAGE)).buffer;
      if (!body.byteLength) throw new Rejected(400);
    } else if (route.body === "avatar") {
      type = request.headers.get("content-type") ?? "";
      if (mediaType(request.headers) !== "multipart/form-data") throw new Rejected(415);
      body = (await readBytes(request, MAX_IMAGE + MAX_JSON)).buffer;
      if (!body.byteLength) throw new Rejected(400);
    }
    const response = await call(target, type, body, token);
    if (route.output) {
      const kind = mediaType(response.headers);
      if (!(route.output === "avatar" ? IMAGE_TYPES : EVIDENCE_TYPES).includes(kind)) throw new Rejected(502);
      const content = await readBytes(response, kind === "application/pdf" ? MAX_PDF : MAX_IMAGE);
      const extension = kind === "application/pdf" ? "pdf" : kind === "image/jpeg" ? "jpg" : "png";
      headers.set("Content-Type", kind);
      headers.set("Content-Disposition", `inline; filename="${route.output === "avatar" ? "profile-avatar" : "identity-document"}.${extension}"`);
      headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
      return new Response(content, { headers });
    }
    if (mediaType(response.headers) !== "application/json") throw new Rejected(502);
    const data = await response.json();
    return Response.json(path === "profile" && method === "GET" ? { profile: record(data).profile } : data, { headers });
  } catch (error) {
    return fail(error instanceof Rejected ? error.status : 502);
  }
}
