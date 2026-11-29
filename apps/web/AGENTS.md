# apps/web

**Intentionally empty.** The storefront was dropped and will be rebuilt later as its own project. This workspace is a minimal Next.js 16 App Router placeholder (one "coming soon" page, Tailwind v4, `output: "standalone"`) kept only so the monorepo build, the Docker image, and spin's opt-in `--with-web` keep working.

- No tenant resolution, no i18n, no SDK usage — don't grow storefront features here piecemeal; the rebuild defines its own contract.
- The API's storefront endpoints (catalog, cart, checkout, payment, auth, account) stay in `apps/api` for the future storefront.
- Repo-wide rules in the root [`AGENTS.md`](../../AGENTS.md) still apply (pure Tailwind, no shadcn, never import `@calibra/panel-kit`).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
