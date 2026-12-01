import { coerceLink, type LinkRef, type LinkValue, linkRef } from "@calibra/links";
import { z } from "zod";

import { isValidId } from "./ids";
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
    default?: LocalizedText | null;
}

export interface TextareaField extends FieldBase {
    kind: "textarea";
    maxLength: number;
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
    | LegacySourceField;

export type FieldKind = FieldDefinition["kind"];

/** Hard caps for text kinds (a definition may only lower them). */
export const TEXT_LIMITS = { text: 120, textarea: 400, slideTitle: 120, slideSubtitle: 200, slideCta: 40, slideAlt: 200 };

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
            return [];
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

/** One localized text: each locale through the plain-text rules; empty `en` is dropped. */
function checkLocalized(
    raw: unknown,
    path: (string | number)[],
    maxLength: number,
    options: { multiline?: boolean; required?: boolean },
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
        const result = checkPlainText(value, { maxLength, multiline: options.multiline, maxNewlines: 4 });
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
        case "textarea": {
            const max = Math.min(field.maxLength, field.kind === "text" ? TEXT_LIMITS.text : TEXT_LIMITS.textarea);
            return done(
                checkLocalized(raw, path, max, { multiline: field.kind === "textarea", required: field.required }, errors),
            );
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
