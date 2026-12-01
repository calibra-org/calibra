import "server-only";
import type { StorefrontSchemas } from "@calibra/sdk";
import { headers } from "next/headers";
import { cache } from "react";

import { TENANT_DATA_HEADER, TENANT_HEADER } from "./constants";
import { isProxyMarked, PROXY_MARK_HEADER } from "./proxy-mark";

/** The public tenant profile + branding, exactly as `GET /storefront/tenant` returns it. */
export type StorefrontTenant = StorefrontSchemas["schemas"]["StorefrontTenant"];

/**
 * The active tenant for this request. The proxy already resolved the `Host`, validated the tenant
 * against the API, and serialized its profile into {@link TENANT_DATA_HEADER}, so the render path
 * needs no second round-trip. Shop routes never render without it — the proxy rewrites unknown,
 * suspended, and misrouted hosts to the platform pages — so `null` means a bug upstream. The header is
 * read only on a request the proxy marked (`proxy-mark.ts`): elsewhere it came from the browser.
 */
export const currentTenant = cache(async (): Promise<StorefrontTenant | null> => {
    const store = await headers();
    if (!isProxyMarked(store.get(PROXY_MARK_HEADER))) return null;
    const encoded = store.get(TENANT_DATA_HEADER);
    if (!encoded) return null;
    try {
        return JSON.parse(decodeURIComponent(encoded)) as StorefrontTenant;
    } catch {
        return null;
    }
});

/** Like {@link currentTenant} but throws when the tenant is absent. */
export async function requireTenant(): Promise<StorefrontTenant> {
    const tenant = await currentTenant();
    if (!tenant) throw new Error("requireTenant(): no tenant on the request — the proxy did not resolve a shop.");
    return tenant;
}

/** The tenant reference forwarded to the API (`X-Calibra-Tenant`), set by the proxy (marked requests only). */
export async function currentTenantRef(): Promise<string | null> {
    const store = await headers();
    if (!isProxyMarked(store.get(PROXY_MARK_HEADER))) return null;
    return store.get(TENANT_HEADER);
}
