import { IMPORT_FIELDS, type ImportField } from "@calibra/shared/import-fields";

/** Where a column's current destination came from — shown per row so the operator knows what to double-check. */
export type MappingOrigin = "suggested" | "preset" | "manual" | "none";

export type ColumnMapping = Record<string, string | null>;
export type MappingOrigins = Record<string, MappingOrigin>;

const INVISIBLE_MARKS = /[­ـ​-‏‪-‮⁦-⁩﻿]/g;
const SEPARATORS = /[\s_\-.,:;|()[\]{}«»"'`*/\\#]+/g;

/**
 * Normalise a header for matching. Goes further than the shared catalogue's normaliser: it also
 * folds what Persian spreadsheets actually contain — zero-width non-joiners ("دسته‌بندی"), Arabic
 * ي / ك / ة, tatweel, Persian and Arabic digits, and RTL control marks.
 */
export function normalizeHeaderLoose(header: string): string {
    return header
        .replace(INVISIBLE_MARKS, "")
        .trim()
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ى/g, "ی")
        .replace(/ك/g, "ک")
        .replace(/ة/g, "ه")
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(SEPARATORS, "");
}

/** Collapse runs of the same letter — "نام محصول" squashes to "ناممحصول", which the alias list spells "نامحصول". */
function collapseRepeats(value: string): string {
    return value.replace(/(.)\1+/g, "$1");
}

/**
 * Suggest the product field a CSV header belongs to: exact field key or alias first, then the
 * same comparison with repeated letters collapsed. Returns `null` when nothing matches — the column
 * then starts as "Don't import".
 */
export function suggestField(header: string): ImportField | null {
    const normalized = normalizeHeaderLoose(header);
    if (normalized === "") return null;
    for (const field of IMPORT_FIELDS) {
        if (normalizeHeaderLoose(field.key) === normalized) return field;
        if (field.aliases.includes(normalized)) return field;
    }
    const collapsed = collapseRepeats(normalized);
    for (const field of IMPORT_FIELDS) {
        if (field.aliases.some((alias) => collapseRepeats(alias) === collapsed)) return field;
    }
    return null;
}

/** A suggested mapping for every header; when two headers suggest the same field, only the first keeps it. */
export function suggestMapping(headers: readonly string[]): ColumnMapping {
    const taken = new Set<string>();
    const out: ColumnMapping = {};
    for (const header of headers) {
        const key = suggestField(header)?.key ?? null;
        if (key !== null && !taken.has(key)) {
            taken.add(key);
            out[header] = key;
        } else {
            out[header] = null;
        }
    }
    return out;
}

/**
 * The mapping the operator lands on. A saved mapping for this header set (a preset) wins as long
 * as it maps at least one column — an all-empty preset is a leftover, not a decision. Otherwise
 * the server's mapping is topped up with local suggestions so exact and Persian headers arrive
 * already mapped.
 */
export function resolveInitialMapping(args: { headers: readonly string[]; serverMapping: ColumnMapping; hasPreset: boolean }): {
    mapping: ColumnMapping;
    origins: MappingOrigins;
} {
    const { headers, serverMapping, hasPreset } = args;
    const presetMapsSomething = hasPreset && headers.some((h) => (serverMapping[h] ?? null) !== null);
    const mapping: ColumnMapping = {};
    const origins: MappingOrigins = {};

    if (presetMapsSomething) {
        for (const header of headers) {
            const value = serverMapping[header] ?? null;
            mapping[header] = value;
            origins[header] = value === null ? "none" : "preset";
        }
        return { mapping, origins };
    }

    const suggestions = suggestMapping(headers);
    const taken = new Set(headers.map((h) => serverMapping[h] ?? null).filter((v): v is string => v !== null));
    for (const header of headers) {
        const server = serverMapping[header] ?? null;
        const local = suggestions[header] ?? null;
        let value = server;
        if (value === null && local !== null && !taken.has(local)) {
            value = local;
            taken.add(local);
        }
        mapping[header] = value;
        origins[header] = value === null ? "none" : "suggested";
    }
    return { mapping, origins };
}

export type ChecklistField = "name" | "sku" | "regular_price";

export interface ChecklistItem {
    field: ChecklistField;
    /** `create` → needed to create products; `match` → needed to find existing products; `recommended` → nice to have. */
    need: "create" | "match" | "recommended";
    /** The CSV column currently mapped to this field, or `null`. */
    column: string | null;
}

export interface DuplicateTarget {
    field: string;
    columns: string[];
}

export interface MappingChecklist {
    items: ChecklistItem[];
    duplicates: DuplicateTarget[];
    mappedCount: number;
    /** Every row needs a SKU or a name to become anything, so at least one of them must be mapped. */
    canContinue: boolean;
}

const CHECKLIST: ReadonlyArray<Omit<ChecklistItem, "column">> = [
    { field: "name", need: "create" },
    { field: "sku", need: "match" },
    { field: "regular_price", need: "recommended" },
];

/** The stable checklist the mapping step renders: same three items every time, ticking in place. */
export function buildChecklist(headers: readonly string[], mapping: ColumnMapping): MappingChecklist {
    const columnsByField = new Map<string, string[]>();
    let mappedCount = 0;
    for (const header of headers) {
        const value = mapping[header] ?? null;
        if (value === null) continue;
        mappedCount++;
        const list = columnsByField.get(value) ?? [];
        list.push(header);
        columnsByField.set(value, list);
    }
    const items = CHECKLIST.map((item) => ({ ...item, column: columnsByField.get(item.field)?.[0] ?? null }));
    const duplicates: DuplicateTarget[] = [];
    for (const [field, columns] of columnsByField) {
        if (columns.length > 1) duplicates.push({ field, columns });
    }
    const hasKey = items.some((item) => item.need !== "recommended" && item.column !== null);
    return { items, duplicates, mappedCount, canContinue: mappedCount > 0 && hasKey };
}
