# Backend transition: uvse-web → uvse-api

## Workspace responsibilities

- **uvse-api:** independent FastAPI backend that owns API contracts, persistence and authorization. Its repository documentation and domain registry identify implemented, planned and unavailable capabilities; source presence alone is not release evidence.
- **uvse-web/apps/admin:** staff/operator web application, restricted to authorized workspace assignments. No member-personal-finance operations by default.
- **uvse-web/apps/client:** eligible member self-service web application. It does not gain staff administration merely because the user holds a staff identity.
- **uvse-web/apps/studio:** existing Sanity Studio for legal/content schemas and editorial workflows. Keep its data privacy, encryption, consent and publishing gates.
- **Dedicated mobile workspace:** separate Admin/Client Android applications consuming backend-owned OpenAPI contracts.

## Transition contract

FastAPI is the designated backend authority for UVSE operations. The Web scope covers returning-user profiles and identity verification. Signup, activation and other first-release business areas remain in the Mobile applications.

Any future Web authentication integration must use an implemented, reviewed FastAPI contract with server-defined audience and scope. Do not preserve or route through retired Django contracts. Never infer audience or user permissions from the web app URL, UI visibility, local browser state or user-supplied role headers.

A person may be a Member and hold multiple staff assignments; access to each app requires the appropriate active persona and scope. An Admin workspace selection cannot grant authority. Every protected call must be checked by backend authorization and auditable where required.

## Initial API connectivity bridge

Both web apps provide their own diagnostic endpoint:

- Admin: GET /api/platform-health
- Client: GET /api/platform-health

Configure UVSE_API_INTERNAL_URL as a **server-side only** environment variable, e.g. http://127.0.0.1:8000 for local development.

The route requests only GET /health/live from UVSE API and returns a minimal reachable/unavailable status. It does not forward credentials, leak the upstream URL, expose personal information or claim database readiness. An unavailable or unconfigured backend produces HTTP 503. Do not expose a general purpose URL proxy or use NEXT_PUBLIC_ for service secrets.

## Profile and reviewer routes

- Client `/profile` and `/settings` use active Client business sessions for profile, avatar and KYC. Avatar changes request the current owner revision with `GET /api/v1/client/profile/avatar`. The account address comes from the signed-in profile. Existing Mobile setup remains responsible for invitation proof, legal consent, email verification and activation.
- Admin `/kyc` fetches the current Admin business session from FastAPI. The queue uses only the organization in that response and requires `kyc.review`. FastAPI independently authorizes each queue request, document and case decision. The browser opens document bytes through a noncacheable authenticated bridge. Manual KRA checks take place through the official checker and the reviewer records their result in Admin Web.
- Next.js uses an allowlisted bridge and the exact configured HTTPS origin for request checks. A host-only, HttpOnly, SameSite Strict session cookie uses encryption authenticated to the app origin and audience. Only the Next.js server can recover the FastAPI credential. Login challenge and proof credentials are sealed the same way. Business sessions expire when the FastAPI access credential expires and sign-out calls FastAPI revocation.
- Configure `UVSE_API_INTERNAL_URL`, app-specific `UVSE_WEB_ORIGIN`, and a distinct private `UVSE_WEB_FLOW_KEY` per app. HTTP is allowed for loopback development. Private KYC material uses the backend's authorized storage and review path. Sanity Studio handles legal editorial work.

Run `pnpm kyc:test`, `pnpm lint`, `pnpm typecheck`, and `pnpm build` with the pinned toolchain. Production acceptance requires authenticated scoped journeys against the exact deployed API and authorized private storage configuration.
