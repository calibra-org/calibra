import { UNSAFE_IN_LINK } from "./href";
import { LINK_VERSION, type LinkLabel, type LinkValue } from "./model";
import { parseLinkInput } from "./parse";
import { type HrefContext, isLinkKind, kindDefinition, type LinkEntity } from "./registry";

/** Longest label override per locale. */
export const MAX_LINK_LABEL = 80;

function readLabel(raw: unknown): LinkLabel | null | "invalid" {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "object" || Array.isArray(raw)) return "invalid";
    const input = raw as Record<string, unknown>;
    const out: LinkLabel = {};
    for (const locale of ["fa", "en"] as const) {
        const value = input[locale];
        if (value === undefined || value === null) continue;
        if (typeof value !== "string") return "invalid";
        const text = value.replace(/\s+/g, " ").trim();
        if (text.length > MAX_LINK_LABEL || UNSAFE_IN_LINK.test(text) || /[<>]/.test(text)) return "invalid";
        if (text) out[locale] = text;
    }
    return out.fa || out.en ? out : null;
}

/**
 * Reads a stored or submitted structured link: validates its kind's fields through the registry and
 * returns the canonical value (unknown keys dropped, `v` set), or `null` when it is not a usable
 * link. Strings are not links here: see {@link coerceLink}.
 */
export function readLink(raw: unknown): LinkValue | null {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
    const input = raw as Record<string, unknown>;
    if (!isLinkKind(input.kind)) return null;
    if (input.v !== undefined && input.v !== LINK_VERSION) return null;
    const fields = kindDefinition(input.kind).read(input);
    if (fields === null) return null;
    const label = readLabel(input.label);
    if (label === "invalid") return null;
    const link = { v: LINK_VERSION, kind: input.kind, ...fields } as LinkValue;
    if (label) link.label = label;
    return link;
}

/** The outcome of reading a value that may be a legacy string link. */
export type CoercedLink = { ok: true; link: LinkValue | null } | { ok: false };

/**
 * Back-compat entry point for every stored link: `null` / `""` is no link, a structured value is
 * read with {@link readLink}, and a legacy string (`/category/253`, `/deals`, `https://…`) is parsed
 * into the matching structured link. A slug path the browser cannot turn into an id
 * (`/category/phones`) is kept as a `path` link, which still works; the API's migration and the
 * picker resolve those to ids. `ok: false` means the value is unsafe or malformed.
 */
export function coerceLink(raw: unknown): CoercedLink {
    if (raw === null || raw === undefined) return { ok: true, link: null };
    if (typeof raw === "string") {
        if (raw.trim() === "") return { ok: true, link: null };
        const parsed = parseLinkInput(raw);
        if (parsed.type === "invalid") return { ok: false };
        return { ok: true, link: parsed.link };
    }
    const link = readLink(raw);
    return link ? { ok: true, link } : { ok: false };
}

/**
 * The URL a link opens on `context.template`, built from the targets resolved for this request.
 * `null` when the target is missing or unpublished (the caller hides the link or falls back).
 * Internal paths are locale-less (`/category/phones`); the app's locale-aware `Link` prefixes them.
 */
export function resolveHref(link: LinkValue | null | undefined, context: HrefContext): string | null {
    if (!link) return null;
    return kindDefinition(link.kind).href(link as never, context);
}

/**
 * An id-based URL that needs no lookup (`/category/12`, `/product/7`): for places nothing resolves
 * later, such as rich text. The storefront redirects these to the localized slug. Kinds without an
 * id route (collections) need `entity` for their slug.
 */
export function stableHref(link: LinkValue, entity?: LinkEntity): string | null {
    const definition = kindDefinition(link.kind);
    return definition.stableHref ? definition.stableHref(link as never, entity) : null;
}
