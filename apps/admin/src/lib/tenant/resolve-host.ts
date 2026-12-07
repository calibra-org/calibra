import { ADMIN_ROOT, SHOP_SLUG_RE } from "./constants";

/**
 * Classification of a request `Host` reaching the admin app (`docs/multi-workspace.md` §5.2.2):
 * - `legacy` — an old per-shop host `<slug>.<ADMIN_ROOT>` (or `<slug>.admin.<domain>` when the root
 *   is `dashboard.<domain>`, see {@link legacyAdminRoots}) or the spin form
 *   `<slug>.admin.<spin>.raayti.localhost`. It only answers a 308 to the single host;
 *   `canonicalHost` is the admin host to send it to (built from the configured root or the matched
 *   spin pattern, never copied from an arbitrary `Host`).
 * - `invalid` — shaped like a legacy host, but the leading label is not a shop slug (all digits,
 *   two labels). Answered with a 404.
 * - `canonical` — everything else: the admin host itself, bare `localhost`, `127.0.0.1`, `[::1]`
 *   (perf runs on `localhost:<port>`), the spin admin host. These serve the app.
 */
export type AdminHost = { kind: "legacy"; slug: string; canonicalHost: string } | { kind: "invalid" } | { kind: "canonical" };

/** The spin's per-shop admin form: `<label>.admin.<spin>.raayti.localhost`. */
const SPIN_LEGACY_RE = /^([^.]+)\.(admin\.[a-z0-9]+(?:-[a-z0-9]+)*\.raayti\.localhost)$/;

/**
 * Classify `rawHost` (may carry a `:port` and mixed case). The port is not part of the result: the
 * redirect keeps it (see `legacyRedirectTarget`).
 *
 * @param rawHost the raw `Host` header
 * @param root the admin host; defaults to {@link ADMIN_ROOT}
 */
export function classifyAdminHost(rawHost: string | null | undefined, root: string = ADMIN_ROOT): AdminHost {
    if (!rawHost) return { kind: "canonical" };
    const host = hostname(rawHost);
    if (host === "" || host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === root) {
        return { kind: "canonical" };
    }
    const spin = SPIN_LEGACY_RE.exec(host);
    if (spin) return legacyFor(spin[1]!, spin[2]!);
    for (const legacyRoot of legacyAdminRoots(root)) {
        const suffix = `.${legacyRoot}`;
        if (host.endsWith(suffix)) return legacyFor(host.slice(0, -suffix.length), root);
    }
    return { kind: "canonical" };
}

/**
 * The hosts whose subdomains are old per-shop admin hosts: the root itself and, when the root is
 * `dashboard.<domain>`, the host it replaced (`admin.<domain>`), so `<slug>.admin.<domain>` keeps
 * redirecting after the rename. The bare `admin.<domain>` is redirected by the edge (Caddyfile).
 */
export function legacyAdminRoots(root: string): readonly string[] {
    const renamed = root.startsWith("dashboard.") ? `admin.${root.slice("dashboard.".length)}` : null;
    return renamed === null ? [root] : [renamed, root];
}

function legacyFor(label: string, canonicalHost: string): AdminHost {
    return SHOP_SLUG_RE.test(label) ? { kind: "legacy", slug: label, canonicalHost } : { kind: "invalid" };
}

/** The lowercased host name of a `Host` value, without its port (IPv6 brackets kept). */
export function hostname(rawHost: string): string {
    const host = rawHost.trim().toLowerCase();
    if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1);
    return host.split(":", 1)[0] ?? "";
}

/** The `:port` of a `Host` value (with the colon), or `""`. */
export function hostPort(rawHost: string): string {
    const host = rawHost.trim();
    const end = host.startsWith("[") ? host.indexOf("]") + 1 : 0;
    const colon = host.indexOf(":", end);
    if (colon === -1) return "";
    const port = host.slice(colon + 1);
    return /^\d{1,5}$/.test(port) ? `:${port}` : "";
}
