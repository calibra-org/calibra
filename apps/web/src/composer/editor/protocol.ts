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

/** Frame → shell. */
export type FrameMessage =
    | { kind: "ready"; page: string; locale: string; sections: SectionRect[]; locked?: LockedRect[] }
    | { kind: "rects"; sections: SectionRect[]; locked?: LockedRect[] }
    | { kind: "hover"; id: string | null }
    | { kind: "select"; id: string }
    | { kind: "text-commit"; id: string; field: string; locale: string; value: string }
    | { kind: "navigate-blocked"; href: string };

/** Shell → frame. */
export type ShellMessage =
    | { kind: "highlight"; hover: string | null; selected: string | null }
    | { kind: "order"; zone: string; ids: string[] }
    | { kind: "hidden"; id: string; device: "mobile" | "desktop"; hidden: boolean }
    | { kind: "theme"; css: string }
    | { kind: "scroll-to"; id: string }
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
        case "hover":
            return m.id === null || isString(m.id) ? (m as FrameMessage) : null;
        case "select":
            return isString(m.id) ? (m as FrameMessage) : null;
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
        case "order":
            return isString(m.zone) && Array.isArray(m.ids) && m.ids.every(isString) ? (m as ShellMessage) : null;
        case "hidden":
            return isString(m.id) && (m.device === "mobile" || m.device === "desktop") && typeof m.hidden === "boolean"
                ? (m as ShellMessage)
                : null;
        case "theme":
            return isString(m.css) ? (m as ShellMessage) : null;
        case "scroll-to":
            return isString(m.id) ? (m as ShellMessage) : null;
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
