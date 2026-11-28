import type { TaxonomyKind } from "#/lib/types";

/** A taxonomy term the operator clicked in a product row, identifying what to load + edit. */
export interface TaxonomyTarget {
    kind: TaxonomyKind;
    id: number;
}

const TAXONOMY_KINDS: ReadonlyArray<TaxonomyKind> = ["brand", "category", "tag"];

/** Encode a target as its `?sheets=taxonomy.detail~<kind>:<id>` entity handle. */
export function taxonomyTargetToEntity(target: TaxonomyTarget): string {
    return `${target.kind}:${target.id}`;
}

/** Decode a `<kind>:<id>` entity handle; `null` for anything malformed (a hand-edited URL). */
export function parseTaxonomyEntity(entity: string): TaxonomyTarget | null {
    const [kind, rawId] = entity.split(":");
    const id = Number(rawId);
    if (!TAXONOMY_KINDS.includes(kind as TaxonomyKind) || !Number.isInteger(id) || id <= 0) return null;
    return { kind: kind as TaxonomyKind, id };
}
