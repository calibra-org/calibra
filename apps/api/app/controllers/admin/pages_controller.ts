import type { HttpContext } from "@adonisjs/core/http";
import { manifestFor } from "@raayti/composer/registry";

import Media from "#models/media";
import ShopPage from "#models/shop_page";
import { assertShopperTextSafe, assertShopperTextsSafe } from "#services/ai/dlp";
import { CacheInvalidation } from "#services/cache_invalidation";
import { composableTemplate } from "#services/composer/design_service";
import { runPageBulk } from "#services/pages/page_bulk";
import { MAX_SHOP_PAGES } from "#services/pages/page_rules";
import {
    auditPage,
    checkSlug,
    createPage,
    createRecommendedPages,
    destroyPage,
    duplicatePage,
    findPage,
    liveHashes,
    oldSlugsOf,
    pageCount,
    pageMetaSnapshot,
    pageReferences,
    restorePage,
    setPageVisible,
    slugInUse,
    trashPage,
    updatePageMeta,
} from "#services/pages/page_service";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { adminPagesView } from "#table_views/admin/pages";
import { toAdminPage, toAdminPageSummary } from "#transformers/pages_transformer";
import {
    adminPagesListValidator,
    createPageValidator,
    pageBulkValidator,
    pageRecommendedValidator,
    slugCheckValidator,
    updatePageValidator,
    visibilityValidator,
} from "#validators/pages/page_validator";

type Status = "all" | "published" | "hidden" | "draft" | "trash";

/** Narrows a page query to one status tab (by stored state; `scheduled` pages sit in their tab). */
function applyStatus(query: ReturnType<typeof ShopPage.query>, status: Status): void {
    if (status === "trash") {
        query.whereNotNull("deleted_at");
        return;
    }
    query.whereNull("deleted_at");
    if (status === "published") query.whereNotNull("published_version_id").where("visible", true);
    else if (status === "hidden") query.whereNotNull("published_version_id").where("visible", false);
    else if (status === "draft") query.whereNull("published_version_id");
}

function actorOf(ctx: HttpContext): number {
    return Number(ctx.auth.getUserOrFail().id);
}

/**
 * Admin Pages (spec `apps/web/docs/pages.md` §6.2): the list with status tabs, presets, slug check,
 * create (from a preset), the settings form (title, slug, SEO, noindex, OG image), visibility,
 * duplicate, trash / restore / delete permanently, references. The body is edited in the Composer.
 * Reads and meta edits work on any template; creating needs a composable one.
 */
export default class AdminPagesController {
    private async composable(): Promise<{ template: string; composable: boolean }> {
        const tenant = await resolveTenantByRef(String(currentTenantId()));
        const template = tenant?.templateKey ?? "default";
        return { template, composable: manifestFor(template) !== null };
    }

    private async detail(page: ShopPage) {
        const [hashes, oldSlugs, used, { composable }] = await Promise.all([
            liveHashes([page]),
            oldSlugsOf(page),
            pageCount(),
            this.composable(),
        ]);
        const media =
            page.ogImageId === null
                ? null
                : await Media.query().where("id", String(page.ogImageId)).where("tenant_id", String(currentTenantId())).first();
        return toAdminPage(page, {
            liveHash: hashes.get(Number(page.id)) ?? null,
            oldSlugs,
            composable,
            used,
            maxPages: MAX_SHOP_PAGES,
            ogImageUrl: media?.url ?? null,
        });
    }

    /** `GET /api/v1/admin/pages` — TableView list; `status` tab and `q` (titles + slug). */
    async index(ctx: HttpContext) {
        const parsed = await adminPagesListValidator.validate(ctx.request.qs());
        const query = ShopPage.query().where("tenant_id", String(currentTenantId())).preload("translations");
        applyStatus(query, (parsed.status ?? "all") as Status);
        const q = parsed.q?.trim();
        if (q) {
            const needle = `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
            query.where((sub) => {
                sub.whereILike("slug", needle).orWhereExists((nested) => {
                    nested
                        .from("shop_page_translations")
                        .whereColumn("shop_page_translations.page_id", "shop_pages.id")
                        .whereILike("shop_page_translations.title", needle);
                });
            });
        }
        const { data: rows, meta } = await adminPagesView.run<ShopPage>(query, parsed);
        const hashes = await liveHashes(rows);
        return { data: rows.map((page) => toAdminPageSummary(page, hashes.get(Number(page.id)) ?? null)), meta };
    }

    /** `GET /api/v1/admin/pages/counts` — the status tab buckets. */
    async counts() {
        const out: Record<Status, number> = { all: 0, published: 0, hidden: 0, draft: 0, trash: 0 };
        for (const status of Object.keys(out) as Status[]) {
            const query = ShopPage.query().where("tenant_id", String(currentTenantId()));
            applyStatus(query, status);
            const row = await query.count("* as total").first();
            out[status] = Number(row?.$extras.total ?? 0);
        }
        return { data: out };
    }

    /** `GET /api/v1/admin/pages/presets` — the template's starter pages (empty when not composable). */
    async presets() {
        const { template } = await this.composable();
        const presets = manifestFor(template)?.contentPage?.presets ?? [];
        const data = [];
        for (const preset of presets) {
            data.push({
                key: preset.key,
                slug: preset.slug,
                title: preset.title,
                legal: preset.legal,
                recommended: preset.recommended,
                exists: preset.slug ? await slugInUse(preset.slug) : false,
            });
        }
        return { data };
    }

    /** `GET /api/v1/admin/pages/slug-check?slug=&page_id=` — normalized slug + availability. */
    async slugCheck(ctx: HttpContext) {
        const { slug, page_id: pageId } = await slugCheckValidator.validate(ctx.request.qs());
        return { data: await checkSlug(slug, pageId ?? null) };
    }

    /** `POST /api/v1/admin/pages` — a hidden, never-published page from a preset. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createPageValidator);
        await assertShopperTextSafe("title", payload.title, undefined, ctx.mcp);
        const { template, manifest } = await composableTemplate(ctx);
        const actor = actorOf(ctx);
        const page = await createPage(ctx, template, manifest, payload, actor);
        await auditPage(ctx, "pages.create", page.id, { preset: page.preset, slug: page.slug }, actor);
        ctx.response.status(201);
        return { data: await this.detail(page) };
    }

    /** `POST /api/v1/admin/pages/recommended` — the chosen (or all) of About, Contact, Terms, Privacy, Returns, Shipping (idempotent). */
    async recommended(ctx: HttpContext) {
        const { presets } = await ctx.request.validateUsing(pageRecommendedValidator);
        const { template, manifest } = await composableTemplate(ctx);
        const actor = actorOf(ctx);
        const { created, skipped } = await createRecommendedPages(ctx, template, manifest, actor, presets);
        if (created.length > 0) {
            await auditPage(ctx, "pages.create_recommended", null, { created: created.map((page) => page.slug), skipped }, actor);
        }
        return { data: { created: created.map((page) => toAdminPageSummary(page, null)), skipped } };
    }

    /**
     * `POST /api/v1/admin/pages/bulk` — one action (trash, restore, hide, show, delete permanently,
     * duplicate) on up to 100 pages. Each page follows its single-page route's rules and audit row;
     * refusals are reported per page (`ok: false` + the error code), never all-or-nothing. Ids of
     * another shop read as `E_PAGE_NOT_FOUND`. One storefront bust covers every changed page.
     */
    async bulk(ctx: HttpContext) {
        const { action, ids } = await ctx.request.validateUsing(pageBulkValidator);
        const { items } = await runPageBulk(ctx, action, ids, actorOf(ctx));
        const succeeded = items.filter((item) => item.ok).length;
        return { data: { action, results: items, succeeded, failed: items.length - succeeded } };
    }

    /** `GET /api/v1/admin/pages/{id}`. */
    async show(ctx: HttpContext) {
        return { data: await this.detail(await findPage(ctx, ctx.params.id)) };
    }

    /**
     * `PATCH /api/v1/admin/pages/{id}` — meta only (no editor lock). Repeating the stored values is a
     * no-op: 200, no audit, no bust.
     */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updatePageValidator);
        const page = await findPage(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        const before = pageMetaSnapshot(page);
        await assertShopperTextsSafe(
            [
                { field: "title", value: payload.title, previous: before.title },
                { field: "seo", value: payload.seo, previous: before.seo },
            ],
            ctx.mcp,
        );
        const { changes, previousSlug } = await updatePageMeta(ctx, page, payload, actor);
        if (changes.size > 0) {
            if (previousSlug !== null)
                await auditPage(ctx, "pages.rename", page.id, { from: previousSlug, to: page.slug }, actor);
            const after = pageMetaSnapshot(page);
            const pick = (snapshot: typeof before) =>
                Object.fromEntries([...changes].map((change) => [change, snapshot[change]]));
            await auditPage(
                ctx,
                "pages.update",
                page.id,
                { changes: [...changes], before: pick(before), after: pick(after) },
                actor,
            );
            await CacheInvalidation.pagesChanged(currentTenantId(), [Number(page.id)], {
                linkAffecting: changes.has("slug") || changes.has("title"),
            });
        }
        return { data: await this.detail(page) };
    }

    /** `POST /api/v1/admin/pages/{id}/visibility` — "Visible on store" (same value = no-op). */
    async visibility(ctx: HttpContext) {
        const { visible } = await ctx.request.validateUsing(visibilityValidator);
        const page = await findPage(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await setPageVisible(ctx, page, visible, actor)) {
            await auditPage(ctx, "pages.visibility", page.id, { visible }, actor);
            await CacheInvalidation.pagesChanged(currentTenantId(), [Number(page.id)], { linkAffecting: true });
        }
        return { data: await this.detail(page) };
    }

    /** `POST /api/v1/admin/pages/{id}/duplicate` — the current draft as a new hidden page. */
    async duplicate(ctx: HttpContext) {
        const source = await findPage(ctx, ctx.params.id);
        const actor = actorOf(ctx);
        const page = await duplicatePage(ctx, source, manifestFor(source.templateKey), actor);
        await auditPage(ctx, "pages.duplicate", page.id, { from: Number(source.id), slug: page.slug }, actor);
        ctx.response.status(201);
        return { data: await this.detail(page) };
    }

    /** `DELETE /api/v1/admin/pages/{id}` — move to the trash (links to it stop rendering, saves keep working). */
    async destroy(ctx: HttpContext) {
        const page = await findPage(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await trashPage(page, actor)) {
            await auditPage(ctx, "pages.trash", page.id, { slug: page.slug }, actor);
            await CacheInvalidation.pagesChanged(currentTenantId(), [Number(page.id)], { linkAffecting: true });
        }
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/pages/{id}/restore` — back to its previous state. */
    async restore(ctx: HttpContext) {
        const page = await findPage(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await restorePage(page, actor)) {
            await auditPage(ctx, "pages.restore", page.id, { slug: page.slug }, actor);
            await CacheInvalidation.pagesChanged(currentTenantId(), [Number(page.id)], { linkAffecting: true });
        }
        return { data: await this.detail(page) };
    }

    /** `DELETE /api/v1/admin/pages/{id}/permanent` — only from the trash, only when nothing links to it. */
    async permanent(ctx: HttpContext) {
        const page = await findPage(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        const id = Number(page.id);
        const slug = page.slug;
        await destroyPage(ctx, page);
        await auditPage(ctx, "pages.delete", id, { slug }, actor);
        await CacheInvalidation.pagesChanged(currentTenantId(), [id], { linkAffecting: true });
        return ctx.response.status(204);
    }

    /** `GET /api/v1/admin/pages/{id}/references` — what links to the page ("Linked from"). */
    async references(ctx: HttpContext) {
        const page = await findPage(ctx, ctx.params.id);
        return { data: await pageReferences(Number(page.id)) };
    }
}
