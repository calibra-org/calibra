import { type DesignDocument, pageView, type SectionInstance, type TemplateManifest } from "@calibra/composer";

import type { FramePatch, PatchAttr, PatchRich, PatchText } from "../protocol";

/**
 * What the canvas frame must do after the document changed (pure). Most edits never need the
 * server: an order change is CSS `order`, a removal or a visibility flip is the frame agent's own
 * stylesheet, and an inline text is a text-node patch. Only what the page cannot show from what it
 * already rendered asks for a server render: a section it never rendered (insert, duplicate), a
 * setting that changes data or markup (a collection, a count, a style), an order that renderers
 * read (the zone's first section, the n-th section of a type), page settings, the shop identity.
 * A setting the section mirrors on its markup (a segmented field with `preview: "attribute"`, like
 * a section's width) is an attribute patch: its look follows from CSS alone.
 */
export interface FrameDelta {
    patch: FramePatch;
    /** A server render of the page is needed once the change is saved. */
    render: boolean;
}

const EMPTY: FrameDelta = { patch: {}, render: false };

/** Structural equality of plain JSON values. */
export function same(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
        const other = b as unknown[];
        return a.length === other.length && a.every((item, index) => same(item, other[index]));
    }
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left).filter((key) => left[key] !== undefined);
    if (keys.length !== Object.keys(right).filter((key) => right[key] !== undefined).length) return false;
    return keys.every((key) => same(left[key], right[key]));
}

/**
 * `next` with every part that equals `current` replaced by `current`'s own object, so adopting the
 * server's canonical copy of a document we just sent changes no reference (and re-renders nothing)
 * unless the server actually changed something.
 */
export function share<T>(current: T, next: T): T {
    if (current === next || same(current, next)) return current;
    if (typeof current !== "object" || typeof next !== "object" || current === null || next === null) return next;
    if (Array.isArray(current) !== Array.isArray(next)) return next;
    if (Array.isArray(next)) {
        const previous = current as unknown[];
        return next.map((item, index) => share(previous[index], item)) as T;
    }
    const previous = current as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(next as Record<string, unknown>)) out[key] = share(previous[key], value);
    return out as T;
}

/** The shop shows the Persian text, and the Persian text where an English one is missing. */
const hasPersian = (value: unknown): boolean =>
    typeof value === "object" && value !== null && typeof (value as { fa?: unknown }).fa === "string"
        ? (value as { fa: string }).fa.trim() !== ""
        : false;

const isTextKind = (manifest: TemplateManifest, type: string, key: string): boolean => {
    const field = manifest.sections[type]?.settings.find((candidate) => candidate.key === key);
    return field?.kind === "text" || field?.kind === "textarea";
};

const asText = (key: string, value: unknown): PatchText => {
    if (typeof value !== "object" || value === null) return { key, value: null };
    const { fa, en } = value as { fa?: unknown; en?: unknown };
    return {
        key,
        value: { ...(typeof fa === "string" ? { fa } : {}), ...(typeof en === "string" ? { en } : {}) },
    };
};

const isRichKind = (manifest: TemplateManifest, type: string, key: string): boolean =>
    manifest.sections[type]?.settings.find((candidate) => candidate.key === key)?.kind === "rich_text";

const asRich = (key: string, value: unknown): PatchRich => ({
    key,
    value: typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null,
});

/** The level-2 headings of every language's document, in order (what a table of contents lists). */
function headingsOf(value: unknown): string {
    if (typeof value !== "object" || value === null) return "";
    return Object.entries(value as Record<string, { blocks?: { t?: string; text?: string }[] } | null>)
        .map(
            ([locale, doc]) =>
                `${locale}:${(Array.isArray(doc?.blocks) ? doc.blocks : [])
                    .flatMap((block) => (block.t === "h2" ? [block.text ?? ""] : []))
                    .join("\u0001")}`,
        )
        .sort()
        .join("\u0002");
}

/** The setting keys of a section type the frame previews by rewriting `data-setting-<key>`. */
const attributeKeys = (manifest: TemplateManifest, type: string): string[] =>
    (manifest.sections[type]?.settings ?? []).flatMap((field) =>
        field.kind === "segmented" && field.preview === "attribute" ? [field.key] : [],
    );

/** An attribute-mirrored setting as a patch (a missing or unknown value shows the field's default). */
function asAttr(manifest: TemplateManifest, section: SectionInstance, key: string): PatchAttr {
    const field = manifest.sections[section.type]?.settings.find((candidate) => candidate.key === key);
    const value = section.settings[key];
    if (field?.kind !== "segmented") return { id: section.id, key, value: "" };
    const known = field.options.some((option) => option.value === value);
    return { id: section.id, key, value: known ? (value as string) : field.default };
}

/** The ids of each type in a zone, in order, for types that appear more than once (renderers read the n-th). */
function ordinals(sections: readonly SectionInstance[]): Map<string, string> {
    const byType = new Map<string, string[]>();
    for (const section of sections) byType.set(section.type, [...(byType.get(section.type) ?? []), section.id]);
    return new Map([...byType].map(([type, ids]) => [type, ids.join(",")]));
}

function orderNeedsRender(before: readonly SectionInstance[], after: readonly SectionInstance[]): boolean {
    const known = new Set(before.map((section) => section.id));
    if (after.some((section) => !known.has(section.id))) return true;
    if (before[0]?.id !== after[0]?.id) return true;
    const a = ordinals(before);
    const b = ordinals(after);
    for (const type of new Set([...a.keys(), ...b.keys()])) {
        const left = a.get(type) ?? "";
        const right = b.get(type) ?? "";
        const many = left.includes(",") || right.includes(",");
        if (left !== right && many) return true;
    }
    return false;
}

/** Compares one section across a change; texts become patches, any other difference asks for a render. */
function sectionDelta(
    manifest: TemplateManifest,
    before: SectionInstance,
    after: SectionInstance,
    out: { hidden: NonNullable<FramePatch["hidden"]>; texts: PatchText[]; attrs: PatchAttr[]; riches: PatchRich[] },
): boolean {
    let render = before.type !== after.type || before.v !== after.v;
    if (!same(before.hidden ?? {}, after.hidden ?? {})) {
        out.hidden.push({ id: after.id, mobile: after.hidden?.mobile === true, desktop: after.hidden?.desktop === true });
    }
    if (before.settings !== after.settings) {
        const keys = new Set([...Object.keys(before.settings), ...Object.keys(after.settings)]);
        const mirrored = attributeKeys(manifest, after.type);
        for (const key of keys) {
            const left = before.settings[key];
            const right = after.settings[key];
            if (left === right || same(left, right)) continue;
            if (isTextKind(manifest, after.type, key)) {
                out.texts.push(asText(`${after.id}:${key}`, right));
                if (!hasPersian(right)) render = true;
            } else if (isRichKind(manifest, after.type, key)) {
                /**
                 * Written in place by the frame (patch only). The table of contents is server markup
                 * built from the level-2 headings, so it re-renders when they change.
                 */
                out.riches.push(asRich(`${after.id}:${key}`, right));
                if (after.settings.toc === true && headingsOf(left) !== headingsOf(right)) render = true;
            } else if (mirrored.includes(key)) out.attrs.push(asAttr(manifest, after, key));
            else render = true;
        }
    }
    return render;
}

export function frameDelta(previous: DesignDocument, next: DesignDocument, page: string, manifest: TemplateManifest): FrameDelta {
    if (previous === next) return EMPTY;
    let render = previous.theme !== next.theme && !same(previous.theme.identity, next.theme.identity);
    /** What the frame shows: the page's own zones plus the site-wide ones (the footer). */
    const before = pageView(previous, page);
    const after = pageView(next, page);
    if (!before || !after) return { patch: {}, render: render || before !== after };
    if (before.settings !== after.settings && !same(before.settings, after.settings)) render = true;

    const orders: NonNullable<FramePatch["orders"]> = [];
    const out = {
        hidden: [] as NonNullable<FramePatch["hidden"]>,
        texts: [] as PatchText[],
        attrs: [] as PatchAttr[],
        riches: [] as PatchRich[],
    };
    for (const zone of new Set([...Object.keys(before.zones), ...Object.keys(after.zones)])) {
        const a = before.zones[zone] ?? [];
        const b = after.zones[zone] ?? [];
        if (a === b) continue;
        const ids = b.map((section) => section.id);
        if (ids.join(",") !== a.map((section) => section.id).join(",")) {
            orders.push({ zone, ids });
            if (orderNeedsRender(a, b)) render = true;
        }
        const old = new Map(a.map((section) => [section.id, section]));
        for (const section of b) {
            const was = old.get(section.id);
            if (was && was !== section && sectionDelta(manifest, was, section, out)) render = true;
        }
    }
    const patch: FramePatch = {
        ...(orders.length > 0 ? { orders } : {}),
        ...(out.hidden.length > 0 ? { hidden: out.hidden } : {}),
        ...(out.texts.length > 0 ? { texts: out.texts } : {}),
        ...(out.attrs.length > 0 ? { attrs: out.attrs } : {}),
        ...(out.riches.length > 0 ? { riches: out.riches } : {}),
    };
    return { patch, render };
}

/** The whole optimistic view of a page, sent to a freshly loaded frame (it rendered the last SAVED draft). */
export function fullPatch(doc: DesignDocument, page: string, manifest: TemplateManifest): FramePatch {
    const zones = pageView(doc, page)?.zones ?? {};
    const orders = Object.entries(zones).map(([zone, sections]) => ({ zone, ids: sections.map((section) => section.id) }));
    const sections = Object.values(zones).flat();
    const hidden = sections.map((section) => ({
        id: section.id,
        mobile: section.hidden?.mobile === true,
        desktop: section.hidden?.desktop === true,
    }));
    const texts = sections.flatMap((section) =>
        Object.entries(section.settings)
            .filter(([key, value]) => isTextKind(manifest, section.type, key) && hasPersian(value))
            .map(([key, value]) => asText(`${section.id}:${key}`, value)),
    );
    const attrs = sections.flatMap((section) =>
        attributeKeys(manifest, section.type).map((key) => asAttr(manifest, section, key)),
    );
    const riches = sections.flatMap((section) =>
        Object.entries(section.settings)
            .filter(([key]) => isRichKind(manifest, section.type, key))
            .map(([key, value]) => asRich(`${section.id}:${key}`, value)),
    );
    return { orders, hidden, texts, attrs, ...(riches.length > 0 ? { riches } : {}) };
}

/** Whether a patch carries anything. */
export const isEmptyPatch = (patch: FramePatch): boolean =>
    !patch.orders && !patch.hidden && !patch.texts && !patch.attrs && !patch.riches;
