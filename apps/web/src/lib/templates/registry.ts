/**
 * Storefront template registry. A shop picks its template per tenant (`tenants.template_key`, edited
 * in the console); every template is a route tree inside this one app, and the proxy rewrites each
 * request into the tree of the shop's template. The visitor's URL never changes.
 *
 * - `default` lives at `app/[locale]/**` (route prefix `""`).
 * - `bazaar` lives at `app/bazaar/[tenant]/[locale]/**` (route prefix `/bazaar`, plus the shop slug
 *   as a route param: its pages are cached per shop as prerendered shells, docs/performance.md §8.2).
 *
 * Adding a template is a new route tree + one line here. Pure module: imported by the proxy and by
 * tests, so it must not touch `next/headers` or the network.
 */

/** Every template this app implements, keyed by the API's `template_key`. */
export const TEMPLATES = {
    default: { key: "default", routePrefix: "", tenantSegment: false },
    bazaar: { key: "bazaar", routePrefix: "/bazaar", tenantSegment: true },
} as const;

export type TemplateKey = keyof typeof TEMPLATES;
export type Template = (typeof TEMPLATES)[TemplateKey];

/** The template a shop falls back to when nothing else applies. */
export const DEFAULT_TEMPLATE: Template = TEMPLATES.default;

/** Cookie that overrides the shop's template while previewing (dev, or `TEMPLATE_PREVIEW=1`). */
export const TEMPLATE_PREVIEW_COOKIE = "calibra_template_preview";

/** Query parameter that sets (`?template=bazaar`) or clears (`?template=`) the preview cookie. */
export const TEMPLATE_PREVIEW_PARAM = "template";

/** Request header the proxy sets with the resolved template key, for server code that needs it. */
export const TEMPLATE_HEADER = "x-calibra-template";

/** Internal path segment the reserved-path guard rewrites to; no route matches it, so it 404s. */
export const RESERVED_NOT_FOUND_SEGMENT = "_reserved";

/** Whether `key` names a registered template. */
export function isTemplateKey(key: unknown): key is TemplateKey {
    return typeof key === "string" && Object.hasOwn(TEMPLATES, key);
}

/** The registered template for a key, or `null` for an unknown/absent key. */
export function resolveTemplate(key: string | null | undefined): Template | null {
    return isTemplateKey(key) ? TEMPLATES[key] : null;
}

/**
 * The first path segment of every non-empty route prefix (`bazaar`). These segments address an
 * internal route tree and are never valid as a public shop path.
 */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set(
    Object.values(TEMPLATES)
        .map((t) => t.routePrefix.split("/").find(Boolean))
        .filter((s): s is string => Boolean(s)),
);

/**
 * The templates this deployment serves. `raw` is the optional comma-separated allow-list
 * (`TEMPLATE_KEYS`, read at runtime); empty or absent means every registered template. Unknown
 * names are ignored, and a list naming no registered template fails CLOSED to `default` only — a
 * typo can narrow what is served, never widen it to everything.
 */
export function allowedTemplates(raw: string | null | undefined): ReadonlySet<TemplateKey> {
    const all = Object.keys(TEMPLATES) as TemplateKey[];
    const names = (raw ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    if (names.length === 0) return new Set(all);
    const listed = names.filter(isTemplateKey);
    return new Set<TemplateKey>(listed.length > 0 ? listed : ["default"]);
}

/**
 * Pick the template for a request. A valid preview key (from the preview cookie) wins over the
 * shop's own key; both must be registered and allowed by this deployment. `null` means the shop's
 * template is not served here (the proxy shows the "misrouted" page).
 */
export function selectTemplate(input: {
    tenantKey: string | null | undefined;
    previewKey?: string | null;
    allowed: ReadonlySet<TemplateKey>;
}): Template | null {
    const preview = resolveTemplate(input.previewKey);
    if (preview && input.allowed.has(preview.key)) return preview;
    const own = resolveTemplate(input.tenantKey);
    return own && input.allowed.has(own.key) ? own : null;
}

/** The folder (under `app/`) a template's `[locale]` tree lives in: `bazaar/[tenant]` for bazaar. */
export function templateTreeDir(template: Template): string {
    const base = template.routePrefix.replace(/^\//, "");
    return template.tenantSegment ? `${base}/[tenant]` : base;
}

/** A shop slug as it may appear as the `[tenant]` route param (a DNS label, never the build placeholder). */
const TENANT_SEGMENT_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/**
 * The internal pathname a request renders from. `localized` is the locale-prefixed path next-intl
 * resolved (`/fa/product/x`); the template's prefix goes in front of it, followed by the shop slug
 * for a per-tenant tree (`/bazaar/electro/fa/product/x`). The default template's prefix is empty, so
 * its paths pass through unchanged. A per-tenant tree without a valid slug renders the template's
 * not-found page, never another shop's entry.
 *
 * A path whose first segment after the locale is reserved (`/bazaar/...`) goes to a path no route
 * matches, so it renders the template's not-found page: an internal tree can never be addressed
 * directly (`/bazaar/fa/cart` must not double as `/cart`).
 */
export function templatePathname(template: Template, localized: string, locale: string, tenantSlug?: string | null): string {
    const path = localized.startsWith("/") ? localized : `/${localized}`;
    const segments = path.split("/").filter(Boolean);
    const afterLocale = segments[0] === locale ? segments.slice(1) : segments;
    const slug = tenantSlug && TENANT_SEGMENT_RE.test(tenantSlug) ? tenantSlug : RESERVED_NOT_FOUND_SEGMENT;
    const prefix = template.tenantSegment ? `${template.routePrefix}/${slug}` : template.routePrefix;
    if (afterLocale[0] !== undefined && RESERVED_SEGMENTS.has(afterLocale[0])) {
        return `${prefix}/${locale}/${RESERVED_NOT_FOUND_SEGMENT}`;
    }
    if (prefix === "") return path;
    return `${prefix}${path === "/" ? "" : path}`;
}

/**
 * Read the preview change a URL requests: `?template=bazaar` → `"bazaar"`, `?template=` (or an
 * unknown key) → `""` (clear), no parameter → `null` (leave the cookie alone).
 */
export function previewRequest(searchParams: URLSearchParams): string | null {
    if (!searchParams.has(TEMPLATE_PREVIEW_PARAM)) return null;
    const value = searchParams.get(TEMPLATE_PREVIEW_PARAM)?.trim() ?? "";
    return isTemplateKey(value) ? value : "";
}
