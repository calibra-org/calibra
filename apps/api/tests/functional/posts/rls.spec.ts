import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { bootstrapRoles } from "#services/db_roles";
import env from "#start/env";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/other_tenant";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Posts tables under the production runtime role `raayti_app` (NOBYPASSRLS): a shop sees only its
 * own rows in every table, no GUC sees nothing, `WITH CHECK` refuses a row for another shop, and the
 * composite foreign keys refuse a child (or pointer) that names another shop's (or another post's)
 * row, which plain `id` foreign keys would accept because Postgres checks them without RLS.
 */
const APP_CONNECTION = "posts_rls_app";
const HASH = "0".repeat(64);
const DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });

const TABLES = [
    "shop_post_categories",
    "shop_post_category_translations",
    "shop_post_category_slugs",
    "shop_post_tags",
    "shop_post_tag_translations",
    "shop_posts",
    "shop_post_translations",
    "shop_post_slugs",
    "shop_post_versions",
    "shop_post_category_links",
    "shop_post_tag_links",
    "shop_post_related",
    "shop_post_comments",
    "shop_post_comment_votes",
] as const;

interface Seeded {
    categoryId: number;
    tagId: number;
    postId: number;
    versionId: number;
    commentId: number;
}

/** One full post graph for `tenantId` (as the suite superuser, which bypasses RLS). */
async function seedPost(tenantId: number, key: string): Promise<Seeded> {
    const su = db.connection();
    const now = DateTime.utc().toSQL()!;
    const [category] = await su
        .table("shop_post_categories")
        .insert({ tenant_id: tenantId, slug: `rls-cat-${key}`, created_at: now, updated_at: now })
        .returning("id");
    const categoryId = Number(category.id);
    await su.table("shop_post_category_translations").insert({
        tenant_id: tenantId,
        category_id: categoryId,
        locale: "fa",
        name: `دسته ${key}`,
        created_at: now,
        updated_at: now,
    });
    await su
        .table("shop_post_category_slugs")
        .insert({ tenant_id: tenantId, category_id: categoryId, slug: `rls-cat-${key}`, created_at: now });
    const [tag] = await su
        .table("shop_post_tags")
        .insert({ tenant_id: tenantId, slug: `rls-tag-${key}`, created_at: now, updated_at: now })
        .returning("id");
    const tagId = Number(tag.id);
    await su
        .table("shop_post_tag_translations")
        .insert({ tenant_id: tenantId, tag_id: tagId, locale: "fa", name: `برچسب ${key}`, created_at: now, updated_at: now });
    const [post] = await su
        .table("shop_posts")
        .insert({
            tenant_id: tenantId,
            slug: `rls-post-${key}`,
            primary_category_id: categoryId,
            draft: DOC,
            draft_hash: HASH,
            created_at: now,
            updated_at: now,
        })
        .returning("id");
    const postId = Number(post.id);
    await su.table("shop_post_translations").insert({
        tenant_id: tenantId,
        post_id: postId,
        locale: "fa",
        title: `نوشته ${key}`,
        created_at: now,
        updated_at: now,
    });
    await su.table("shop_post_slugs").insert({ tenant_id: tenantId, post_id: postId, slug: `rls-post-${key}`, created_at: now });
    const [version] = await su
        .table("shop_post_versions")
        .insert({
            tenant_id: tenantId,
            post_id: postId,
            number: 1,
            document: DOC,
            document_hash: HASH,
            title_fa: `نوشته ${key}`,
            product_ids: [1, 2],
            created_at: now,
        })
        .returning("id");
    const versionId = Number(version.id);
    await su.from("shop_posts").where("id", postId).update({ published_version_id: versionId, visible: true, published_at: now });
    await su.table("shop_post_category_links").insert({ tenant_id: tenantId, post_id: postId, category_id: categoryId });
    await su.table("shop_post_tag_links").insert({ tenant_id: tenantId, post_id: postId, tag_id: tagId });
    const [customer] = await su
        .table("customers")
        .insert({
            tenant_id: tenantId,
            first_name: "RLS",
            last_name: key,
            country_default: "IR",
            created_at: now,
            updated_at: now,
        })
        .returning("id");
    const [comment] = await su
        .table("shop_post_comments")
        .insert({
            tenant_id: tenantId,
            post_id: postId,
            customer_id: Number(customer.id),
            author_name: `RLS ${key}`,
            body: `دیدگاه ${key}`,
            status: "approved",
        })
        .returning("id");
    const commentId = Number(comment.id);
    await su
        .table("shop_post_comment_votes")
        .insert({ tenant_id: tenantId, comment_id: commentId, customer_id: Number(customer.id), value: 1 });
    return { categoryId, tagId, postId, versionId, commentId };
}

/** A hand-picked related post (`post` shows `related` first), as the suite superuser. */
async function relate(tenantId: number, post: number, related: number): Promise<void> {
    await db
        .connection()
        .table("shop_post_related")
        .insert({ tenant_id: tenantId, post_id: post, related_post_id: related, position: 0 });
}

/** Deletes every posts row of the two tenants (links and children cascade; categories after posts). */
async function clearPosts(): Promise<void> {
    const su = db.connection();
    const tenants = [TEST_TENANT_ID, OTHER_TENANT_ID];
    await su.from("shop_posts").whereIn("tenant_id", tenants).update({ published_version_id: null });
    await su.from("shop_posts").whereIn("tenant_id", tenants).delete();
    await su.from("shop_post_tags").whereIn("tenant_id", tenants).delete();
    await su.from("shop_post_categories").whereIn("tenant_id", tenants).whereNotNull("parent_id").delete();
    await su.from("shop_post_categories").whereIn("tenant_id", tenants).delete();
    await su.from("customers").whereIn("tenant_id", tenants).where("first_name", "RLS").delete();
}

/** Runs `sql` and answers the Postgres error code it failed with, or `null` when it succeeded. */
async function failureCode(run: () => Promise<unknown>): Promise<string | null> {
    try {
        await run();
        return null;
    } catch (error) {
        return (error as { code?: string }).code ?? "unknown";
    }
}

test.group("Posts tables: tenant isolation (raayti_app)", (group) => {
    let mine: Seeded[] = [];
    let theirs: Seeded;

    group.setup(async () => {
        await bootstrapRoles(db.connection(), {
            appUser: "raayti_app",
            appPassword: "raayti_app",
            adminUser: "raayti_admin",
            adminPassword: "raayti_admin",
        });
        await ensureOtherTenant();
        await clearPosts();
        mine = [await seedPost(TEST_TENANT_ID, "a1"), await seedPost(TEST_TENANT_ID, "a2")];
        theirs = await seedPost(OTHER_TENANT_ID, "b1");
        await relate(TEST_TENANT_ID, mine[0]!.postId, mine[1]!.postId);
        await relate(TEST_TENANT_ID, mine[1]!.postId, mine[0]!.postId);
        const second = await seedPost(OTHER_TENANT_ID, "b2");
        await relate(OTHER_TENANT_ID, theirs.postId, second.postId);
        await relate(OTHER_TENANT_ID, second.postId, theirs.postId);

        db.manager.add(APP_CONNECTION, {
            client: "pg",
            connection: {
                host: env.get("DB_HOST"),
                port: env.get("DB_PORT"),
                user: "raayti_app",
                password: "raayti_app",
                database: env.get("DB_DATABASE"),
            },
        });

        return async () => {
            await db.manager.close(APP_CONNECTION, true);
            await clearPosts();
            await dropOtherTenant();
        };
    });

    /** Row counts of every posts table as `raayti_app` with `app.current_tenant` set to `tenantId` (or unset). */
    async function countsFor(tenantId: number | null): Promise<Record<string, number>> {
        return db.connection(APP_CONNECTION).transaction(async (trx) => {
            if (tenantId !== null) {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            }
            const out: Record<string, number> = {};
            for (const table of TABLES) {
                const res = await trx.rawQuery(`SELECT count(*)::int AS count FROM "${table}"`);
                out[table] = res.rows[0].count as number;
            }
            return out;
        });
    }

    test("each shop sees only its own rows in every posts table", async ({ assert }) => {
        const all = (n: number) => Object.fromEntries(TABLES.map((table) => [table, n]));
        assert.deepEqual(await countsFor(TEST_TENANT_ID), all(2));
        assert.deepEqual(await countsFor(OTHER_TENANT_ID), all(2));
        assert.deepEqual(await countsFor(null), all(0), "fail-closed without a tenant");
    });

    test("a foreign post is invisible by id and cannot be updated", async ({ assert }) => {
        const app = db.connection(APP_CONNECTION);
        await app.transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
            const rows = await trx.from("shop_posts").where("id", theirs.postId);
            assert.lengthOf(rows, 0);
            const updated = await trx.from("shop_posts").where("id", theirs.postId).update({ visible: false });
            assert.equal(Number(updated), 0);
        });
        const after = await db.connection().from("shop_posts").where("id", theirs.postId).firstOrFail();
        assert.isTrue(after.visible);
    });

    test("WITH CHECK refuses a row written for another shop", async ({ assert }) => {
        const code = await failureCode(() =>
            db.connection(APP_CONNECTION).transaction(async (trx) => {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
                await trx.table("shop_post_tags").insert({ tenant_id: OTHER_TENANT_ID, slug: "rls-leak" });
            }),
        );
        assert.equal(code, "42501");
    });

    test("composite foreign keys refuse a child that names another shop's row", async ({ assert }) => {
        const su = db.connection();
        const [a] = mine;
        const attempts: Array<[string, () => Promise<unknown>]> = [
            [
                "translation of a foreign post",
                () =>
                    su.table("shop_post_translations").insert({
                        tenant_id: TEST_TENANT_ID,
                        post_id: theirs.postId,
                        locale: "en",
                        title: "x",
                    }),
            ],
            [
                "slug of a foreign post",
                () => su.table("shop_post_slugs").insert({ tenant_id: TEST_TENANT_ID, post_id: theirs.postId, slug: "rls-x" }),
            ],
            [
                "version of a foreign post",
                () =>
                    su.table("shop_post_versions").insert({
                        tenant_id: TEST_TENANT_ID,
                        post_id: theirs.postId,
                        number: 9,
                        document: DOC,
                        document_hash: HASH,
                    }),
            ],
            [
                "link to a foreign category",
                () =>
                    su
                        .table("shop_post_category_links")
                        .insert({ tenant_id: TEST_TENANT_ID, post_id: a.postId, category_id: theirs.categoryId }),
            ],
            [
                "comment on a foreign post",
                () =>
                    su
                        .table("shop_post_comments")
                        .insert({ tenant_id: TEST_TENANT_ID, post_id: theirs.postId, author_name: "x", body: "xx" }),
            ],
            [
                "reply under a foreign comment",
                () =>
                    su.table("shop_post_comments").insert({
                        tenant_id: TEST_TENANT_ID,
                        post_id: a.postId,
                        parent_id: theirs.commentId,
                        author_name: "x",
                        body: "xx",
                    }),
            ],
            [
                "link to a foreign tag",
                () =>
                    su
                        .table("shop_post_tag_links")
                        .insert({ tenant_id: TEST_TENANT_ID, post_id: a.postId, tag_id: theirs.tagId }),
            ],
            [
                "translation of a foreign tag",
                () =>
                    su
                        .table("shop_post_tag_translations")
                        .insert({ tenant_id: TEST_TENANT_ID, tag_id: theirs.tagId, locale: "en", name: "x" }),
            ],
            [
                "translation of a foreign category",
                () =>
                    su
                        .table("shop_post_category_translations")
                        .insert({ tenant_id: TEST_TENANT_ID, category_id: theirs.categoryId, locale: "en", name: "x" }),
            ],
            [
                "slug of a foreign category",
                () =>
                    su
                        .table("shop_post_category_slugs")
                        .insert({ tenant_id: TEST_TENANT_ID, category_id: theirs.categoryId, slug: "rls-y" }),
            ],
            [
                "child of a foreign category",
                () =>
                    su
                        .table("shop_post_categories")
                        .insert({ tenant_id: TEST_TENANT_ID, parent_id: theirs.categoryId, slug: "rls-z" }),
            ],
            [
                "related post from another shop",
                () =>
                    su
                        .table("shop_post_related")
                        .insert({ tenant_id: TEST_TENANT_ID, post_id: a.postId, related_post_id: theirs.postId, position: 1 }),
            ],
            [
                "primary category from another shop",
                () => su.from("shop_posts").where("id", a.postId).update({ primary_category_id: theirs.categoryId }),
            ],
            [
                "live version of another shop's post",
                () => su.from("shop_posts").where("id", a.postId).update({ published_version_id: theirs.versionId }),
            ],
            [
                "live version of another post of the same shop",
                () => su.from("shop_posts").where("id", a.postId).update({ published_version_id: mine[1].versionId }),
            ],
            [
                "restore source from another post",
                () =>
                    su.table("shop_post_versions").insert({
                        tenant_id: TEST_TENANT_ID,
                        post_id: a.postId,
                        number: 2,
                        document: DOC,
                        document_hash: HASH,
                        source: "restore",
                        restored_from_id: mine[1].versionId,
                    }),
            ],
        ];
        for (const [label, run] of attempts) {
            assert.equal(await failureCode(run), "23503", label);
        }
    });

    test("deleting a category clears it as a primary category and unlinks it; deleting a version clears the live pointer", async ({
        assert,
    }) => {
        const su = db.connection();
        const extra = await seedPost(TEST_TENANT_ID, "a3");
        await su.from("shop_post_categories").where("id", extra.categoryId).delete();
        const post = await su.from("shop_posts").where("id", extra.postId).firstOrFail();
        assert.isNull(post.primary_category_id);
        assert.lengthOf(await su.from("shop_post_category_links").where("category_id", extra.categoryId), 0);

        await su.from("shop_post_versions").where("id", extra.versionId).delete();
        const unpublished = await su.from("shop_posts").where("id", extra.postId).firstOrFail();
        assert.isNull(unpublished.published_version_id);
        assert.equal(Number(unpublished.tenant_id), TEST_TENANT_ID, "only the pointer column is nulled");

        await su.from("shop_posts").where("id", extra.postId).delete();
        await su.from("shop_post_tags").where("id", extra.tagId).delete();
    });

    test("a category with children cannot be deleted, a category cannot be its own parent, locales and sources are checked", async ({
        assert,
    }) => {
        const su = db.connection();
        const [a] = mine;
        const [child] = await su
            .table("shop_post_categories")
            .insert({ tenant_id: TEST_TENANT_ID, parent_id: a.categoryId, slug: "rls-child" })
            .returning("id");
        assert.equal(await failureCode(() => su.from("shop_post_categories").where("id", a.categoryId).delete()), "23503");
        assert.equal(
            await failureCode(() =>
                su.from("shop_post_categories").where("id", a.categoryId).update({ parent_id: a.categoryId }),
            ),
            "23514",
        );
        assert.equal(
            await failureCode(() =>
                su
                    .table("shop_post_translations")
                    .insert({ tenant_id: TEST_TENANT_ID, post_id: a.postId, locale: "de", title: "x" }),
            ),
            "23514",
        );
        assert.equal(
            await failureCode(() =>
                su.table("shop_post_versions").insert({
                    tenant_id: TEST_TENANT_ID,
                    post_id: a.postId,
                    number: 3,
                    document: DOC,
                    document_hash: HASH,
                    source: "import",
                }),
            ),
            "23514",
        );
        await su.from("shop_post_categories").where("id", Number(child.id)).delete();
    });

    test("deleting a shop removes its whole posts graph, nested categories included", async ({ assert }) => {
        const su = db.connection();
        await su
            .table("shop_post_categories")
            .insert({ tenant_id: OTHER_TENANT_ID, parent_id: theirs.categoryId, slug: "rls-nested" });
        await dropOtherTenant();
        for (const table of TABLES) {
            const rows = await su.from(table).where("tenant_id", OTHER_TENANT_ID);
            assert.lengthOf(rows, 0, table);
        }
        assert.lengthOf(await su.from("shop_post_versions").where("tenant_id", TEST_TENANT_ID), 2, "other shops keep theirs");
    });
});
