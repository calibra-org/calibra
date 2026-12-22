import type { LucidRow } from "@adonisjs/lucid/types/model";

import type { SampleRecordKind } from "#services/samples/sample_kinds";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/** The ids among `ids` that are still marked as samples in the current shop (one indexed read). */
export async function sampleIds(
    kind: SampleRecordKind,
    ids: ReadonlyArray<number | bigint | string | null | undefined>,
): Promise<Set<number>> {
    const wanted = [...new Set(ids.filter((id) => id !== null && id !== undefined).map(String))];
    if (wanted.length === 0) return new Set();
    const rows = (await currentTrx()
        .from("sample_records")
        .where("tenant_id", String(currentTenantId()))
        .where("entity_kind", kind)
        .whereIn("entity_id", wanted)
        .select("entity_id")) as Array<{ entity_id: string | number }>;
    return new Set(rows.map((row) => Number(row.entity_id)));
}

/**
 * Stamps `$extras.is_sample` on loaded products, categories or customers, which their transformers
 * answer as `is_sample`. Call it once per page, before transforming; a row it never saw reads `false`.
 */
export async function loadSampleFlags<T extends LucidRow & { id: bigint | number }>(
    kind: SampleRecordKind,
    rows: ReadonlyArray<T | null | undefined>,
): Promise<void> {
    const present = rows.filter((row): row is T => row !== null && row !== undefined);
    const marked = await sampleIds(
        kind,
        present.map((row) => row.id),
    );
    for (const row of present) row.$extras.is_sample = marked.has(Number(row.id));
}

/** The flag {@link loadSampleFlags} stamped. */
export function sampleFlag(row: { $extras?: Record<string, unknown> }): boolean {
    return row.$extras?.is_sample === true;
}
