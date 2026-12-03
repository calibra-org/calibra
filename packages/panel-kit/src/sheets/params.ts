import { NEW_ENTITY } from "@raayti/shared/routes/sheets";

/**
 * How one sheet's typed params travel through its `?sheets=` segment. The codec only knows opaque
 * entity handles (`deals.detail~12`); a schema turns a handle into the params the sheet's content
 * reads, and back. `parse` returns `null` for a handle the sheet cannot address (a typo'd or stale
 * link), which the host renders as the sheet's not-found state instead of throwing.
 */
export interface SheetParamsSchema<P> {
    parse: (entity: string) => P | null;
    serialize: (params: P) => string;
    /** One valid value, for the round-trip test every registered sheet runs through. */
    example: P;
}

/** A positive integer id with no leading zero, at most 18 digits (what a Postgres bigint id prints as). */
const ID_PATTERN = /^[1-9]\d{0,17}$/;

/** A free-form token the codec can carry raw: no `~` (segment split) and no `,` (stack split). */
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,120}$/;

function parseId(entity: string): number | null {
    return ID_PATTERN.test(entity) ? Number(entity) : null;
}

/** Ready-made schemas for the shapes every panel uses; `custom` covers the rest. */
export const sheetParams = {
    /** A record by numeric id: `deals.detail~12` ↔ `{ id: 12 }`. */
    id(): SheetParamsSchema<{ id: number }> {
        return {
            parse: (entity) => {
                const id = parseId(entity);
                return id === null ? null : { id };
            },
            serialize: ({ id }) => String(id),
            example: { id: 1 },
        };
    },
    /** A sheet that addresses no record (a create form): only `~new` is valid. */
    create(): SheetParamsSchema<Record<string, never>> {
        return {
            parse: (entity) => (entity === NEW_ENTITY ? {} : null),
            serialize: () => NEW_ENTITY,
            example: {},
        };
    },
    /** One editor for both an existing record (`~12`, `{ id: 12 }`) and a new one (`~new`, `{ id: null }`). */
    idOrNew(): SheetParamsSchema<{ id: number | null }> {
        return {
            parse: (entity) => {
                if (entity === NEW_ENTITY) return { id: null };
                const id = parseId(entity);
                return id === null ? null : { id };
            },
            serialize: ({ id }) => (id === null ? NEW_ENTITY : String(id)),
            example: { id: 1 },
        };
    },
    /** An opaque client key (a draft row's key, a slug): `[A-Za-z0-9_.:-]`, never `new`. */
    key(): SheetParamsSchema<{ key: string }> {
        return {
            parse: (entity) => (KEY_PATTERN.test(entity) && entity !== NEW_ENTITY ? { key: entity } : null),
            serialize: ({ key }) => key,
            example: { key: "k1" },
        };
    },
    /** Anything else (a compound `kind:id` handle). The serializer must only emit codec-safe characters. */
    custom<P>(schema: SheetParamsSchema<P>): SheetParamsSchema<P> {
        return schema;
    },
};
