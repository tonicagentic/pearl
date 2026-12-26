# Pearl API documentation

The internal Fumadocs portal starts at `/docs/api` with an overview of
Pearl's goals for self-employed people. Use `/docs/api/quickstart` to make
your first request. [System architecture](../../app/docs/api/content/architecture.mdx)
(`/docs/api/architecture`) explains how the web, mobile, and macOS apps
connect to Pearl's API, durable eve workflows, and Postgres.
[External services](../../app/docs/api/content/external-services.mdx)
(`/docs/api/external-services`) maps model providers, webhooks, mail, and
other service integrations. Use a fenced `mermaid` block with an `accTitle`
and `accDescr` in a guide to render an accessible diagram.
`/docs/api/agent-configuration`
explains model routing, tool access, memory, and compaction.
`/docs/api/streaming-and-retries` covers eve events and reconnects,
`/docs/api/rendering-stream-events` covers the Expo renderer, and
`/docs/api/thread-list-and-notifications` covers live chat status, SSE,
polling, and push. `/docs/api/reference` groups contracts by domain and
audience, and `/docs/api/catalog` searches all operations with links to
their contracts.

The [workflow guide](../../app/docs/api/content/workflows.mdx) (`/docs/api/workflows`)
organizes the docs by task: scheduled work and routines; businesses, goals
and Wiki; files; finances; cloud coding; connections; billing and usage;
and profile management. [Memory and recall](../../app/docs/api/content/memory.mdx)
(`/docs/api/memory`) explains saved preferences, history lookup, and the
settings and import flows.

The Code section covers [Code mode in eve](../../app/docs/api/content/code-mode.mdx),
[cloud Project Code](../../app/docs/api/content/cloud-coding.mdx),
[sandbox lifecycle and upgrades](../../app/docs/api/content/code-sandboxes.mdx),
and [local Code on macOS](../../app/docs/api/content/desktop-local-code.mdx).

Better Auth's generated contracts are labeled separately. `/docs/api/openapi.json`
serves the complete spec. Pearl hosts the UI, search, and spec, and the UI
does not execute API requests.

Set `PEARL_API_DOCS_EMAILS` to a comma-separated allowlist of verified
Pearl accounts for each hosted environment that should expose the docs.
Without an allowlist, hosted docs are unavailable. For local development
without a Pearl login, bind Next to loopback (`pnpm dev --hostname 127.0.0.1`)
and set `PEARL_API_DOCS_LOCAL=1`. Do not enable that opt-in on a shared dev
server. It has no effect in Vercel or production builds.

## Updating the reference

1. Add or update the operation in the relevant module under `scripts/api-docs/`.
   Register new modules in `scripts/api-docs-contracts.mjs`. Reuse the handler's
   validation schemas where possible. Describe authentication, expected errors,
   and streaming, binary or redirect behavior explicitly. Tag service, provider,
   and development routes so they aren't mistaken for client APIs.
2. Run `pnpm api:docs:generate` and commit the generated OpenAPI file.
   `pnpm api:docs:check` validates OpenAPI 3.1, compares it against
   independent route discovery and checks the committed file is current.
   The inventory-only baseline is empty; new operations must have a contract.
3. Add behavioral tests for the handler. `pnpm api:docs:test` runs the docs
   tests, including representative handler responses. An exact route inventory
   does not establish that every runtime response matches its schema.

The inventory covers Next App Router HTTP handler exports, including
Apple/Android association and other non-`/api` handlers, the actual Better
Auth HTTP routes behind its Next catch-all, and registered eve channel
routes including automations. It does not cover pages, React Server Actions,
implicit Next `HEAD`/`OPTIONS`, framework infrastructure endpoints, or
upstream APIs that Pearl only calls. The docs JSON and search routes are
excluded because they serve the documentation itself. A new catch-all has
to declare how its concrete operations are discovered.

GitHub CI compares previously reviewed `/api/v1` contracts and the chat
prepare, sync, and list-stream contracts with the base commit. It catches
removed operations, stricter credentials or required inputs, and selected
success status, media type, and schema regressions. It cannot prove behavioral
compatibility or catch every JSON Schema change. Keep existing clients working
when changing these contracts.
