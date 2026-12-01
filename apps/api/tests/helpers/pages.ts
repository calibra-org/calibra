import db from "@adonisjs/lucid/services/db";
import type { PageDocument } from "@calibra/composer";
import type { ApiClient } from "@japa/api-client";
import { DateTime } from "luxon";

import type User from "#models/user";
import { OTHER_TENANT_ID, type EditorTab } from "#tests/helpers/composer";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Shared fixtures for the Pages specs (admin, editor, storefront). */

export interface AdminPageBody {
    id: number;
    slug: string;
    url_path: string;
    title: { fa: string; en?: string };
    visible: boolean;
    display_status: string;
    has_unpublished_changes: boolean;
    old_slugs: string[];
    seo: Record<"fa" | "en", { title: string | null; description: string | null }>;
    og_image: { media_id: number } | null;
    deleted_at: string | null;
}

export function adminGet(client: ApiClient, owner: User, url: string) {
    return client.get(url).withGuard("api").loginAs(owner);
}

export function adminPost(client: ApiClient, owner: User, url: string, body: object = {}) {
    return client
        .post(url)
        .withGuard("api")
        .loginAs(owner)
        .json(body as never);
}

export function adminPatch(client: ApiClient, owner: User, url: string, body: object) {
    return client
        .patch(url)
        .withGuard("api")
        .loginAs(owner)
        .json(body as never);
}

export function adminDelete(client: ApiClient, owner: User, url: string) {
    return client.delete(url).withGuard("api").loginAs(owner);
}

/** Creates a page through the admin API and returns its body. */
export async function createPageApi(
    client: ApiClient,
    owner: User,
    body: { preset: string; title: { fa: string; en?: string | null }; slug?: string },
): Promise<AdminPageBody> {
    const res = await adminPost(client, owner, "/api/v1/admin/pages", body);
    res.assertStatus(201);
    return (res.body() as { data: AdminPageBody }).data;
}

/** The first error of an error envelope (`code` or `rule`). */
export function errorCode(body: unknown): string | undefined {
    const first = (body as { errors?: Array<{ code?: string; rule?: string }> }).errors?.[0];
    return first?.code ?? first?.rule;
}

/** Every issue code of an error envelope. */
export function issueCodes(body: unknown): string[] {
    const errors = (body as { errors?: Array<{ issues?: Array<{ code: string }> }> }).errors ?? [];
    return errors.flatMap((error) => (error.issues ?? []).map((issue) => issue.code));
}

export interface PageDraftBody {
    document: PageDocument;
    revision: number;
    hash: string;
    page: { id: number; display_status: string; visible: boolean; has_unpublished_changes: boolean };
}

export async function pageDraft(editor: EditorTab, id: number): Promise<PageDraftBody> {
    const res = await editor.get(`/api/v1/composer/pages/${id}/design`);
    res.assertStatus(200);
    return (res.body() as { data: PageDraftBody }).data;
}

/** Saves a page document; returns the response. */
export function savePage(editor: EditorTab, id: number, document: unknown, baseRevision: number) {
    return editor.put(`/api/v1/composer/pages/${id}/design`, { document, base_revision: baseRevision });
}

/** The document with every `⟦…⟧` placeholder replaced by real text. */
export function fillPlaceholders<T>(document: T): T {
    return JSON.parse(JSON.stringify(document).replace(/⟦[^⟧]*⟧/g, "متن واقعی"));
}

/** Fills the placeholders, saves, publishes; returns the publish response. */
export async function publishFilled(editor: EditorTab, id: number, body: object = {}) {
    const draft = await pageDraft(editor, id);
    const saved = await savePage(editor, id, fillPlaceholders(draft.document), draft.revision);
    saved.assertStatus(200);
    const revision = (saved.body() as { data: { revision: number } }).data.revision;
    return editor.post(`/api/v1/composer/pages/${id}/publish`, { base_revision: revision, ...body });
}

/** A page owned by the other shop (written past RLS), with its slug row. */
export async function insertForeignPage(slug = "foreign"): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [row] = (await admin
        .table("shop_pages")
        .insert({
            tenant_id: OTHER_TENANT_ID,
            slug,
            visible: true,
            template_key: "bazaar",
            draft: JSON.stringify({ schema: 1, template: "bazaar", page: { zones: { main: [] }, settings: {} } }),
            draft_hash: "0".repeat(64),
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    const id = Number(row!.id);
    await admin.table("shop_page_slugs").insert({ tenant_id: OTHER_TENANT_ID, page_id: id, slug, created_at: now });
    await admin.table("shop_page_translations").insert({
        tenant_id: OTHER_TENANT_ID,
        page_id: id,
        locale: "fa",
        title: "بیگانه",
        created_at: now,
        updated_at: now,
    });
    return id;
}

/** Inserts `count` bare pages for the test shop (fast, past the API) — for the limit test. */
export async function insertBarePages(count: number): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const rows = Array.from({ length: count }, (_, i) => ({
        tenant_id: TEST_TENANT_ID,
        slug: `bulk-page-${i}`,
        template_key: "bazaar",
        draft: JSON.stringify({ schema: 1, template: "bazaar", page: { zones: { main: [] }, settings: {} } }),
        draft_hash: "0".repeat(64),
        created_at: now,
        updated_at: now,
    }));
    await admin.table("shop_pages").insert(rows);
}

/** Counts audit rows of `action` for the shop_page entity. */
export async function pageAuditCount(action: string): Promise<number> {
    const rows = await db.from("admin_audit_log").where("action", action).where("entity_kind", "shop_page").count("* as total");
    return Number(rows[0]!.total);
}

/** Marks a page as published (a version row + the pointer), past the editor. */
export async function markPublished(pageId: number, visible = true): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [version] = (await admin
        .table("shop_page_versions")
        .insert({
            tenant_id: TEST_TENANT_ID,
            page_id: pageId,
            number: 1,
            document: JSON.stringify({ schema: 1, template: "bazaar", page: { zones: { main: [] }, settings: {} } }),
            document_hash: "1".repeat(64),
            source: "publish",
            created_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    await admin
        .from("shop_pages")
        .where("id", pageId)
        .update({ published_version_id: Number(version!.id), published_at: now, visible });
}
