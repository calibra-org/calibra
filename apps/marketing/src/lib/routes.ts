import { defineRoute } from "@raayti/shared/routes";

/**
 * The marketing site's route table: every page under `src/app/[locale]`, declared once.
 *
 * Link by naming an entry, never by spelling a path (`raayti/no-raw-internal-path`):
 * `routes.home.generate()`. In-page anchors (`#start`, `#faq`) are not routes and pass the lint as
 * they are. `routes.test.ts` fails when an entry here has no `page.tsx`, or a `page.tsx` is missing
 * here, so entries arrive with their pages: `terms`, `privacy`, `contact` and `start` (P5),
 * `ogPreview` (P6) and `signup` (P9).
 */
export const routes = {
    home: defineRoute("/"),
} as const;
