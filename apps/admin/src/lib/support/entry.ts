/**
 * What an entry point hands the «تیکت جدید» page (`/support/new`, `docs/support.md` §2 "Entry
 * points"): the topic to preselect, a record to link, the request id of a failed call to report, and
 * the page the member came from (the ticket's `page` context, and where «انصراف» goes back to).
 * Carried in the page's query (`?topic=payments&ref=order-12&request=req-1&from=/orders/12`), so a
 * reload or a shared link opens the same form. Pure: the codec drops anything it cannot validate.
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

/** The query a search-params reader exposes (`URLSearchParams`, Next's `ReadonlyURLSearchParams`). */
export interface SearchReader {
    get(name: string): string | null;
}

/** A shop-relative path the member can be sent back to: no host, no `//`, no query, at most 200 characters. */
const FROM = /^\/(?!\/)[A-Za-z0-9/_.~%-]{0,199}$/;

/** The `/support/new` query for an entry and the page it was opened from; drops what it cannot carry. */
export function newTicketSearch(entry: SupportEntry, from?: string | null): Record<string, string> {
    const search: Record<string, string> = {};
    if (entry.topic !== undefined && TOPIC.test(entry.topic)) search.topic = entry.topic;
    if (entry.ref !== undefined && isSupportRefKind(entry.ref.kind) && ID.test(String(entry.ref.id))) {
        search.ref = `${entry.ref.kind}-${entry.ref.id}`;
    }
    if (entry.requestId !== undefined) {
        const cleaned = entry.requestId.replace(/[^A-Za-z0-9-]/g, "").slice(0, 80);
        if (cleaned.length > 0) search.request = cleaned;
    }
    const path = from?.split(/[?#]/)[0];
    if (path !== undefined && FROM.test(path) && !isNewTicketPath(path)) search.from = path;
    return search;
}

/** The entry and origin page `/support/new` was opened with. */
export function parseNewTicketSearch(search: SearchReader | null): { entry: SupportEntry; from: string | null } {
    const entry: SupportEntry = {};
    const topic = search?.get("topic");
    if (topic && TOPIC.test(topic)) entry.topic = topic;
    const ref = search?.get("ref");
    if (ref) {
        const dash = ref.lastIndexOf("-");
        const kind = ref.slice(0, dash);
        const id = ref.slice(dash + 1);
        if (dash > 0 && isSupportRefKind(kind) && ID.test(id)) entry.ref = { kind, id: Number(id) };
    }
    const request = search?.get("request");
    if (request && REQUEST_ID.test(request)) entry.requestId = request;
    const from = search?.get("from");
    return { entry, from: from && FROM.test(from) && !isNewTicketPath(from) ? from : null };
}

/** Whether a shop-relative path is the new-ticket page itself (never an origin to return to). */
export function isNewTicketPath(path: string): boolean {
    return /^\/support\/new(?:\/|$)/.test(path);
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
