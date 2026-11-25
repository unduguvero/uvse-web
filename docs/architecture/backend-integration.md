# Backend transition: uvse-web → uvse-api

## Workspace responsibilities

- **uvse-api:** independent FastAPI backend that owns API contracts, persistence and authorization. Its repository documentation and domain registry identify implemented, planned and unavailable capabilities; source presence alone is not release evidence.
- **uvse-web/apps/admin:** staff/operator web application, restricted to authorized workspace assignments. No member-personal-finance operations by default.
- **uvse-web/apps/client:** eligible member self-service web application. It does not gain staff administration merely because the user holds a staff identity.
- **uvse-web/apps/studio:** existing Sanity Studio for legal/content schemas and editorial workflows. Keep its data privacy, encryption, consent and publishing gates.
- **Dedicated mobile workspace:** separate Admin/Client Android applications consuming backend-owned OpenAPI contracts.

## Transition contract

FastAPI is the designated backend authority for UVSE operations. The legacy Django runtime is retired and is not an active fallback. Do not wire Web Admin/Client sign-in or business flows to planned or empty API stubs; Web feature parity is deferred under the mobile-only first-release scope, and production remains NO-GO.

Any future Web authentication integration must use an implemented, reviewed FastAPI contract with server-defined audience and scope. Do not preserve or route through retired Django contracts. Never infer audience or user permissions from the web app URL, UI visibility, local browser state or user-supplied role headers.

A person may be a Member and hold multiple staff assignments; access to each app requires the appropriate active persona and scope. An Admin workspace selection cannot grant authority. Every protected call must be checked by backend authorization and auditable where required.

## Initial API connectivity bridge

Both web apps provide their own diagnostic endpoint:

- Admin: GET /api/platform-health
- Client: GET /api/platform-health

Configure UVSE_API_INTERNAL_URL as a **server-side only** environment variable, e.g. http://127.0.0.1:8000 for local development.

The route requests only GET /health/live from UVSE API and returns a minimal reachable/unavailable status. It does not forward credentials, leak the upstream URL, expose personal information or claim database readiness. An unavailable or unconfigured backend produces HTTP 503. Do not expose a general purpose URL proxy or use NEXT_PUBLIC_ for service secrets.

## Future integration

1. Generate versioned TypeScript clients from approved backend OpenAPI output with checked-in contract snapshots.
2. Create separate server-side Admin and Client BFF authentication/session flows with secure cookies and CSRF protection for state changes.
3. Apply scoped policy checks on the FastAPI side; Next.js BFFs only reduce token exposure, they are not the final authorization authority.
4. If Web integration is resumed, connect one approved FastAPI endpoint at a time and verify its authorization, privacy and failure behavior before expanding the scope.
5. Verify production CORS, app session boundaries, cookies, privacy, retry behavior, and backend rollback before routing live traffic.

The Web Admin/Client apps do not implement FastAPI-backed finance, onboarding or login flows. The Studio's separate, narrowly scoped integrations do not establish Web feature parity or production acceptance.
