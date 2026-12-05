import { defineRoute } from "@raayti/shared/routes";

/**
 * The marketing site's route table: every page under `src/app/[locale]`, declared once.
 *
 * Link by naming an entry, never by spelling a path (`raayti/no-raw-internal-path`):
 * `routes.home.generate()`. In-page anchors (`#start`, `#faq`) are not routes and pass the lint as
 * they are. `routes.test.ts` fails when an entry here has no `page.tsx`, or a `page.tsx` is missing
 * here, so entries arrive with their pages: `signup` (P9) is still to come.
 * The not-found catch-all (`[...rest]`) is not a page anyone links to and is not listed.
 */
export const routes = {
    home: defineRoute("/"),
    /** The lead form's result page (`?s=ok&m=…` / `?s=invalid` / `?s=down`): where a no-JS submit lands. */
    start: defineRoute("/start"),
    terms: defineRoute("/terms"),
    privacy: defineRoute("/privacy"),
    contact: defineRoute("/contact"),
    /** The share card's layout, for `scripts/render-og.mjs` to screenshot. Development only: 404 in production. */
    ogPreview: defineRoute("/og-preview"),
} as const;
