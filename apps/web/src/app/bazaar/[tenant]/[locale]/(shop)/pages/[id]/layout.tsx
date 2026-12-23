import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/**
 * Under Cache Components each dynamic segment needs one build-time value; the placeholder renders the
 * template's not-found page. Real pages render on their first request and are then cached per URL,
 * tagged with the page's own tag and `pagerefs` (docs/pages.md §6.5). The proxy resolved the slug,
 * so this route only ever sees an id of a live page (or the editor's frame).
 */
export function generateStaticParams(): { id: string }[] {
    return [{ id: "__shell__" }];
}

/**
 * A content page's client copy (the reused home rails and banners). No `fallback`, as on the home: the
 * copy is there with the chrome, and the page has its own placeholder, which knows the page's title.
 */
export default function ContentPageLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="content">{children}</ClientMessages>;
}
