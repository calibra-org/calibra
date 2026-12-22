import type { HttpContext } from "@adonisjs/core/http";
import i18nManager from "@adonisjs/i18n/services/main";
import {
    canonicalJson,
    checkPlainText,
    linkRefKeys,
    newSectionId,
    normalizePageDocument,
    type PageDocument,
    type PagePreset,
    SITE_SCOPE,
    type TemplateManifest,
} from "@raayti/composer";
import { SHOP_LOCALES } from "@raayti/composer/locales";
import { escapeLike, isValidPageSlug, nextFreeSlug, normalizePageSlug, pageSlugProblem, refKey } from "@raayti/links";
import { DateTime } from "luxon";

import { PageFieldException } from "#exceptions/domain_exceptions";
import Media from "#models/media";
import ShopPage from "#models/shop_page";
import ShopPageSlug from "#models/shop_page_slug";
import ShopPageTranslation from "#models/shop_page_translation";
import { recordAudit } from "#services/admin_audit_log_service";
import { sha256 } from "#services/composer/tokens";
import {
    isUniqueViolation,
    MAX_SHOP_PAGES,
    mediaNotFound,
    pageNeverPublished,
    pageNotFound,
    pageNotTrashed,
    pageReferenced,
    pagesLimit,
    pageTrashed,
    SLUG_HISTORY_MAX,
    slugInvalid,
    slugTaken,
} from "#services/pages/page_rules";
import { postBodyReferences } from "#services/posts/post_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Pages: the entity side (spec `apps/web/docs/pages.md` §2, §6.1). Creating from a preset, meta
 * edits (title, slug, SEO, noindex, OG image), visibility, trash / restore / delete permanently,
 * duplicate, the recommended bundle and the references that guard a permanent delete. The body (the
 * Composer document) is `page_design_service.ts`. Every query rides the request transaction (RLS)
 * and filters on the tenant explicitly on top.
 */

const tenant = () => String(currentTenantId());

export function pageDocumentHash(document: PageDocument): string {
    return sha256(canonicalJson(document));
}

/** The locales a title carries text in (`fa` always first). */
export type TitleInput = { fa: string; en?: string | null };

/** Loads a page of this shop (any state) with its translations; 404 `E_PAGE_NOT_FOUND`. `lock` row-locks it. */
export async function findPage(ctx: HttpContext | null, id: unknown, options: { lock?: boolean } = {}): Promise<ShopPage> {
    const numeric = Number(id);
    if (!Number.isSafeInteger(numeric) || numeric <= 0) throw pageNotFound(ctx);
    const query = ShopPage.query().where("id", numeric).where("tenant_id", tenant());
    if (options.lock) query.forUpdate();
    const page = await query.first();
    if (!page) throw pageNotFound(ctx);
    await page.load("translations");
    return page;
}

/** A page that may still be edited in the Composer: not trashed (409 `E_PAGE_TRASHED`). */
export async function findEditablePage(
    ctx: HttpContext | null,
    id: unknown,
    options: { lock?: boolean } = {},
): Promise<ShopPage> {
    const page = await findPage(ctx, id, options);
    if (page.deletedAt !== null) throw pageTrashed(ctx);
    return page;
}

/** The page's translation in `locale`, if any. */
export function translationOf(page: ShopPage, locale: "fa" | "en"): ShopPageTranslation | undefined {
    return page.translations?.find((row) => row.locale === locale);
}

/** `{ fa, en? }` titles (en only when it has text). */
export function titleOf(page: ShopPage): { fa: string; en?: string } {
    const fa = translationOf(page, "fa")?.title ?? "";
    const en = translationOf(page, "en")?.title?.trim();
    return en ? { fa, en } : { fa };
}

/** Whether the page has an English title (it then has an English URL, canonical and sitemap entry). */
export function hasEn(page: ShopPage): boolean {
    return Boolean(translationOf(page, "en")?.title?.trim());
}

/** The languages the page's publish rules check (placeholders): those the shop serves, `en` only with an English title. */
export function titleLocales(page: ShopPage): ("fa" | "en")[] {
    return SHOP_LOCALES.filter((locale) => locale !== "en" || hasEn(page));
}

/** Old slugs of a page, newest first (the current slug excluded). */
export async function oldSlugsOf(page: ShopPage): Promise<string[]> {
    const rows = await ShopPageSlug.query()
        .where("page_id", String(page.id))
        .where("tenant_id", tenant())
        .whereNot("slug", page.slug)
        .orderBy("created_at", "desc")
        .orderBy("id", "desc");
    return rows.map((row) => row.slug);
}

/**
 * Serializes page creation per shop for the rest of the request transaction
 * (`pg_advisory_xact_lock`), so two concurrent creates cannot both pass the {@link MAX_SHOP_PAGES}
 * check. Re-entrant inside one transaction (the recommended bundle creates several pages).
 */
async function lockPageCreation(): Promise<void> {
    await currentTrx().rawQuery("select pg_advisory_xact_lock(hashtextextended('raayti.shop_pages.create:' || ?::text, 0))", [
        String(currentTenantId()),
    ]);
}

/** How many pages the shop has, trashed ones included. */
export async function pageCount(): Promise<number> {
    const row = await ShopPage.query().where("tenant_id", tenant()).count("* as total").first();
    return Number(row?.$extras.total ?? 0);
}

export type SlugReason = null | "invalid" | "reserved" | "taken" | "history";

/**
 * Whether `raw` can be `pageId`'s slug (or a new page's, without `pageId`): normalized first, then
 * the shape rules, then the tenant's slug rows (a current slug of another page is `taken`, an old
 * one `history`; the page's own old slugs are free for it).
 */
export async function checkSlug(
    raw: string,
    pageId: number | null,
): Promise<{ slug: string; available: boolean; reason: SlugReason }> {
    const slug = normalizePageSlug(raw);
    const problem = pageSlugProblem(slug);
    if (problem) return { slug, available: false, reason: problem };
    const row = await ShopPageSlug.query().where("tenant_id", tenant()).where("slug", slug).first();
    if (!row || (pageId !== null && Number(row.pageId) === pageId)) return { slug, available: true, reason: null };
    const owner = await ShopPage.query().where("id", String(row.pageId)).where("tenant_id", tenant()).first();
    return { slug, available: false, reason: owner && owner.slug === slug ? "taken" : "history" };
}

/** Throws the field error for a slug that cannot be used. */
async function assertSlugAvailable(ctx: HttpContext | null, raw: string, pageId: number | null): Promise<string> {
    const check = await checkSlug(raw, pageId);
    if (check.reason === "invalid" || check.reason === "reserved") throw slugInvalid(ctx);
    if (!check.available) throw slugTaken(ctx);
    return check.slug;
}

/** Every slug row of the shop starting with `base` (for {@link nextFreeSlug}). */
async function slugsStartingWith(base: string): Promise<Set<string>> {
    const rows = await ShopPageSlug.query()
        .where("tenant_id", tenant())
        .whereRaw("slug like ? escape '\\'", [`${escapeLike(base)}%`])
        .select("slug");
    return new Set(rows.map((row) => row.slug));
}

/** A free slug from `base` (the first of `base`, `base-2`, …). */
export async function freeSlugFrom(base: string): Promise<string> {
    const root = normalizePageSlug(base) || "page";
    const valid = isValidPageSlug(root) ? root : `page-${root}`.slice(0, 80);
    return nextFreeSlug(valid, await slugsStartingWith(valid));
}

/** Text a title or SEO field may hold (the Composer's plain-text rules: no markup, no bidi overrides). */
function plain(ctx: HttpContext | null, raw: string, maxLength: number, field: string): string {
    const result = checkPlainText(raw, { maxLength });
    if (!result.ok) {
        throw new PageFieldException(
            result.code,
            field,
            ctx ? ctx.i18n.t("messages.pages.text_invalid", {}, "This text can't be used.") : "This text can't be used.",
        );
    }
    return result.value;
}

/** Writes the page's current slug row (mapping a race on the unique index to `E_PAGE_SLUG_TAKEN`). */
async function insertSlug(ctx: HttpContext | null, pageId: number, slug: string): Promise<void> {
    try {
        await ShopPageSlug.create({ pageId, slug, createdAt: DateTime.utc() });
    } catch (error) {
        if (isUniqueViolation(error)) throw slugTaken(ctx);
        throw error;
    }
}

async function upsertTranslation(
    page: ShopPage,
    locale: "fa" | "en",
    values: { title: string; seoTitle?: string | null; seoDescription?: string | null },
): Promise<void> {
    const existing = translationOf(page, locale);
    if (existing) {
        existing.title = values.title;
        if (values.seoTitle !== undefined) existing.seoTitle = values.seoTitle;
        if (values.seoDescription !== undefined) existing.seoDescription = values.seoDescription;
        await existing.save();
        return;
    }
    await ShopPageTranslation.create({
        pageId: page.id,
        locale,
        title: values.title,
        seoTitle: values.seoTitle ?? null,
        seoDescription: values.seoDescription ?? null,
    });
}

/** The preset of `key` in the manifest, or `undefined`. */
export function presetOf(manifest: TemplateManifest, key: string): PagePreset | undefined {
    return manifest.contentPage?.presets.find((preset) => preset.key === key);
}

export interface CreatePageInput {
    preset: string;
    title: TitleInput;
    slug?: string | null;
}

/**
 * Creates a never-published, hidden page from a preset: the composition seeded for `fa` (plus `en`
 * when an English title is given), its fa (and en) title, and a slug (the given one, validated; else
 * the preset's or the title's, made free with `-2`, `-3`, …). 422 `E_PAGES_LIMIT` past 200 pages.
 */
export async function createPage(
    ctx: HttpContext | null,
    template: string,
    manifest: TemplateManifest,
    input: CreatePageInput,
    actorId: number | null,
): Promise<ShopPage> {
    const preset = presetOf(manifest, input.preset);
    if (!preset) throw pageNotFound(ctx);
    await lockPageCreation();
    if ((await pageCount()) >= MAX_SHOP_PAGES) throw pagesLimit(ctx);
    const titleFa = plain(ctx, input.title.fa, 120, "title.fa");
    if (!titleFa) throw new PageFieldException("required", "title.fa", "A Persian title is required.");
    const titleEn = input.title.en ? plain(ctx, input.title.en, 120, "title.en") : "";
    const locales: ("fa" | "en")[] = titleEn ? ["fa", "en"] : ["fa"];
    const slug = input.slug
        ? await assertSlugAvailable(ctx, input.slug, null)
        : await freeSlugFrom(preset.slug || normalizePageSlug(titleEn || titleFa));
    const draft = normalizePageDocument({ schema: 1, template: manifest.template, page: preset.composition(locales) }, manifest);
    const now = DateTime.utc();
    let page: ShopPage;
    try {
        page = await ShopPage.create({
            slug,
            visible: false,
            templateKey: template,
            preset: preset.key,
            noindex: false,
            ogImageId: null,
            draft,
            draftRevision: 1,
            publishedVersionId: null,
            publishedAt: null,
            scheduledPublishAt: null,
            scheduledDocument: null,
            scheduledBy: null,
            deletedAt: null,
            draftHash: pageDocumentHash(draft),
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: now,
            updatedAt: now,
        });
    } catch (error) {
        if (isUniqueViolation(error)) throw slugTaken(ctx);
        throw error;
    }
    await insertSlug(ctx, Number(page.id), slug);
    await ShopPageTranslation.create({ pageId: page.id, locale: "fa", title: titleFa });
    if (titleEn) await ShopPageTranslation.create({ pageId: page.id, locale: "en", title: titleEn });
    await page.load("translations");
    return page;
}

/**
 * Renames a page (the caller row-locks it): the new slug becomes current, every old one keeps
 * redirecting (an old slug of the same page is reused), and past {@link SLUG_HISTORY_MAX} old slugs
 * the oldest is deleted, which frees it. Returns the old slug, or `null` when nothing changed.
 */
export async function renamePage(ctx: HttpContext | null, page: ShopPage, raw: string): Promise<string | null> {
    const slug = await assertSlugAvailable(ctx, raw, Number(page.id));
    if (slug === page.slug) return null;
    const own = await ShopPageSlug.query()
        .where("tenant_id", tenant())
        .where("page_id", String(page.id))
        .where("slug", slug)
        .first();
    if (!own) await insertSlug(ctx, Number(page.id), slug);
    const previous = page.slug;
    page.slug = slug;
    try {
        await page.save();
    } catch (error) {
        if (isUniqueViolation(error)) throw slugTaken(ctx);
        throw error;
    }
    const history = await ShopPageSlug.query()
        .where("tenant_id", tenant())
        .where("page_id", String(page.id))
        .whereNot("slug", slug)
        .orderBy("created_at", "asc")
        .orderBy("id", "asc");
    const extra = history.length - SLUG_HISTORY_MAX;
    if (extra > 0) {
        await ShopPageSlug.query()
            .whereIn(
                "id",
                history.slice(0, extra).map((row) => String(row.id)),
            )
            .delete();
    }
    return previous;
}

export interface UpdatePageInput {
    title?: { fa?: string | null; en?: string | null };
    slug?: string | null;
    seo?: Partial<Record<"fa" | "en", { title?: string | null; description?: string | null }>>;
    noindex?: boolean;
    og_image_id?: number | null;
}

/** What a meta update changed (drives audit + cache invalidation). */
export type PageChange = "title" | "slug" | "seo" | "noindex" | "og_image";

/** The page's meta per {@link PageChange} (the audit row records each changed field's old and new value). */
export function pageMetaSnapshot(page: ShopPage): Record<PageChange, unknown> {
    const seo = (locale: "fa" | "en") => {
        const row = translationOf(page, locale);
        return row ? { title: row.seoTitle ?? null, description: row.seoDescription ?? null } : null;
    };
    return {
        title: titleOf(page),
        slug: page.slug,
        seo: { fa: seo("fa"), en: seo("en") },
        noindex: page.noindex,
        og_image: page.ogImageId === null ? null : Number(page.ogImageId),
    };
}

/**
 * Applies a meta update. Nothing equal to what is stored counts as a change, so a PATCH that
 * repeats the current values returns an empty set (no audit row, no bust). English SEO needs an
 * English title (without one it is ignored); clearing the English title drops the English row.
 */
export async function updatePageMeta(
    ctx: HttpContext | null,
    page: ShopPage,
    input: UpdatePageInput,
    actorId: number | null,
): Promise<{ changes: Set<PageChange>; previousSlug: string | null }> {
    const changes = new Set<PageChange>();
    let previousSlug: string | null = null;

    if (input.slug !== undefined && input.slug !== null) {
        previousSlug = await renamePage(ctx, page, input.slug);
        if (previousSlug !== null) changes.add("slug");
    }

    const fa = translationOf(page, "fa");
    const en = translationOf(page, "en");
    const nextFa =
        input.title?.fa !== undefined && input.title.fa !== null
            ? plain(ctx, input.title.fa, 120, "title.fa")
            : (fa?.title ?? "");
    if (input.title?.fa !== undefined && !nextFa)
        throw new PageFieldException("required", "title.fa", "A Persian title is required.");
    let nextEn = en?.title ?? "";
    if (input.title && "en" in input.title && input.title.en !== undefined) {
        nextEn = input.title.en ? plain(ctx, input.title.en, 120, "title.en") : "";
    }

    const seoValue = (locale: "fa" | "en", key: "title" | "description", current: string | null | undefined) => {
        const raw = input.seo?.[locale]?.[key];
        if (raw === undefined) return current ?? null;
        if (raw === null) return null;
        const value = plain(ctx, raw, key === "title" ? 120 : 320, `seo.${locale}.${key}`);
        return value || null;
    };

    const faSeoTitle = seoValue("fa", "title", fa?.seoTitle);
    const faSeoDescription = seoValue("fa", "description", fa?.seoDescription);
    if (nextFa !== (fa?.title ?? "")) changes.add("title");
    if (faSeoTitle !== (fa?.seoTitle ?? null) || faSeoDescription !== (fa?.seoDescription ?? null)) changes.add("seo");
    if (changes.has("title") || changes.has("seo") || !fa) {
        await upsertTranslation(page, "fa", { title: nextFa, seoTitle: faSeoTitle, seoDescription: faSeoDescription });
    }

    if (nextEn) {
        const enSeoTitle = seoValue("en", "title", en?.seoTitle);
        const enSeoDescription = seoValue("en", "description", en?.seoDescription);
        const titleChanged = nextEn !== (en?.title ?? "");
        const seoChanged = enSeoTitle !== (en?.seoTitle ?? null) || enSeoDescription !== (en?.seoDescription ?? null);
        if (titleChanged) changes.add("title");
        if (seoChanged) changes.add("seo");
        if (titleChanged || seoChanged) {
            await upsertTranslation(page, "en", { title: nextEn, seoTitle: enSeoTitle, seoDescription: enSeoDescription });
        }
    } else if (en) {
        await en.delete();
        changes.add("title");
    }

    if (input.noindex !== undefined && input.noindex !== page.noindex) {
        page.noindex = input.noindex;
        changes.add("noindex");
    }

    if (input.og_image_id !== undefined) {
        const next = input.og_image_id;
        if (next !== null) {
            const media = await Media.query()
                .where("id", next)
                .where("tenant_id", tenant())
                .where("mime", "like", "image/%")
                .first();
            if (!media) throw mediaNotFound(ctx);
        }
        const current = page.ogImageId === null ? null : Number(page.ogImageId);
        if (next !== current) {
            page.ogImageId = next;
            changes.add("og_image");
        }
    }

    if (changes.size > 0) {
        page.updatedBy = actorId;
        page.updatedAt = DateTime.utc();
        await page.save();
        await page.load("translations");
    }
    return { changes, previousSlug };
}

/**
 * Turns "Visible on store" on or off. On needs a published version (409 `E_PAGE_NEVER_PUBLISHED`);
 * a trashed page is 409 `E_PAGE_TRASHED`. Returns whether anything changed.
 */
export async function setPageVisible(
    ctx: HttpContext | null,
    page: ShopPage,
    visible: boolean,
    actorId: number | null,
): Promise<boolean> {
    if (page.deletedAt !== null) throw pageTrashed(ctx);
    if (page.visible === visible) return false;
    if (visible && page.publishedVersionId === null) throw pageNeverPublished(ctx);
    page.visible = visible;
    page.updatedBy = actorId;
    page.updatedAt = DateTime.utc();
    await page.save();
    return true;
}

/** Moves a page to the trash (its slugs stay reserved; a scheduled publish is cancelled). */
export async function trashPage(page: ShopPage, actorId: number | null): Promise<boolean> {
    if (page.deletedAt !== null) return false;
    page.deletedAt = DateTime.utc();
    page.scheduledPublishAt = null;
    page.scheduledDocument = null;
    page.scheduledBy = null;
    page.updatedBy = actorId;
    await page.save();
    return true;
}

/** Restores a trashed page to its previous state (visible and published as before). */
export async function restorePage(page: ShopPage, actorId: number | null): Promise<boolean> {
    if (page.deletedAt === null) return false;
    page.deletedAt = null;
    page.updatedBy = actorId;
    page.updatedAt = DateTime.utc();
    await page.save();
    return true;
}

export interface PageReference {
    surface:
        | "design_draft"
        | "design_published"
        | "page_draft"
        | "page_published"
        | "page_scheduled"
        | "post_draft"
        | "post_published"
        | "post_scheduled";
    page_id: number | null;
    post_id: number | null;
    page_key: string | null;
    section_id: string | null;
    label: { fa: string; en?: string };
}

const REFERENCE_PATH = '$.** ? (@.kind == "shop_page" && @.id == $id)';

function referenceLabel(key: string): { fa: string; en: string } {
    return {
        fa: i18nManager.locale("fa").t(`messages.pages.references.${key}`, {}, key),
        en: i18nManager.locale("en").t(`messages.pages.references.${key}`, {}, key),
    };
}

interface SectionLike {
    id?: unknown;
}

/** The sections of a stored document that link to `key`, with the scope they live in. */
function linkingSections(document: unknown, key: string): { pageKey: string; sectionId: string }[] {
    const out: { pageKey: string; sectionId: string }[] = [];
    const scan = (pageKey: string, zones: unknown, zoneAsKey: boolean) => {
        if (!zones || typeof zones !== "object") return;
        for (const [zone, list] of Object.entries(zones as Record<string, unknown>)) {
            if (!Array.isArray(list)) continue;
            for (const section of list as SectionLike[]) {
                if (linkRefKeys({ schema: 1, template: "", page: { zones: { x: [section as never] }, settings: {} } }).has(key)) {
                    out.push({ pageKey: zoneAsKey ? zone : pageKey, sectionId: String(section.id ?? "") });
                }
            }
        }
    };
    const doc = document as {
        site?: { zones?: unknown };
        pages?: Record<string, { zones?: unknown }>;
        page?: { zones?: unknown };
    };
    if (doc.site) scan(SITE_SCOPE, doc.site.zones, true);
    for (const [pageKey, composition] of Object.entries(doc.pages ?? {})) scan(pageKey, composition?.zones, false);
    if (doc.page) scan("content", doc.page.zones, false);
    return out;
}

/**
 * Everything that links to the page: the main design's draft and published version, and every
 * other (not trashed) page's draft, live version and pending scheduled publish (a snapshot that
 * will go live), and every (not trashed) post whose body links to it. A permanent delete is refused while this is
 * not empty; the admin's "Linked from" lists it. One `jsonb_path_exists` per source finds the
 * documents, then the sections are named in memory.
 */
export async function pageReferences(pageId: number): Promise<PageReference[]> {
    const trx = currentTrx();
    const key = refKey("shop_page", pageId);
    const vars = JSON.stringify({ id: pageId });
    const refs: PageReference[] = [];
    const matches = (column: string) => [`jsonb_path_exists(${column}, ?::jsonpath, ?::jsonb)`, [REFERENCE_PATH, vars]] as const;

    const [draftSql, draftBindings] = matches("d.draft");
    const drafts = (await trx
        .from("storefront_designs as d")
        .where("d.tenant_id", tenant())
        .whereRaw(draftSql, [...draftBindings])
        .select("d.draft as document")) as Array<{ document: unknown }>;
    for (const row of drafts) {
        for (const hit of linkingSections(row.document, key)) {
            refs.push({
                surface: "design_draft",
                page_id: null,
                post_id: null,
                page_key: hit.pageKey,
                section_id: hit.sectionId,
                label: referenceLabel("design_draft"),
            });
        }
    }

    const [liveSql, liveBindings] = matches("v.document");
    const published = (await trx
        .from("storefront_designs as d")
        .join("storefront_design_versions as v", "v.id", "d.published_version_id")
        .where("d.tenant_id", tenant())
        .whereRaw(liveSql, [...liveBindings])
        .select("v.document as document")) as Array<{ document: unknown }>;
    for (const row of published) {
        for (const hit of linkingSections(row.document, key)) {
            refs.push({
                surface: "design_published",
                page_id: null,
                post_id: null,
                page_key: hit.pageKey,
                section_id: hit.sectionId,
                label: referenceLabel("design_published"),
            });
        }
    }

    const [pageDraftSql, pageDraftBindings] = matches("p.draft");
    const pageDrafts = (await trx
        .from("shop_pages as p")
        .where("p.tenant_id", tenant())
        .whereNull("p.deleted_at")
        .whereNot("p.id", pageId)
        .whereRaw(pageDraftSql, [...pageDraftBindings])
        .select("p.id", "p.draft as document")) as Array<{ id: number | string; document: unknown }>;

    const [pageLiveSql, pageLiveBindings] = matches("v.document");
    const pageLive = (await trx
        .from("shop_pages as p")
        .join("shop_page_versions as v", "v.id", "p.published_version_id")
        .where("p.tenant_id", tenant())
        .whereNull("p.deleted_at")
        .whereNot("p.id", pageId)
        .whereRaw(pageLiveSql, [...pageLiveBindings])
        .select("p.id", "v.document as document")) as Array<{ id: number | string; document: unknown }>;

    const [scheduledSql, scheduledBindings] = matches("p.scheduled_document");
    const pageScheduled = (await trx
        .from("shop_pages as p")
        .where("p.tenant_id", tenant())
        .whereNull("p.deleted_at")
        .whereNotNull("p.scheduled_document")
        .whereNot("p.id", pageId)
        .whereRaw(scheduledSql, [...scheduledBindings])
        .select("p.id", "p.scheduled_document as document")) as Array<{ id: number | string; document: unknown }>;

    const ids = [...new Set([...pageDrafts, ...pageLive, ...pageScheduled].map((row) => Number(row.id)))];
    const titles = new Map<number, { fa: string; en?: string }>();
    if (ids.length > 0) {
        const rows = await ShopPageTranslation.query().whereIn("page_id", ids).where("tenant_id", tenant());
        for (const row of rows) {
            const current = titles.get(Number(row.pageId)) ?? { fa: "" };
            if (row.locale === "fa") current.fa = row.title;
            else if (row.title) current.en = row.title;
            titles.set(Number(row.pageId), current);
        }
    }
    for (const [surface, rows] of [
        ["page_draft", pageDrafts],
        ["page_published", pageLive],
        ["page_scheduled", pageScheduled],
    ] as const) {
        for (const row of rows) {
            for (const hit of linkingSections(row.document, key)) {
                refs.push({
                    surface,
                    page_id: Number(row.id),
                    post_id: null,
                    page_key: hit.pageKey,
                    section_id: hit.sectionId,
                    label: titles.get(Number(row.id)) ?? { fa: "" },
                });
            }
        }
    }
    refs.push(...(await postBodyReferences("shop_page", pageId)));
    return refs;
}

/**
 * Deletes a trashed, unreferenced page for good (its slugs, translations and versions cascade, so
 * every slug it held is free again). 409 `E_PAGE_NOT_TRASHED` / `E_PAGE_REFERENCED`.
 */
export async function destroyPage(ctx: HttpContext | null, page: ShopPage): Promise<void> {
    if (page.deletedAt === null) throw pageNotTrashed(ctx);
    const references = await pageReferences(Number(page.id));
    if (references.length > 0) throw pageReferenced(ctx, references);
    await page.delete();
}

/** A page document with fresh section ids (duplicate). */
function withFreshIds(document: PageDocument): PageDocument {
    const zones: PageDocument["page"]["zones"] = {};
    for (const [zone, list] of Object.entries(document.page.zones)) {
        zones[zone] = list.map((section) => ({ ...structuredClone(section), id: newSectionId() }));
    }
    return { ...document, page: { ...document.page, zones } };
}

/**
 * Duplicates a page: the CURRENT draft with fresh section ids, "(کپی)" / "(copy)" titles, the next
 * free slug, `noindex` copied, SEO cleared, never published, hidden.
 */
export async function duplicatePage(
    ctx: HttpContext | null,
    source: ShopPage,
    manifest: TemplateManifest | null,
    actorId: number | null,
): Promise<ShopPage> {
    await lockPageCreation();
    if ((await pageCount()) >= MAX_SHOP_PAGES) throw pagesLimit(ctx);
    const title = titleOf(source);
    const copyFa = `${title.fa} (کپی)`.slice(0, 120);
    const copyEn = title.en ? `${title.en} (copy)`.slice(0, 120) : null;
    const slug = await freeSlugFrom(source.slug);
    const base = manifest ? normalizePageDocument(source.draft, manifest) : source.draft;
    const draft = withFreshIds(base);
    const now = DateTime.utc();
    let page: ShopPage;
    try {
        page = await ShopPage.create({
            slug,
            visible: false,
            templateKey: source.templateKey,
            preset: source.preset,
            noindex: source.noindex,
            ogImageId: source.ogImageId,
            draft,
            draftRevision: 1,
            publishedVersionId: null,
            publishedAt: null,
            scheduledPublishAt: null,
            scheduledDocument: null,
            scheduledBy: null,
            deletedAt: null,
            draftHash: pageDocumentHash(draft),
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: now,
            updatedAt: now,
        });
    } catch (error) {
        if (isUniqueViolation(error)) throw slugTaken(ctx);
        throw error;
    }
    await insertSlug(ctx, Number(page.id), slug);
    await ShopPageTranslation.create({ pageId: page.id, locale: "fa", title: copyFa });
    if (copyEn) await ShopPageTranslation.create({ pageId: page.id, locale: "en", title: copyEn });
    await page.load("translations");
    return page;
}

/** Whether any page (live, trashed, or an old slug) holds `slug`. */
export async function slugInUse(slug: string): Promise<boolean> {
    const row = await ShopPageSlug.query().where("tenant_id", tenant()).where("slug", slug).first();
    return row !== null;
}

/**
 * Creates the recommended pages (About, Contact, Terms, Privacy, Returns, Shipping) as Persian
 * drafts. Idempotent: a preset whose slug is already used anywhere is skipped, and creation stops
 * at the page limit (the rest are skipped). `only` narrows the bundle to the presets the owner
 * ticked; a key that is not a recommended preset of the template is reported as skipped.
 */
export async function createRecommendedPages(
    ctx: HttpContext | null,
    template: string,
    manifest: TemplateManifest,
    actorId: number | null,
    only?: readonly string[],
): Promise<{ created: ShopPage[]; skipped: string[] }> {
    const created: ShopPage[] = [];
    const recommended = manifest.contentPage?.presets.filter((entry) => entry.recommended) ?? [];
    const wanted = only === undefined ? null : new Set(only);
    const skipped: string[] = wanted === null ? [] : [...wanted].filter((key) => !recommended.some((entry) => entry.key === key));
    await lockPageCreation();
    let count = await pageCount();
    for (const preset of recommended) {
        if (wanted !== null && !wanted.has(preset.key)) continue;
        if (count >= MAX_SHOP_PAGES || (preset.slug && (await slugInUse(preset.slug)))) {
            skipped.push(preset.key);
            continue;
        }
        created.push(await createPage(ctx, template, manifest, { preset: preset.key, title: { fa: preset.title.fa } }, actorId));
        count += 1;
    }
    return { created, skipped };
}

/** Whether the page's draft differs from its live version. */
export function hasUnpublishedChanges(page: ShopPage, liveHash: string | null): boolean {
    return liveHash === null || liveHash !== page.draftHash;
}

/** The live version hash of each page (pages never published are absent). */
export async function liveHashes(pages: readonly ShopPage[]): Promise<Map<number, string>> {
    const ids = pages.map((page) => page.publishedVersionId).filter((id) => id !== null && id !== undefined);
    if (ids.length === 0) return new Map();
    const rows = (await currentTrx()
        .from("shop_page_versions")
        .where("tenant_id", tenant())
        .whereIn("id", ids.map(String))
        .select("page_id", "document_hash")) as Array<{ page_id: number | string; document_hash: string }>;
    return new Map(rows.map((row) => [Number(row.page_id), row.document_hash]));
}

/** Audits a Pages action (`entity_kind: shop_page`). */
export async function auditPage(
    ctx: HttpContext,
    action: string,
    pageId: number | bigint | null,
    payload: Record<string, unknown>,
    actorUserId: number | null,
): Promise<void> {
    await recordAudit({ ctx, actorUserId, action, entityKind: "shop_page", entityId: pageId, payload });
}
