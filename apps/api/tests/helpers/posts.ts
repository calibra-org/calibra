import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { DateTime } from "luxon";

import type User from "#models/user";
import { OTHER_TENANT_ID } from "#tests/helpers/composer";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Shared fixtures for the Posts specs (admin, drafts, storefront). */

const EMPTY_DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });
const HASH = "0".repeat(64);

export interface AdminPostBody {
    id: number;
    slug: string;
    url_path: string;
    title: { fa: string; en?: string };
    visible: boolean;
    display_status: string;
    has_unpublished_changes: boolean;
    noindex: boolean;
    pinned: boolean;
    pin_position: number | null;
    author_user_id: number | null;
    author_name: string | null;
    primary_category_id: number | null;
    category_ids: number[];
    tag_ids: number[];
    cover_media_id: number | null;
    cover_url: string | null;
    old_slugs: string[];
    published_at: string | null;
    excerpt: { fa: string | null; en: string | null };
    seo: Record<"fa" | "en", { title: string | null; description: string | null }>;
    focus_keyword: { fa: string | null; en: string | null };
    cover_alt: { fa: string | null; en: string | null };
    og_image_id: number | null;
    author: { id: number; name: string } | null;
    live: { version_id: number; number: number; title: { fa: string; en?: string } } | null;
    limits: { max_posts: number; used: number };
    deleted_at: string | null;
}

/** Creates a post through the admin API and returns its body. */
export async function createPostApi(
    client: ApiClient,
    user: User,
    body: { title: { fa: string }; slug?: string; category_ids?: number[]; tag_ids?: number[] },
): Promise<AdminPostBody> {
    const res = await client
        .post("/api/v1/admin/posts")
        .loginAs(user)
        .json(body as never);
    res.assertStatus(201);
    return (res.body() as { data: AdminPostBody }).data;
}

/** A post category of the test shop (or `tenantId`'s), written past RLS; returns its id. */
export async function insertPostCategory(slug: string, tenantId = TEST_TENANT_ID): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [row] = (await admin
        .table("shop_post_categories")
        .insert({ tenant_id: tenantId, slug, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number }>;
    const id = Number(row!.id);
    await admin
        .table("shop_post_category_translations")
        .insert({ tenant_id: tenantId, category_id: id, locale: "fa", name: slug, created_at: now, updated_at: now });
    return id;
}

/** A post tag of the test shop (or `tenantId`'s), written past RLS; returns its id. */
export async function insertPostTag(slug: string, tenantId = TEST_TENANT_ID): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [row] = (await admin
        .table("shop_post_tags")
        .insert({ tenant_id: tenantId, slug, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number }>;
    const id = Number(row!.id);
    await admin
        .table("shop_post_tag_translations")
        .insert({ tenant_id: tenantId, tag_id: id, locale: "fa", name: slug, created_at: now, updated_at: now });
    return id;
}

/**
 * Marks a post as published (a version row whose title equals the draft title + the pointer), past
 * the draft pipeline. `visible: false` leaves it hidden.
 */
export async function markPostPublished(postId: number, visible = true): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const post = await admin.from("shop_posts").where("id", postId).firstOrFail();
    const title = await admin.from("shop_post_translations").where("post_id", postId).where("locale", "fa").first();
    const [version] = (await admin
        .table("shop_post_versions")
        .insert({
            tenant_id: post.tenant_id,
            post_id: postId,
            number: 1,
            document: JSON.stringify(post.draft),
            document_hash: post.draft_hash,
            title_fa: title?.title ?? null,
            source: "publish",
            has_en: false,
            reading_minutes: 1,
            word_count: 0,
            created_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    await admin
        .from("shop_posts")
        .where("id", postId)
        .update({ published_version_id: Number(version!.id), published_at: now, visible });
    return Number(version!.id);
}

/** Schedules a never-published post for tomorrow with its draft titles, past the publish route. */
export async function markPostScheduled(postId: number): Promise<void> {
    const admin = db.connection("postgres_admin");
    const title = await admin.from("shop_post_translations").where("post_id", postId).where("locale", "fa").first();
    await admin
        .from("shop_posts")
        .where("id", postId)
        .update({
            scheduled_publish_at: DateTime.utc().plus({ days: 1 }).toSQL()!,
            scheduled_document: EMPTY_DOC,
            scheduled_titles: JSON.stringify({ fa: title?.title ?? "", en: null }),
        });
}

/** Writes a document straight into a post's draft (references, fixtures). */
export async function setPostDraft(postId: number, document: unknown): Promise<void> {
    await db
        .connection("postgres_admin")
        .from("shop_posts")
        .where("id", postId)
        .update({ draft: JSON.stringify(document) });
}

/** Gives a post an English draft title, past the draft route. */
export async function setPostEnTitle(postId: number, title: string): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const post = await admin.from("shop_posts").where("id", postId).firstOrFail();
    await admin
        .table("shop_post_translations")
        .insert({ tenant_id: post.tenant_id, post_id: postId, locale: "en", title, created_at: now, updated_at: now });
}

/** A post owned by the other shop (written past RLS), with its slug and title rows. */
export async function insertForeignPost(slug = "foreign-post"): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [row] = (await admin
        .table("shop_posts")
        .insert({ tenant_id: OTHER_TENANT_ID, slug, draft: EMPTY_DOC, draft_hash: HASH, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number }>;
    const id = Number(row!.id);
    await admin.table("shop_post_slugs").insert({ tenant_id: OTHER_TENANT_ID, post_id: id, slug, created_at: now });
    await admin
        .table("shop_post_translations")
        .insert({ tenant_id: OTHER_TENANT_ID, post_id: id, locale: "fa", title: "بیگانه", created_at: now, updated_at: now });
    return id;
}

/** Inserts `count` bare posts for the test shop (fast, past the API), `pinned` ones ranked 0..n. */
export async function insertBarePosts(count: number, options: { pinned?: boolean; prefix?: string } = {}): Promise<number[]> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const prefix = options.prefix ?? "bulk-post";
    const rows = Array.from({ length: count }, (_, i) => ({
        tenant_id: TEST_TENANT_ID,
        slug: `${prefix}-${i}`,
        draft: EMPTY_DOC,
        draft_hash: HASH,
        pinned: options.pinned ?? false,
        pin_position: options.pinned ? i : null,
        created_at: now,
        updated_at: now,
    }));
    const inserted = (await admin.table("shop_posts").insert(rows).returning("id")) as Array<{ id: number }>;
    return inserted.map((row) => Number(row.id));
}

/** Counts audit rows of `action` for the shop_post entity. */
export async function postAuditCount(action: string): Promise<number> {
    const rows = await db.from("admin_audit_log").where("action", action).where("entity_kind", "shop_post").count("* as total");
    return Number(rows[0]!.total);
}

/** The draft route's answer (`AdminPostDraftResult`). */
export interface PostDraftResult {
    revision: number;
    hash: string;
    saved_at: string | null;
    changed: boolean;
    document: { type: "doc"; content: Array<Record<string, unknown>> };
    title: { fa: string; en?: string };
    slug: string;
    has_unpublished_changes: boolean;
    warnings: Array<{ code: string; path: string }>;
}

/** A one-paragraph body. */
export function textDocument(text: string): { type: "doc"; content: Array<Record<string, unknown>> } {
    return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

/** Saves a draft through the admin API (`PUT /admin/posts/:id/draft`); returns the raw response. */
export function savePostDraft(
    client: ApiClient,
    user: User,
    postId: number,
    body: { base_revision: number; document: unknown; title?: { fa?: string | null; en?: string | null } },
) {
    return client
        .put(`/api/v1/admin/posts/${postId}/draft`)
        .loginAs(user)
        .json(body as never);
}

/** Publishes a post's current draft through the admin API (an admin or owner); returns the raw response. */
export function publishPostApi(
    client: ApiClient,
    user: User,
    postId: number,
    body: { base_revision: number; note?: string; publish_at?: string },
) {
    return client
        .post(`/api/v1/admin/posts/${postId}/publish`)
        .loginAs(user)
        .json(body as never);
}

/** Creates a post with `text` as its body (draft saved), returning its id and revision. */
export async function createWrittenPost(
    client: ApiClient,
    user: User,
    title: string,
    text = "متن نوشته",
): Promise<{ id: number; revision: number }> {
    const created = await createPostApi(client, user, { title: { fa: title } });
    const saved = await savePostDraft(client, user, created.id, { base_revision: 1, document: textDocument(text) });
    saved.assertStatus(200);
    return { id: created.id, revision: (saved.body() as { data: PostDraftResult }).data.revision };
}
