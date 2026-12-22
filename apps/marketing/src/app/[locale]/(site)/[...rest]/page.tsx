import { notFound } from "next/navigation";

/**
 * Every path no page claims (`/fa/<anything>` after the locale proxy's rewrite) ends here and renders
 * `[locale]/not-found.tsx` inside the site's layout. Without it, an unknown path would get Next's
 * bare default 404, outside the layout. Not a route anyone links to, so it is not in `routes.ts`.
 */
export default function CatchAll(): never {
    notFound();
}
