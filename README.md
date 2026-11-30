# Undugu Vero Social Ecosystem Web

`uvse-web` is the independent pnpm/Turborepo workspace for Admin and Client Web
and Sanity Studio. Returning members can manage their profile and KYC, and
authorized staff can review KYC in their assigned Admin Web workspace. FastAPI
owns identity, sessions, authorization, onboarding, consent and audit records.
Sanity supports approved legal publication and private storage through FastAPI.
Mobile remains responsible for signup and activation.

## Workspace

- `apps/admin` and `apps/client`: separate Next.js applications for the scoped
  reviewer queue and member profile.
- `packages/web-kyc`: shared Web forms and the allowlisted FastAPI bridge.
- `apps/studio`: Next.js-hosted Sanity Studio and legal-document schemas.
- `packages/design-tokens`: shared semantic design tokens.
- `scripts/seed-legal-documents.ts`: imports the supplied Terms and Privacy
  templates as unpublished, unapproved Sanity drafts.
- `scripts/recalculate-legal-hash.ts`: recalculates the canonical Portable Text
  hash for an unapproved draft.

## Local development

Use Node.js 24.22.3 from `.nvmrc` and pnpm 12.21.0 from `package.json`:

```bash
fnm use "$(cat .nvmrc)"
corepack enable
corepack pnpm install --frozen-lockfile
pnpm --filter @uvse/studio dev
pnpm --filter @uvse/admin-web dev
pnpm --filter @uvse/client-web dev
```

The Studio requires `NEXT_PUBLIC_SANITY_PROJECT_ID` and
`NEXT_PUBLIC_SANITY_DATASET`. These identify the project and dataset; they are
not write credentials. Import/hash scripts additionally require the
server-side `SANITY_STUDIO_API_TOKEN`. Keep that token out of browser bundles,
mobile apps, logs, and committed environment files. The API token must only
have the minimum dataset permissions needed by the specific script.

Generate ignored app-local `.env.local` files from
`assets/credentials/dev.env` and `assets/credentials/credentials.json` by
running `python3 assets/credentials/generate_env.py` from the workspace root.
The Studio's legal seed/hash commands load its generated `.env.local`; see
`../assets/credentials/README.md` for source synchronization and secret handling.

The configured Sanity dataset must be private. Sanity's asset CDN can serve
asset bytes publicly even for private datasets, so encrypt private consent
and profile files before sending them to storage. FastAPI stores KYC evidence
encrypted and handles authorized viewing through its private document endpoints.
Keep encryption keys in the backend secret manager and preserve old keys for
controlled recovery and rotation.

The Studio models `userConsent` documents at both baseline acceptance and final
onboarding completion. Baseline records are created by the backend with a
Sanity-generated document ID and a PostgreSQL-backed idempotency key; final
records link the encrypted, signed certificate asset. Baseline email/IP
snapshots remain personal data, so private-dataset access and the pending
account-deletion/pseudonymization controls are release requirements.

## Legal document lifecycle

The legal import command creates fixed `1.0.0` drafts with a future effective
date and `approvedForUse: false`:

```bash
pnpm --filter @uvse/studio legal:seed
```

Review drafts in Studio, verify the exact text and canonical hash, set an
approved effective date, and publish a new legal version only after authorized
legal review. Draft templates are intentionally not served to onboarding.
Never change an approved version; create and approve a new version instead.
The backend serves only the latest approved, effective Terms and Privacy
documents and checks the Portable Text hash before returning them.

## Verification and deployment

```bash
pnpm lint
pnpm typecheck
pnpm kyc:test
pnpm build
```

The Studio is part of the Next.js application and is deployed with the
`@uvse/studio` app. Production onboarding also requires a private Sanity
dataset, least-privilege read/write tokens, a stable AES-256-GCM asset
encryption key and key ID, an externally mounted PKCS#12 signing certificate,
and verified outbound email configuration. Missing signing or storage
configuration fails closed; a successful local build is not evidence of a
live Sanity deployment or production readiness.

The 1 December 2026 production dependency audit reported four high and five
moderate advisories through transitive Studio dependencies. The Admin and Client
application dependency paths had no findings in that audit. Rerun
`pnpm audit --prod` before a release and review the Studio findings separately.

See the [mobile onboarding and approved legal publication requirements](https://github.com/unduguvero/uvse/blob/main/docs/readiness/mobile-onboarding-consent-avatar-2026-11-20.md) together with the current Studio and FastAPI source. The deprecated `undugufcms` runbook is historical reference only and must not be used to configure active services.

## Backend ownership — FastAPI

The [uvse-api](https://github.com/unduguvero/uvse-api) FastAPI service is the designated backend authority for UVSE. Its repository documentation and domain registry distinguish implemented contracts from planned or unavailable domains; source presence does not establish production readiness. The deprecated Django runtime is not an active UVSE dependency.

This workspace already contains distinct `apps/admin` and `apps/client` Next.js shells and a Sanity Studio. They remain separate applications. Do not merge their sessions or infer permissions from frontend route selection.

Each web app offers a server-side, read-only `GET /api/platform-health` bridge to FastAPI's process liveness endpoint. Set `UVSE_API_INTERNAL_URL` **on the Next.js server only**. For returning-user business routes, set each app's `UVSE_WEB_ORIGIN` to its own HTTPS origin and its own `UVSE_WEB_FLOW_KEY` as 64 hexadecimal digits generated from 32 random bytes. Check the actual profile or review workflow separately from liveness. [Backend integration](docs/architecture/backend-integration.md)
