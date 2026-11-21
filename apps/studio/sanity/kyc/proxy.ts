const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_JSON_BODY_BYTES = 16 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const JSON_MEDIA_TYPE = "application/json";
const PRIVATE_MEDIA_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

type RouteMatch = {
  upstreamPath: string;
  kind: "json" | "private_document";
  authenticated: boolean;
  query?: "pending";
};

type ProxyOptions = {
  apiBaseUrl: string | undefined;
  fetchImpl?: typeof fetch;
};

function jsonError(status: number, code: string, message: string): Response {
  return Response.json(
    { error: { code, message } },
    {
      status,
      headers: {
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

function routeMatch(path: readonly string[], method: string): RouteMatch | null {
  const joined = path.join("/");
  const authPaths = new Set([
    "auth/login",
    "auth/login/totp",
    "auth/login/contexts",
    "auth/login/complete",
  ]);
  if (method === "POST" && authPaths.has(joined))
    return { upstreamPath: `/api/v1/${joined}`, kind: "json", authenticated: false };

  const sessionRevokeId = /^auth\/sessions\/([^/]+)\/revoke$/.exec(joined)?.[1];
  if (method === "POST" && sessionRevokeId && UUID_PATTERN.test(sessionRevokeId))
    return { upstreamPath: `/api/v1/${joined}`, kind: "json", authenticated: true };

  if (method === "GET" && joined === "admin/kyc/pending")
    return {
      upstreamPath: "/api/v1/admin/kyc/pending",
      kind: "json",
      authenticated: true,
      query: "pending",
    };

  const kraReviewId = /^admin\/kyc\/([^/]+)\/kra-pin-review$/.exec(joined)?.[1];
  if (method === "POST" && kraReviewId && UUID_PATTERN.test(kraReviewId))
    return { upstreamPath: `/api/v1/${joined}`, kind: "json", authenticated: true };

  const reviewId = /^admin\/kyc\/([^/]+)\/review$/.exec(joined)?.[1];
  if (method === "POST" && reviewId && UUID_PATTERN.test(reviewId))
    return { upstreamPath: `/api/v1/${joined}`, kind: "json", authenticated: true };

  const detailsId = /^admin\/kyc\/([^/]+)$/.exec(joined)?.[1];
  if (method === "GET" && detailsId && UUID_PATTERN.test(detailsId))
    return { upstreamPath: `/api/v1/${joined}`, kind: "json", authenticated: true };

  const documentId = /^kyc\/admin\/documents\/([^/]+)$/.exec(joined)?.[1];
  if (method === "GET" && documentId && UUID_PATTERN.test(documentId))
    return {
      upstreamPath: `/api/v1/${joined}`,
      kind: "private_document",
      authenticated: true,
    };

  return null;
}

function upstreamBase(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const localHttp =
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !localHttp) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

function sameOrigin(request: Request, method: string): boolean {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return false;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  return method === "GET" || origin === new URL(request.url).origin;
}

function buildTargetUrl(
  base: URL,
  request: Request,
  match: RouteMatch,
): URL | null {
  const target = new URL(match.upstreamPath, base);
  if (match.query !== "pending") {
    if (new URL(request.url).search) return null;
    return target;
  }
  const incoming = new URL(request.url).searchParams;
  const keys = [...incoming.keys()];
  if (keys.some((key) => key !== "organization_id" && key !== "limit")) return null;
  const organizationId = incoming.get("organization_id");
  const limit = incoming.get("limit");
  if (!organizationId || !UUID_PATTERN.test(organizationId)) return null;
  if (limit !== null && (!/^[0-9]{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100))
    return null;
  target.searchParams.set("organization_id", organizationId);
  target.searchParams.set("limit", limit ?? "50");
  return target;
}

export async function proxyKycRequest(
  request: Request,
  path: readonly string[],
  options: ProxyOptions,
): Promise<Response> {
  const method = request.method.toUpperCase();
  const match = routeMatch(path, method);
  if (!match) return jsonError(404, "kyc_proxy_route_not_found", "KYC reviewer route not found.");
  if (!sameOrigin(request, method))
    return jsonError(403, "kyc_proxy_origin_denied", "This request must come from the Studio origin.");
  const base = upstreamBase(options.apiBaseUrl);
  if (!base)
    return jsonError(503, "kyc_proxy_unavailable", "KYC review service is not configured.");
  const target = buildTargetUrl(base, request, match);
  if (!target) return jsonError(400, "kyc_proxy_request_invalid", "KYC reviewer request is invalid.");

  const headers = new Headers();
  if (match.authenticated) {
    const authorization = request.headers.get("authorization") ?? "";
    if (!/^Bearer [A-Za-z0-9._~-]{32,4096}$/.test(authorization))
      return jsonError(401, "kyc_proxy_session_required", "Sign in again to continue KYC review.");
    headers.set("Authorization", authorization);
  }

  let body: ArrayBuffer | undefined;
  if (method !== "GET") {
    const incomingType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (incomingType !== JSON_MEDIA_TYPE)
      return jsonError(415, "kyc_proxy_content_type_invalid", "A JSON request body is required.");
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES)
      return jsonError(413, "kyc_proxy_body_too_large", "The reviewer request is too large.");
    body = await request.arrayBuffer();
    if (body.byteLength === 0 || body.byteLength > MAX_JSON_BODY_BYTES)
      return jsonError(body.byteLength > MAX_JSON_BODY_BYTES ? 413 : 400, "kyc_proxy_body_invalid", "The reviewer request body is invalid.");
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
        return jsonError(400, "kyc_proxy_body_invalid", "The reviewer request body is invalid.");
    } catch {
      return jsonError(400, "kyc_proxy_body_invalid", "The reviewer request body is invalid.");
    }
    headers.set("Content-Type", JSON_MEDIA_TYPE);
  }

  headers.set(
    "Accept",
    match.kind === "private_document"
      ? "application/pdf, image/jpeg, image/png"
      : JSON_MEDIA_TYPE,
  );

  let upstream: Response;
  try {
    upstream = await (options.fetchImpl ?? fetch)(target, {
      method,
      headers,
      body,
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    return jsonError(502, "kyc_proxy_upstream_unavailable", "The KYC review service could not be reached.");
  }

  const responseHeaders = new Headers({
    "Cache-Control": "no-store, private",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  if (upstream.status === 204) return new Response(null, { status: 204, headers: responseHeaders });
  if (!upstream.ok) {
    const errorType = upstream.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (errorType === JSON_MEDIA_TYPE) {
      responseHeaders.set("Content-Type", JSON_MEDIA_TYPE);
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    }
    await upstream.body?.cancel();
    return jsonError(502, "kyc_proxy_response_invalid", "The KYC review service returned an invalid response.");
  }
  if (match.kind === "private_document") {
    const rawContentType = upstream.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    const contentType = PRIVATE_MEDIA_TYPES.find((type) => type === rawContentType);
    if (!contentType) {
      await upstream.body?.cancel();
      return jsonError(502, "kyc_proxy_document_type_invalid", "The private document response is invalid.");
    }
    const maxBytes = contentType === "application/pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
    const contentLength = Number(upstream.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await upstream.body?.cancel();
      return jsonError(502, "kyc_proxy_document_too_large", "The private document response is too large.");
    }
    responseHeaders.set("Content-Type", contentType);
    responseHeaders.set("Content-Disposition", `inline; filename="kyc-document.${contentType === "application/pdf" ? "pdf" : contentType === "image/png" ? "png" : "jpg"}"`);
    responseHeaders.set("Content-Security-Policy", "default-src 'none'; sandbox");
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  }

  const contentType = upstream.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== JSON_MEDIA_TYPE) {
    await upstream.body?.cancel();
    return jsonError(502, "kyc_proxy_response_invalid", "The KYC review service returned an invalid response.");
  }
  responseHeaders.set("Content-Type", JSON_MEDIA_TYPE);
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
