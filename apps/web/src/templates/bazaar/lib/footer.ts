import {
    formatPhone,
    isSealProvider,
    isSocialNetwork,
    phoneHref,
    type SealProvider,
    sealVerifyUrl,
    type SocialNetwork,
    socialUrl,
} from "@calibra/composer";
import { coerceLink, type LinkEntities, type LinkValue, labelOf, refKey, resolveHref } from "@calibra/links";

import { settingText } from "./home";

/**
 * The bazaar footer's pure rules: what each footer block shows, worked out from its stored settings
 * and the design's resolved references. Renderers only lay the result out; every URL here is built
 * by a rule (`resolveHref`, a network's or a seal provider's fixed template), never taken from what
 * the merchant typed.
 */

/** One link of a footer column, ready to render. */
export interface FooterLink {
    key: string;
    label: string;
    href: string;
    /** Leaves the shop (opens in a new tab, never prefetched). */
    external: boolean;
}

export interface FooterColumn {
    key: string;
    title: string;
    links: FooterLink[];
}

/** A top-level category the automatic column lists (the shell's tree node). */
export interface FooterCategory {
    name: string;
    href: string;
}

/** How many top categories the automatic column shows (the hand-written footer's six). */
export const TOP_CATEGORY_LINKS = 6;

export interface ColumnContext {
    locale: string;
    entities: LinkEntities;
    categories: readonly FooterCategory[];
    /** The template's name for a link that carries no label and names no row (a page, deals, …). */
    fallbackLabel: (link: LinkValue) => string | null;
}

/** The text a link shows: its own label, else the target row's name, else the template's name for it. */
export function linkLabel(link: LinkValue, context: Pick<ColumnContext, "locale" | "entities" | "fallbackLabel">): string | null {
    const own = labelOf(link, context.locale);
    if (own) return own;
    if ("id" in link && typeof link.id === "number") return context.entities[refKey(link.kind, link.id)]?.label ?? null;
    return context.fallbackLabel(link);
}

/**
 * The columns a shopper sees: a column's title in this locale, its links resolved to the targets'
 * current localized URLs (a deleted or unpublished target drops its link), or, for an automatic
 * column, the shop's first top-level categories. A column left with no link is not shown.
 */
export function footerColumns(raw: unknown, context: ColumnContext): FooterColumn[] {
    if (!Array.isArray(raw)) return [];
    const out: FooterColumn[] = [];
    for (const column of raw) {
        if (!column || typeof column !== "object") continue;
        const { id, title, source, links } = column as { id?: unknown; title?: unknown; source?: unknown; links?: unknown };
        const heading = settingText(title, context.locale);
        if (typeof id !== "string" || !heading) continue;
        const items: FooterLink[] =
            source === "top_categories"
                ? context.categories.slice(0, TOP_CATEGORY_LINKS).map((node) => ({
                      key: `${id}:${node.href}`,
                      label: node.name,
                      href: node.href,
                      external: false,
                  }))
                : columnLinks(id, links, context);
        if (items.length > 0) out.push({ key: id, title: heading, links: items });
    }
    return out;
}

function columnLinks(columnId: string, raw: unknown, context: ColumnContext): FooterLink[] {
    if (!Array.isArray(raw)) return [];
    const out: FooterLink[] = [];
    for (const item of raw) {
        const { id, link } = (item ?? {}) as { id?: unknown; link?: unknown };
        const coerced = coerceLink(link);
        if (!coerced.ok || !coerced.link) continue;
        const href = resolveHref(coerced.link, { template: "bazaar", entities: context.entities });
        const label = linkLabel(coerced.link, context);
        if (!href || !label) continue;
        out.push({
            key: typeof id === "string" ? id : `${columnId}:${href}`,
            label,
            href,
            external: coerced.link.kind === "url",
        });
    }
    return out;
}

/** One social profile, ready to render. */
export interface FooterSocial {
    network: SocialNetwork;
    url: string;
}

/** The stored profiles (already normalized by the validator) as profile URLs, in the merchant's order. */
export function footerSocial(raw: unknown): FooterSocial[] {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
        const { network, handle } = (item ?? {}) as { network?: unknown; handle?: unknown };
        if (!isSocialNetwork(network) || typeof handle !== "string" || handle === "") return [];
        return [{ network, url: socialUrl({ network, handle }) }];
    });
}

/** Social icons per row on a phone at most (44px targets in a 390px footer). */
const SOCIAL_PER_ROW = 7;
/** A desktop icon (36px) and the gap between two (6px). */
const SOCIAL_DESKTOP = { icon: 36, gap: 6 };

/**
 * How the social icons lay out (CSS variables for the block): on a phone, rows as even as the count
 * allows (9 icons → 5 + 4, never 7 + 2); on a desktop, one row, so the block asks for the width the
 * whole row needs (`--social-row`) and moves to its own line rather than wrapping its icons.
 */
export function socialLayout(count: number): Record<"--social-cols" | "--social-row", string> {
    const rows = Math.max(1, Math.ceil(count / SOCIAL_PER_ROW));
    const columns = Math.max(1, Math.ceil(count / rows));
    const row = count * SOCIAL_DESKTOP.icon + Math.max(0, count - 1) * SOCIAL_DESKTOP.gap;
    return { "--social-cols": String(columns), "--social-row": `${row}px` };
}

/** One trust seal tile, ready to render. */
export interface FooterSeal {
    provider: SealProvider;
    href: string;
}

/** The stored seals as verification links (fixed per-provider templates), in the merchant's order. */
export function footerSeals(raw: unknown): FooterSeal[] {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
        const { provider, id, code } = (item ?? {}) as { provider?: unknown; id?: unknown; code?: unknown };
        if (!isSealProvider(provider) || typeof id !== "string" || typeof code !== "string") return [];
        return [{ provider, href: sealVerifyUrl({ provider, id, code }) }];
    });
}

export interface FooterContact {
    phones: { display: string; href: string }[];
    email: { display: string; href: string } | null;
    hours: string | null;
    address: string | null;
}

/** The contact block's values in this locale; `null` when there is nothing to show. */
export function footerContact(settings: Record<string, unknown>, locale: string): FooterContact | null {
    const phones = (Array.isArray(settings.phones) ? settings.phones : [])
        .filter((phone): phone is string => typeof phone === "string" && /^\+?\d{4,15}$/.test(phone))
        .map((phone) => ({ display: formatPhone(phone), href: phoneHref(phone) }));
    const email =
        typeof settings.email === "string" && settings.email.includes("@")
            ? { display: settings.email, href: `mailto:${settings.email}` }
            : null;
    const hours = settingText(settings.hours, locale);
    const address = settingText(settings.address, locale);
    if (phones.length === 0 && !email && !hours && !address) return null;
    return { phones, email, hours, address };
}
