# UVSE Web repository agent rules

## Ownership and launch scope

- This is the independent `unduguvero/uvse-web` repository under `/home/mianni/Projects/unduguvero`. Its narrow responsibilities are the FastAPI session/BFF integration and any specifically required, approved Sanity legal publication path. FastAPI remains the identity, authorization, consent and domain authority.
- The first production release is Client/Admin mobile-only. Browser feature parity and SurfaceKit host adoption are deferred; do not promote them to launch blockers without a demonstrated legal or backend dependency.
- Preserve secure server-held sessions, separate Client/Admin audiences, CSRF protection, logout/revocation, server-side role/scope checks and the existing Sanity legal-review boundary. PostgreSQL remains the consent evidence authority.
- Never put privileged API or Sanity credentials in browser/mobile bundles; never publish drafts or store member consent, avatars, KYC documents or private files in public Sanity assets. Keep production readiness NO-GO until owner-approved evidence closes the documented gates.

## Workspace and verification

- Repositories remain independent under `/home/mianni/Projects/unduguvero`. Use `gh-unduguvero` for authenticated GitHub CLI operations and verify the `unduguvero` account; Git remotes use SSH identity `github-unduguvero`. Do not use bare `gh` for workspace operations.
- Pin JavaScript commands to Node.js 24.22.3 and pnpm 12.21.0 using `fnm exec --using=24.22.3 -- corepack pnpm ...`; preserve global workstation defaults and avoid broad dependency upgrades.
- Never reset or reseed reusable `uvse_e2e`; inspect it with read-only transactions. Run mutating persistence tests only against the guarded disposable database. Do not stage private `_local` runtime/evidence.
- Read the relevant UVSE readiness contract and this repository's actual source before changing behavior. Record exact repo SHA and distinguish local checks from legal, provider, device or production acceptance.
