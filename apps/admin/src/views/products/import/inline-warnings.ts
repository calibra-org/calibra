/** One mapping-step warning, rendered through the `ProductsImport.mapping.warnings` catalog. */
export type InlineWarning =
    | { kind: "noSku" }
    | { kind: "noName" }
    | { kind: "noPrice" }
    | { kind: "duplicateField"; field: string; count: number };

/**
 * Warnings for the column mapping as it stands: required-ish fields nobody maps to, and product
 * fields that more than one CSV column maps to (the later column wins on import). Returned as
 * descriptors rather than copy so the view can translate them into the active locale.
 */
export function deriveInlineWarnings(mapping: Record<string, string | null>): InlineWarning[] {
    const values = Object.values(mapping);
    const warnings: InlineWarning[] = [];
    if (!values.includes("sku")) warnings.push({ kind: "noSku" });
    if (!values.includes("name")) warnings.push({ kind: "noName" });
    if (!values.includes("regular_price")) warnings.push({ kind: "noPrice" });

    const counts = new Map<string, number>();
    for (const value of values) {
        if (value === null) continue;
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    for (const [field, count] of counts) {
        if (count > 1) warnings.push({ kind: "duplicateField", field, count });
    }
    return warnings;
}
