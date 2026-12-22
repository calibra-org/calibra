import { defineRoute } from "@raayti/shared/routes";

/**
 * The marketing site's route table: every page under `src/app/[locale]`, declared once.
 *
 * Link by naming an entry, never by spelling a path (`raayti/no-raw-internal-path`):
 * `routes.home.generate()`. In-page anchors (`#start`, `#faq`) are not routes and pass the lint as
 * they are. `routes.test.ts` fails when an entry here has no `page.tsx`, or a `page.tsx` is missing
 * here, so entries arrive with their pages.
 * The not-found catch-all (`[...rest]`) is not a page anyone links to and is not listed.
 */
export const routes = {
    home: defineRoute("/"),
    /** The lead form's result page (`?s=ok&m=…` / `?s=invalid` / `?s=down`): where a no-JS submit lands. */
    start: defineRoute("/start"),
    /** Self-serve signup (P9): `?ref=` names the CTA; `?e=` and `?s=` are a no-JS submit's result. 404 while `NEXT_PUBLIC_SIGNUP_OPEN` is off. */
    signup: defineRoute("/signup"),
    terms: defineRoute("/terms"),
    privacy: defineRoute("/privacy"),
    contact: defineRoute("/contact"),
    /** The logo files, colours and usage rules, for the press, partners and the team. */
    brand: defineRoute("/brand"),
    /** The share card's layout, for `scripts/render-og.mjs` to screenshot. Development only: 404 in production. */
    ogPreview: defineRoute("/og-preview"),
} as const;
