/**
 * The shell ↔ canvas-frame protocol. Both live on the shop's origin: messages go through
 * `postMessage` with `targetOrigin = location.origin`, and every received message is checked
 * (`event.origin === location.origin`, the expected source window, a known shape) before use.
 * Unknown messages are ignored.
 */

/** Marker string present in every editor chunk; the bundle check fails if a shopper ever loads it. */
export const EDITOR_SENTINEL = "__calibra_composer_editor__";

export interface SectionRect {
    id: string;
    zone: string;
    top: number;
    left: number;
    width: number;
    height: number;
}

/** A locked area of the page (the shop header / footer), so the shell can badge it with a lock. */
export interface LockedRect {
    zone: "header" | "footer";
    top: number;
    left: number;
    width: number;
    height: number;
}

/** One inline-editable text the shell allows (`<section id>:<field>`) and its limits. */
export interface TextRule {
    key: string;
    maxLength: number;
}

/** A localized text as a patch carries it (`null`: cleared, the template's own copy renders). */
export interface PatchText {
    key: string;
    value: { fa?: string; en?: string } | null;
}

/**
 * A setting the section mirrors on its markup (`data-setting-<key>`, a segmented field with
 * `preview: "attribute"`): the frame rewrites that attribute inside the section.
 */
export interface PatchAttr {
    id: string;
    key: string;
    value: string;
}

/**
 * The shell's optimistic view of the page, applied by the frame without a server render: a zone's
 * section order (sections missing from it are removed), per-device visibility, inline texts
 * (`<section id>:<field>`) and attribute-mirrored settings. Each part is the full current value of
 * what it names, so applying a patch twice is harmless and the frame can re-apply it after a
 * server render lands.
 */
export interface FramePatch {
    orders?: { zone: string; ids: string[] }[];
    hidden?: { id: string; mobile: boolean; desktop: boolean }[];
    texts?: PatchText[];
    attrs?: PatchAttr[];
}

/** Frame → shell. */
export type FrameMessage =
    | { kind: "ready"; page: string; locale: string; sections: SectionRect[]; locked?: LockedRect[] }
    | { kind: "rects"; sections: SectionRect[]; locked?: LockedRect[] }
    /** Only the locked areas moved (the sticky header while the page scrolls). */
    | { kind: "locked"; locked: LockedRect[] }
    /** A patch asked for something the page cannot show without a server render (a new section, an empty text). */
    | { kind: "stale" }
    | { kind: "hover"; id: string | null }
    /** `id: null` = the merchant clicked empty space or pressed Esc in the frame: clear the selection. */
    | { kind: "select"; id: string | null }
    | { kind: "text-commit"; id: string; field: string; locale: string; value: string }
    | { kind: "navigate-blocked"; href: string };

/** Shell → frame. */
export type ShellMessage =
    | { kind: "highlight"; hover: string | null; selected: string | null }
    | { kind: "patch"; patch: FramePatch }
    | { kind: "theme"; css: string }
    /**
     * Bring a section into view: centred, or with `seam` its top (`before`) or bottom (`after`) edge
     * at 40% of the viewport (where the gallery's insertion marker should sit, clear of a bottom sheet).
     */
    | { kind: "scroll-to"; id: string; seam?: "before" | "after" }
    | { kind: "slide"; id: string; index: number }
    | { kind: "refresh" }
    | { kind: "device"; device: "mobile" | "desktop" }
    | { kind: "text-rules"; rules: TextRule[] };

const CHANNEL = "calibra-composer";

type Envelope<T> = { channel: typeof CHANNEL; message: T };

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object";
}

const isString = (value: unknown): value is string => typeof value === "string";

const BOX_KEYS = ["top", "left", "width", "height"];

function isLocked(value: unknown): value is LockedRect {
    return (
        isRecord(value) &&
        (value.zone === "header" || value.zone === "footer") &&
        BOX_KEYS.every((key) => typeof value[key] === "number")
    );
}

const lockedOk = (value: unknown) => value === undefined || (Array.isArray(value) && value.every(isLocked));

function isTextRule(value: unknown): value is TextRule {
    return isRecord(value) && isString(value.key) && typeof value.maxLength === "number" && value.maxLength > 0;
}

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);

function isPatchText(value: unknown): value is PatchText {
    if (!isRecord(value) || !isString(value.key)) return false;
    const text = value.value;
    if (text === null) return true;
    return isRecord(text) && (text.fa === undefined || isString(text.fa)) && (text.en === undefined || isString(text.en));
}

/** A setting key safe to splice into an attribute name and a selector (`data-setting-<key>`). */
const SETTING_KEY = /^[a-z][a-z0-9_]{0,39}$/;

function isPatchAttr(value: unknown): value is PatchAttr {
    return isRecord(value) && isString(value.id) && isString(value.key) && SETTING_KEY.test(value.key) && isString(value.value);
}

function isPatch(value: unknown): value is FramePatch {
    if (!isRecord(value)) return false;
    const { orders, hidden, texts, attrs } = value;
    const ordersOk =
        orders === undefined ||
        (Array.isArray(orders) && orders.every((order) => isRecord(order) && isString(order.zone) && isIds(order.ids)));
    const hiddenOk =
        hidden === undefined ||
        (Array.isArray(hidden) &&
            hidden.every(
                (entry) =>
                    isRecord(entry) &&
                    isString(entry.id) &&
                    typeof entry.mobile === "boolean" &&
                    typeof entry.desktop === "boolean",
            ));
    const textsOk = texts === undefined || (Array.isArray(texts) && texts.every(isPatchText));
    const attrsOk = attrs === undefined || (Array.isArray(attrs) && attrs.every(isPatchAttr));
    return ordersOk && hiddenOk && textsOk && attrsOk;
}

function isRect(value: unknown): value is SectionRect {
    return (
        isRecord(value) && isString(value.id) && isString(value.zone) && BOX_KEYS.every((key) => typeof value[key] === "number")
    );
}

/** Validates a frame → shell message (the shell trusts nothing it did not check). */
export function parseFrameMessage(data: unknown): FrameMessage | null {
    if (!isRecord(data) || data.channel !== CHANNEL || !isRecord(data.message)) return null;
    const m = data.message;
    switch (m.kind) {
        case "ready":
            return isString(m.page) &&
                isString(m.locale) &&
                Array.isArray(m.sections) &&
                m.sections.every(isRect) &&
                lockedOk(m.locked)
                ? (m as FrameMessage)
                : null;
        case "rects":
            return Array.isArray(m.sections) && m.sections.every(isRect) && lockedOk(m.locked) ? (m as FrameMessage) : null;
        case "locked":
            return Array.isArray(m.locked) && m.locked.every(isLocked) ? (m as FrameMessage) : null;
        case "stale":
            return m as FrameMessage;
        case "hover":
            return m.id === null || isString(m.id) ? (m as FrameMessage) : null;
        case "select":
            return m.id === null || isString(m.id) ? (m as FrameMessage) : null;
        case "text-commit":
            return isString(m.id) && isString(m.field) && isString(m.locale) && isString(m.value) ? (m as FrameMessage) : null;
        case "navigate-blocked":
            return isString(m.href) ? (m as FrameMessage) : null;
        default:
            return null;
    }
}

/** Validates a shell → frame message. */
export function parseShellMessage(data: unknown): ShellMessage | null {
    if (!isRecord(data) || data.channel !== CHANNEL || !isRecord(data.message)) return null;
    const m = data.message;
    switch (m.kind) {
        case "highlight":
            return (m.hover === null || isString(m.hover)) && (m.selected === null || isString(m.selected))
                ? (m as ShellMessage)
                : null;
        case "patch":
            return isPatch(m.patch) ? (m as ShellMessage) : null;
        case "theme":
            return isString(m.css) ? (m as ShellMessage) : null;
        case "scroll-to":
            return isString(m.id) && (m.seam === undefined || m.seam === "before" || m.seam === "after")
                ? (m as ShellMessage)
                : null;
        case "slide":
            return isString(m.id) && Number.isInteger(m.index) && (m.index as number) >= 0 ? (m as ShellMessage) : null;
        case "refresh":
            return m as ShellMessage;
        case "device":
            return m.device === "mobile" || m.device === "desktop" ? (m as ShellMessage) : null;
        case "text-rules":
            return Array.isArray(m.rules) && m.rules.every(isTextRule) ? (m as ShellMessage) : null;
        default:
            return null;
    }
}

/** Wraps a message for `postMessage`. */
export function envelope<T>(message: T): Envelope<T> {
    return { channel: CHANNEL, message };
}
