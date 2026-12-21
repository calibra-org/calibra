import { createHash } from "node:crypto";

import SalesInvoiceEvent from "#models/sales_invoice_event";
import type { ContentSnapshot } from "#services/sales_invoices/document_view";

/**
 * Versions and history of a sales invoice (`docs/invoices.md` §2.4). A version is the content the
 * customer could see; each content save of an open document bumps it and writes an `updated` event
 * carrying the whole snapshot, and the first send writes `sent` with version 1, so every version the
 * customer could ever see reads back from the events. "Same content" is the canonical hash of two
 * snapshots.
 */

/** Events whose payload carries a version snapshot. */
export const SNAPSHOT_EVENT_TYPES = ["sent", "updated"] as const;

/** JSON with object keys sorted at every level, so key order never changes the hash. */
export function canonicalJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    if (value !== null && typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>)
            .filter(([, item]) => item !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
    }
    return JSON.stringify(value ?? null);
}

/** The canonical hash of a content snapshot. */
export function contentHash(snapshot: ContentSnapshot): string {
    return createHash("sha256").update(canonicalJson(snapshot), "utf8").digest("hex");
}

/** A field-level summary of what a save changed (`updated` events' `payload.changes`). */
export interface ContentChanges {
    fields: string[];
    lines?: { added: number; removed: number; changed: number };
    grand_total?: [number, number];
}

/** The identity of a row across saves: a product row by its product and variation, a custom row by name. */
function lineKey(line: ContentSnapshot["lines"][number]): string {
    return line.kind === "product" ? `p:${line.product_id}:${line.variation_id}` : `c:${line.name}`;
}

/**
 * What changed between two snapshots: the top-level fields that differ, row counts (rows matched by
 * {@link lineKey}, each key used once) and the grand total before and after.
 */
export function contentChanges(before: ContentSnapshot, after: ContentSnapshot): ContentChanges {
    const fields = (Object.keys(after) as Array<keyof ContentSnapshot>).filter(
        (key) => key !== "totals" && canonicalJson(before[key]) !== canonicalJson(after[key]),
    );
    const changes: ContentChanges = { fields };
    if (fields.includes("lines")) {
        const remaining = new Map<string, string[]>();
        for (const line of before.lines) {
            const key = lineKey(line);
            remaining.set(key, [...(remaining.get(key) ?? []), canonicalJson({ ...line, position: 0 })]);
        }
        let added = 0;
        let changed = 0;
        for (const line of after.lines) {
            const candidates = remaining.get(lineKey(line));
            if (!candidates || candidates.length === 0) {
                added += 1;
                continue;
            }
            const previous = candidates.shift()!;
            if (previous !== canonicalJson({ ...line, position: 0 })) changed += 1;
        }
        const removed = [...remaining.values()].reduce((sum, rest) => sum + rest.length, 0);
        changes.lines = { added, removed, changed };
    }
    if (before.totals.grand_total !== after.totals.grand_total) {
        changes.grand_total = [before.totals.grand_total, after.totals.grand_total];
    }
    return changes;
}

/** The snapshot event of one version of a document, or `null` (a draft, or a version never seen). */
export async function versionEvent(invoiceId: number, version: number): Promise<SalesInvoiceEvent | null> {
    return SalesInvoiceEvent.query()
        .where("invoice_id", invoiceId)
        .where("version", version)
        .whereIn("type", [...SNAPSHOT_EVENT_TYPES])
        .orderBy("id", "desc")
        .first();
}
