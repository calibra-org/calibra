import "server-only";
import { refresh } from "next/cache";
import { headers } from "next/headers";

import { TEMPLATE_HEADER } from "#/lib/templates/registry";

import { needsServerRefresh } from "./render-policy";

/**
 * After a write: re-render the current page on the server only for templates that render personal
 * state there (see `needsServerRefresh`). The template comes from the proxy's request header (a
 * server action posts to the page URL, so the proxy always sets it); a missing or unknown value
 * keeps the re-render, the safe side.
 */
export async function refreshServerRendered(): Promise<void> {
    const store = await headers();
    if (needsServerRefresh(store.get(TEMPLATE_HEADER))) refresh();
}
