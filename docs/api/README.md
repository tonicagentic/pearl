# Pearl API documentation

The internal Fumadocs portal starts at `/docs/api` with the MDX quickstart
and guides. `/docs/api/reference` renders reviewed Pearl contracts, and
`/docs/api/catalog` lists the remaining operations. `/docs/api/openapi.json`
serves the complete spec. Pearl serves the UI, search, and spec; there is no
hosted docs provider or runtime CDN. The UI does not execute API requests.

Set `PEARL_API_DOCS_EMAILS` to a comma-separated allowlist of verified
Pearl accounts for each hosted environment that should expose the docs.
Without an allowlist, hosted docs are unavailable. For local development
without a Pearl login, bind Next to loopback (`pnpm dev --hostname 127.0.0.1`)
and set `PEARL_API_DOCS_LOCAL=1`. Do not enable that opt-in on a shared dev
server. It has no effect in Vercel or production builds.

## Updating the reference

1. Add or update the operation in `scripts/api-docs-contracts.mjs`. Reuse
   the handler's validation schemas where possible. Describe authentication,
   expected errors, and streaming, binary or redirect behavior explicitly.
2. When documenting an existing inventory-only operation, remove its exact
   `METHOD /path` entry from `docs/api/legacy.json`. New operations should
   get contracts, not baseline exceptions.
3. Run `pnpm api:docs:generate` and commit the generated OpenAPI file.
   `pnpm api:docs:check` validates OpenAPI 3.1, compares it against
   independent route discovery and checks the committed file is current.
   GitHub CI also rejects additions to the inventory-only baseline.
4. Add behavioral tests for the handler. A complete inventory proves that a
   route appears in the spec, not that every response matches it at runtime.

The inventory covers Next App Router HTTP handler exports, including
Apple/Android association and other non-`/api` handlers, the actual Better
Auth HTTP routes behind its Next catch-all, and registered eve channel
routes including automations. It does not cover pages, React Server Actions,
implicit Next `HEAD`/`OPTIONS`, framework infrastructure endpoints, or
upstream APIs that Pearl only calls. The docs JSON and search routes are
excluded because they serve the documentation itself. A new catch-all has
to declare how its concrete operations are discovered.

The catalog labels inventory-only and Better Auth–generated entries
separately. Neither is presented as a reviewed Pearl contract. Review
compatibility before changing a published method, path, required field,
or auth requirement.
