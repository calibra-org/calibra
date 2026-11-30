import {
    checkPlainText,
    type LocalizedText,
    newSectionId,
    normalizeLink,
    type Slide,
    type SlidesField,
    TEXT_LIMITS,
} from "@calibra/composer";

/**
 * The slides editor's pure rules (tested in `model.test.ts`): building, ordering and patching slides,
 * the per-slide copy limits, the file checks before an upload, the schedule's local-time round trip
 * and adoption of a legacy placement. Every value it produces passes the package validator, so a
 * dispatched change is never refused for a shape the editor itself made.
 */

/** Largest artwork the editor uploads (the BFF caps the body at 10 MB). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** What the media pipeline accepts as banner artwork. */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/svg+xml"] as const;

export type FileProblem = "type" | "size" | null;

/** Why a file cannot become banner artwork (`null` = fine). */
export function fileProblem(file: { type: string; size: number }): FileProblem {
    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return "type";
    if (file.size > MAX_IMAGE_BYTES) return "size";
    return null;
}

/** The copy fields a slide may carry, with their length caps (the validator's). */
export const SLIDE_TEXT = {
    alt: TEXT_LIMITS.slideAlt,
    title: TEXT_LIMITS.slideTitle,
    subtitle: TEXT_LIMITS.slideSubtitle,
    cta: TEXT_LIMITS.slideCta,
} as const;

export type SlideTextKey = keyof typeof SLIDE_TEXT;

/**
 * A readable default alt text from an uploaded file name (`summer-sale_2026.webp` → `summer sale
 * 2026`), so a dropped image is a valid slide at once; the merchant refines it. Falls back to
 * `fallback` (the section's name) when the name has nothing usable.
 */
export function altFromFilename(name: string, fallback: string): string {
    const base = name
        .replace(/\.[A-Za-z0-9]{1,5}$/, "")
        .replace(/[_\-.]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const checked = checkPlainText(base, { maxLength: SLIDE_TEXT.alt });
    if (
        checked.ok &&
        checked.value.length > 0 &&
        !/^\d+$/.test(checked.value) &&
        !/^(img|image|dsc|screenshot)\s*\d*$/i.test(checked.value)
    ) {
        return checked.value;
    }
    return [...fallback.trim()].slice(0, SLIDE_TEXT.alt).join("") || "بنر";
}

/** A new slide for an uploaded or picked image (no link, on, no window). */
export function newSlide(mediaId: number, alt: string): Slide {
    return { id: newSectionId("sl_"), image: { media_id: mediaId }, link: null, alt: { fa: alt } };
}

/** Moves one slide (drag and drop); out-of-range indexes leave the list as is. */
export function moveSlide<T>(slides: readonly T[], from: number, to: number): T[] {
    if (from === to || from < 0 || to < 0 || from >= slides.length || to >= slides.length) return [...slides];
    const next = [...slides];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    return next;
}

/** Replaces one slide by id with `patch` applied (keys set to `undefined` are removed). */
export function patchSlide(slides: readonly Slide[], id: string, patch: Partial<Slide>): Slide[] {
    return slides.map((slide) => {
        if (slide.id !== id) return slide;
        const next: Record<string, unknown> = { ...slide, ...patch };
        for (const [key, value] of Object.entries(next)) if (value === undefined) delete next[key];
        return next as unknown as Slide;
    });
}

export function removeSlide(slides: readonly Slide[], id: string): Slide[] {
    return slides.filter((slide) => slide.id !== id);
}

export type TextProblem = "required" | "too_long" | "html" | "control" | null;

/** One locale of a slide text as the validator will judge it. */
export function textProblem(raw: string, max: number, required: boolean): TextProblem {
    if (raw.trim().length === 0) return required ? "required" : null;
    const result = checkPlainText(raw, { maxLength: max });
    if (result.ok) return null;
    if (result.code === "text_html") return "html";
    if (result.code === "text_too_long") return "too_long";
    return "control";
}

/**
 * A localized text with one locale replaced. An empty optional text disappears (`null`); `en`
 * empty is dropped (it falls back to `fa`).
 */
export function withLocale(current: LocalizedText | null | undefined, locale: "fa" | "en", raw: string): LocalizedText | null {
    const fa = locale === "fa" ? raw.trim() : (current?.fa ?? "");
    const en = locale === "en" ? raw.trim() : (current?.en ?? "");
    if (!fa && !en) return null;
    return en ? { fa, en } : { fa };
}

export type LinkProblem = "invalid" | null;

/** A link field's value: empty = no link; otherwise the package's canonical link or a problem. */
export function parseLink(raw: string): { value: string | null; problem: LinkProblem } {
    const trimmed = raw.trim();
    if (!trimmed) return { value: null, problem: null };
    const value = normalizeLink(trimmed);
    return value === null ? { value: null, problem: "invalid" } : { value, problem: null };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO instant → the `datetime-local` input's value in the browser's zone (`""` when unset). */
export function toLocalInput(iso: string | null | undefined): string {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The `datetime-local` value (browser zone) → ISO instant, `null` when empty or invalid. */
export function fromLocalInput(value: string): string | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Whether a window is acceptable: the end, when both are set, is after the start. */
export function windowProblem(start: string | null | undefined, end: string | null | undefined): "order" | null {
    if (!start || !end) return null;
    return Date.parse(end) <= Date.parse(start) ? "order" : null;
}

/** The date in the shop's calendar for the schedule summary (Jalali for Persian). */
export function scheduleLabel(iso: string, locale: string): string {
    const tag = locale === "fa" ? "fa-IR-u-ca-persian" : "en-GB";
    return new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" }).format(
        new Date(iso),
    );
}

/** A legacy placement's slides as this field takes them: capped at the field's maximum. */
export function adoptable(slides: readonly Slide[], field: Pick<SlidesField, "max" | "fields">): Slide[] {
    return slides.slice(0, field.max).map((slide) => {
        const next: Slide = { ...slide };
        if (!field.fields.includes("mobile_image")) delete next.mobile_image;
        if (!field.fields.includes("schedule")) {
            delete next.starts_at;
            delete next.ends_at;
        }
        for (const key of ["title", "subtitle", "cta"] as const) if (!field.fields.includes(key)) delete next[key];
        return next;
    });
}

/** The legacy placement a section still reads, or `null` once it reads its own slides. */
export function legacyPlacementOf(settings: Record<string, unknown>): string | null {
    const source = settings.source as { legacy_placement?: unknown } | null | undefined;
    return typeof source?.legacy_placement === "string" ? source.legacy_placement : null;
}
