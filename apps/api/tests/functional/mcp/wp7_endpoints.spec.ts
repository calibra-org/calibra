import { test } from "@japa/runner";
import type { DesignDocument } from "@raayti/composer";
import sharp from "sharp";

import { setSafeFetchResolver, setSafeFetchTransport, type SafeFetchTransportInput } from "#services/net/safe_fetch";
import { createProduct } from "#tests/functional/catalog/helpers";
import { createOwner, startSession, tab, useTemplate } from "#tests/helpers/composer";
import { createGrant, grantRequest, resetMcp } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

type ErrorBody = { errors: Array<Record<string, unknown>> };

function errorOf(res: { body(): unknown }): Record<string, unknown> {
    return (res.body() as ErrorBody).errors[0]!;
}

async function owner(email = "owner@wp7.test") {
    return createMember({ email, role: "owner" });
}

async function reviewWithReply(productId: number): Promise<number> {
    const [row] = await admin()
        .table("product_reviews")
        .insert({
            tenant_id: TEST_TENANT_ID,
            product_id: productId,
            reviewer_name: "R",
            reviewer_email: "r@example.com",
            body: "خوب بود",
            rating: 5,
            status: "approved",
        })
        .returning("id");
    return Number((row as { id: number | string }).id);
}

/**
 * WP-7 slice 3 (`docs/mcp.md` §3.4, §4.7, §5.3, §5.7): review reply drafts and their publish route,
 * `adjust_by` on the inventory edit, the product-export status, the design and page drafts, and the
 * media URL import — each for grant requests and the dashboard.
 */
test.group("mcp / wp7 endpoints", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await admin().from("product_reviews").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("product_exports").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("inventory_movements").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("products").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("ai_policies").where("tenant_id", TEST_TENANT_ID).delete();
    });

    test("an AI reply stays hidden from shoppers until a person publishes it", async ({ client, assert }) => {
        const member = await owner();
        const grant = await createGrant(member);
        const item = await createProduct({ fa: { name: "گوشی" }, en: { name: "Phone" } });
        const reviewId = await reviewWithReply(Number(item.id));

        const written = await grantRequest(client, "post", `/api/v1/admin/reviews/${reviewId}/reply`, grant).json({
            body: "از نظر شما سپاسگزاریم",
        });
        written.assertStatus(200);
        assert.isTrue((written.body() as { data: { reply: { draft: boolean } } }).data.reply.draft);

        const hidden = await client.get(`/api/v1/products/${item.id}/reviews`);
        hidden.assertStatus(200);
        const hiddenRow = (hidden.body() as { data: Array<{ id: number; reply: unknown }> }).data.find((r) => r.id === reviewId);
        assert.isNull(hiddenRow?.reply);

        const refused = await grantRequest(client, "post", `/api/v1/admin/reviews/${reviewId}/reply/publish`, grant);
        refused.assertStatus(403);
        assert.equal(errorOf(refused).code, "E_MCP_ROUTE_FORBIDDEN");

        const bearer = await staffBearer(member);
        const published = await client.post(`/api/v1/admin/reviews/${reviewId}/reply/publish`).bearerToken(bearer);
        published.assertStatus(200);
        published.assertAgainstApiSpec();
        assert.isFalse((published.body() as { data: { reply: { draft: boolean } } }).data.reply.draft);
        const audits = await admin()
            .from("admin_audit_log")
            .where("tenant_id", TEST_TENANT_ID)
            .where("action", "review.reply.published")
            .count("* as total");
        assert.equal(Number(audits[0]!.total), 1);

        const again = await client.post(`/api/v1/admin/reviews/${reviewId}/reply/publish`).bearerToken(bearer);
        again.assertStatus(200);
        const shown = await client.get(`/api/v1/products/${item.id}/reviews`);
        const shownRow = (shown.body() as { data: Array<{ id: number; reply: { body: string } | null }> }).data.find(
            (r) => r.id === reviewId,
        );
        assert.equal(shownRow?.reply?.body, "از نظر شما سپاسگزاریم");

        const bare = await reviewWithReply(Number(item.id));
        (await client.post(`/api/v1/admin/reviews/${bare}/reply/publish`).bearerToken(bearer)).assertStatus(404);
    });

    test("inventory adjust_by moves a tracked count under the lock and records the reason", async ({ client, assert }) => {
        const member = await owner();
        const grant = await createGrant(member);
        const item = await createProduct({ fa: { name: "گوشی" }, en: { name: "Phone" } });
        const url = `/api/v1/admin/products/${item.id}/inventory`;
        const bearer = await staffBearer(member);

        const set = await client
            .patch(url)
            .bearerToken(bearer)
            .json({ items: [{ variation_id: null, manage_stock: true, stock_quantity: 10 }] });
        set.assertStatus(200);

        const moved = await grantRequest(client, "patch", url, grant).json({
            reason: "damaged",
            items: [{ variation_id: null, adjust_by: -3 }],
        });
        moved.assertStatus(200);
        moved.assertAgainstApiSpec();
        assert.equal((moved.body() as { data: Array<{ stock_quantity: number }> }).data[0]!.stock_quantity, 7);
        const audit = await admin()
            .from("admin_audit_log")
            .where("tenant_id", TEST_TENANT_ID)
            .where("action", "product.inventory.update")
            .orderBy("id", "desc")
            .first();
        assert.equal(audit.payload.reason, "damaged");
        assert.equal(audit.via, "mcp");

        const both = await client
            .patch(url)
            .bearerToken(bearer)
            .json({ items: [{ variation_id: null, stock_quantity: 4, adjust_by: 1 }] });
        both.assertStatus(422);
        assert.equal(errorOf(both).code, "E_STOCK_ADJUST_CONFLICT");

        const below = await client
            .patch(url)
            .bearerToken(bearer)
            .json({ items: [{ variation_id: null, adjust_by: -8 }] });
        below.assertStatus(422);
        assert.equal(errorOf(below).code, "E_STOCK_NEGATIVE");

        const up = await client
            .patch(url)
            .bearerToken(bearer)
            .json({ items: [{ variation_id: null, adjust_by: 5 }] });
        up.assertStatus(200);
        assert.equal((up.body() as { data: Array<{ stock_quantity: number }> }).data[0]!.stock_quantity, 12);

        await client
            .patch(url)
            .bearerToken(bearer)
            .json({ items: [{ variation_id: null, manage_stock: false }] });
        const untracked = await client
            .patch(url)
            .bearerToken(bearer)
            .json({ items: [{ variation_id: null, adjust_by: 1 }] });
        untracked.assertStatus(422);
        assert.equal(errorOf(untracked).code, "E_STOCK_NOT_TRACKED");
    });

    test("product export status: own exports only, never a download token, grants only", async ({ client, assert }) => {
        const member = await owner();
        const other = await owner("other@wp7.test");
        const grant = await createGrant(member);
        const [mine] = await admin()
            .table("product_exports")
            .insert({
                tenant_id: TEST_TENANT_ID,
                user_id: Number(member.id),
                status: "running",
                total_rows: 200,
                processed_rows: 50,
                file_path: "exports/x.csv",
            })
            .returning("id");
        const [theirs] = await admin()
            .table("product_exports")
            .insert({ tenant_id: TEST_TENANT_ID, user_id: Number(other.id), status: "completed" })
            .returning("id");
        const mineId = Number((mine as { id: number | string }).id);

        const res = await grantRequest(client, "get", `/api/v1/admin/mcp/jobs/product-exports/${mineId}`, grant);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as Record<string, unknown> & { data: Record<string, unknown> };
        assert.deepInclude(body.data, { id: mineId, status: "running", progress: 0.25, row_count: 200 });
        assert.notProperty(body, "download_token");
        assert.notProperty(body.data, "file_path");

        const foreign = await grantRequest(
            client,
            "get",
            `/api/v1/admin/mcp/jobs/product-exports/${Number((theirs as { id: number | string }).id)}`,
            grant,
        );
        foreign.assertStatus(404);

        const dashboard = await client
            .get(`/api/v1/admin/mcp/jobs/product-exports/${mineId}`)
            .bearerToken(await staffBearer(member));
        dashboard.assertStatus(404);
    });

    test("media import: grant URL rules, then the upload pipeline; the dashboard may use any public host", async ({
        client,
        assert,
        cleanup,
    }) => {
        const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#cc3366" } })
            .png()
            .toBuffer();
        const fetched: string[] = [];
        let contentType = "image/png";
        setSafeFetchResolver(async () => ["93.184.216.34"]);
        setSafeFetchTransport(async (input: SafeFetchTransportInput) => {
            fetched.push(input.url.toString());
            return { status: 200, headers: { "content-type": contentType }, body: png };
        });
        cleanup(() => {
            setSafeFetchResolver(null);
            setSafeFetchTransport(null);
        });
        await admin()
            .table("ai_policies")
            .insert({ tenant_id: TEST_TENANT_ID, media_import_hosts: JSON.stringify(["images.supplier.example"]) })
            .onConflict("tenant_id")
            .merge(["media_import_hosts"]);
        const member = await owner();
        const grant = await createGrant(member);
        const url = "/api/v1/admin/media/import";

        for (const bad of [
            "https://elsewhere.example/a.png",
            "https://images.supplier.example/a.png?d=secret",
            "https://images.supplier.example/a.png#x",
            "http://images.supplier.example/a.png",
            "https://93.184.216.34/a.png",
            `https://images.supplier.example/${"a".repeat(520)}.png`,
        ]) {
            const res = await grantRequest(client, "post", url, grant).json({ url: bad });
            res.assertStatus(422);
            assert.equal(errorOf(res).code, "E_MEDIA_IMPORT_HOST", bad);
        }
        assert.lengthOf(fetched, 0);

        const leak = await grantRequest(client, "post", url, grant).json({
            url: "https://images.supplier.example/a.png",
            alt: "تماس 09123456789",
        });
        leak.assertStatus(422);
        assert.equal(errorOf(leak).code, "E_MCP_FIELD_FORBIDDEN");

        const ok = await grantRequest(client, "post", url, grant).json({
            url: "https://images.supplier.example/photos/red-phone.png",
            alt: "گوشی قرمز",
        });
        ok.assertStatus(201);
        ok.assertAgainstApiSpec();
        const media = (ok.body() as { data: { id: number; mime: string; alt: string; width: number } }).data;
        assert.equal(media.mime, "image/webp");
        assert.equal(media.alt, "گوشی قرمز");
        assert.equal(media.width, 40);
        const audit = await admin()
            .from("admin_audit_log")
            .where("tenant_id", TEST_TENANT_ID)
            .where("action", "media.import")
            .first();
        assert.equal(audit.via, "mcp");

        contentType = "text/html";
        const html = await grantRequest(client, "post", url, grant).json({ url: "https://images.supplier.example/b.png" });
        html.assertStatus(422);
        assert.equal(errorOf(html).code, "E_MEDIA_IMPORT_TYPE");

        contentType = "image/png";
        const dashboard = await client
            .post(url)
            .bearerToken(await staffBearer(member))
            .json({ url: "https://cdn.anywhere.example/c.png?size=large" });
        dashboard.assertStatus(201);

        setSafeFetchResolver(async () => ["10.0.0.5"]);
        const internal = await client
            .post(url)
            .bearerToken(await staffBearer(member))
            .json({ url: "https://intranet.example/d.png" });
        internal.assertStatus(422);
        assert.equal(errorOf(internal).code, "E_MEDIA_IMPORT_HOST");
    });

    test("media import is capped at 30 an hour per shop, for grants and the dashboard alike", async ({
        client,
        assert,
        cleanup,
    }) => {
        setSafeFetchResolver(async () => ["10.0.0.5"]);
        cleanup(() => setSafeFetchResolver(null));
        const member = await owner();
        const bearer = await staffBearer(member);
        const url = "/api/v1/admin/media/import";
        const statuses: number[] = [];
        for (let i = 0; i < 30; i += 1) {
            statuses.push(
                (
                    await client
                        .post(url)
                        .bearerToken(bearer)
                        .json({ url: `https://intranet.example/${i}.png` })
                ).status(),
            );
        }
        assert.deepEqual([...new Set(statuses)], [422], "each import is refused on its own merits, never throttled");
        const over = await client.post(url).bearerToken(bearer).json({ url: "https://intranet.example/last.png" });
        over.assertStatus(429);
        const grant = await createGrant(member);
        const viaGrant = await grantRequest(client, "post", url, grant).json({ url: "https://images.supplier.example/a.png" });
        viaGrant.assertStatus(429);
    });
});

test.group("mcp / wp7 drafts", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await admin().from("composer_locks").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("composer_sessions").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("storefront_designs").where("tenant_id", TEST_TENANT_ID).delete();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    type DraftBody = { data: { revision: number; document: DesignDocument; locked_by: string | null } };

    /** The footer's "shopping" link column of a design document. */
    function shoppingColumn(document: DesignDocument) {
        const links = document.site.zones.footer!.find((section) => section.type === "bazaar.footer_links")!;
        const columns = (links.settings as { columns: Array<{ id: string; title: { fa: string }; links: unknown[] }> }).columns;
        return columns.find((column) => column.id === "fc_shopping")!;
    }

    test("design draft: read, save with DLP and internal links only, stale and locked refusals", async ({ client, assert }) => {
        const member = await owner();
        const grant = await createGrant(member);
        const url = "/api/v1/admin/mcp/drafts/design";

        const read = await grantRequest(client, "get", url, grant);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        const { revision, document, locked_by: lockedBy } = (read.body() as DraftBody).data;
        assert.isNull(lockedBy);

        const external = structuredClone(document);
        shoppingColumn(external).links.push({
            id: "fl_ext0001",
            link: { v: 1, kind: "url", href: "https://elsewhere.example/sale", label: { fa: "حراج" } },
        });
        const refusedLink = await grantRequest(client, "put", url, grant).json({ base_revision: revision, document: external });
        refusedLink.assertStatus(422);
        assert.deepInclude(errorOf(refusedLink), { code: "E_MCP_FIELD_FORBIDDEN", reason: "external_link" });

        const leaky = structuredClone(document);
        shoppingColumn(leaky).title.fa = "راهنما: 09123456789";
        const refusedText = await grantRequest(client, "put", url, grant).json({ base_revision: revision, document: leaky });
        refusedText.assertStatus(422);
        assert.deepInclude(errorOf(refusedText), { code: "E_MCP_FIELD_FORBIDDEN", reason: "phone" });

        const clean = structuredClone(document);
        shoppingColumn(clean).title.fa = "راهنمای خرید آنلاین";
        const saved = await grantRequest(client, "put", url, grant).json({ base_revision: revision, document: clean });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        const result = (saved.body() as { data: { revision: number; changed: { site: boolean } } }).data;
        assert.equal(result.revision, revision + 1);
        assert.isTrue(result.changed.site);
        const design = await admin().from("storefront_designs").where("tenant_id", TEST_TENANT_ID).first();
        assert.isNull(design.published_version_id);

        const stale = await grantRequest(client, "put", url, grant).json({ base_revision: revision, document: clean });
        stale.assertStatus(409);
        assert.equal(errorOf(stale).code, "E_COMPOSER_STALE");

        const editorOwner = await createOwner({ name: "Mina" });
        const editor = tab(client, await startSession(client, editorOwner));
        (await editor.post("/api/v1/composer/lock")).assertStatus(200);
        const whileEditing = await grantRequest(client, "get", url, grant);
        assert.equal((whileEditing.body() as DraftBody).data.locked_by, "Mina");
        const locked = await grantRequest(client, "put", url, grant).json({ base_revision: revision + 1, document: clean });
        locked.assertStatus(423);
        assert.equal(errorOf(locked).code, "E_COMPOSER_LOCKED");

        const dashboard = await client.get(url).bearerToken(await staffBearer(member));
        dashboard.assertStatus(404);
    });

    test("page draft: read and save as a grant; read-only connections cannot save", async ({ client, assert }) => {
        const member = await owner();
        const grant = await createGrant(member);
        const readOnly = await createGrant(member, { access: "read" });
        const created = await client
            .post("/api/v1/admin/pages")
            .bearerToken(await staffBearer(member))
            .json({ preset: "about", title: { fa: "درباره ما" } });
        created.assertStatus(201);
        const pageId = (created.body() as { data: { id: number } }).data.id;
        const url = `/api/v1/admin/mcp/drafts/pages/${pageId}`;

        const read = await grantRequest(client, "get", url, grant);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        const { revision, document } = (read.body() as { data: { revision: number; document: unknown } }).data;

        const denied = await grantRequest(client, "put", url, readOnly).json({ base_revision: revision, document });
        denied.assertStatus(403);
        assert.equal(errorOf(denied).code, "E_MCP_READ_ONLY");

        const same = await grantRequest(client, "put", url, grant).json({ base_revision: revision, document });
        same.assertStatus(200);
        same.assertAgainstApiSpec();
        assert.deepInclude((same.body() as { data: Record<string, unknown> }).data, { revision, changed: false });

        (await grantRequest(client, "get", "/api/v1/admin/mcp/drafts/pages/999999", grant)).assertStatus(404);
    });
});
