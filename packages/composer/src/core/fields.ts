import { coerceLink, type LinkRef, type LinkValue, linkRef } from "@calibra/links";
import { z } from "zod";

import { normalizeEmail, normalizePhone } from "./contact";
import { isValidId } from "./ids";
import { checkRichDoc, type FaqItem, type LocalizedRich } from "./rich";
import { isSealProvider, readSeal, type SealProvider, type TrustSeal } from "./seals";
import { isSocialNetwork, normalizeSocial, type SocialLink, type SocialNetwork } from "./social";
import { checkPlainText } from "./text";
import type { Issue, IssueCode, LocalizedText, MessageKey, Tone } from "./types";

/**
 * The whole settings vocabulary. A field definition is plain data; the validator, the defaults and
 * the editor's form all derive from it. Nothing visual exists beyond these kinds: no colours, no
 * sizes, no CSS.
 */
interface FieldBase {
    key: string;
    label: MessageKey;
    help?: MessageKey;
    group?: "content" | "appearance";
    required?: boolean;
    /** Show the control only when another field of the same section has this value. */
    visibleWhen?: { field: string; equals: unknown };
    /** Never shown in the settings panel (bookkeeping values like a legacy banner source). */
    hidden?: boolean;
}

export interface TextField extends FieldBase {
    kind: "text";
    maxLength: number;
    /** Editable in place on the canvas. */
    inline?: boolean;
    placeholder?: MessageKey;
    /** Empty, the content page's own title shows (the editor offers that title as the placeholder). */
    fallbackPageTitle?: boolean;
    default?: LocalizedText | null;
}

export interface TextareaField extends FieldBase {
    kind: "textarea";
    maxLength: number;
    /**
     * A long paragraph (the footer's "about the shop"): the cap rises from `TEXT_LIMITS.textarea`
     * to `TEXT_LIMITS.paragraph` and from 4 to 8 line breaks.
     */
    long?: boolean;
    default?: LocalizedText | null;
}

export interface ToggleField extends FieldBase {
    kind: "toggle";
    default: boolean;
}

export interface Option {
    value: string;
    label: MessageKey;
    /** A lucide icon name the editor shows beside the label (resolved through its own allowlist). */
    icon?: string;
}

export interface SelectField extends FieldBase {
    kind: "select";
    options: Option[];
    default: string;
}

export interface SegmentedField extends FieldBase {
    kind: "segmented";
    options: Option[];
    default: string;
    /**
     * `attribute`: the renderer mirrors the value on its markup as `data-setting-<key>` and the look
     * follows from CSS alone, so the editor previews a change by rewriting that attribute in the
     * canvas instead of asking for a server render.
     */
    preview?: "attribute";
}

export interface RangeField extends FieldBase {
    kind: "range";
    min: number;
    max: number;
    step: number;
    default: number;
}

export interface ToneField extends FieldBase {
    kind: "tone";
    allowed: Tone[];
    default: Tone;
}

export interface CollectionField extends FieldBase {
    kind: "collection";
}

export interface CategoryField extends FieldBase {
    kind: "category";
}

export interface LinkField extends FieldBase {
    kind: "link";
    default?: LinkValue | null;
}

/** Artwork aspect as `[width, height]` of the recommended size. */
export interface Aspect {
    desktop: [number, number];
    mobile?: [number, number];
}

export interface ImageField extends FieldBase {
    kind: "image";
    aspect: Aspect;
}

export type SlideFieldKey = "title" | "subtitle" | "cta" | "schedule" | "mobile_image";

export interface SlidesField extends FieldBase {
    kind: "slides";
    min: number;
    max: number;
    /** Below this many live slides the editor hints (a carousel wants at least 3). */
    recommendedMin?: number;
    aspect: Aspect;
    fields: SlideFieldKey[];
}

export interface IconItemsField extends FieldBase {
    kind: "icon_items";
    max: number;
    /** Curated lucide icon names. */
    icons: string[];
}

/**
 * Bookkeeping: a banner section still reading the shop's legacy `banners` placement
 * (`{ legacy_placement }`) until the merchant first edits its slides. Always `hidden`.
 */
export interface LegacySourceField extends FieldBase {
    kind: "legacy_source";
    placements: string[];
}

/**
 * Footer link columns: each column has a title and an ordered list of structured links (each link
 * may carry its own label; without one the target's name shows), or takes the shop's top
 * categories automatically (`source: "top_categories"`). Columns and links are reordered by drag
 * and drop; their ids keep the drag keys stable.
 */
export interface LinkColumnsField extends FieldBase {
    kind: "link_columns";
    maxColumns: number;
    maxLinks: number;
}

/** One footer link column. */
export interface LinkColumn {
    id: string;
    title: LocalizedText;
    /** `links` (the merchant's list) or `top_categories` (the shop's first top-level categories). */
    source: "links" | "top_categories";
    links: LinkColumnItem[];
}

export interface LinkColumnItem {
    id: string;
    link: LinkValue;
}

/** Support phone numbers (dialable digits, see `normalizePhone`). */
export interface PhonesField extends FieldBase {
    kind: "phones";
    max: number;
}

/** One support email (see `normalizeEmail`), or `null`. */
export interface EmailField extends FieldBase {
    kind: "email";
}

/** Social / messenger profiles, at most one per network. */
export interface SocialLinksField extends FieldBase {
    kind: "social_links";
    networks: SocialNetwork[];
}

/** Trust seals (eNamad, Samandehi, …), at most one per provider, stored as ids only. */
export interface TrustSealsField extends FieldBase {
    kind: "trust_seals";
    providers: SealProvider[];
}

// TODO(pages): when `core/i18n.ts` lands (feat/composer-i18n-fields), register the two kinds below in
// `translatableTexts`: `rich_text` → one entry per locale holding the whole `RichDoc` (part "rich_text",
// path `[]`, limits `RICH_TEXT_LIMITS`), `faq_items` → per item `q` (single line, 200) and `a`
// (multi-line, 2000, `maxAnswerNewlines`), parts "faq_question" / "faq_answer", path `[index, "q" | "a"]`;
// and teach `missingLocales` to treat an empty `RichDoc` as no text.
/**
 * Structured rich text, one document per locale (`LocalizedRich`, see `rich.ts`): headings,
 * paragraphs, quotes and lists with bold, italic and structured links. No markup is stored.
 */
export interface RichTextField extends FieldBase {
    kind: "rich_text";
    /** Blocks per locale (a definition may only lower {@link RICH_TEXT_LIMITS.maxBlocks}). */
    maxBlocks: number;
    /** Characters per locale (a definition may only lower {@link RICH_TEXT_LIMITS.maxChars}). */
    maxChars: number;
}

/** Questions and answers (`FaqItem[]`), reordered by drag and drop. */
export interface FaqItemsField extends FieldBase {
    kind: "faq_items";
    max: number;
    /** Line breaks an answer may hold (a definition may only lower {@link TEXT_LIMITS.faqAnswerNewlines}). */
    maxAnswerNewlines: number;
}

export type FieldDefinition =
    | TextField
    | TextareaField
    | ToggleField
    | SelectField
    | SegmentedField
    | RangeField
    | ToneField
    | CollectionField
    | CategoryField
    | LinkField
    | ImageField
    | SlidesField
    | IconItemsField
    | LegacySourceField
    | LinkColumnsField
    | PhonesField
    | EmailField
    | SocialLinksField
    | TrustSealsField
    | RichTextField
    | FaqItemsField;

export type FieldKind = FieldDefinition["kind"];

/** Hard caps for text kinds (a definition may only lower them). */
export const TEXT_LIMITS = {
    text: 120,
    textarea: 400,
    paragraph: 1500,
    slideTitle: 120,
    slideSubtitle: 200,
    slideCta: 40,
    slideAlt: 200,
    columnTitle: 40,
    faqQuestion: 200,
    faqAnswer: 2000,
    faqAnswerNewlines: 20,
};

/** Hard caps of the `rich_text` kind, per locale. */
export const RICH_TEXT_LIMITS = { maxBlocks: 200, maxChars: 20_000 };

/** Hard cap of the `faq_items` kind. */
export const FAQ_ITEMS_MAX = 40;

/** The default value of a field (what a new section and an invalid stored value get). */
export function fieldDefault(field: FieldDefinition): unknown {
    switch (field.kind) {
        case "text":
        case "textarea":
            return field.default ?? null;
        case "toggle":
        case "select":
        case "segmented":
        case "range":
        case "tone":
            return field.default;
        case "link":
            return field.default ?? null;
        case "slides":
        case "icon_items":
        case "phones":
        case "social_links":
        case "trust_seals":
            return [];
        case "link_columns":
        case "faq_items":
            return [];
        case "rich_text":
            return null;
        case "email":
            return null;
        case "collection":
        case "category":
        case "image":
        case "legacy_source":
            return null;
    }
}

/** Every field's default, keyed by field key. */
export function settingsDefaults(fields: readonly FieldDefinition[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const field of fields) out[field.key] = fieldDefault(field);
    return out;
}

/** Tenant references a value points at; the API checks them against the shop's data. */
export interface CollectedRefs {
    media: { id: number; path: (string | number)[] }[];
    collections: { id: number; path: (string | number)[] }[];
    categories: { id: number; path: (string | number)[] }[];
    /** Rows structured links point at (`category` 12, `product` 7): checked for tenant ownership. */
    links: (LinkRef & { path: (string | number)[] })[];
}

export function emptyRefs(): CollectedRefs {
    return { media: [], collections: [], categories: [], links: [] };
}

/**
 * One link value (structured, or a legacy string read into one). Records the row it points at in
 * `refs`. Returns `undefined` (with a `link_invalid` error) when it is unsafe or malformed.
 */
function checkLink(raw: unknown, path: (string | number)[], refs: CollectedRefs, errors: Issue[]): LinkValue | null {
    const result = coerceLink(raw);
    if (!result.ok) {
        errors.push({ code: "link_invalid", path });
        return null;
    }
    const ref = result.link ? linkRef(result.link) : null;
    if (ref) refs.links.push({ ...ref, path });
    return result.link;
}

/** What checking one field value produced. */
export interface FieldCheck {
    value: unknown;
    errors: Issue[];
    warnings: Issue[];
}

/**
 * Empty strings may arrive as `null` (the API's body parser converts them), so text members accept
 * both and treat `null` as empty.
 */
const localizedShape = z.object({ fa: z.string().nullable(), en: z.string().nullable().optional() });
const refShape = z.object({ id: z.number().int().positive() });
const mediaShape = z.object({ media_id: z.number().int().positive() });
const legacyShape = z.object({ legacy_placement: z.string() });
const slideShape = z.object({
    id: z.string(),
    image: mediaShape,
    mobile_image: mediaShape.nullable().optional(),
    link: z.unknown().optional(),
    alt: localizedShape,
    title: localizedShape.nullable().optional(),
    subtitle: localizedShape.nullable().optional(),
    cta: localizedShape.nullable().optional(),
    starts_at: z.string().nullable().optional(),
    ends_at: z.string().nullable().optional(),
    active: z.boolean().optional(),
});
const iconItemShape = z.object({ icon: z.string(), title: localizedShape, body: localizedShape.nullable().optional() });
const socialShape = z.object({ network: z.string(), handle: z.string() });
const sealShape = z.object({
    provider: z.string(),
    id: z.union([z.string(), z.number()]),
    code: z.union([z.string(), z.number()]).nullable().optional(),
});
const columnShape = z.object({
    id: z.string(),
    title: localizedShape.nullable(),
    source: z.enum(["links", "top_categories"]).optional(),
    links: z.array(z.unknown()),
});
const columnItemShape = z.object({ id: z.string(), link: z.unknown() });

/**
 * Footer link columns: ids valid and unique (columns and links share one id space), a required
 * title, at most `maxLinks` links per column, each link a valid structured link (its rows recorded
 * in `refs` for the tenant check). An automatic column keeps its stored links (switching back
 * restores them) but they are still checked.
 */
function checkLinkColumns(
    field: LinkColumnsField,
    raw: unknown,
    path: (string | number)[],
    refs: CollectedRefs,
    errors: Issue[],
): LinkColumn[] {
    if (!Array.isArray(raw)) {
        errors.push(issue("setting_invalid", path));
        return [];
    }
    if (raw.length > field.maxColumns) errors.push(issue("items_max", path, { max: field.maxColumns }));
    const ids = new Set<string>();
    const unique = (id: string, at: (string | number)[]) => {
        if (!isValidId(id)) {
            errors.push(issue("bad_id", at));
            return false;
        }
        if (ids.has(id)) {
            errors.push(issue("duplicate_id", at));
            return false;
        }
        ids.add(id);
        return true;
    };
    const columns: LinkColumn[] = [];
    raw.slice(0, field.maxColumns).forEach((item, index) => {
        const at = [...path, index];
        const parsed = columnShape.safeParse(item);
        if (!parsed.success) {
            errors.push(issue("setting_invalid", at));
            return;
        }
        if (!unique(parsed.data.id, [...at, "id"])) return;
        const title = checkLocalized(parsed.data.title, [...at, "title"], TEXT_LIMITS.columnTitle, { required: true }, errors);
        if (parsed.data.links.length > field.maxLinks) errors.push(issue("items_max", [...at, "links"], { max: field.maxLinks }));
        const links: LinkColumnItem[] = [];
        parsed.data.links.slice(0, field.maxLinks).forEach((rawItem, linkIndex) => {
            const linkAt = [...at, "links", linkIndex];
            const linkItem = columnItemShape.safeParse(rawItem);
            if (!linkItem.success) {
                errors.push(issue("setting_invalid", linkAt));
                return;
            }
            if (!unique(linkItem.data.id, [...linkAt, "id"])) return;
            const link = checkLink(linkItem.data.link, [...linkAt, "link"], refs, errors);
            if (link === null) {
                if (linkItem.data.link === null || linkItem.data.link === undefined) {
                    errors.push(issue("link_invalid", [...linkAt, "link"]));
                }
                return;
            }
            links.push({ id: linkItem.data.id, link });
        });
        if (title) columns.push({ id: parsed.data.id, title, source: parsed.data.source ?? "links", links });
    });
    return columns;
}

/**
 * A `rich_text` value: one {@link checkRichDoc} per locale (unknown locale keys dropped), the links
 * recorded in `refs`. `null` when no locale holds anything.
 */
function checkRichText(
    field: RichTextField,
    raw: unknown,
    path: (string | number)[],
    refs: CollectedRefs,
    errors: Issue[],
): LocalizedRich | null {
    if (raw === null) return null;
    if (typeof raw !== "object" || Array.isArray(raw)) {
        errors.push(issue("rich_text_invalid", path));
        return null;
    }
    const limits = {
        maxBlocks: Math.min(field.maxBlocks, RICH_TEXT_LIMITS.maxBlocks),
        maxChars: Math.min(field.maxChars, RICH_TEXT_LIMITS.maxChars),
    };
    const out: LocalizedRich = {};
    for (const locale of ["fa", "en"] as const) {
        const value = (raw as Record<string, unknown>)[locale];
        const doc = checkRichDoc(value, [...path, locale], {
            limits,
            errors,
            link: (rawLink, at) => {
                const before = errors.length;
                const link = checkLink(rawLink, at, refs, errors);
                if (link === null && errors.length === before) errors.push(issue("link_invalid", at));
                return link;
            },
        });
        if (doc) out[locale] = doc;
    }
    return out.fa || out.en ? out : null;
}

const faqItemShape = z.object({
    id: z.string(),
    q: localizedShape.nullable().optional(),
    a: localizedShape.nullable().optional(),
});

/**
 * A `faq_items` value: at most `max` items, each with a valid unique id, a single-line question
 * (200) and a multi-line answer (2000 characters, `maxAnswerNewlines` line breaks). Either may be
 * empty while the merchant writes (the storefront skips an item without both).
 */
function checkFaqItems(field: FaqItemsField, raw: unknown, path: (string | number)[], errors: Issue[]): FaqItem[] {
    if (!Array.isArray(raw)) {
        errors.push(issue("setting_invalid", path));
        return [];
    }
    const max = Math.min(field.max, FAQ_ITEMS_MAX);
    if (raw.length > max) errors.push(issue("faq_too_many", path, { max }));
    const ids = new Set<string>();
    const items: FaqItem[] = [];
    raw.slice(0, max).forEach((item, index) => {
        const at = [...path, index];
        const parsed = faqItemShape.safeParse(item);
        if (!parsed.success) {
            errors.push(issue("faq_item_invalid", at));
            return;
        }
        if (!isValidId(parsed.data.id)) {
            errors.push(issue("bad_id", [...at, "id"]));
            return;
        }
        if (ids.has(parsed.data.id)) {
            errors.push(issue("duplicate_id", [...at, "id"]));
            return;
        }
        ids.add(parsed.data.id);
        const q = checkLocalized(parsed.data.q ?? null, [...at, "q"], TEXT_LIMITS.faqQuestion, {}, errors);
        const a = checkLocalized(
            parsed.data.a ?? null,
            [...at, "a"],
            TEXT_LIMITS.faqAnswer,
            { multiline: true, maxNewlines: Math.min(field.maxAnswerNewlines, TEXT_LIMITS.faqAnswerNewlines) },
            errors,
        );
        items.push({ id: parsed.data.id, q: q ?? { fa: "" }, a: a ?? { fa: "" } });
    });
    return items;
}

/** One localized text: each locale through the plain-text rules; empty `en` is dropped. */
function checkLocalized(
    raw: unknown,
    path: (string | number)[],
    maxLength: number,
    options: { multiline?: boolean; required?: boolean; maxNewlines?: number },
    errors: Issue[],
): LocalizedText | null {
    if (raw === null || raw === undefined) {
        if (options.required) errors.push({ code: "text_required", path });
        return null;
    }
    const parsed = localizedShape.safeParse(raw);
    if (!parsed.success) {
        errors.push({ code: "setting_invalid", path });
        return null;
    }
    const out: LocalizedText = { fa: "" };
    for (const locale of ["fa", "en"] as const) {
        const value = parsed.data[locale] ?? (locale === "fa" ? "" : undefined);
        if (value === undefined) continue;
        const result = checkPlainText(value, { maxLength, multiline: options.multiline, maxNewlines: options.maxNewlines ?? 4 });
        if (!result.ok) {
            errors.push({ code: result.code, path: [...path, locale], params: result.params });
            continue;
        }
        if (locale === "en" && result.value === "") continue;
        out[locale] = result.value;
    }
    if (out.fa === "" && out.en === undefined) {
        if (options.required) errors.push({ code: "text_required", path: [...path, "fa"] });
        return null;
    }
    return out;
}

function isoOrNull(raw: string | null | undefined): number | null | "invalid" {
    if (raw === null || raw === undefined || raw === "") return null;
    const time = Date.parse(raw);
    return Number.isNaN(time) ? "invalid" : time;
}

function issue(code: IssueCode, path: (string | number)[], params?: Issue["params"]): Issue {
    return params ? { code, path, params } : { code, path };
}

/**
 * Checks one field value and returns its canonical form. `refs` collects tenant references (media,
 * collections, categories) for the async reference check. `allowedTones` narrows `tone` to what the
 * theme offers. Pure: the caller decides whether errors reject (write) or fall back to the default
 * (read).
 */
export function checkField(
    field: FieldDefinition,
    raw: unknown,
    path: (string | number)[],
    refs: CollectedRefs,
    options: { allowedTones?: readonly Tone[]; now?: number } = {},
): FieldCheck {
    const errors: Issue[] = [];
    const warnings: Issue[] = [];
    const done = (value: unknown): FieldCheck => ({ value, errors, warnings });
    if (raw === undefined) return done(fieldDefault(field));

    switch (field.kind) {
        case "text":
            return done(
                checkLocalized(raw, path, Math.min(field.maxLength, TEXT_LIMITS.text), { required: field.required }, errors),
            );
        case "textarea": {
            const max = Math.min(field.maxLength, field.long ? TEXT_LIMITS.paragraph : TEXT_LIMITS.textarea);
            return done(
                checkLocalized(
                    raw,
                    path,
                    max,
                    { multiline: true, required: field.required, maxNewlines: field.long ? 8 : 4 },
                    errors,
                ),
            );
        }
        case "link_columns":
            return done(checkLinkColumns(field, raw, path, refs, errors));
        case "rich_text":
            return done(checkRichText(field, raw, path, refs, errors));
        case "faq_items":
            return done(checkFaqItems(field, raw, path, errors));
        case "phones": {
            if (!Array.isArray(raw)) {
                errors.push(issue("setting_invalid", path));
                return done([]);
            }
            if (raw.length > field.max) errors.push(issue("items_max", path, { max: field.max }));
            const phones: string[] = [];
            raw.slice(0, field.max).forEach((item, index) => {
                const phone = normalizePhone(item);
                if (phone === null) errors.push(issue("phone_invalid", [...path, index]));
                else if (!phones.includes(phone)) phones.push(phone);
            });
            return done(phones);
        }
        case "email": {
            if (raw === null || raw === "") return done(null);
            const email = normalizeEmail(raw);
            if (email === null) errors.push(issue("email_invalid", path));
            return done(email);
        }
        case "social_links": {
            if (!Array.isArray(raw)) {
                errors.push(issue("setting_invalid", path));
                return done([]);
            }
            if (raw.length > field.networks.length) errors.push(issue("items_max", path, { max: field.networks.length }));
            const links: SocialLink[] = [];
            raw.slice(0, field.networks.length).forEach((item, index) => {
                const at = [...path, index];
                const parsed = socialShape.safeParse(item);
                if (!parsed.success || !isSocialNetwork(parsed.data.network) || !field.networks.includes(parsed.data.network)) {
                    errors.push(issue("setting_invalid", at));
                    return;
                }
                const network = parsed.data.network;
                const handle = normalizeSocial(network, parsed.data.handle);
                if (handle === null) {
                    errors.push(issue("social_invalid", [...at, "handle"], { network }));
                    return;
                }
                if (links.some((link) => link.network === network)) {
                    errors.push(issue("setting_invalid", [...at, "network"]));
                    return;
                }
                links.push({ network, handle });
            });
            return done(links);
        }
        case "trust_seals": {
            if (!Array.isArray(raw)) {
                errors.push(issue("setting_invalid", path));
                return done([]);
            }
            if (raw.length > field.providers.length) errors.push(issue("items_max", path, { max: field.providers.length }));
            const seals: TrustSeal[] = [];
            raw.slice(0, field.providers.length).forEach((item, index) => {
                const at = [...path, index];
                const parsed = sealShape.safeParse(item);
                if (!parsed.success || !isSealProvider(parsed.data.provider) || !field.providers.includes(parsed.data.provider)) {
                    errors.push(issue("setting_invalid", at));
                    return;
                }
                const seal = readSeal(parsed.data.provider, parsed.data.id, parsed.data.code ?? null);
                if (seal === null) {
                    errors.push(issue("seal_invalid", at, { provider: parsed.data.provider }));
                    return;
                }
                if (seals.some((existing) => existing.provider === seal.provider)) {
                    errors.push(issue("setting_invalid", [...at, "provider"]));
                    return;
                }
                seals.push(seal);
            });
            return done(seals);
        }
        case "toggle":
            if (typeof raw !== "boolean") errors.push(issue("setting_invalid", path));
            return done(raw);
        case "select":
        case "segmented":
            if (typeof raw !== "string" || !field.options.some((option) => option.value === raw)) {
                errors.push(issue("setting_invalid", path));
            }
            return done(raw);
        case "range":
            if (
                typeof raw !== "number" ||
                !Number.isInteger(raw) ||
                raw < field.min ||
                raw > field.max ||
                (raw - field.min) % field.step !== 0
            ) {
                errors.push(issue("setting_invalid", path, { min: field.min, max: field.max }));
            }
            return done(raw);
        case "tone": {
            const allowed = options.allowedTones
                ? field.allowed.filter((tone) => options.allowedTones!.includes(tone))
                : field.allowed;
            if (typeof raw !== "string" || !allowed.includes(raw as Tone)) errors.push(issue("setting_invalid", path));
            return done(raw);
        }
        case "collection":
        case "category": {
            if (raw === null) {
                if (field.required) warnings.push(issue("picker_empty", path));
                return done(null);
            }
            const parsed = refShape.safeParse(raw);
            if (!parsed.success) {
                errors.push(issue("setting_invalid", path));
                return done(null);
            }
            (field.kind === "collection" ? refs.collections : refs.categories).push({ id: parsed.data.id, path });
            return done({ id: parsed.data.id });
        }
        case "link":
            return done(checkLink(raw, path, refs, errors));
        case "image": {
            if (raw === null) return done(null);
            const parsed = mediaShape.safeParse(raw);
            if (!parsed.success) {
                errors.push(issue("setting_invalid", path));
                return done(null);
            }
            refs.media.push({ id: parsed.data.media_id, path });
            return done({ media_id: parsed.data.media_id });
        }
        case "legacy_source": {
            if (raw === null) return done(null);
            const parsed = legacyShape.safeParse(raw);
            if (!parsed.success || !field.placements.includes(parsed.data.legacy_placement)) {
                errors.push(issue("setting_invalid", path));
                return done(null);
            }
            return done({ legacy_placement: parsed.data.legacy_placement });
        }
        case "icon_items": {
            if (!Array.isArray(raw)) {
                errors.push(issue("setting_invalid", path));
                return done([]);
            }
            if (raw.length > field.max) errors.push(issue("setting_invalid", path, { max: field.max }));
            const items = raw.slice(0, field.max).map((item, index) => {
                const at = [...path, index];
                const parsed = iconItemShape.safeParse(item);
                if (!parsed.success) {
                    errors.push(issue("setting_invalid", at));
                    return null;
                }
                if (!field.icons.includes(parsed.data.icon)) errors.push(issue("setting_invalid", [...at, "icon"]));
                const title = checkLocalized(parsed.data.title, [...at, "title"], 60, { required: true }, errors);
                const body = checkLocalized(parsed.data.body ?? null, [...at, "body"], 120, {}, errors);
                return { icon: parsed.data.icon, title, body };
            });
            return done(items.filter((item) => item !== null));
        }
        case "slides": {
            if (!Array.isArray(raw)) {
                errors.push(issue("setting_invalid", path));
                return done([]);
            }
            if (raw.length > field.max) errors.push(issue("slides_max", path, { max: field.max }));
            const now = options.now ?? Date.now();
            let live = 0;
            const slides = raw.slice(0, field.max).map((item, index) => {
                const at = [...path, index];
                const parsed = slideShape.safeParse(item);
                if (!parsed.success) {
                    errors.push(issue("setting_invalid", at));
                    return null;
                }
                const slide = parsed.data;
                if (!isValidId(slide.id)) errors.push(issue("bad_id", [...at, "id"]));
                refs.media.push({ id: slide.image.media_id, path: [...at, "image"] });
                const out: Record<string, unknown> = { id: slide.id, image: { media_id: slide.image.media_id } };
                if (field.fields.includes("mobile_image") && slide.mobile_image) {
                    refs.media.push({ id: slide.mobile_image.media_id, path: [...at, "mobile_image"] });
                    out.mobile_image = { media_id: slide.mobile_image.media_id };
                }
                out.link = checkLink(slide.link ?? null, [...at, "link"], refs, errors);
                out.alt = checkLocalized(slide.alt, [...at, "alt"], TEXT_LIMITS.slideAlt, { required: true }, errors) ?? {
                    fa: "",
                };
                const copy: [SlideFieldKey, "title" | "subtitle" | "cta", number][] = [
                    ["title", "title", TEXT_LIMITS.slideTitle],
                    ["subtitle", "subtitle", TEXT_LIMITS.slideSubtitle],
                    ["cta", "cta", TEXT_LIMITS.slideCta],
                ];
                for (const [enabled, key, max] of copy) {
                    if (!field.fields.includes(enabled) || !slide[key]) continue;
                    const text = checkLocalized(slide[key], [...at, key], max, {}, errors);
                    if (text) out[key] = text;
                }
                const shown = slide.active !== false;
                if (!shown) out.active = false;
                if (field.fields.includes("schedule")) {
                    const start = isoOrNull(slide.starts_at);
                    const end = isoOrNull(slide.ends_at);
                    if (start === "invalid" || end === "invalid" || (start !== null && end !== null && end <= start)) {
                        errors.push(issue("schedule_invalid", at));
                    } else {
                        if (start !== null) out.starts_at = new Date(start).toISOString();
                        if (end !== null) out.ends_at = new Date(end).toISOString();
                        if (shown && (start === null || start <= now) && (end === null || end > now)) live += 1;
                    }
                } else if (shown) {
                    live += 1;
                }
                return out;
            });
            const kept = slides.filter((slide) => slide !== null);
            const ids = new Set<string>();
            kept.forEach((slide, index) => {
                if (ids.has(slide.id as string)) errors.push(issue("duplicate_id", [...path, index, "id"]));
                ids.add(slide.id as string);
            });
            if (kept.length > 0 && live === 0) warnings.push(issue("slides_all_expired", path));
            if (field.recommendedMin && kept.length > 0 && kept.length < field.recommendedMin) {
                warnings.push(issue("slides_below_recommended", path, { min: field.recommendedMin }));
            }
            return done(kept);
        }
    }
}
