import type { HttpContext } from "@adonisjs/core/http";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import type { LucidModel, LucidRow, ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import ProductCategory from "#models/product_category";
import { maybeTenantId } from "#services/tenant_context";

/**
 * Bulk drag-and-drop ordering for every operator-orderable list. The admin never edits a numeric
 * rank: it sends the ids in their new display order and the server writes contiguous `0..n-1`
 * positions. Callers translate the two error classes below into localized 422s.
 *
 * Every read here filters on the active tenant explicitly on top of RLS, so a foreign id can never
 * enter the sibling set — even on a connection that bypasses RLS (the superuser test suite, the
 * `postgres_admin` worker connection).
 */

/** The submitted ids are not exactly the sibling set (missing, extra, duplicate or foreign id). */
export class ReorderMismatchError extends Error {
    constructor() {
        super("reorder_mismatch");
        this.name = "ReorderMismatchError";
    }
}

/**
 * A tree move that would put a node under itself or one of its descendants, under a missing parent,
 * or deeper than the tree allows.
 */
export class ReorderInvalidParentError extends Error {
    constructor(readonly reason: "cycle" | "parent_not_found" | "depth") {
        super(`reorder_${reason}`);
        this.name = "ReorderInvalidParentError";
    }
}

type RankedRow = LucidRow & { id: bigint | number };

export interface ReorderOptions<M extends LucidModel> {
    model: M;
    /** Model attribute holding the rank (`ordering`, `menuOrder`, …). */
    attribute: string;
    /** The submitted ids, in their new display order. */
    ids: readonly number[];
    /** Narrows the query to one sibling set (a zone's methods, a class's rates) and adds preloads. */
    scope?: (query: ModelQueryBuilderContract<M>) => void;
    /**
     * Explicit query client for global (non-tenant) tables — e.g. the platform's `postgres_admin`
     * transaction for plans. Tenant-scoped lists omit it and ride the request transaction.
     */
    client?: QueryClientContract;
}

export interface ReorderResult<T> {
    /** False when the submitted order already matched — nothing was written. */
    changed: boolean;
    /** The sibling rows in their (new) display order. */
    rows: T[];
}

/** Restricts a query to the active tenant when one is set. */
function scopeToTenant<M extends LucidModel>(model: M, query: ModelQueryBuilderContract<M>): void {
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where(`${model.table}.tenant_id`, String(tenantId));
}

function rankOf(row: LucidRow, attribute: string): number {
    return Number((row as unknown as Record<string, unknown>)[attribute] ?? 0);
}

/**
 * Rewrites the rank of a flat sibling set to the position of each id in `ids`. `ids` must list
 * every sibling exactly once. When the effective display order (rank, then id) already equals
 * `ids` this is a no-op: no row is written, so callers skip their audit row and cache invalidation.
 * Runs on the request transaction (via the tenant-scoped `query()`), so the writes are atomic.
 */
export async function reorderSiblings<M extends LucidModel>(options: ReorderOptions<M>): Promise<ReorderResult<InstanceType<M>>> {
    const { model, attribute, ids } = options;
    const column = model.$getColumn(attribute)?.columnName ?? attribute;
    const query = options.client === undefined ? model.query() : model.query({ client: options.client });
    scopeToTenant(model, query);
    options.scope?.(query);
    query.orderBy(`${model.table}.${column}`, "asc").orderBy(`${model.table}.id`, "asc");
    const rows = (await query) as unknown as Array<InstanceType<M> & RankedRow>;

    const byId = new Map(rows.map((row) => [Number(row.id), row]));
    if (ids.length !== rows.length || new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
        throw new ReorderMismatchError();
    }
    const ordered = ids.map((id) => byId.get(id)!);
    if (rows.every((row, index) => Number(row.id) === ids[index])) return { changed: false, rows: ordered };

    for (const [index, row] of ordered.entries()) {
        if (rankOf(row, attribute) === index) continue;
        (row as unknown as Record<string, unknown>)[attribute] = index;
        await row.save();
    }
    return { changed: true, rows: ordered };
}

export interface CategoryReorderResult {
    changed: boolean;
    /** Ids of the target parent's children, in their new order. */
    ids: number[];
}

/** A tree of rows ranked among their siblings: a `parentId` attribute and a rank attribute. */
export interface TreeReorderOptions<M extends LucidModel> {
    model: M;
    /** Model attribute holding the sibling rank (`menuOrder`, `position`). */
    rankAttribute: string;
    /**
     * Deepest level a node may sit at (a root is level 1). A move that would put any node of a moved
     * subtree deeper is rejected ({@link ReorderInvalidParentError} `depth`). Omitted = unbounded.
     */
    maxDepth?: number;
}

type TreeRow = LucidRow & { id: bigint | number; parentId: bigint | number | null };

/**
 * Orders the children of one tree node (or the roots when `parentId` is null). `ids` must contain
 * every current child of `parentId`; it may also contain other rows of the tenant, which are moved
 * under `parentId` (a drag that re-parents a node). Moving a node under itself or one of its
 * descendants is rejected, and so is a move past `maxDepth`. The target children get contiguous
 * ranks; the siblings a moved node left keep their relative order. A submission that changes
 * neither a parent nor the effective order writes nothing.
 */
export async function reorderTreeChildren<M extends LucidModel>(
    options: TreeReorderOptions<M>,
    parentId: number | null,
    ids: readonly number[],
): Promise<CategoryReorderResult> {
    const { model, rankAttribute, maxDepth } = options;
    const rankColumn = model.$getColumn(rankAttribute)?.columnName ?? rankAttribute;
    const query = model.query().select("id", "parent_id", rankColumn);
    scopeToTenant(model, query);
    const all = (await query) as unknown as TreeRow[];
    const byId = new Map(all.map((row) => [Number(row.id), row]));
    const parentOf = (row: TreeRow): number | null => (row.parentId === null ? null : Number(row.parentId));

    if (new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) throw new ReorderMismatchError();
    if (parentId !== null && !byId.has(parentId)) throw new ReorderInvalidParentError("parent_not_found");

    const children = all
        .filter((row) => parentOf(row) === parentId)
        .sort((a, b) => rankOf(a, rankAttribute) - rankOf(b, rankAttribute) || Number(a.id) - Number(b.id));
    const submitted = new Set(ids);
    if (children.some((row) => !submitted.has(Number(row.id)))) throw new ReorderMismatchError();

    /** Walk up from the target parent: none of the submitted nodes may be on that path. */
    let parentDepth = 0;
    for (let cursor = parentId; cursor !== null;) {
        if (submitted.has(cursor)) throw new ReorderInvalidParentError("cycle");
        parentDepth += 1;
        const node = byId.get(cursor);
        cursor = node === undefined ? null : parentOf(node);
    }

    const movers = ids.filter((id) => parentOf(byId.get(id)!) !== parentId);
    if (maxDepth !== undefined && movers.length > 0) {
        const kids = new Map<number, number[]>();
        for (const row of all) {
            const parent = parentOf(row);
            if (parent !== null) kids.set(parent, [...(kids.get(parent) ?? []), Number(row.id)]);
        }
        const height = (id: number): number => 1 + Math.max(0, ...(kids.get(id) ?? []).map(height));
        if (movers.some((id) => parentDepth + height(id) > maxDepth)) throw new ReorderInvalidParentError("depth");
    }

    const sameOrder = children.every((row, index) => Number(row.id) === ids[index]);
    if (movers.length === 0 && sameOrder) return { changed: false, ids: [...ids] };

    for (const [index, id] of ids.entries()) {
        const row = byId.get(id)!;
        if (parentOf(row) === parentId && rankOf(row, rankAttribute) === index) continue;
        const update = model.query().where("id", id);
        scopeToTenant(model, update);
        await update.update({ parent_id: parentId, [rankColumn]: index });
    }
    return { changed: true, ids: [...ids] };
}

/** {@link reorderTreeChildren} for the product category tree (`menu_order`, no depth limit). */
export async function reorderCategoryChildren(parentId: number | null, ids: readonly number[]): Promise<CategoryReorderResult> {
    return reorderTreeChildren({ model: ProductCategory, rankAttribute: "menuOrder" }, parentId, ids);
}

/**
 * Runs a reorder and turns its domain errors into the localized 422 envelope (`rule` =
 * `reorder.mismatch` / `reorder.cycle` / `reorder.depth` / `reorder.parent_not_found`, `field` = `ids` / `parent_id`).
 */
export async function withReorderErrors<T>(ctx: HttpContext, run: () => Promise<T>): Promise<T> {
    try {
        return await run();
    } catch (error) {
        if (error instanceof ReorderMismatchError) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.reorder.mismatch", {}, "Send every item of this list exactly once"),
                "reorder.mismatch",
                { field: "ids" },
            );
        }
        if (error instanceof ReorderInvalidParentError) {
            throw new BusinessRuleException(
                ctx.i18n.t(`messages.errors.reorder.${error.reason}`, {}, error.message),
                `reorder.${error.reason}`,
                { field: error.reason === "parent_not_found" ? "parent_id" : "ids" },
            );
        }
        throw error;
    }
}
