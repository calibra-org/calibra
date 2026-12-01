import { isEntityKind, refKey } from "@calibra/links";

import type { Hint, PageHintRule } from "./hints";
import { CONTENT_PAGE, type TemplateManifest } from "./manifest";
import { type FaqItem, type LocalizedRich, richPlainText } from "./rich";
import type { DesignDocument, Issue, LocalizedText, PageComposition, PageDocument, SectionInstance, TextLocale } from "./types";
import { PAGE_DOCUMENT_SCHEMA } from "./validate";

/**
 * Merchant content pages (About, FAQ, Terms, landing pages…). A page's body is a {@link PageDocument}
 * stored on its own row; the theme and the site-wide footer come from the design. The editor and the
 * storefront merge the two into one view ({@link withPageComposition} + {@link mergeRefs}) so every
 * command, renderer and hint works on a content page like on a fixed one.
 */

/** Opening and closing marks of a preset placeholder (`⟦نام فروشگاه⟧`): text the merchant must replace. */
export const PLACEHOLDER_OPEN = "⟦";
export const PLACEHOLDER_CLOSE = "⟧";

/** A new, empty page document of the template (its content page's default composition). */
export function defaultPageDocument(manifest: TemplateManifest): PageDocument {
    return {
        schema: PAGE_DOCUMENT_SCHEMA,
        template: manifest.template,
        page: manifest.contentPage ? manifest.contentPage.defaultComposition() : { zones: {}, settings: {} },
    };
}

/** The design with `page` shown under {@link CONTENT_PAGE} (the editor's and the renderer's merged view). */
export function withPageComposition(design: DesignDocument, page: PageComposition): DesignDocument {
    return { ...design, pages: { ...design.pages, [CONTENT_PAGE]: page } };
}

/** Splits a merged view back into the design (without the content page) and the page composition. */
export function splitPageComposition(design: DesignDocument): { design: DesignDocument; page: PageComposition | null } {
    if (!Object.hasOwn(design.pages, CONTENT_PAGE)) return { design, page: null };
    const { [CONTENT_PAGE]: page, ...pages } = design.pages;
    return { design: { ...design, pages }, page: page ?? null };
}

/** Resolved reference maps (media, collections, categories, links), whatever their value shapes. */
export interface RefMaps {
    media: Record<string, unknown>;
    collections: Record<string, unknown>;
    categories: Record<string, unknown>;
    links: Record<string, unknown>;
}

/**
 * The refs of a merged view: the design's and the page's maps joined, the page's entry winning on a
 * clash (it was resolved with the page). Without the merge, page images and links render empty.
 */
export function mergeRefs<R extends RefMaps>(design: R, page: R): R {
    return {
        ...design,
        ...page,
        media: { ...design.media, ...page.media },
        collections: { ...design.collections, ...page.collections },
        categories: { ...design.categories, ...page.categories },
        links: { ...design.links, ...page.links },
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Visits every object in a JSON value (depth-first). */
function visitObjects(value: unknown, visit: (object: Record<string, unknown>) => void): void {
    if (Array.isArray(value)) {
        for (const item of value) visitObjects(item, visit);
        return;
    }
    if (!isRecord(value)) return;
    visit(value);
    for (const member of Object.values(value)) visitObjects(member, visit);
}

/**
 * Every link reference (`shop_page:5`, `category:12`) a document carries, anywhere: link fields,
 * slides, footer columns, rich-text runs. The API passes it as `tolerateMissingLinks` for the stored
 * draft so a row deleted under it never blocks the next save.
 */
export function linkRefKeys(doc: DesignDocument | PageDocument | null | undefined): Set<string> {
    const keys = new Set<string>();
    visitObjects(doc, (object) => {
        const id = object.id;
        if (
            typeof object.kind === "string" &&
            isEntityKind(object.kind) &&
            typeof id === "number" &&
            Number.isSafeInteger(id) &&
            id > 0
        ) {
            keys.add(refKey(object.kind, id));
        }
    });
    return keys;
}

/** Whether a page carries a slide with a schedule window (the API's minute sweep then watches it). */
export function hasScheduledSlides(doc: PageDocument | null | undefined): boolean {
    let found = false;
    visitObjects(doc?.page, (object) => {
        if (typeof object.starts_at === "string" || typeof object.ends_at === "string") found = true;
    });
    return found;
}

/** The sections of a content page, in render order, with their zone (hidden-everywhere ones included). */
function pageSections(
    doc: PageDocument,
    manifest: TemplateManifest,
): { zone: string; index: number; section: SectionInstance }[] {
    const out: { zone: string; index: number; section: SectionInstance }[] = [];
    const zones = manifest.contentPage?.zones ?? [];
    for (const zone of zones) {
        if (zone.locked || zone.site) continue;
        const list = doc.page.zones[zone.key] ?? [];
        list.forEach((section, index) => out.push({ zone: zone.key, index, section }));
    }
    return out;
}

const shown = (section: SectionInstance) => !(section.hidden?.mobile && section.hidden?.desktop);

const LOCALES: readonly TextLocale[] = ["fa", "en"];

/**
 * Calls `found(at, locale)` for every string under `value` that still holds a placeholder, where
 * `at` is the path to the localized value's locale member (the first `fa` / `en` key on the way).
 */
function findPlaceholders(
    value: unknown,
    path: (string | number)[],
    owner: { at: (string | number)[]; locale: TextLocale } | null,
    found: (at: (string | number)[], locale: TextLocale) => void,
): void {
    if (typeof value === "string") {
        if (value.includes(PLACEHOLDER_OPEN)) found(owner?.at ?? path, owner?.locale ?? "fa");
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => findPlaceholders(item, [...path, index], owner, found));
        return;
    }
    if (!isRecord(value)) return;
    for (const [key, member] of Object.entries(value)) {
        const at = [...path, key];
        const next = owner === null && (LOCALES as readonly string[]).includes(key) ? { at, locale: key as TextLocale } : owner;
        findPlaceholders(member, at, next, found);
    }
}

/**
 * Why a page cannot be published yet: `page_empty` when no section shows, and `placeholder_left`
 * (path to the localized value, `params.locale`) for every preset placeholder still in a text of one
 * of `locales`. The API passes `fa`, plus `en` only when the page has an English title, so an owner
 * working in Persian is never blocked by English copy they cannot see.
 */
export function publishIssues(doc: PageDocument, manifest: TemplateManifest, locales: readonly TextLocale[]): Issue[] {
    const issues: Issue[] = [];
    const sections = pageSections(doc, manifest);
    if (!sections.some(({ section }) => shown(section))) issues.push({ code: "page_empty", path: ["page"] });
    for (const { zone, index, section } of sections) {
        const seen = new Set<string>();
        findPlaceholders(section.settings, ["page", "zones", zone, index, "settings"], null, (at, locale) => {
            if (!locales.includes(locale)) return;
            const key = JSON.stringify(at);
            if (seen.has(key)) return;
            seen.add(key);
            issues.push({ code: "placeholder_left", path: at, params: { locale } });
        });
    }
    return issues;
}

/** The text of a localized value in `locale` (English falls back to Persian). */
function textOf(value: unknown, locale: TextLocale): string {
    if (!isRecord(value)) return "";
    const own = value[locale];
    if (typeof own === "string" && own.trim() !== "") return own;
    const fa = value.fa;
    return typeof fa === "string" ? fa : "";
}

function richOf(value: unknown, locale: TextLocale): string {
    if (!isRecord(value)) return "";
    const rich = value as LocalizedRich;
    return richPlainText(rich[locale]) || richPlainText(rich.fa);
}

/** The base type name of a section (`bazaar.rich_text` → `rich_text`). */
function baseType(type: string): string {
    const dot = type.indexOf(".");
    return dot >= 0 ? type.slice(dot + 1) : type;
}

/** Punctuation that already ends a sentence (Latin and Persian). */
const SENTENCE_END = /[.!?؟…:;؛]$/u;

/**
 * Lines (a heading, a paragraph, an answer) joined into running text, each ending in a full stop
 * unless it already ends a sentence, so "About us" + "We are…" never reads as one run-on line.
 */
function asSentences(parts: readonly string[]): string {
    return parts
        .flatMap((part) => part.split("\n"))
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter((line) => line !== "")
        .map((line) => (SENTENCE_END.test(line) ? line : `${line}.`))
        .join(" ");
}

/**
 * A plain-text summary of the page for its meta description when none is set: the first words of
 * its heading intro, rich text, FAQ answers and text sections, cut at a word boundary.
 */
export function pageExcerpt(doc: PageDocument, locale: TextLocale, max = 155): string {
    const parts: string[] = [];
    for (const { section } of pageSectionsOf(doc)) {
        if (!shown(section)) continue;
        const settings = section.settings;
        switch (baseType(section.type)) {
            case "page_heading":
                parts.push(textOf(settings.intro, locale));
                break;
            case "rich_text":
                parts.push(richOf(settings.body, locale));
                break;
            case "faq":
                for (const item of Array.isArray(settings.items) ? (settings.items as FaqItem[]) : []) {
                    parts.push(textOf(item.a, locale));
                }
                break;
            case "story":
            case "cat_text":
                parts.push(textOf(settings.body, locale));
                break;
            default:
                break;
        }
        if (parts.join(" ").length > max * 2) break;
    }
    const text = asSentences(parts.map((part) => part.replace(new RegExp(`[${PLACEHOLDER_OPEN}${PLACEHOLDER_CLOSE}]`, "g"), "")));
    const chars = Array.from(text);
    if (chars.length <= max) return text;
    const head = chars.slice(0, max - 1).join("");
    const cut = head.lastIndexOf(" ");
    return `${(cut > max / 2 ? head.slice(0, cut) : head).replace(/[\s،,.;:!?؛-]+$/, "")}…`;
}

/** Every section of the page's own zones, in stored order (no manifest needed). */
function pageSectionsOf(doc: PageDocument): { section: SectionInstance }[] {
    const zones = isRecord(doc?.page?.zones) ? doc.page.zones : {};
    return Object.values(zones).flatMap((list) => (Array.isArray(list) ? list.map((section) => ({ section })) : []));
}

/** Whether a localized value holds text in `locale`: a non-empty string, or rich text with blocks. */
function hasLocaleValue(value: unknown): boolean {
    if (typeof value === "string") return value.trim() !== "";
    return isRecord(value) && Array.isArray(value.blocks) && value.blocks.length > 0;
}

/**
 * Whether the page's shown sections carry their own copy in `locale` (a localized text or rich text
 * with an `en` member, say). The API stores it on each published version: an English title alone
 * does not give a page an English URL, canonical and sitemap entry; English content does.
 */
export function pageHasLocaleContent(doc: PageDocument | null | undefined, locale: TextLocale): boolean {
    if (!doc) return false;
    let found = false;
    for (const { section } of pageSectionsOf(doc)) {
        if (!shown(section)) continue;
        visitObjects(section.settings, (object) => {
            if (!found && Object.hasOwn(object, locale) && hasLocaleValue(object[locale])) found = true;
        });
        if (found) return true;
    }
    return false;
}

/**
 * Whether the page shows the shop's postal address: a shown `contact_details` section that keeps
 * "Show address" on. The public payload carries `business_address` only then, so a shop run from
 * home never publishes its address through a page that does not show it.
 */
export function pageShowsAddress(doc: PageDocument | null | undefined): boolean {
    if (!doc) return false;
    return pageSectionsOf(doc).some(
        ({ section }) =>
            baseType(section.type) === "contact_details" && shown(section) && section.settings.show_address !== false,
    );
}

/** The page's questions and answers in `locale` (for `FAQPage` structured data); empty ones skipped. */
export function faqEntries(doc: PageDocument, locale: TextLocale): { q: string; a: string }[] {
    const out: { q: string; a: string }[] = [];
    for (const { section } of pageSectionsOf(doc)) {
        if (!shown(section) || baseType(section.type) !== "faq") continue;
        for (const item of Array.isArray(section.settings.items) ? (section.settings.items as FaqItem[]) : []) {
            const q = textOf(item.q, locale).trim();
            const a = textOf(item.a, locale).trim();
            if (q && a) out.push({ q, a });
        }
    }
    return out;
}

/** The preset keys whose pages are legal texts (the editor shows a review disclaimer). */
export const LEGAL_PRESETS: readonly string[] = ["terms", "privacy", "returns", "shipping"];

/**
 * The content page's page-wide hints: an empty page, a legal page to have reviewed, and a missing
 * SEO description once the page has been published (each in `composer.hints.*`). The editor adds `placeholder_left` from
 * {@link publishIssues} (it needs the locale switch) and the server's link warnings.
 */
export const CONTENT_PAGE_HINTS: PageHintRule[] = [
    ({ composition }) => {
        const any = Object.values(composition.zones).some((zone) => zone.some(shown));
        return any ? null : ({ id: "empty_page", level: "warning", message: "composer.hints.empty_page" } satisfies Hint);
    },
    ({ contentPage }) =>
        contentPage?.preset && LEGAL_PRESETS.includes(contentPage.preset)
            ? { id: "legal_review", level: "tip", message: "composer.hints.legal_review" }
            : null,
    ({ contentPage }) => {
        /** Not on a page never published: a brand-new page has more pressing things to do first. */
        if (!contentPage || contentPage.displayStatus === "draft") return null;
        const description = contentPage.seoDescription;
        const missing = !description.fa?.trim() || (contentPage.title.en?.trim() && !description.en?.trim());
        return missing
            ? { id: "missing_seo_description", level: "tip", message: "composer.hints.missing_seo_description" }
            : null;
    },
];

/** The page's localized title in `locale` (English falls back to Persian). */
export function pageTitle(title: LocalizedText, locale: TextLocale): string {
    return textOf(title, locale);
}
