import ace from "@adonisjs/core/services/ace";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { checkPostDocument, MAX_PINNED_POSTS, postWordCount, type PostDocument } from "@raayti/composer/post";
import { DateTime } from "luxon";

import DevDemoPosts from "#commands/dev_demo_posts";
import Media from "#models/media";
import ProductImage from "#models/product_image";
import { setEditorialImporter } from "#services/dev_demo_shop/editorial_images";
import { DEMO_POST_CATEGORY_SLUGS, DEMO_POST_SLUGS, DEMO_POST_TAG_SLUGS } from "#services/dev_demo_shop/posts";
import { createImage, createOwner } from "#tests/helpers/composer";
import { createMember } from "#tests/helpers/members";
import { insertBarePosts, insertPostCategory, insertPostTag } from "#tests/helpers/posts";
import { createShopProduct, inTenant } from "#tests/helpers/recs";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

/**
 * `dev:demo-posts` on the test shop: every post state, real versions, documents the validator
 * accepts, an idempotent re-run, `--replace` deleting exactly the demo rows, and the production
 * refusal.
 */

async function run(args: string[] = []) {
    const command = await ace.create(DevDemoPosts, [`--slug=${TEST_TENANT_SLUG}`, ...args]);
    await command.exec();
    return command;
}

const admin = () => db.connection("postgres_admin");

async function demoPosts() {
    return admin()
        .from("shop_posts")
        .where("tenant_id", TEST_TENANT_ID)
        .whereIn("slug", [...DEMO_POST_SLUGS])
        .orderBy("id")
        .select("*");
}

async function versionsOf(postId: number) {
    return admin().from("shop_post_versions").where("post_id", postId).orderBy("number").select("*");
}

/** The state a re-run must leave untouched. */
async function snapshot() {
    const posts = await demoPosts();
    const versions = await admin().from("shop_post_versions").where("tenant_id", TEST_TENANT_ID).count("* as n").first();
    return {
        posts: posts.map((row) => [row.id, row.slug, row.draft_hash, row.draft_revision, row.published_version_id, row.pinned]),
        versions: Number(versions?.n ?? 0),
        categories: await admin().from("shop_post_categories").where("tenant_id", TEST_TENANT_ID).count("* as n").first(),
        tags: await admin().from("shop_post_tags").where("tenant_id", TEST_TENANT_ID).count("* as n").first(),
    };
}

/** Products no post may pick: a case that names a phone, and something that is not electronics. */
const NOT_PICKED = ["قاب گوشی Galaxy A56", "ماشین لباسشویی"] as const;

/** Models the posts name (as Volta's catalog spells them), plus products none of them pick. */
const CATALOG = [
    "گوشی موبایل سامسونگ مدل Galaxy A56 دو سیم کارت ظرفیت 128 گیگابایت",
    "گوشی موبایل شیائومی مدل Redmi Note 15 Pro 5G دو سیم کارت",
    "گوشی موبایل اپل مدل iPhone 17 Pro Max تک سیم کارت",
    "گوشی موبایل سامسونگ مدل Galaxy S26 Ultra دو سیم‌کارت",
    "شارژر دیواری 25 وات سامسونگ مدل EP-T2510",
    "پاوربانک 22.5 وات کیو سی وای مدل qcy pb10d ظرفیت 10000 میلی‌آمپرساعت",
    "پاوربانک 45 وات کیو سی وای مدل PB20A ظرفیت 20000 میلی آمپر ساعت",
    "هدفون بلوتوثی انکر مدل Soundcore Liberty 5 با نویز کنسلینگ فعال",
    "هدفون بلوتوثی شیائومی مدل Redmi Buds 6 Active",
    "لپ‌تاپ لنوو مدل IdeaPad Slim 3 15IRU8",
    "کنسول بازی سونی مدل PlayStation 5 Slim ظرفیت یک ترابایت",
    "ساعت هوشمند 44 میلی‌متری سامسونگ مدل Galaxy Watch 8 با بند پلاستیکی",
    "گوشی موبایل شیائومی مدل Poco X8 Pro دو سیم‌کارت",
    "گوشی موبایل سامسونگ مدل Galaxy A57 دو سیم‌کارت",
    "گوشی موبایل اپل مدل iPhone 17 CH دو سیم کارت",
    "شارژر دیواری 45 وات انکر مدل A121D",
    "اسپیکر بلوتوثی قابل حمل جی بی ال مدل Charge 6",
    NOT_PICKED[0],
    NOT_PICKED[1],
];

/** Photos per product: enough for a cover, an in-body image and a gallery tile each. */
const PHOTOS = 3;

/** A small electronics catalog with three photos per product. */
async function seedCatalog(): Promise<void> {
    for (const [index, name] of CATALOG.entries()) {
        const productId = await createShopProduct(TEST_TENANT_ID, { regularPrice: 50_000_000 + index, name });
        await inTenant(TEST_TENANT_ID, async () => {
            for (let position = 0; position < PHOTOS; position += 1) {
                const media = await createImage(`demo-${index}-${position}`);
                await ProductImage.create({ productId, mediaId: media.id, position });
            }
        });
    }
}

/** Every picture a post document shows (images and gallery tiles), in order. */
function pictureIds(document: PostDocument): number[] {
    const found: number[] = [];
    for (const block of document.content) {
        if (block.type === "image") found.push(block.attrs.media_id);
        if (block.type === "gallery") found.push(...block.attrs.items.map((item) => item.media_id));
    }
    return found;
}

/** The ids of the products a post document shows (cards and hand-picked grids). */
function productIds(document: PostDocument): number[] {
    const found: number[] = [];
    for (const block of document.content) {
        if (block.type === "productCard") found.push(block.attrs.product_id);
        if (block.type === "productGrid" && block.attrs.source === "manual") found.push(...(block.attrs.product_ids ?? []));
    }
    return found;
}

test.group("dev:demo-posts", (group) => {
    group.setup(() => {
        ace.ui.switchMode("raw");
        return () => ace.ui.switchMode("normal");
    });

    /** No test downloads anything: editorial photos are "unreachable" unless a test stubs them. */
    group.each.setup(() => {
        setEditorialImporter(async () => null);
        return () => setEditorialImporter(null);
    });

    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
    });

    test("seeds every state with valid documents, and a second run changes nothing", async ({ assert }) => {
        const owner = await createOwner({ name: "مدیر ولتا" });
        const staff = await createMember({ role: "staff", displayName: "نویسندهٔ ولتا" });
        await seedCatalog();

        const first = await run();
        assert.equal(first.exitCode ?? 0, 0);

        const posts = await demoPosts();
        assert.lengthOf(posts, DEMO_POST_SLUGS.length);
        const bySlug = new Map(posts.map((row) => [row.slug as string, row]));
        const categories = await admin()
            .from("shop_post_categories")
            .where("tenant_id", TEST_TENANT_ID)
            .whereIn("slug", [...DEMO_POST_CATEGORY_SLUGS]);
        assert.lengthOf(categories, DEMO_POST_CATEGORY_SLUGS.length);
        const tags = await admin()
            .from("shop_post_tags")
            .where("tenant_id", TEST_TENANT_ID)
            .whereIn("slug", [...DEMO_POST_TAG_SLUGS]);
        assert.lengthOf(tags, DEMO_POST_TAG_SLUGS.length);

        const pinned = bySlug.get("phone-buying-guide-1405")!;
        assert.isTrue(pinned.pinned);
        assert.equal(Number(pinned.author_user_id), Number(owner.id));
        assert.equal(Number(bySlug.get("iphone-17-pro-max-vs-galaxy-s26-ultra")!.author_user_id), Number(staff.id));
        assert.isNotNull(pinned.cover_media_id);

        const scheduled = bySlug.get("volta-nowruz-festival")!;
        assert.isNull(scheduled.published_version_id);
        assert.isTrue(DateTime.fromJSDate(scheduled.scheduled_publish_at) > DateTime.utc().plus({ days: 6 }));
        const draft = bySlug.get("smartwatch-review")!;
        assert.isNull(draft.published_version_id);
        assert.isNull(draft.scheduled_publish_at);
        assert.lengthOf(await versionsOf(Number(bySlug.get("yalda-gift-ideas")!.id)), 2);

        const blockTypes = new Set<string>();
        for (const post of posts) {
            const documents: PostDocument[] = [post.draft];
            if (post.scheduled_document) documents.push(post.scheduled_document);
            const versions = await versionsOf(Number(post.id));
            documents.push(...versions.map((version) => version.document as PostDocument));
            for (const document of documents) {
                assert.deepEqual(checkPostDocument(document).issues, [], post.slug);
                for (const block of document.content) blockTypes.add(block.type);
                const pictures = pictureIds(document);
                assert.lengthOf(new Set(pictures), pictures.length, `${post.slug}: a photo shown twice`);
                if (post.cover_media_id !== null) assert.notInclude(pictures, Number(post.cover_media_id), post.slug);
            }
            if (post.published_version_id !== null) {
                const live = versions.find((version) => Number(version.id) === Number(post.published_version_id))!;
                assert.isAtLeast(postWordCount(live.document), 500, post.slug);
                assert.isTrue(DateTime.fromJSDate(post.published_at) < DateTime.utc().minus({ days: 2 }), post.slug);
            }
        }
        const covers = posts.map((row) => row.cover_media_id as number | null);
        assert.isTrue(
            covers.every((id) => id !== null),
            "a post without a cover",
        );
        assert.lengthOf(new Set(covers.map(Number)), covers.length, "two posts share a cover");
        const names = new Map(
            (await admin().from("product_translations").where("locale", "fa").select("product_id", "name")).map((row) => [
                Number(row.product_id),
                row.name as string,
            ]),
        );
        const guide = (await versionsOf(Number(pinned.id))).at(-1)!.document as PostDocument;
        const picked = productIds(guide).map((id) => names.get(id));
        assert.includeMembers(picked, [CATALOG[0], CATALOG[1]]);
        for (const post of posts) {
            const shown = productIds(post.draft as PostDocument).map((id) => names.get(id));
            for (const name of NOT_PICKED) assert.notInclude(shown, name, post.slug);
        }

        for (const type of [
            "tocMarker",
            "table",
            "productCard",
            "productGrid",
            "gallery",
            "image",
            "callout",
            "codeBlock",
            "button",
        ]) {
            assert.isTrue(blockTypes.has(type), type);
        }

        const before = await snapshot();
        const second = await run();
        assert.equal(second.exitCode ?? 0, 0);
        assert.deepEqual(await snapshot(), before);
    });

    test("imported editorial photos become the covers and body photos, each once, and a re-run reuses them", async ({
        assert,
    }) => {
        await createOwner({ name: "مدیر ولتا" });
        await seedCatalog();
        const imported = new Map<string, number>();
        setEditorialImporter(async (image) => {
            const known = await Media.query().whereRaw("attributes->'dev_demo_post'->>'source_url' = ?", [image.url]).first();
            if (known) return Number(known.id);
            const media = await createImage(`editorial-${imported.size}`);
            media.attributes = { dev_demo_post: { source_url: image.url, article_url: image.article } };
            await media.save();
            imported.set(image.url, Number(media.id));
            return Number(media.id);
        });

        await run();
        const editorialIds = new Set(imported.values());
        const posts = await demoPosts();
        for (const post of posts) {
            assert.isTrue(editorialIds.has(Number(post.cover_media_id)), `${post.slug}: cover is not an editorial photo`);
        }
        const shown = posts.flatMap((post) => [Number(post.cover_media_id), ...pictureIds(post.draft as PostDocument)]);
        const editorialShown = shown.filter((id) => editorialIds.has(id));
        assert.lengthOf(new Set(editorialShown), editorialShown.length, "an editorial photo shown twice");
        assert.equal(new Set(editorialShown).size, editorialIds.size, "an editorial photo is never shown");
        const guide = posts.find((post) => post.slug === "phone-buying-guide-1405")!;
        const captions = (guide.draft as PostDocument).content
            .filter((block) => block.type === "image" && editorialIds.has(block.attrs.media_id))
            .map((block) => (block.type === "image" ? block.attrs.caption : undefined));
        assert.isAbove(captions.length, 0);
        assert.isTrue(
            captions.every((caption) => /\(عکس: .+\)$/u.test(caption ?? "")),
            "caption without its credit",
        );

        const count = imported.size;
        await run(["--replace"]);
        assert.equal(imported.size, count, "a re-run imported a photo again");
    });

    test("a shop that sells none of the models still gets full posts, without their cards", async ({ assert }) => {
        await createOwner();
        const command = await run();
        assert.equal(command.exitCode ?? 0, 0);

        const posts = await demoPosts();
        assert.lengthOf(posts, DEMO_POST_SLUGS.length);
        for (const post of posts) {
            if (post.published_version_id === null) continue;
            const live = (await versionsOf(Number(post.id))).find(
                (version) => Number(version.id) === Number(post.published_version_id),
            )!;
            assert.deepEqual(checkPostDocument(live.document).issues, [], post.slug);
            assert.isAtLeast(postWordCount(live.document), 500, post.slug);
            assert.lengthOf(productIds(live.document), 0, post.slug);
        }
    });

    test("leaves the demo post unpinned when the shop already pins the most posts it may", async ({ assert }) => {
        await createOwner();
        await seedCatalog();
        await insertBarePosts(MAX_PINNED_POSTS, { pinned: true, prefix: "merchant-pin" });

        const command = await run();
        assert.equal(command.exitCode ?? 0, 0);

        const guide = (await demoPosts()).find((row) => row.slug === "phone-buying-guide-1405")!;
        assert.isFalse(guide.pinned);
        assert.isNull(guide.pin_position);
        const pinned = await admin().from("shop_posts").where("tenant_id", TEST_TENANT_ID).where("pinned", true).count("* as n");
        assert.equal(Number(pinned[0]!.n), MAX_PINNED_POSTS);
    });

    test("--replace deletes exactly the demo rows and seeds them again", async ({ assert }) => {
        await createOwner();
        await seedCatalog();
        await run();
        const oldIds = (await demoPosts()).map((row) => Number(row.id));

        const [mine] = await insertBarePosts(1, { prefix: "merchant-post" });
        const myTag = await insertPostTag("merchant-tag");
        const myCategory = await insertPostCategory("merchant-category");
        const parent = await admin()
            .from("shop_post_categories")
            .where("tenant_id", TEST_TENANT_ID)
            .where("slug", "buying-guide")
            .first();
        await admin().from("shop_post_categories").where("id", myCategory).update({ parent_id: parent.id });

        const command = await run(["--replace"]);
        assert.equal(command.exitCode ?? 0, 0);

        const fresh = await demoPosts();
        assert.lengthOf(fresh, DEMO_POST_SLUGS.length);
        assert.notIncludeMembers(
            fresh.map((row) => Number(row.id)),
            oldIds,
        );
        const remaining = await admin().from("shop_post_versions").whereIn("post_id", oldIds).count("* as n").first();
        assert.equal(Number(remaining?.n), 0);
        assert.isNotNull(await admin().from("shop_posts").where("id", mine!).first());
        assert.isNotNull(await admin().from("shop_post_tags").where("id", myTag).first());
        const category = await admin().from("shop_post_categories").where("id", myCategory).first();
        assert.isNull(category.parent_id);
    });

    test("finds a demo post and category a merchant renamed, on a re-run and on --replace", async ({ assert }) => {
        await createOwner();
        await seedCatalog();
        await run();
        const renamedPost = (await demoPosts()).find((row) => row.slug === "phone-buying-guide-1405")!;
        await admin().from("shop_posts").where("id", renamedPost.id).update({ slug: "merchant-guide" });
        await admin()
            .table("shop_post_slugs")
            .insert({ tenant_id: TEST_TENANT_ID, post_id: renamedPost.id, slug: "merchant-guide", created_at: new Date() });
        const category = await admin()
            .from("shop_post_categories")
            .where("tenant_id", TEST_TENANT_ID)
            .where("slug", "buying-guide")
            .first();
        await admin().from("shop_post_categories").where("id", category.id).update({ slug: "merchant-category" });
        await admin().table("shop_post_category_slugs").insert({
            tenant_id: TEST_TENANT_ID,
            category_id: category.id,
            slug: "merchant-category",
            created_at: new Date(),
        });

        const again = await run();
        assert.equal(again.exitCode ?? 0, 0);
        const postRows = await admin().from("shop_posts").where("tenant_id", TEST_TENANT_ID).select("id");
        assert.lengthOf(postRows, DEMO_POST_SLUGS.length);
        const categoryRows = await admin().from("shop_post_categories").where("tenant_id", TEST_TENANT_ID).select("id");
        assert.lengthOf(categoryRows, DEMO_POST_CATEGORY_SLUGS.length);

        const replaced = await run(["--replace"]);
        assert.equal(replaced.exitCode ?? 0, 0);
        assert.isNull(await admin().from("shop_posts").where("id", renamedPost.id).first());
        assert.isNull(await admin().from("shop_post_categories").where("id", category.id).first());
        assert.lengthOf(await demoPosts(), DEMO_POST_SLUGS.length);
    });

    test("refuses to run with NODE_ENV=production and writes nothing", async ({ assert }) => {
        await seedCatalog();
        const previous = process.env.NODE_ENV;
        process.env.NODE_ENV = "production";
        try {
            const command = await run();
            assert.equal(command.exitCode, 1);
        } finally {
            process.env.NODE_ENV = previous;
        }
        assert.lengthOf(await demoPosts(), 0);
    });
});
