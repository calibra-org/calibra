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
 * A formatted text (`rich_text`) as a patch carries it: the setting's whole stored value (one
 * structured document per language, never markup; `null`: cleared). The frame shows its own
 * language's document in place.
 */
export interface PatchRich {
    key: string;
    value: Record<string, unknown> | null;
}

/** One formatted text the merchant may write in place (`<section id>:<field>`) and its caps per language. */
export interface RichRule {
    key: string;
    maxBlocks: number;
    maxChars: number;
}

/** A box in the frame's viewport (CSS pixels of the frame). */
export interface FrameBox {
    top: number;
    left: number;
    width: number;
    height: number;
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
    riches?: PatchRich[];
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
    /**
     * A formatted text written in place: one language's structured document (`RichDoc` JSON, `null`
     * when emptied). The shell checks it with the package's rules before it becomes a draft change.
     */
    | {
          kind: "rich-commit";
          id: string;
          field: string;
          locale: string;
          doc: Record<string, unknown> | null;
          /** This change is an undo step of its own (a paste, a block or format change), not more typing. */
          boundary?: boolean;
      }
    /** Undo / redo pressed while writing in place: the shell's history owns every step. */
    | { kind: "rich-history"; action: "undo" | "redo" }
    /** The writer asks for the link picker for its selection (`box`: where, in the frame's viewport). */
    | { kind: "rich-link"; key: string; box: FrameBox; link: unknown }
    /** Which formatted text is being written in place (`null`: none). */
    | { kind: "rich-editing"; key: string | null }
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
    | { kind: "text-rules"; rules: TextRule[] }
    | { kind: "rich-rules"; rules: RichRule[] }
    /** The link picker's answer for the writer's selection: a link, a removal, or nothing (closed). */
    | {
          kind: "rich-link-set";
          key: string;
          action: "set" | "remove" | "cancel";
          link?: Record<string, unknown>;
          /** The target's name: the link text when nothing was selected. */
          label?: string;
      }
    /** Start writing a formatted text in place (the settings panel's "Edit on the page"). */
    | { kind: "rich-focus"; key: string }
    /** Stop writing in place (the settings panel's "Done"). */
    | { kind: "rich-stop" };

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

const isObject = (value: unknown): value is Record<string, unknown> => isRecord(value) && !Array.isArray(value);

function isPatchRich(value: unknown): value is PatchRich {
    return isRecord(value) && isString(value.key) && (value.value === null || isObject(value.value));
}

function isRichRule(value: unknown): value is RichRule {
    return (
        isRecord(value) &&
        isString(value.key) &&
        Number.isInteger(value.maxBlocks) &&
        (value.maxBlocks as number) > 0 &&
        Number.isInteger(value.maxChars) &&
        (value.maxChars as number) > 0
    );
}

const isBox = (value: unknown): value is FrameBox => isRecord(value) && BOX_KEYS.every((key) => typeof value[key] === "number");

function isPatch(value: unknown): value is FramePatch {
    if (!isRecord(value)) return false;
    const { orders, hidden, texts, attrs, riches } = value;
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
    const richesOk = riches === undefined || (Array.isArray(riches) && riches.every(isPatchRich));
    return ordersOk && hiddenOk && textsOk && attrsOk && richesOk;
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
        case "rich-commit":
            return isString(m.id) &&
                isString(m.field) &&
                isString(m.locale) &&
                (m.doc === null || isObject(m.doc)) &&
                (m.boundary === undefined || typeof m.boundary === "boolean")
                ? (m as FrameMessage)
                : null;
        case "rich-history":
            return m.action === "undo" || m.action === "redo" ? (m as FrameMessage) : null;
        case "rich-link":
            return isString(m.key) && isBox(m.box) ? (m as FrameMessage) : null;
        case "rich-editing":
            return m.key === null || isString(m.key) ? (m as FrameMessage) : null;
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
        case "rich-rules":
            return Array.isArray(m.rules) && m.rules.every(isRichRule) ? (m as ShellMessage) : null;
        case "rich-link-set":
            return isString(m.key) &&
                (m.action === "set" || m.action === "remove" || m.action === "cancel") &&
                (m.action !== "set" || isObject(m.link)) &&
                (m.label === undefined || isString(m.label))
                ? (m as ShellMessage)
                : null;
        case "rich-focus":
            return isString(m.key) ? (m as ShellMessage) : null;
        case "rich-stop":
            return m as ShellMessage;
        default:
            return null;
    }
}

/** Wraps a message for `postMessage`. */
export function envelope<T>(message: T): Envelope<T> {
    return { channel: CHANNEL, message };
}
