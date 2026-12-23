"use client";

import { type ReactNode, Suspense, useState } from "react";

import { useHydrated } from "#/lib/client/use-hydrated";

/**
 * The loading boundary of a page whose content is cached for everyone: a real `<Suspense>` when the
 * shopper comes from another page of the shop, and none in the page's own HTML.
 *
 * React writes any boundary past its first 12.8 KB as the fallback first and the content after it,
 * swapped in by a script, even when the content was ready all along. A cached page has all of its
 * content with the chrome, so a boundary there would only flash a skeleton over a finished page (and
 * hide it from a reader without scripts). Without one the content is simply in the HTML, and a
 * "not found" met while reading it still answers with its 404 status. Inside the shop a click on a
 * page that is not cached yet shows `fallback` at once.
 *
 * Which of the two it is, is fixed when the boundary mounts, so hydration never rebuilds the page.
 * Not for a page that reads the shopper or the request: that needs a `LiveHole`.
 */
export function PageBoundary({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
    const hydrated = useHydrated();
    const [navigated] = useState(hydrated);
    return navigated ? <Suspense fallback={fallback}>{children}</Suspense> : children;
}
