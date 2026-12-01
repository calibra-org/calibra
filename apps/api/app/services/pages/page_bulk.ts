import type { HttpContext } from "@adonisjs/core/http";
import { manifestFor } from "@calibra/composer/registry";

import { PageFieldException, PageRuleException } from "#exceptions/domain_exceptions";
import type ShopPage from "#models/shop_page";
import { CacheInvalidation } from "#services/cache_invalidation";
import type { PageBulkAction } from "#services/pages/page_rules";
import {
    auditPage,
    destroyPage,
    duplicatePage,
    findPage,
    liveHashes,
    type PageReference,
    restorePage,
    setPageVisible,
    trashPage,
} from "#services/pages/page_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { toAdminPageSummary } from "#transformers/pages_transformer";

/**
 * Bulk actions on the admin Pages list (`POST /admin/pages/bulk`). Every page goes through the
 * same service rules as its single-page route (trash / restore / visibility / delete permanently /
 * duplicate), with the same audit row, inside its own SAVEPOINT on the request transaction: a page
 * that is refused (a rule error) rolls back alone and is reported with its error code, the others
 * stay applied. The storefront is busted once for every changed page after the loop.
 */

/** One page's outcome (`AdminPageBulkItem`). */
export interface PageBulkItem {
    id: number;
    ok: boolean;
    /** `false` for an applied no-op (trashing a page already in the trash, hiding a hidden one). */
    changed: boolean;
    code: string | null;
    message: string | null;
    /** The places that still link to the page (`E_PAGE_REFERENCED` only). */
    references: PageReference[];
    /** The page after the action: the copy for `duplicate`, `null` when deleted or refused. */
    page: ReturnType<typeof toAdminPageSummary> | null;
}

interface Applied {
    changed: boolean;
    page: ShopPage | null;
    /** The page's storefront entries need a bust (everything but a duplicate, which starts hidden). */
    busts: boolean;
}

const SAVEPOINT = "page_bulk_item";

/** Runs one page's action under the single-page rules and writes its audit row. */
async function applyOne(ctx: HttpContext, action: PageBulkAction, id: number, actor: number): Promise<Applied> {
    if (action === "duplicate") {
        const source = await findPage(ctx, id);
        const copy = await duplicatePage(ctx, source, manifestFor(source.templateKey), actor);
        await auditPage(ctx, "pages.duplicate", copy.id, { from: Number(source.id), slug: copy.slug, bulk: true }, actor);
        return { changed: true, page: copy, busts: false };
    }
    const page = await findPage(ctx, id, { lock: true });
    if (action === "delete") {
        const slug = page.slug;
        await destroyPage(ctx, page);
        await auditPage(ctx, "pages.delete", id, { slug, bulk: true }, actor);
        return { changed: true, page: null, busts: true };
    }
    if (action === "hide" || action === "show") {
        const visible = action === "show";
        const changed = await setPageVisible(ctx, page, visible, actor);
        if (changed) await auditPage(ctx, "pages.visibility", page.id, { visible, bulk: true }, actor);
        return { changed, page, busts: changed };
    }
    const changed = action === "trash" ? await trashPage(page, actor) : await restorePage(page, actor);
    if (changed) await auditPage(ctx, `pages.${action}`, page.id, { slug: page.slug, bulk: true }, actor);
    return { changed, page, busts: changed };
}

/** A refusal the single-page route would answer with an error code (rolled back, reported, never thrown). */
function refusal(error: unknown): { code: string; message: string; references: PageReference[] } | null {
    if (error instanceof PageRuleException) {
        const references = (error.meta?.references as PageReference[] | undefined) ?? [];
        return { code: String(error.code), message: error.message, references };
    }
    if (error instanceof PageFieldException) return { code: error.rule, message: error.message, references: [] };
    return null;
}

/**
 * Applies `action` to every id (de-duplicated, row locks taken in ascending id order so two bulk
 * requests never deadlock) and returns one item per id in the order given. Only a trashed page can
 * be deleted and a trashed page's documents are not references, so the order of the deletes inside
 * one request never changes which of them are blocked.
 */
export async function runPageBulk(
    ctx: HttpContext,
    action: PageBulkAction,
    ids: readonly number[],
    actor: number,
): Promise<{ items: PageBulkItem[]; changedIds: number[] }> {
    const trx = currentTrx();
    const order = [...new Set(ids)].sort((a, b) => a - b);
    const outcomes = new Map<number, { applied: Applied } | { refused: NonNullable<ReturnType<typeof refusal>> }>();

    const attempt = async (id: number) => {
        await trx.rawQuery(`SAVEPOINT ${SAVEPOINT}`);
        try {
            const applied = await applyOne(ctx, action, id, actor);
            await trx.rawQuery(`RELEASE SAVEPOINT ${SAVEPOINT}`);
            outcomes.set(id, { applied });
        } catch (error) {
            await trx.rawQuery(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}`);
            const refused = refusal(error);
            if (refused === null) throw error;
            outcomes.set(id, { refused });
        }
    };

    for (const id of order) await attempt(id);

    const survivors = [...outcomes.values()].flatMap((outcome) =>
        "applied" in outcome && outcome.applied.page !== null ? [outcome.applied.page] : [],
    );
    const hashes = await liveHashes(survivors);
    const changedIds = order.filter((id) => {
        const outcome = outcomes.get(id)!;
        return "applied" in outcome && outcome.applied.busts;
    });
    if (changedIds.length > 0) {
        await CacheInvalidation.pagesChanged(currentTenantId(), changedIds, { linkAffecting: true });
    }

    const items = ids
        .filter((id, index) => ids.indexOf(id) === index)
        .map((id): PageBulkItem => {
            const outcome = outcomes.get(id)!;
            if ("refused" in outcome) {
                return { id, ok: false, changed: false, ...outcome.refused, page: null };
            }
            const page = outcome.applied.page;
            return {
                id,
                ok: true,
                changed: outcome.applied.changed,
                code: null,
                message: null,
                references: [],
                page: page === null ? null : toAdminPageSummary(page, hashes.get(Number(page.id)) ?? null),
            };
        });
    return { items, changedIds };
}
