import { z } from "zod";

import { toolError } from "../../api/errors";
import { clip, fold } from "../../conventions/text";
import { num, readPage, text } from "../common";
import type { ToolContext } from "../types";

/**
 * Pieces the catalog tools share (`docs/mcp.md` §5.3): the product handle (`id`, `{ sku }` or
 * `{ slug }`) and its resolution, the product read, and translation helpers. The API writes a
 * translation row whole (every column of the row), so a change to one text field resends the stored
 * Persian row with that field replaced.
 */

export const PRODUCTS_PATH = "/api/v1/admin/products";
export const PRODUCT_LOCALE = "fa";

export const idInput = z.number().int().positive();

export const productRefInput = z
    .union([
        idInput.describe("Product id."),
        z.object({ sku: z.string().trim().min(1).max(100) }).strict(),
        z.object({ slug: z.string().trim().min(1).max(320) }).strict(),
    ])
    .describe("The product: its id, { sku } or { slug } (شناسه، کد کالا یا نامک).");
export type ProductRef = z.infer<typeof productRefInput>;

type Row = Record<string, unknown>;

/** The Persian (else first) translation row of a `translations` array. */
export function translationOf(row: Row, locale = PRODUCT_LOCALE): Row | null {
    const list = Array.isArray(row.translations) ? (row.translations as Row[]) : [];
    return list.find((entry) => entry.locale === locale) ?? list[0] ?? null;
}

/** A row's display name: `name`, else its Persian translation's. */
export function nameOf(row: Row): string | null {
    return text(row.name) ?? text(translationOf(row)?.name);
}

/** A slug match against every translation of a summary row. */
function hasSlug(row: Row, slug: string): boolean {
    const list = Array.isArray(row.translations) ? (row.translations as Row[]) : [];
    if (text(row.slug) === slug) return true;
    return list.some((entry) => text(entry.slug) === slug);
}

function candidatesOf(rows: Row[]) {
    return rows.slice(0, 10).map((row) => ({
        id: num(row.id) ?? 0,
        label: `${nameOf(row) ?? `#${String(row.id)}`}${text(row.sku) ? ` [${text(row.sku)}]` : ""}`,
    }));
}

/**
 * The product id of a handle. A SKU is matched exactly (`filter[]=sku:eq:`); a slug through the
 * list's name search, then an exact slug match among the hits. Several matches are `AMBIGUOUS`.
 * Trashed products are included, so a trashed product can still be restored by SKU.
 */
export async function resolveProductId(ctx: ToolContext, ref: ProductRef): Promise<number> {
    if (typeof ref === "number") return ref;
    const query =
        "sku" in ref
            ? { "filter[]": [`sku:eq:${ref.sku}`], view: "summary", with_trashed: true, limit: 10 }
            : { q: ref.slug.replace(/-+/g, " ").slice(0, 120), view: "summary", with_trashed: true, limit: 50 };
    const response = await ctx.api.request({ route: "admin.products.index", method: "GET", path: PRODUCTS_PATH, query });
    const rows = readPage<Row>(response.data).rows;
    const matches = "sku" in ref ? rows : rows.filter((row) => hasSlug(row, ref.slug));
    const label = "sku" in ref ? `SKU ${ref.sku}` : `slug ${ref.slug}`;
    if (matches.length === 0) {
        throw toolError("NOT_FOUND", `No product with ${label}.`, { fix: "Find it with products_search and pass its id." });
    }
    if (matches.length > 1) {
        throw toolError("AMBIGUOUS", `${matches.length} products match ${label}.`, { candidates: candidatesOf(matches) });
    }
    return num(matches[0]!.id) ?? 0;
}

/** `GET /products/:id` (the admin detail payload). */
export async function fetchProduct(ctx: ToolContext, id: number): Promise<Row> {
    const response = await ctx.api.request<{ data?: Row }>({
        route: "admin.products.show",
        method: "GET",
        path: `${PRODUCTS_PATH}/${id}`,
    });
    return response.data?.data ?? {};
}

/** The `data` of a `{ data }` envelope (or the body itself). */
export function dataOf(body: unknown): Row {
    if (typeof body !== "object" || body === null) return {};
    const envelope = body as { data?: unknown };
    return typeof envelope.data === "object" && envelope.data !== null && !Array.isArray(envelope.data)
        ? (envelope.data as Row)
        : (body as Row);
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

/** HTML → plain text for a description (§6.5): tags dropped, entities decoded, spacing collapsed, capped. */
export function htmlToText(html: string, max = 4_000): string {
    const plain = html
        .replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, "\n")
        .replace(/<[^>]*>/g, " ")
        .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_whole, name: string) => ENTITIES[name] ?? " ")
        .replace(/[ \t]+/g, " ")
        .replace(/\s*\n\s*/g, "\n")
        .trim();
    return clip(plain, max);
}

/** The Persian translation row to send when changing `changes` (other columns kept as stored). */
export function mergedTranslation(product: Row, changes: Row): Row {
    const stored = translationOf(product) ?? {};
    const row: Row = { locale: PRODUCT_LOCALE };
    for (const key of [
        "name",
        "slug",
        "description",
        "short_description",
        "purchase_note",
        "external_button_text",
        "key_features",
        "warranty",
    ]) {
        if (stored[key] !== undefined && stored[key] !== null) row[key] = stored[key];
    }
    if (row.name === undefined && text(product.name) !== null) row.name = product.name;
    return { ...row, ...changes, locale: PRODUCT_LOCALE };
}

/** Ids of a `[{ id }]` taxonomy list. */
export function idsOf(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return value.map((entry) => num((entry as Row).id)).filter((id): id is number => id !== null);
}

/** Names of a `[{ name }]` taxonomy list. */
export function namesOf(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.map((entry) => text((entry as Row).name)).filter((name): name is string => name !== null);
}

/** Whether `needle` occurs in `value` after Persian folding. */
export function folds(value: string, needle: string): boolean {
    return fold(value).includes(fold(needle));
}
