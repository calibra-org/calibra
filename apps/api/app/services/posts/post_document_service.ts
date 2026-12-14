import type { HttpContext } from "@adonisjs/core/http";
import { canonicalJson, checkPlainText } from "@raayti/composer";
import {
    checkPostDocument,
    POST_DOC_MAX_BYTES,
    postExcerpt,
    postProductIds,
    postReadingMinutes,
    postWordCount,
    type PostDocument,
    type PostNode,
    POST_FIELD_MAX,
} from "@raayti/composer/post";
import { type LinkRef, linkRef, type LinkValue, refKey } from "@raayti/links";
import { DateTime } from "luxon";

import Product from "#models/product";
import type ShopPost from "#models/shop_post";
import type { PostTitles } from "#models/shop_post";
import ShopPostTranslation from "#models/shop_post_translation";
import ShopPostVersion from "#models/shop_post_version";
import { CacheInvalidation } from "#services/cache_invalidation";
import { apiRefResolver } from "#services/composer/ref_resolver";
import { linkStates } from "#services/links/link_service";
import {
    MAX_SCHEDULE_DAYS,
    postInvalid,
    type PostDocumentIssue,
    postNotPublishable,
    postScheduleInvalid,
    postStale,
    postTextInvalid,
    postTitleRequired,
    postTooLarge,
} from "#services/posts/post_rules";
import {
    authorNames,
    liveVersionOf,
    loadPostDetail,
    postDocumentHash,
    publicAuthorNames,
    translationOf,
} from "#services/posts/post_service";
import { currentTenantId } from "#services/tenant_context";

/**
 * Blog posts: the body side (blog spec §3.4, D5, D6). The draft is a `PostDocument` with its own
 * revision and hash; the draft title (draft content) lives in `shop_post_translations.title`. A
 * submitted body is checked by `@raayti/composer/post` (shape, limits, text rules), then against
 * this shop (media, products, collections, link targets). A publish snapshots the body, the titles
 * and the author's public name into an append-only `shop_post_versions` row.
 *
 * A publish busts the post's public reads itself (`CacheInvalidation.postPublished`), so every
 * caller (the publish route, version restore, the scheduled job, bulk publish) is covered.
 */

const tenant = () => String(currentTenantId());

type Locale = "fa" | "en";

/** Draft titles as the draft route takes them: a missing locale keeps its current title. */
export type DraftTitleInput = { fa?: string | null; en?: string | null };

/** The draft `{ fa, en }` titles (`en` is `null` when empty or absent). */
export function draftTitles(post: ShopPost): PostTitles {
    return {
        fa: translationOf(post, "fa")?.title ?? "",
        en: translationOf(post, "en")?.title?.trim() || null,
    };
}

/** 409 `E_POST_STALE` unless `baseRevision` is the draft's revision. */
export async function assertPostRevision(ctx: HttpContext | null, post: ShopPost, baseRevision: number): Promise<void> {
    if (post.draftRevision === baseRevision) return;
    const updatedBy = post.updatedBy === null ? null : Number(post.updatedBy);
    const names = updatedBy === null ? new Map<number, string>() : await authorNames([updatedBy]);
    throw postStale(ctx, {
        revision: post.draftRevision,
        updatedBy,
        updatedByName: updatedBy === null ? null : (names.get(updatedBy) ?? null),
    });
}

/** Every reference a body makes, with the dotted path of each (for issue paths). */
interface DocumentRefs {
    media: Array<{ id: number; path: string }>;
    products: Array<{ id: number; path: string }>;
    collections: Array<{ id: number; path: string }>;
    links: Array<{ ref: LinkRef; path: string }>;
}

function join(path: string, ...keys: Array<string | number>): string {
    return [path, ...keys].filter((part) => part !== "").join(".");
}

/** Walks a (normalized) body collecting every media, product, collection and link-target reference. */
export function postDocumentRefs(doc: PostDocument): DocumentRefs {
    const refs: DocumentRefs = { media: [], products: [], collections: [], links: [] };
    const link = (value: LinkValue | undefined, path: string) => {
        const ref = value ? linkRef(value) : null;
        if (ref) refs.links.push({ ref, path });
    };
    const visit = (node: PostNode, path: string) => {
        switch (node.type) {
            case "image":
                refs.media.push({ id: node.attrs.media_id, path: join(path, "attrs", "media_id") });
                break;
            case "gallery":
                node.attrs.items.forEach((item, index) =>
                    refs.media.push({ id: item.media_id, path: join(path, "attrs", "items", index, "media_id") }),
                );
                break;
            case "productCard":
                refs.products.push({ id: node.attrs.product_id, path: join(path, "attrs", "product_id") });
                break;
            case "productGrid":
                (node.attrs.product_ids ?? []).forEach((id, index) =>
                    refs.products.push({ id, path: join(path, "attrs", "product_ids", index) }),
                );
                if (node.attrs.collection_id !== undefined) {
                    refs.collections.push({ id: node.attrs.collection_id, path: join(path, "attrs", "collection_id") });
                }
                break;
            case "button":
                link(node.attrs.link, join(path, "attrs", "link"));
                break;
            case "text":
                (node.marks ?? []).forEach((mark, index) => {
                    if (mark.type === "link") link(mark.attrs.link, join(path, "marks", index, "attrs", "link"));
                });
                break;
            default:
                break;
        }
        const children = (node as { content?: PostNode[] }).content;
        if (Array.isArray(children)) children.forEach((child, index) => visit(child, join(path, "content", index)));
    };
    doc.content.forEach((block, index) => visit(block as PostNode, join("", "content", index)));
    return refs;
}

/** The ids of `refs` this shop has (products: not deleted). */
async function existingProducts(ids: number[]): Promise<Set<number>> {
    if (ids.length === 0) return new Set();
    const rows = await Product.query().whereIn("id", ids).where("tenant_id", tenant()).whereNull("deleted_at").select("id");
    return new Set(rows.map((row) => Number(row.id)));
}

/** A link target a shopper cannot open (hidden, draft, trashed): kept, reported as a warning. */
export interface PostDocumentWarning {
    code: "E_POST_LINK_UNPUBLISHED" | "E_POST_REF_MISSING";
    path: string;
}

/**
 * Checks a submitted body and returns its canonical form. Over {@link POST_DOC_MAX_BYTES} → 413
 * `E_POST_TOO_LARGE`; a shape, limit or text problem → 422 `E_POST_INVALID` with the issues; then the
 * tenant checks: every image is an image of this shop, every product a (not deleted) product of it,
 * every collection a public collection of it and every link target one of its rows
 * (`E_POST_MEDIA_NOT_FOUND`, `E_POST_PRODUCT_NOT_FOUND`, `E_POST_COLLECTION_NOT_FOUND`,
 * `E_POST_LINK_NOT_FOUND`, in the same 422). A reference the stored draft already had is tolerated
 * when its row went away since (a warning, never a failed autosave); a link target shoppers cannot
 * open is a warning too.
 */
export async function validateSubmittedPost(
    ctx: HttpContext | null,
    input: unknown,
    stored: PostDocument | null,
): Promise<{ document: PostDocument; warnings: PostDocumentWarning[] }> {
    let bytes: number;
    try {
        bytes = Buffer.byteLength(canonicalJson(input as never), "utf8");
    } catch {
        throw postInvalid(ctx, [{ code: "E_POST_INVALID", path: "" }]);
    }
    if (bytes > POST_DOC_MAX_BYTES) throw postTooLarge(ctx, POST_DOC_MAX_BYTES);
    const { doc, issues } = checkPostDocument(input);
    if (issues.some((issue) => issue.code === "E_POST_LIMIT_BYTES")) throw postTooLarge(ctx, POST_DOC_MAX_BYTES);
    if (issues.length > 0) throw postInvalid(ctx, issues);

    const refs = postDocumentRefs(doc);
    const known = stored ? postDocumentRefs(stored) : null;
    const knownIds = (list: Array<{ id: number }> | undefined) => new Set((list ?? []).map((ref) => ref.id));
    const knownMedia = knownIds(known?.media);
    const knownProducts = knownIds(known?.products);
    const knownCollections = knownIds(known?.collections);
    const knownLinks = new Set((known?.links ?? []).map(({ ref }) => refKey(ref.kind, ref.id)));
    const unique = (list: Array<{ id: number }>) => [...new Set(list.map((ref) => ref.id))];
    const linkRefs = [...new Map(refs.links.map(({ ref }) => [refKey(ref.kind, ref.id), ref])).values()];

    /** One query at a time: these all run on the request transaction's single connection. */
    const media = refs.media.length ? await apiRefResolver.media(unique(refs.media)) : new Set<number>();
    const products = await existingProducts(unique(refs.products));
    const collections = refs.collections.length ? await apiRefResolver.collections(unique(refs.collections)) : new Set<number>();
    const links = linkRefs.length ? await linkStates(linkRefs) : new Map<string, { published: boolean }>();

    const errors: PostDocumentIssue[] = [];
    const warnings: PostDocumentWarning[] = [];
    const check = (list: Array<{ id: number; path: string }>, found: Set<number>, tolerated: Set<number>, code: string) => {
        for (const ref of list) {
            if (found.has(ref.id)) continue;
            if (tolerated.has(ref.id)) warnings.push({ code: "E_POST_REF_MISSING", path: ref.path });
            else errors.push({ code, path: ref.path });
        }
    };
    check(refs.media, media, knownMedia, "E_POST_MEDIA_NOT_FOUND");
    check(refs.products, products, knownProducts, "E_POST_PRODUCT_NOT_FOUND");
    check(refs.collections, collections, knownCollections, "E_POST_COLLECTION_NOT_FOUND");
    for (const { ref, path } of refs.links) {
        const key = refKey(ref.kind, ref.id);
        const state = links.get(key);
        if (state === undefined) {
            if (knownLinks.has(key)) warnings.push({ code: "E_POST_REF_MISSING", path });
            else errors.push({ code: "E_POST_LINK_NOT_FOUND", path });
        } else if (!state.published) {
            warnings.push({ code: "E_POST_LINK_UNPUBLISHED", path });
        }
    }
    if (errors.length > 0) throw postInvalid(ctx, errors);
    return { document: doc, warnings };
}

/** A draft title as stored: plain one-line text (422 on markup or control characters), `""` when cleared. */
function cleanTitle(ctx: HttpContext | null, raw: string | null | undefined, locale: Locale): string {
    if (raw === null || raw === undefined) return "";
    const result = checkPlainText(raw, { maxLength: POST_FIELD_MAX.title });
    if (!result.ok) throw postTextInvalid(ctx, result.code, `title.${locale}`);
    return result.value;
}

/** The draft titles after applying `input` (a missing locale keeps its title). */
export function nextDraftTitles(
    ctx: HttpContext | null,
    post: ShopPost,
    input: DraftTitleInput | undefined,
): { fa: string; en: string | null } {
    const current = draftTitles(post);
    return {
        fa: input?.fa === undefined ? current.fa : cleanTitle(ctx, input.fa, "fa"),
        en: input?.en === undefined ? current.en : cleanTitle(ctx, input.en, "en") || null,
    };
}

/**
 * Writes the draft body and titles (the caller row-locks the post and checked the revision). The
 * same canonical body and titles are a no-op (`false`: no revision bump, nothing written); otherwise
 * the revision goes up and `draft_saved_at` moves. An English title is written to (or created in)
 * the English row; clearing it keeps the row's meta and empties the title.
 */
export async function writePostDraft(
    post: ShopPost,
    document: PostDocument,
    titles: { fa: string; en: string | null },
    actorId: number | null,
): Promise<boolean> {
    const hash = postDocumentHash(document);
    const current = draftTitles(post);
    const titleChanged = titles.fa !== current.fa || titles.en !== current.en;
    if (hash === post.draftHash && !titleChanged) return false;
    if (titleChanged) {
        for (const locale of ["fa", "en"] as const) {
            const next = locale === "fa" ? titles.fa : (titles.en ?? "");
            const row = translationOf(post, locale);
            if (row) {
                if (row.title !== next) {
                    row.title = next;
                    await row.save();
                }
            } else if (next !== "") {
                await ShopPostTranslation.create({ postId: post.id, locale, title: next });
            }
        }
    }
    const now = DateTime.utc();
    post.draft = document;
    post.draftHash = hash;
    post.draftRevision += 1;
    post.draftSavedAt = now;
    post.updatedBy = actorId;
    post.updatedAt = now;
    await post.save();
    await loadPostDetail(post);
    return true;
}

/** The node types that are content on their own (a body of only empty paragraphs is "empty"). */
const CONTENT_BLOCKS = new Set(["image", "gallery", "embed", "productCard", "productGrid", "table", "codeBlock"]);

/** Whether a body holds anything a reader would see. */
export function postHasContent(document: PostDocument): boolean {
    if (postWordCount(document) > 0) return true;
    return document.content.some((block) => CONTENT_BLOCKS.has(block.type));
}

/**
 * The publish rules: a Persian draft title (422 `E_POST_TITLE_REQUIRED` on `title.fa`) and a body
 * with something in it (422 `E_POST_NOT_PUBLISHABLE`, issue `E_POST_BODY_REQUIRED`). Missing alt
 * text, a missing meta description or category are warnings the publish dialog shows, never a
 * refusal. `titles` defaults to the draft titles (a scheduled publish passes its snapshot).
 */
export function assertPostPublishable(
    ctx: HttpContext | null,
    post: ShopPost,
    document: PostDocument,
    titles: PostTitles = draftTitles(post),
): void {
    if (!titles.fa.trim()) throw postTitleRequired(ctx);
    if (!postHasContent(document)) throw postNotPublishable(ctx, [{ code: "E_POST_BODY_REQUIRED", path: "content" }]);
}

/**
 * The scheduled time of `raw` (an ISO 8601 instant with an offset), at most
 * {@link MAX_SCHEDULE_DAYS} ahead; 422 `E_POST_SCHEDULE_INVALID` otherwise.
 */
export function parsePublishAt(ctx: HttpContext | null, raw: string): DateTime {
    const when = DateTime.fromISO(raw, { setZone: true });
    if (!when.isValid || !/(Z|[+-]\d{2}:?\d{2})$/.test(raw) || when <= DateTime.utc()) throw postScheduleInvalid(ctx);
    if (when > DateTime.utc().plus({ days: MAX_SCHEDULE_DAYS })) throw postScheduleInvalid(ctx, true);
    return when.toUTC();
}

/** The post's live version (whole row, document included), if any. */
export async function livePostVersion(post: ShopPost): Promise<ShopPostVersion | null> {
    if (post.publishedVersionId === null) return null;
    return ShopPostVersion.query()
        .where("id", String(post.publishedVersionId))
        .where("post_id", String(post.id))
        .where("tenant_id", tenant())
        .first();
}

/** One of the post's versions, or `null`. */
export async function findPostVersion(post: ShopPost, versionId: unknown): Promise<ShopPostVersion | null> {
    const id = Number(versionId);
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return ShopPostVersion.query().where("id", id).where("post_id", String(post.id)).where("tenant_id", tenant()).first();
}

async function nextVersionNumber(post: ShopPost): Promise<number> {
    const row = await ShopPostVersion.query()
        .where("post_id", String(post.id))
        .where("tenant_id", tenant())
        .max("number as max")
        .first();
    return Number(row?.$extras.max ?? 0) + 1;
}

/** Clears a pending scheduled publish (no save). Returns whether there was one. */
export function clearPostSchedule(post: ShopPost): boolean {
    if (post.scheduledPublishAt === null && post.scheduledDocument === null) return false;
    post.scheduledPublishAt = null;
    post.scheduledDocument = null;
    post.scheduledTitles = null;
    post.scheduledBy = null;
    return true;
}

export interface PostPublishOptions {
    source: "publish" | "restore" | "schedule";
    note?: string | null;
    restoredFromId?: number | null;
    /** The titles to publish; the draft titles when absent (a scheduled publish passes its snapshot). */
    titles?: PostTitles;
}

/** What a publish did: the new live version (`null` for a no-op) and whether it showed a hidden post. */
export interface PostPublishResult {
    version: ShopPostVersion | null;
    shown: boolean;
}

/**
 * Publishes `document` with `options.titles` (else the current draft titles) as the post's new live
 * version: the version stores the titles, the author's public name (the member's display name now,
 * `null` without one; never any part of an email), the word count and reading time, the automatic
 * Persian excerpt and the product ids of the body.
 *
 * Publishing always shows the post (the single route, a scheduled publish, a version restore and
 * the bulk action alike; hiding is the separate visibility switch). A `publish` or `schedule`
 * identical to the live version (body and titles) writes no version: it only clears a pending
 * schedule and shows a hidden post (`shown`). A `restore` is an explicit operator action and always
 * writes one. The first publish sets `published_at`; a later one that changed the body or a title
 * moves `content_updated_at`.
 */
export async function publishPostDocument(
    post: ShopPost,
    document: PostDocument,
    actorId: number | null,
    options: PostPublishOptions,
): Promise<PostPublishResult> {
    const hash = postDocumentHash(document);
    const titles = options.titles ?? draftTitles(post);
    const live = liveVersionOf(post) ?? (await livePostVersion(post));
    const same =
        live !== null && live.documentHash === hash && live.titleFa === titles.fa && (live.titleEn ?? null) === titles.en;
    const shown = !post.visible && post.publishedVersionId !== null;
    if (same && options.source !== "restore") {
        const wasLive = post.isLive;
        const cleared = clearPostSchedule(post);
        if (shown) post.visible = true;
        if (cleared || shown) {
            post.updatedBy = actorId;
            post.updatedAt = DateTime.utc();
            await post.save();
        }
        if (shown) {
            await CacheInvalidation.postPublished(currentTenantId(), Number(post.id), {
                livenessChanged: post.isLive !== wasLive,
                titleChanged: false,
            });
        }
        return { version: null, shown };
    }
    const authorId = post.authorUserId === null ? null : Number(post.authorUserId);
    const authorName = authorId === null ? null : ((await publicAuthorNames([authorId])).get(authorId) ?? null);
    const words = postWordCount(document);
    const now = DateTime.utc();
    const version = await ShopPostVersion.create({
        postId: post.id,
        number: await nextVersionNumber(post),
        document,
        documentHash: hash,
        titleFa: titles.fa,
        titleEn: titles.en,
        authorName: authorName ? authorName.slice(0, 80) : null,
        source: options.source,
        restoredFromId: options.restoredFromId ?? null,
        note: options.note ?? null,
        publishedBy: actorId,
        hasEn: titles.en !== null,
        readingMinutes: postReadingMinutes(words, "fa"),
        wordCount: words,
        excerptAutoFa: postExcerpt(document) || null,
        excerptAutoEn: null,
        productIds: postProductIds(document),
        createdAt: now,
    });
    const first = post.publishedVersionId === null;
    const wasLive = post.isLive;
    const titleChanged = live === null || live.titleFa !== titles.fa || (live.titleEn ?? null) !== titles.en;
    post.publishedVersionId = version.id;
    post.visible = true;
    if (first) {
        post.publishedAt = now;
    } else if (!same) {
        post.contentUpdatedAt = now;
    }
    post.readingMinutes = version.readingMinutes;
    post.wordCount = version.wordCount;
    clearPostSchedule(post);
    post.updatedBy = actorId;
    post.updatedAt = now;
    await post.save();
    await loadPostDetail(post);
    await CacheInvalidation.postPublished(currentTenantId(), Number(post.id), {
        livenessChanged: post.isLive !== wasLive,
        titleChanged,
    });
    return { version, shown };
}
