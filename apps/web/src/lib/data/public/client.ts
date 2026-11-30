import "server-only";
import { type ApiClient, createApiClient } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";

import { shellFixture } from "./fixtures";
import { isTenantSlug } from "./tags";

/**
 * The shop a cached public read belongs to. Always an explicit argument of a cached loader, never
 * read from the request: the argument is part of the cache key, so one shop's entry can never answer
 * another shop (docs/performance.md §3.2, §8.6). The slug is the key because it is immutable, URL-safe
 * and the same whether the shop is reached on its subdomain or a custom domain.
 */
export interface TenantKey {
    readonly slug: string;
}

/** The build-time placeholder tenant: answered with typed empty fixtures, never the network. */
export const SHELL_TENANT: TenantKey = Object.freeze({ slug: "__shell__" });

/** A {@link TenantKey} for a slug; throws on anything that is not a shop slug (a bug upstream). */
export function tenantKeyOf(slug: string): TenantKey {
    if (!isTenantSlug(slug)) throw new Error(`tenantKeyOf(): "${slug}" is not a shop slug`);
    return { slug };
}

/** How long one public API call may take before the render gives up (same budget as `apiServer`). */
const API_TIMEOUT_MS = 15_000;

function apiBase(): string | undefined {
    return process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL;
}

/** The placeholder tenant's transport: fixtures for lists, 404 for details. */
const shellFetch: typeof fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const body = shellFixture(url);
    if (body === null) return Response.json({ errors: [{ message: "Not found", code: "E_NOT_FOUND" }] }, { status: 404 });
    return Response.json(body);
};

/**
 * The only cookie-free SDK client: the shop (`X-Calibra-Tenant: <slug>`) and the locale
 * (`Accept-Language`) come from the arguments, and nothing else is sent — no bearer token, no cart
 * cookie, no request header of any kind. It reads no request API, so it is safe inside
 * `'use cache'` scopes, whose entries are shared by every shopper of that shop. Personal reads go
 * through `apiServer()` (`lib/api.ts`) and never through this client.
 */
export function publicApi(tenant: TenantKey, locale: Locale): ApiClient {
    if (tenant.slug === SHELL_TENANT.slug) {
        return createApiClient({ baseUrl: "http://shell.invalid", locale, fetch: shellFetch });
    }
    const timed: typeof fetch = (input, init) => {
        const signals = [AbortSignal.timeout(API_TIMEOUT_MS)];
        if (init?.signal) signals.push(init.signal);
        if (input instanceof Request) signals.push(input.signal);
        return fetch(input, { ...init, signal: AbortSignal.any(signals) });
    };
    return createApiClient({
        baseUrl: apiBase(),
        locale,
        headers: { "x-calibra-tenant": tenant.slug },
        fetch: timed,
    });
}
