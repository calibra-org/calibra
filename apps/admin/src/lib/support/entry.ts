/**
 * What an entry point hands the global «تیکت جدید» sheet (`docs/support.md` §2 "Entry points"): the
 * topic to preselect, a record to link, and the request id of a failed call to report. Carried in
 * the sheet's `?sheets=support.new~…` handle, so the sheet survives a reload and a shared link opens
 * it the same way. Pure: the codec only emits characters the sheet stack can carry raw
 * (`[A-Za-z0-9_.:-]`).
 *
 * Handle grammar: `new`, then `.`-separated parts: `t-<topic>`, `r-<kind>-<id>`, `q-<request id>`.
 * `new.t-payments.r-order-12` opens a payments ticket linked to order 12.
 */

export const SUPPORT_REF_KINDS = ["order", "product", "customer", "payment", "domain", "page", "return"] as const;
export type SupportRefKind = (typeof SUPPORT_REF_KINDS)[number];

export interface SupportRef {
    kind: SupportRefKind;
    id: number;
}

export interface SupportEntry {
    /** A topic key (`payments`, `orders`, …) to preselect; the member can still change it. */
    topic?: string;
    /** A record to link (prefilled chip). */
    ref?: SupportRef;
    /** The `X-Request-Id` of a failed call the member reports from an error toast. */
    requestId?: string;
}

const TOPIC = /^[a-z][a-z0-9_]{0,31}$/;
const ID = /^[1-9]\d{0,17}$/;
const REQUEST_ID = /^[A-Za-z0-9-]{1,80}$/;

export function isSupportRefKind(value: string): value is SupportRefKind {
    return (SUPPORT_REF_KINDS as readonly string[]).includes(value);
}

/** The sheet handle for an entry; drops anything the grammar cannot carry. */
export function serializeSupportEntry(entry: SupportEntry): string {
    const parts = ["new"];
    if (entry.topic !== undefined && TOPIC.test(entry.topic)) parts.push(`t-${entry.topic}`);
    if (entry.ref !== undefined && isSupportRefKind(entry.ref.kind) && ID.test(String(entry.ref.id))) {
        parts.push(`r-${entry.ref.kind}-${entry.ref.id}`);
    }
    if (entry.requestId !== undefined) {
        const cleaned = entry.requestId.replace(/[^A-Za-z0-9-]/g, "").slice(0, 80);
        if (cleaned.length > 0) parts.push(`q-${cleaned}`);
    }
    return parts.join(".");
}

/** The entry a handle names, or `null` for a handle that is not a support entry at all. */
export function parseSupportEntry(handle: string): SupportEntry | null {
    const [head, ...parts] = handle.split(".");
    if (head !== "new") return null;
    const entry: SupportEntry = {};
    for (const part of parts) {
        const value = part.slice(2);
        if (part.startsWith("t-") && TOPIC.test(value)) entry.topic = value;
        else if (part.startsWith("r-")) {
            const dash = value.lastIndexOf("-");
            const kind = value.slice(0, dash);
            const id = value.slice(dash + 1);
            if (dash > 0 && isSupportRefKind(kind) && ID.test(id)) entry.ref = { kind, id: Number(id) };
        } else if (part.startsWith("q-") && REQUEST_ID.test(value)) entry.requestId = value;
    }
    return entry;
}

/** Record pages whose path names one record (`/orders/12`): the ref «گزارش مشکل در این صفحه» links. */
const RECORD_PATHS: ReadonlyArray<{ pattern: RegExp; kind: SupportRefKind }> = [
    { pattern: /^\/orders\/([1-9]\d{0,17})(?:\/|$)/, kind: "order" },
    { pattern: /^\/products\/([1-9]\d{0,17})(?:\/|$)/, kind: "product" },
    { pattern: /^\/customers\/([1-9]\d{0,17})(?:\/|$)/, kind: "customer" },
    { pattern: /^\/returns\/([1-9]\d{0,17})(?:\/|$)/, kind: "return" },
    { pattern: /^\/pages\/([1-9]\d{0,17})(?:\/|$)/, kind: "page" },
];

/** The record a shop-relative path shows, if it shows one. */
export function refFromPath(pathname: string): SupportRef | undefined {
    for (const { pattern, kind } of RECORD_PATHS) {
        const match = pattern.exec(pathname);
        if (match?.[1] !== undefined) return { kind, id: Number(match[1]) };
    }
    return undefined;
}
