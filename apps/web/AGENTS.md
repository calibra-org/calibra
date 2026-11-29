# apps/web

**Intentionally empty.** The storefront was dropped and will be rebuilt later as its own project. This workspace is a minimal Next.js 16 App Router placeholder (one "coming soon" page, Tailwind v4, `output: "standalone"`) kept only so the monorepo build, the Docker image, and spin's opt-in `--with-web` keep working.

- No tenant resolution, no i18n, no SDK usage — don't grow storefront features here piecemeal; the rebuild defines its own contract.
- The API's storefront endpoints (catalog, cart, checkout, payment, auth, account) stay in `apps/api` for the future storefront.
- Repo-wide rules in the root [`AGENTS.md`](../../AGENTS.md) still apply (pure Tailwind, no shadcn, never import `@calibra/panel-kit`).
