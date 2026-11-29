/**
 * Classification of a request `Host`:
 * - `subdomain` — a shop reached at `<slug>.<root>` (e.g. `aurora.shops.calibra.app`), or the spin's
 *   `<slug>.web.<spin>.calibra.localhost`.
 * - `custom` — a shop's own mapped domain (e.g. `acme.ir`); the API resolves it via `tenant_domains`.
 * - `platform` — the apex, bare `localhost`, the spin's infra hosts: not a shop.
 */
export type ResolvedHost = { kind: "subdomain"; slug: string } | { kind: "custom"; domain: string } | { kind: "platform" };

/** A subdomain label is a single DNS label of lowercase alphanumerics with internal dashes. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SPIN_SHOP_RE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.web\..+\.calibra\.localhost$/;
const LOOPBACK = new Set(["", "localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Resolve a raw `Host` header (may carry a `:port` and mixed case) to a tenant reference. The spin's
 * `<slug>.web.<spin>.calibra.localhost` resolves before the generic `*.calibra.localhost` → platform
 * fallback, which still catches the bare `web.<spin>` apex and every infra host.
 */
export function resolveHost(rawHost: string | null | undefined, root: string): ResolvedHost {
    if (!rawHost) return { kind: "platform" };
    const host = rawHost.trim().toLowerCase().replace(/:\d+$/, "");
    if (LOOPBACK.has(host)) return { kind: "platform" };
    const spinShop = SPIN_SHOP_RE.exec(host);
    if (spinShop) return { kind: "subdomain", slug: spinShop[1]! };
    if (host === root || host.endsWith(".calibra.localhost") || host === "calibra.localhost") return { kind: "platform" };
    const suffix = `.${root}`;
    if (host.endsWith(suffix)) {
        const slug = host.slice(0, -suffix.length);
        return SLUG_RE.test(slug) ? { kind: "subdomain", slug } : { kind: "platform" };
    }
    if (host.endsWith(".localhost")) return { kind: "platform" };
    return { kind: "custom", domain: host };
}

/** The tenant reference the API understands for a resolved host (slug or custom domain), or `null`. */
export function tenantRefFor(resolved: ResolvedHost): string | null {
    if (resolved.kind === "subdomain") return resolved.slug;
    if (resolved.kind === "custom") return resolved.domain;
    return null;
}
