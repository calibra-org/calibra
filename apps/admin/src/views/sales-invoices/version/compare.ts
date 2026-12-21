import type { InvoiceContent } from "../shared/document-view";

/** A line that is in both versions with a different quantity, price, discount, tax or wording. */
export interface LineChange {
    name: string;
    before: InvoiceContent["lines"][number];
    after: InvoiceContent["lines"][number];
}

export interface VersionDiff {
    /** Changed parts, as keys under `SalesInvoices.changed`. */
    fields: ("kind" | "buyer" | "address" | "shipping" | "discount" | "tax" | "notes")[];
    added: InvoiceContent["lines"];
    removed: InvoiceContent["lines"];
    changed: LineChange[];
    grandTotal: [before: number, after: number] | null;
}

type Line = InvoiceContent["lines"][number];

/** Rows get new ids on every save, so a row is recognised by what it sells: its variation, product or name. */
const identity = (line: Line): string => {
    if (line.kind === "custom") return `c:${line.name}`;
    return `p:${line.product_id ?? line.name}:${line.variation_id ?? line.sku ?? ""}`;
};
/** A stored snapshot is JSONB, which reorders its keys, so objects are compared with theirs sorted. */
const canonical = (value: unknown): string =>
    JSON.stringify(value, (_key, inner: unknown) =>
        typeof inner === "object" && inner !== null && !Array.isArray(inner)
            ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
            : inner,
    );
const content = (line: Line) =>
    canonical([line.name, line.quantity_milli, line.unit, line.unit_price, line.discount, line.tax_rate_bp, line.note]);
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** «مقایسه با نسخهٔ فعلی»: what changed from `before` to `after`. */
export function compareVersions(before: InvoiceContent, after: InvoiceContent): VersionDiff {
    const fields: VersionDiff["fields"] = [];
    if (before.kind !== after.kind) fields.push("kind");
    if (!same(before.buyer, after.buyer)) fields.push("buyer");
    if (!same(before.address, after.address)) fields.push("address");
    if (!same(before.shipping, after.shipping)) fields.push("shipping");
    if (!same(before.discount, after.discount)) fields.push("discount");
    if (before.tax_enabled !== after.tax_enabled || before.prices_include_tax !== after.prices_include_tax) fields.push("tax");
    if ((before.notes_customer ?? "") !== (after.notes_customer ?? "")) fields.push("notes");

    const rest = [...after.lines];
    const removed: Line[] = [];
    const changed: LineChange[] = [];
    for (const line of before.lines) {
        const index = rest.findIndex((row) => identity(row) === identity(line));
        const match = index === -1 ? undefined : rest.splice(index, 1)[0];
        if (match === undefined) removed.push(line);
        else if (content(match) !== content(line)) changed.push({ name: match.name, before: line, after: match });
    }
    const totals: [number, number] = [before.totals.grand_total, after.totals.grand_total];
    return { fields, added: rest, removed, changed, grandTotal: totals[0] === totals[1] ? null : totals };
}

export function isSameVersion(diff: VersionDiff): boolean {
    return (
        diff.fields.length === 0 &&
        diff.added.length === 0 &&
        diff.removed.length === 0 &&
        diff.changed.length === 0 &&
        diff.grandTotal === null
    );
}
