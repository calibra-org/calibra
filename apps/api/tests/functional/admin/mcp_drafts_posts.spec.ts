import testUtils from "@adonisjs/core/services/test_utils";
import { test } from "@japa/runner";

import { dropOtherTenant, ensureOtherTenant, useTemplate } from "#tests/helpers/composer";
import { createGrant, grantRequest, resetMcp } from "#tests/helpers/mcp";
import { createMember } from "#tests/helpers/members";
import { createWrittenPost, postAuditCount, savePostDraft, textDocument } from "#tests/helpers/posts";

/**
 * The AI connection's post drafts (`/admin/mcp/drafts/posts/:id`, blog spec §3.12): read, save with
 * the title, no new external link, DLP on added text and titles, stale revisions, the read-only
 * grant, and never a publish.
 */

interface McpPostDraft {
    post_id: number;
    revision: number;
    document: { type: "doc"; content: Array<Record<string, unknown>> };
    title: { fa: string; en?: string };
    has_unpublished_changes: boolean;
}

function errorOf(res: { body(): unknown }): Record<string, unknown> {
    return (res.body() as { errors: Array<Record<string, unknown>> }).errors[0] ?? {};
}

function linked(text: string, link: Record<string, unknown>) {
    return { type: "paragraph", content: [{ type: "text", text, marks: [{ type: "link", attrs: { link } }] }] };
}

test.group("mcp / post drafts", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
        await resetMcp();
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    test("read and save a post draft with its title; a repeat is a no-op; nothing is published", async ({ client, assert }) => {
        const member = await createMember({ role: "admin" });
        const grant = await createGrant(member);
        const readOnly = await createGrant(member, { access: "read" });
        const { id } = await createWrittenPost(client, member, "نوشته");
        const url = `/api/v1/admin/mcp/drafts/posts/${id}`;

        const read = await grantRequest(client, "get", url, grant);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        const draft = (read.body() as { data: McpPostDraft }).data;
        assert.deepInclude(draft, { post_id: id, revision: 2, title: { fa: "نوشته" }, has_unpublished_changes: true });

        const denied = await grantRequest(client, "put", url, readOnly).json({ base_revision: 2, document: draft.document });
        denied.assertStatus(403);
        assert.equal(errorOf(denied).code, "E_MCP_READ_ONLY");

        const saved = await grantRequest(client, "put", url, grant).json({
            base_revision: 2,
            document: textDocument("متن تازه از دستیار"),
            title: { fa: "عنوان دستیار", en: "Assistant title" },
        });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        assert.deepInclude((saved.body() as { data: Record<string, unknown> }).data, {
            revision: 3,
            changed: true,
            title: { fa: "عنوان دستیار", en: "Assistant title" },
        });

        const same = await grantRequest(client, "put", url, grant).json({
            base_revision: 3,
            document: textDocument("متن تازه از دستیار"),
        });
        assert.deepInclude((same.body() as { data: Record<string, unknown> }).data, { revision: 3, changed: false });
        assert.equal(await postAuditCount("posts.draft_save"), 1, "a grant's draft write is audited once; the no-op is not");

        const detail = await client.get(`/api/v1/admin/posts/${id}`).loginAs(member);
        assert.equal((detail.body() as { data: { display_status: string } }).data.display_status, "draft");
        const publish = await grantRequest(client, "post", `/api/v1/admin/posts/${id}/publish`, grant).json({ base_revision: 3 });
        publish.assertStatus(403);
        assert.equal(errorOf(publish).code, "E_MCP_ROUTE_FORBIDDEN");
    });

    test("a new external url link is refused; one the draft already had is kept; internal links pass", async ({
        client,
        assert,
    }) => {
        const member = await createMember({ role: "admin" });
        const grant = await createGrant(member);
        const { id } = await createWrittenPost(client, member, "پیوندها");
        const url = `/api/v1/admin/mcp/drafts/posts/${id}`;

        const external = {
            type: "doc",
            content: [linked("فروشگاه دیگر", { v: 1, kind: "url", href: "https://elsewhere.example/" })],
        };
        const refused = await grantRequest(client, "put", url, grant).json({ base_revision: 2, document: external });
        refused.assertStatus(422);
        assert.deepInclude(errorOf(refused), { code: "E_MCP_FIELD_FORBIDDEN", reason: "external_link" });

        const button = {
            type: "doc",
            content: [{ type: "button", attrs: { label: "ببینید", link: { v: 1, kind: "url", href: "https://x.example/" } } }],
        };
        const refusedButton = await grantRequest(client, "put", url, grant).json({ base_revision: 2, document: button });
        refusedButton.assertStatus(422);
        assert.equal(errorOf(refusedButton).reason, "external_link");

        (await savePostDraft(client, member, id, { base_revision: 2, document: external })).assertStatus(200);
        const kept = await grantRequest(client, "put", url, grant).json({
            base_revision: 3,
            document: {
                type: "doc",
                content: [...external.content, { type: "paragraph", content: [{ type: "text", text: "ادامه" }] }],
            },
        });
        kept.assertStatus(200);

        const internal = await grantRequest(client, "put", url, grant).json({
            base_revision: 4,
            document: { type: "doc", content: [linked("خانه", { v: 1, kind: "page", key: "home" })] },
        });
        internal.assertStatus(200);
    });

    test("DLP refuses contact details in added text and titles; a stale base is 409", async ({ client, assert }) => {
        const member = await createMember({ role: "admin" });
        const grant = await createGrant(member);
        const { id } = await createWrittenPost(client, member, "تماس");
        const url = `/api/v1/admin/mcp/drafts/posts/${id}`;

        const phone = await grantRequest(client, "put", url, grant).json({
            base_revision: 2,
            document: textDocument("با ما تماس بگیرید: 09123456789"),
        });
        phone.assertStatus(422);
        assert.deepInclude(errorOf(phone), { code: "E_MCP_FIELD_FORBIDDEN", reason: "phone" });

        const title = await grantRequest(client, "put", url, grant).json({
            base_revision: 2,
            document: textDocument("متن نوشته"),
            title: { fa: "تماس: 09123456789" },
        });
        title.assertStatus(422);
        assert.equal(errorOf(title).code, "E_MCP_FIELD_FORBIDDEN");

        const stale = await grantRequest(client, "put", url, grant).json({ base_revision: 1, document: textDocument("x") });
        stale.assertStatus(409);
        assert.equal(errorOf(stale).code, "E_POST_STALE");

        (await grantRequest(client, "get", "/api/v1/admin/mcp/drafts/posts/999999", grant)).assertStatus(404);
        (await client.get(url).loginAs(member)).assertStatus(404);
    });
});
