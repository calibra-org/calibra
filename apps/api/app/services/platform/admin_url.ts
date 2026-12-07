import { adminDomainSuffix } from "#services/platform/domain_suffixes";
import env from "#start/env";

/**
 * Links into the admin (`docs/multi-workspace.md` §2.1): one origin for every shop, the shop in the
 * path (`https://dashboard.raayti.com/<slug>/…`). Account-level links (sign-in, reset, invitations, the
 * signup handoff, console impersonation) use {@link adminOrigin}; links into one shop's panel use
 * {@link adminShopUrl}.
 */

/**
 * The single admin origin (no trailing slash): `ADMIN_ORIGIN`, else `https://<ADMIN_DOMAIN_SUFFIX>`.
 *
 * Outside production one of the two must be set: the fallback is the production host, so a dev or
 * test link would otherwise carry a live token to `https://dashboard.raayti.com`. The spin writes
 * `ADMIN_ORIGIN`; `.env.test` pins it.
 */
export function adminOrigin(): string {
    const configured = env.get("ADMIN_ORIGIN");
    if (!configured && !env.get("ADMIN_DOMAIN_SUFFIX") && env.get("NODE_ENV") !== "production") {
        throw new Error("ADMIN_ORIGIN (or ADMIN_DOMAIN_SUFFIX) must be set outside production");
    }
    return (configured || `https://${adminDomainSuffix()}`).replace(/\/+$/, "");
}

/**
 * A page of one shop's admin: `ADMIN_URL_TEMPLATE` with `{slug}` substituted when set (an override
 * for an unusual deployment), else `<adminOrigin()>/<slug>`, then `path` (`/orders/12`; empty for
 * the shop's root, which opens its dashboard).
 */
export function adminShopUrl(slug: string, path = ""): string {
    const template = env.get("ADMIN_URL_TEMPLATE");
    const base = template ? template.replace("{slug}", encodeURIComponent(slug)) : `${adminOrigin()}/${encodeURIComponent(slug)}`;
    const suffix = path === "" || path.startsWith("/") || path.startsWith("?") ? path : `/${path}`;
    return `${base.replace(/\/+$/, "")}${suffix}`;
}
