# Undugu Vero Social Ecosystem Web

`uvse-web` is the independent pnpm/Turborepo workspace for the future
authenticated Admin and Client web apps and the Sanity Studio. Django remains
the system of record for accounts, profile data, authorization, onboarding,
consent events, and audit records.

## Workspace

- `apps/admin` and `apps/client`: minimal Next.js shells for the planned web
  migration.
- `apps/studio`: Next.js-hosted Sanity Studio and legal-document schemas.
- `packages/design-tokens`: shared semantic design tokens.
- `scripts/seed-legal-documents.ts`: imports the supplied Terms and Privacy
  templates as unpublished, unapproved Sanity drafts.
- `scripts/recalculate-legal-hash.ts`: recalculates the canonical Portable Text
  hash for an unapproved draft.

## Local development

Use Node.js 24.x and the pnpm version pinned in `package.json`:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @uvse/studio dev
pnpm --filter @uvse/admin dev
pnpm --filter @uvse/client dev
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
asset bytes publicly even for private datasets, so privacy is not enforced by
dataset ACL alone: the backend encrypts identity images and consent PDFs before
upload and never returns asset URLs to the apps. Keep encryption keys in the
backend secret manager and preserve old keys for controlled recovery/rotation.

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
pnpm build
```

The Studio is part of the Next.js application and is deployed with the
`@uvse/studio` app. Production onboarding also requires a private Sanity
dataset, least-privilege read/write tokens, a stable AES-256-GCM asset
encryption key and key ID, an externally mounted PKCS#12 signing certificate,
and verified outbound email configuration. Missing signing or storage
configuration fails closed; a successful local build is not evidence of a
live Sanity deployment or production readiness.

The production dependency audit currently remains blocked by one high
`braces` and one moderate `uuid` advisory in transitive Sanity CLI dependencies.
The compatible `js-yaml` and `smol-toml` releases are pinned through workspace
overrides; the configured registry has no patched `braces` 3.x release, and
`uuid` 11 would be a major override for the dependent package. Re-run
`pnpm audit --prod` after upstream releases are available and do not treat this
workspace as release-cleared until the remaining findings are resolved or
formally risk-accepted.

See the backend
[Sanity onboarding runbook](../undugufcms/docs/operations/SANITY_ONBOARDING.md)
for secret setup, asset handling, retry behavior, and deployment gates.

## FastAPI transition — UVSE API

The new [uvse-api](https://github.com/miannilisso/uvse-api) is the **migration target**, not yet the source of truth for account, finance, membership, consent or authentication operations. The existing Django backend remains authoritative until individual operations pass parity and authorization tests.

This workspace already contains distinct `apps/admin` and `apps/client` Next.js shells and a Sanity Studio. They remain separate applications. Do not merge their sessions or infer permissions from frontend route selection.

Each web app offers a server-side, read-only `GET /api/platform-health` bridge to the new API's process liveness endpoint. Set `UVSE_API_INTERNAL_URL` **on the Next.js server only** to enable that check. It does not implement authentication or imply that the database or business endpoints are ready. See [backend integration plan](docs/architecture/backend-integration.md).
