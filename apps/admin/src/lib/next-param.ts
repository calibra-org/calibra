import { locales } from "@raayti/shared/i18n";

import { isShopSlug } from "./tenant/constants";

/**
 * The `next` parameter of the sign-in pages (`docs/multi-workspace.md` §2.1.1): where to go once
 * signed in. Only **page routes** pass: an account page (`/shops`, `/account`, `/invite`, `/oauth/consent`) or a shop
 * page (`/<slug>/…`), optionally behind a locale prefix. API routes (`/api/signup-handoff?code=…`,
 * `/api/impersonate?token=…`), `_next`, `dev`, `login`, `logout` and SSE paths are refused, so a
 * crafted link cannot bounce a token landing through the sign-in.
 */

const ACCOUNT_PAGE_SEGMENTS: ReadonlySet<string> = new Set(["shops", "account", "invite", "oauth"]);
const LOCALES: ReadonlySet<string> = new Set(locales);

/** Every check of one form (raw or decoded) of the value. */
function acceptable(value: string): boolean {
    if (!value.startsWith("/")) return false;
    if (value.startsWith("//") || value.startsWith("/\\")) return false;
    if (value.includes("\\")) return false;
    /** C0 controls (tab, CR, LF, …) and DEL. */
    // oxlint-disable-next-line eslint/no-control-regex -- matching control characters is the point: a `next` carrying CR/LF/tab is refused
    if (/[\u0000-\u001f\u007f]/.test(value)) return false;
    if (/%2f|%5c/i.test(value)) return false;

    const path = value.split(/[?#]/, 1)[0] ?? "";
    const segments = path.split("/").slice(1);
    if (segments.some((segment) => segment === "." || segment === "..")) return false;
    if (segments.some((segment) => segment === "__transmit")) return false;

    const first = LOCALES.has(segments[0] ?? "") ? segments[1] : segments[0];
    if (first === undefined || first === "") return false;
    return ACCOUNT_PAGE_SEGMENTS.has(first) || isShopSlug(first);
}

/**
 * The value when it is a safe page route, else `/` (the resolver). The value is percent-decoded
 * once and both forms must pass every rule.
 */
export function sanitizeNext(raw: string | null | undefined): string {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return "/";
    let decoded: string;
    try {
        decoded = decodeURIComponent(raw);
    } catch {
        return "/";
    }
    return acceptable(raw) && acceptable(decoded) ? raw : "/";
}
