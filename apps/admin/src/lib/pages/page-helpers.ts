import { normalizePageSlug, PAGE_SLUG_MAX, PAGES_SEGMENT, pageSlugPath, pageSlugProblem } from "@calibra/links";
import type { Locale } from "@calibra/shared/i18n";

import type { StatusTone } from "#/components/StatusBadge";
import { ProxyError } from "#/lib/queries/api-client";
import type { AdminPagePreset, PageDisplayStatus, PageReference, PageSlugCheck } from "#/lib/queries/pages";

/**
 * Pure helpers behind the admin Pages screens: slug feedback, the status pill, the API's error
 * envelopes and the "Linked from" grouping. Kept out of the components so they are unit-tested.
 */

/** The localized title of a page: the active locale's, else the Persian one (always present). */
export function pageTitle(title: { fa: string; en?: string | null }, locale: Locale): string {
    if (locale === "en" && title.en) return title.en;
    return title.fa;
}

/** The readable (decoded) storefront path of a slug, for display only: `/pages/درباره-ما`. */
export function readablePagePath(slug: string): string {
    return `/${PAGES_SEGMENT}/${slug}`;
}

/**
 * The address a shopper opens: the storefront origin, the English prefix when asked, and the
 * slug's path encoded once (`pageSlugPath`). `null` without a usable http(s) origin, so a link is
 * never built against a guessed host.
 */
export function storefrontPageUrl(origin: string | null | undefined, slug: string, locale: Locale): string | null {
    if (!origin) return null;
    try {
        const url = new URL(origin);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        return `${url.origin}${locale === "en" ? "/en" : ""}${pageSlugPath(slug)}`;
    } catch {
        return null;
    }
}

/**
 * The slug a new page gets from its titles (spec §2.5): the English title when there is one (a
 * Latin slug), else the Persian title (a Persian slug), else the preset's own short slug.
 */
export function autoSlug(titles: { fa: string; en: string }, presetSlug = ""): string {
    if (presetSlug) return presetSlug;
    const fromEn = normalizePageSlug(titles.en);
    if (fromEn) return fromEn;
    return normalizePageSlug(titles.fa);
}

/** What the slug field says under the input. `checking` while the server's answer is pending. */
export type SlugState =
    | { kind: "empty" }
    | { kind: "invalid" }
    | { kind: "reserved" }
    | { kind: "checking" }
    | { kind: "available" }
    | { kind: "unchanged" }
    | { kind: "taken" }
    | { kind: "history" };

/**
 * Folds the local rules (`pageSlugProblem` from `@calibra/links`, the same code the API runs) and
 * the debounced `slug-check` answer into one state. A local problem wins without waiting on the
 * network; a check for another slug (the typed value moved on) counts as still checking.
 */
export function slugState(slug: string, check: PageSlugCheck | undefined, current?: string): SlugState {
    if (slug.length === 0) return { kind: "empty" };
    const problem = pageSlugProblem(slug);
    if (problem === "invalid") return { kind: "invalid" };
    if (problem === "reserved") return { kind: "reserved" };
    if (current !== undefined && slug === current) return { kind: "unchanged" };
    if (check === undefined || check.slug !== slug) return { kind: "checking" };
    if (check.available) return { kind: "available" };
    if (check.reason === "taken") return { kind: "taken" };
    if (check.reason === "history") return { kind: "history" };
    if (check.reason === "reserved") return { kind: "reserved" };
    return { kind: "invalid" };
}

/** Whether a slug state lets the form submit (the server still has the final word). */
export function slugBlocksSave(state: SlugState): boolean {
    return (
        state.kind === "empty" ||
        state.kind === "invalid" ||
        state.kind === "reserved" ||
        state.kind === "taken" ||
        state.kind === "history"
    );
}

/**
 * Turns what the operator types into a slug as they type: the shared normalization, except that a
 * trailing separator survives, so "about " → "about-" while the next word is still being typed.
 */
export function typingSlug(input: string): string {
    const normalized = normalizePageSlug(input);
    const trailing = /[\s‌_-]$/.test(input) && normalized.length > 0 && normalized.length < PAGE_SLUG_MAX;
    return trailing ? `${normalized}-` : normalized;
}

/** The pill tone per display status. */
export function statusTone(status: PageDisplayStatus): StatusTone {
    switch (status) {
        case "published":
            return "success";
        case "scheduled":
            return "info";
        case "hidden":
            return "warning";
        case "trashed":
            return "danger";
        case "draft":
            return "neutral";
    }
}

/** One row of the API's `{ errors: [...] }` envelope. */
interface ApiErrorItem {
    message?: unknown;
    code?: unknown;
    rule?: unknown;
    field?: unknown;
    references?: unknown;
}

function errorItems(error: unknown): ApiErrorItem[] {
    if (!(error instanceof ProxyError)) return [];
    const body = error.body as { errors?: unknown } | undefined;
    return Array.isArray(body?.errors) ? (body.errors as ApiErrorItem[]) : [];
}

/** The domain error code of a failed call (`E_PAGE_REFERENCED`, `E_PAGES_LIMIT`, …), or `undefined`. */
export function pageErrorCode(error: unknown): string | undefined {
    for (const item of errorItems(error)) {
        if (typeof item.code === "string") return item.code;
        if (typeof item.rule === "string" && item.rule.startsWith("E_")) return item.rule;
    }
    return undefined;
}

/** The references a refused permanent delete (409 `E_PAGE_REFERENCED`) carried. */
export function referencesFromError(error: unknown): PageReference[] | null {
    for (const item of errorItems(error)) {
        if (item.code === "E_PAGE_REFERENCED" && Array.isArray(item.references)) return item.references as PageReference[];
    }
    return null;
}

/** Form fields a page write can be refused on. */
export type PageFormField =
    | "titleFa"
    | "titleEn"
    | "slug"
    | "seoFaTitle"
    | "seoFaDescription"
    | "seoEnTitle"
    | "seoEnDescription"
    | "ogImage";

const FIELD_MAP: Record<string, PageFormField> = {
    "title.fa": "titleFa",
    "title.en": "titleEn",
    slug: "slug",
    "seo.fa.title": "seoFaTitle",
    "seo.fa.description": "seoFaDescription",
    "seo.en.title": "seoEnTitle",
    "seo.en.description": "seoEnDescription",
    og_image_id: "ogImage",
};

/**
 * The 422 field errors of a page write (VineJS shape, plus the page rules `E_PAGE_SLUG_INVALID`,
 * `E_PAGE_SLUG_TAKEN` and `E_PAGE_MEDIA_NOT_FOUND`), keyed by form field. The messages are the
 * API's, already localized. Unknown fields are dropped (the caller toasts the first message).
 */
export function pageFieldErrors(error: unknown): Partial<Record<PageFormField, string>> {
    const out: Partial<Record<PageFormField, string>> = {};
    for (const item of errorItems(error)) {
        if (typeof item.field !== "string" || typeof item.message !== "string") continue;
        const field = FIELD_MAP[item.field];
        if (field !== undefined && out[field] === undefined) out[field] = item.message;
    }
    return out;
}

/** One place that links to a page, merged across the draft and live copy of the same document. */
export interface ReferenceGroup {
    key: string;
    /** The linking page, for page surfaces; `null` for the main shop design. */
    pageId: number | null;
    /** The linking page's title, or the API's label for the shop design. */
    label: { fa: string; en?: string };
    /** `footer`, a fixed page key (`home`, `product`, `listing`) or `content`. */
    scope: string | null;
    /** The link is in the live copy (shoppers see it), the draft, or both. */
    live: boolean;
    draft: boolean;
    /** How many sections link to the page there. */
    sections: number;
}

/**
 * Groups references by where they live (the shop design's footer, its home page, another page),
 * so the same footer link in the draft and the live design reads as one row marked "live + draft".
 */
export function groupReferences(references: readonly PageReference[]): ReferenceGroup[] {
    const groups = new Map<string, ReferenceGroup & { sectionIds: Set<string> }>();
    for (const ref of references) {
        const isPage = ref.surface === "page_draft" || ref.surface === "page_published" || ref.surface === "page_scheduled";
        const scope = isPage ? null : ref.page_key;
        const key = isPage ? `page:${ref.page_id}` : `design:${scope ?? ""}`;
        let group = groups.get(key);
        if (group === undefined) {
            group = {
                key,
                pageId: isPage ? ref.page_id : null,
                label: ref.label,
                scope,
                live: false,
                draft: false,
                sections: 0,
                sectionIds: new Set(),
            };
            groups.set(key, group);
        }
        if (ref.surface === "design_published" || ref.surface === "page_published") group.live = true;
        else group.draft = true;
        if (ref.section_id) group.sectionIds.add(ref.section_id);
        group.sections = Math.max(1, group.sectionIds.size);
    }
    return [...groups.values()].map(({ sectionIds: _ignored, ...group }) => group);
}

/**
 * Where to fix a reference in the Composer: the linking content page itself, else the design page it
 * lives on (a footer link is edited from any page; the home page is the natural place). `null` for
 * an unknown design page.
 */
export function referenceComposerTarget(group: Pick<ReferenceGroup, "pageId" | "scope">): string | null {
    if (group.pageId !== null) return `page:${group.pageId}`;
    if (group.scope === "footer" || group.scope === null) return "home";
    return group.scope === "home" || group.scope === "product" || group.scope === "listing" ? group.scope : null;
}

/** Whether the shop's footer (the site scope of the main design) links to the page. */
export function linkedFromFooter(references: readonly PageReference[]): boolean {
    return references.some(
        (ref) => (ref.surface === "design_draft" || ref.surface === "design_published") && ref.page_key === "footer",
    );
}

/** SEO length guidance (spec §8): soft warnings only, never a block. */
export const SEO_TITLE_SOFT_MAX = 60;
export const SEO_DESCRIPTION_SOFT_MIN = 70;
export const SEO_DESCRIPTION_SOFT_MAX = 160;

export type LengthHint = "ok" | "short" | "long";

export function seoTitleHint(value: string): LengthHint {
    return Array.from(value.trim()).length > SEO_TITLE_SOFT_MAX ? "long" : "ok";
}

export function seoDescriptionHint(value: string): LengthHint {
    const length = Array.from(value.trim()).length;
    if (length === 0) return "ok";
    if (length < SEO_DESCRIPTION_SOFT_MIN) return "short";
    if (length > SEO_DESCRIPTION_SOFT_MAX) return "long";
    return "ok";
}

/** The recommended presets (About, Contact, Terms, …) the shop has no page for yet. */
export function recommendedToCreate(presets: readonly AdminPagePreset[]): AdminPagePreset[] {
    return presets.filter((preset) => preset.recommended && !preset.exists);
}

/**
 * The `<title>` the storefront renders: the merchant's SEO title as is, else the page title with the
 * shop name after it (the storefront layout's `"%s | {shop}"` template).
 */
export function snippetTitle(seoTitle: string, pageName: string, shopName: string | null): string {
    if (seoTitle.trim()) return seoTitle.trim();
    const name = pageName.trim();
    if (!name) return "";
    return shopName ? `${name} | ${shopName}` : name;
}

/** The storefront's host (`volta.example.com`) for the address line, or `""` when unknown. */
export function shopHost(origin: string | null): string {
    if (!origin) return "";
    try {
        return new URL(origin).host;
    } catch {
        return "";
    }
}
