import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, makeGrant, runOk, stubApi } from "../../testing/fixtures";
import { isToolVisible } from "../registry";
import type { ApiRequest } from "../types";

import { draftGet } from "./draft_get";
import { draftUpdate } from "./draft_update";
import { importUrlProblem, mediaImportUrl } from "./media_import_url";
import { mediaList } from "./media_list";
import { pageCreate } from "./page_create";
import { pagesList } from "./pages_list";
import { postCreate } from "./post_create";
import { postTaxonomyList } from "./post_taxonomy_list";
import { MAX_CATEGORIES_PER_POST, MAX_TAGS_PER_POST, POST_TITLE_MAX } from "./posts";
import { postsList } from "./posts_list";

const PAGE = {
    id: 4,
    slug: "about",
    title: "درباره ما",
    visible: false,
    display_status: "hidden",
    has_unpublished_changes: true,
    updated_at: "2026-12-06T08:00:00Z",
};

describe("pages_list", () => {
    it("lists pages with counts and unpublished-change flags", async () => {
        const api = stubApi({
            "admin.pages.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ q: "درباره", status: "hidden", page: 1, limit: 20 });
                return { data: [PAGE], meta: { total: 1, lastPage: 1 } };
            },
            "admin.pages.counts": { data: { all: 3, published: 2, hidden: 1, draft: 0, trash: 0 } },
        });
        const out = await runOk(pagesList, { query: "درباره", status: "hidden" }, makeCtx(api));
        expect(out.items[0]).toMatchObject({
            id: 4,
            title: "درباره ما",
            status: "hidden",
            has_unpublished_changes: true,
            admin_url: "https://dashboard.raayti.test/volta/pages/4",
        });
        expect(out.counts).toMatchObject({ all: 3, hidden: 1 });
    });
});

describe("page_create", () => {
    it("checks the preset and slug, then creates a hidden page", async () => {
        const api = stubApi({
            "admin.pages.presets": {
                data: [
                    { key: "about", exists: false },
                    { key: "faq", exists: true },
                ],
            },
            "admin.pages.slugCheck": { data: { slug: "about-us", available: true, reason: null } },
            "admin.pages.store": (request: ApiRequest) => {
                expect(request.body).toEqual({ preset: "about", title: { fa: "درباره ما" }, slug: "about-us" });
                return { data: { ...PAGE, slug: "about-us", title: { fa: "درباره ما", en: null } } };
            },
        });
        const out = await runOk(pageCreate, { title: "درباره ما", slug: "about-us", preset: "about" }, makeCtx(api));
        expect(out).toMatchObject({ page: { id: 4, title: "درباره ما", slug: "about-us", status: "hidden" } });
        expect(out.note).toContain("publishes");
    });

    it("refuses a taken slug and an existing preset page", async () => {
        const api = stubApi({
            "admin.pages.presets": { data: [{ key: "faq", exists: true }] },
            "admin.pages.slugCheck": { data: { slug: "faq", available: false, reason: "taken" } },
        });
        await expect(pageCreate.handler({ title: "سوالات", preset: "faq" }, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "preset" },
        });
        await expect(pageCreate.handler({ title: "سوالات", slug: "faq" }, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "slug" },
        });
    });
});

const POST = {
    id: 9,
    slug: "راهنمای-خرید-هدفون",
    title: { fa: "راهنمای خرید هدفون" },
    display_status: "draft",
    has_unpublished_changes: true,
    pinned: false,
    category_ids: [2],
    tag_ids: [5, 6],
    author_user_id: 3,
    published_at: null,
    scheduled_publish_at: null,
    updated_at: "2026-12-10T08:00:00Z",
};

describe("posts_list", () => {
    it("lists posts with their filters, counts and no author", async () => {
        const api = stubApi({
            "admin.posts.index": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "GET", path: "/api/v1/admin/posts" });
                expect(request.query).toMatchObject({
                    q: "هدفون",
                    status: "draft",
                    category_id: 2,
                    tag_id: 5,
                    page: 1,
                    limit: 20,
                });
                return { data: [POST], meta: { total: 1, lastPage: 1 } };
            },
            "admin.posts.counts": { data: { all: 4, published: 2, scheduled: 0, draft: 1, hidden: 1, pinned: 0, trash: 0 } },
        });
        const out = await runOk(postsList, { query: "هدفون", status: "draft", category_id: 2, tag_id: 5 }, makeCtx(api));
        expect(out.items[0]).toEqual({
            id: 9,
            title: "راهنمای خرید هدفون",
            slug: "راهنمای-خرید-هدفون",
            status: "draft",
            has_unpublished_changes: true,
            pinned: false,
            category_ids: [2],
            tag_ids: [5, 6],
            published_at: null,
            scheduled_publish_at: null,
            updated_at: expect.objectContaining({ iso: expect.any(String) }),
            admin_url: "https://dashboard.raayti.test/volta/posts/9",
        });
        expect(out.counts).toMatchObject({ all: 4, draft: 1 });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/posts");
        expect(JSON.stringify(out)).not.toContain("author");
    });

    it("still answers when the counts call fails", async () => {
        const api = stubApi({
            "admin.posts.index": { data: [], meta: { total: 0, lastPage: 1 } },
            "admin.posts.counts": () => {
                throw mapApiError({ status: 500, body: {} }, { access: "read" });
            },
        });
        const out = await runOk(postsList, {}, makeCtx(api));
        expect(out).toMatchObject({ items: [], total: 0, counts: null });
        expect(out.__text).toBe("No posts match.");
    });
});

describe("post_create", () => {
    it("creates a hidden draft post with existing categories and tags", async () => {
        const api = stubApi({
            "admin.posts.store": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "POST", path: "/api/v1/admin/posts" });
                expect(request.body).toEqual({ title: { fa: "راهنمای خرید هدفون" }, category_ids: [2], tag_ids: [5] });
                return { data: POST };
            },
        });
        const out = await runOk(postCreate, { title: "راهنمای خرید هدفون", category_ids: [2], tag_ids: [5] }, makeCtx(api));
        expect(out).toMatchObject({
            post: { id: 9, title: "راهنمای خرید هدفون", slug: "راهنمای-خرید-هدفون", status: "draft" },
            admin_url: "https://dashboard.raayti.test/volta/posts/9",
        });
        expect(out.note).toContain("draft_update");
        expect(postCreate.annotations.idempotentHint).toBe(false);
    });

    it("refuses more categories or tags than a post may carry before calling the API", () => {
        const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
        expect(postCreate.input.safeParse({ title: "x", category_ids: ids(MAX_CATEGORIES_PER_POST + 1) }).success).toBe(false);
        expect(postCreate.input.safeParse({ title: "x", tag_ids: ids(MAX_TAGS_PER_POST + 1) }).success).toBe(false);
        expect(postCreate.input.safeParse({ title: "x".repeat(POST_TITLE_MAX + 1) }).success).toBe(false);
    });

    it("mirrors the API's per-post caps and the composer's title cap", () => {
        const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
        const rules = read("../../../../api/app/services/posts/post_rules.ts");
        const constant = (name: string) => Number(new RegExp(`export const ${name} = (\\d+);`).exec(rules)?.[1]);
        expect(constant("MAX_CATEGORIES_PER_POST")).toBe(MAX_CATEGORIES_PER_POST);
        expect(constant("MAX_TAGS_PER_POST")).toBe(MAX_TAGS_PER_POST);
        const fields = read("../../../../../packages/composer/src/post/fields.ts");
        const fieldMax = /export const POST_FIELD_MAX = \{[^}]*?\btitle: (\d+),/.exec(fields);
        expect(Number(fieldMax?.[1])).toBe(POST_TITLE_MAX);
    });
});

describe("post_taxonomy_list", () => {
    const CATEGORIES = [
        { id: 1, parent_id: null, depth: 1, slug: "guides", name: { fa: "راهنما" }, post_count: 3 },
        { id: 2, parent_id: 1, depth: 2, slug: "headphones", name: { fa: "هدفون", en: "Headphones" }, post_count: 2 },
        { id: 3, parent_id: null, depth: 1, slug: "news", name: { fa: "اخبار" }, post_count: 0 },
    ];

    it("reads the category tree whole and searches it with Persian folding", async () => {
        const api = stubApi({ "admin.post_categories.index": { data: CATEGORIES, meta: { total: 3 } } });
        const all = await runOk(postTaxonomyList, { kind: "categories" }, makeCtx(api));
        expect(all.items).toHaveLength(3);
        expect(all.items[1]).toEqual({ id: 2, name: "هدفون", slug: "headphones", parent_id: 1, depth: 2, post_count: 2 });
        const searched = await runOk(postTaxonomyList, { kind: "categories", query: "هدفون" }, makeCtx(api));
        expect(searched).toMatchObject({ total: 1, items: [{ id: 2 }], next_cursor: null });
        const paged = await runOk(postTaxonomyList, { kind: "categories", limit: 2 }, makeCtx(api));
        expect(paged.items.map((item: { id: number }) => item.id)).toEqual([1, 2]);
        expect(paged.next_cursor).not.toBeNull();
        expect(all.admin_url).toBe("https://dashboard.raayti.test/volta/posts/categories");
    });

    it("searches tags through the API", async () => {
        const api = stubApi({
            "admin.post_tags.index": (request: ApiRequest) => {
                expect(request).toMatchObject({ path: "/api/v1/admin/post-tags", query: { q: "بی‌سیم", page: 1, limit: 20 } });
                return {
                    data: [{ id: 5, slug: "wireless", name: { fa: "بی‌سیم" }, post_count: 4 }],
                    meta: { total: 1, lastPage: 1 },
                };
            },
        });
        const out = await runOk(postTaxonomyList, { kind: "tags", query: "بی‌سیم" }, makeCtx(api));
        expect(out).toMatchObject({ kind: "tags", total: 1, items: [{ id: 5, name: "بی‌سیم", slug: "wireless", post_count: 4 }] });
        expect(out.items[0]).not.toHaveProperty("depth");
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/posts/tags");
    });
});

describe("draft_get / draft_update", () => {
    const DOCUMENT = { version: 1, pages: { home: { sections: [] } }, theme: {} };

    it("reads the design draft with its revision and lock holder", async () => {
        const api = stubApi({
            "admin.mcp.drafts.design.show": {
                data: { template: "bazaar", revision: 12, document: DOCUMENT, has_unpublished_changes: true, locked_by: "Sara" },
            },
        });
        const out = await runOk(draftGet, { target: "design" }, makeCtx(api));
        expect(out).toMatchObject({ target: "design", revision: 12, template: "bazaar", locked_by: "Sara", document: DOCUMENT });
        expect(out.__text).toContain("Sara is editing");
    });

    it("saves a page draft with base_revision and never publishes", async () => {
        const api = stubApi({
            "admin.mcp.drafts.pages.update": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "PUT", path: "/api/v1/admin/mcp/drafts/pages/4" });
                expect(request.body).toEqual({ base_revision: 3, document: DOCUMENT });
                return {
                    data: { revision: 4, changed: { pages: 1, theme: false }, has_unpublished_changes: true, warnings: [] },
                };
            },
        });
        const out = await runOk(draftUpdate, { target: { page_id: 4 }, base_revision: 3, document: DOCUMENT }, makeCtx(api));
        expect(out).toMatchObject({ target: "page:4", revision: 4, admin_url: "https://dashboard.raayti.test/volta/pages/4" });
        expect(out.publish_hint).toContain("publishes");
    });

    it("maps a stale revision and a live editor lock", async () => {
        const stale = stubApi({
            "admin.mcp.drafts.design.update": () => {
                throw mapApiError(
                    { status: 409, body: { errors: [{ code: "E_COMPOSER_STALE", revision: 13 }] } },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            draftUpdate.handler({ target: "design", base_revision: 12, document: {} }, makeCtx(stale)),
        ).rejects.toMatchObject({
            payload: { code: "STALE" },
        });
        const locked = stubApi({
            "admin.mcp.drafts.design.update": () => {
                throw mapApiError(
                    { status: 423, body: { errors: [{ code: "E_COMPOSER_LOCKED", holder: { name: "Sara" } }] } },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            draftUpdate.handler({ target: "design", base_revision: 12, document: {} }, makeCtx(locked)),
        ).rejects.toMatchObject({
            payload: { code: "LOCKED", fix: "Sara is editing; try later." },
        });
    });

    const POST_DOCUMENT = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "سلام" }] }] };

    it("reads a post draft with its title and revision", async () => {
        const api = stubApi({
            "admin.mcp.drafts.posts.show": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "GET", path: "/api/v1/admin/mcp/drafts/posts/9" });
                return {
                    data: {
                        post_id: 9,
                        revision: 3,
                        document: POST_DOCUMENT,
                        title: { fa: "راهنمای خرید هدفون" },
                        has_unpublished_changes: true,
                    },
                };
            },
        });
        const out = await runOk(draftGet, { target: { post_id: 9 } }, makeCtx(api, makeGrant("staff")));
        expect(out).toMatchObject({
            target: "post:9",
            revision: 3,
            template: null,
            title: { fa: "راهنمای خرید هدفون" },
            document: POST_DOCUMENT,
            locked_by: null,
            admin_url: "https://dashboard.raayti.test/volta/posts/9",
        });
        expect(out.__text).toContain("«راهنمای خرید هدفون»");
    });

    it("saves a post draft with its title and maps a stale revision", async () => {
        const api = stubApi({
            "admin.mcp.drafts.posts.update": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "PUT", path: "/api/v1/admin/mcp/drafts/posts/9" });
                expect(request.body).toEqual({ base_revision: 3, document: POST_DOCUMENT, title: { fa: "هدفون بی‌سیم" } });
                return {
                    data: {
                        revision: 4,
                        changed: true,
                        title: { fa: "هدفون بی‌سیم" },
                        has_unpublished_changes: true,
                        warnings: [],
                    },
                };
            },
        });
        const out = await runOk(
            draftUpdate,
            { target: { post_id: 9 }, base_revision: 3, document: POST_DOCUMENT, title: { fa: "هدفون بی‌سیم" } },
            makeCtx(api),
        );
        expect(out).toMatchObject({
            target: "post:9",
            revision: 4,
            changed: { draft: true },
            title: { fa: "هدفون بی‌سیم" },
            admin_url: "https://dashboard.raayti.test/volta/posts/9",
        });
        expect(out.publish_hint).toContain("publishes");

        const stale = stubApi({
            "admin.mcp.drafts.posts.update": () => {
                throw mapApiError(
                    { status: 409, body: { errors: [{ code: "E_POST_STALE", revision: 5 }] } },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            draftUpdate.handler({ target: { post_id: 9 }, base_revision: 3, document: POST_DOCUMENT }, makeCtx(stale)),
        ).rejects.toMatchObject({ payload: { code: "STALE" } });
    });

    it("names the invalid places of a post body", async () => {
        const api = stubApi({
            "admin.mcp.drafts.posts.update": () => {
                throw mapApiError(
                    {
                        status: 422,
                        body: {
                            errors: [
                                {
                                    code: "E_POST_INVALID",
                                    message: "This post's content isn't valid.",
                                    issues: [{ code: "E_POST_MEDIA_NOT_FOUND", path: "content.3.attrs.media_id" }],
                                },
                            ],
                        },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            draftUpdate.handler({ target: { post_id: 9 }, base_revision: 3, document: POST_DOCUMENT }, makeCtx(api)),
        ).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", fix: expect.stringContaining("content.3.attrs.media_id (E_POST_MEDIA_NOT_FOUND)") },
        });
    });

    it("takes a title only for a post draft", async () => {
        await expect(
            draftUpdate.handler(
                { target: { page_id: 4 }, base_revision: 1, document: {}, title: { fa: "x" } },
                makeCtx(stubApi({})),
            ),
        ).rejects.toMatchObject({ payload: { code: "INVALID_INPUT", field: "title" } });
    });

    it("refuses the design draft to staff (design.manage is admin and up)", async () => {
        await expect(draftGet.handler({ target: "design" }, makeCtx(stubApi({}), makeGrant("staff")))).rejects.toMatchObject({
            payload: { code: "ROLE_REQUIRED", required_role: "admin" },
        });
    });
});

describe("media_list / media_import_url", () => {
    it("lists media with the folder filter and the upload months", async () => {
        const api = stubApi({
            "admin.media.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ folder: 3, type: "image", month: "2026-12" });
                return {
                    data: [
                        {
                            id: 30,
                            url: "https://cdn/x.webp",
                            alt: "کیف",
                            width: 800,
                            height: 600,
                            folder_id: 3,
                            created_at: "2026-12-01T00:00:00Z",
                        },
                    ],
                    meta: { total: 1, lastPage: 1 },
                };
            },
            "admin.media.months": { data: ["2026-12", "2026-11"] },
        });
        const out = await runOk(mediaList, { folder_id: 3, type: "image", month: "2026-12" }, makeCtx(api));
        expect(out.items[0]).toMatchObject({ id: 30, alt: "کیف", width: 800, folder_id: 3 });
        expect(out.months).toEqual(["2026-12", "2026-11"]);
    });

    it("imports from an allowed https URL and refuses query strings and IP hosts before calling the API", async () => {
        const api = stubApi({
            "admin.media.import": (request: ApiRequest) => {
                expect(request.body).toEqual({ url: "https://images.example.com/bag.jpg", alt: "کیف", folder_id: undefined });
                return { data: { id: 31, url: "https://cdn/bag.webp", width: 1200, height: 900 } };
            },
        });
        const out = await runOk(mediaImportUrl, { url: "https://images.example.com/bag.jpg", alt: "کیف" }, makeCtx(api));
        expect(out).toMatchObject({ media: { id: 31, width: 1200 }, admin_url: "https://dashboard.raayti.test/volta/media/31" });
        expect(importUrlProblem("https://x.com/a.jpg?d=secret")).toBe("has a query or fragment");
        expect(importUrlProblem("https://10.0.0.1/a.jpg")).toContain("IP address");
        expect(importUrlProblem("http://x.com/a.jpg")).toBe("is not https");
        expect(importUrlProblem("https://u:p@x.com/a.jpg")).toBe("carries user info");
        expect(importUrlProblem("https://x.com:8443/a.jpg")).toContain("port");
        await expect(mediaImportUrl.handler({ url: "https://x.com/a.jpg#frag" }, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "url" },
        });
    });

    it("is visible only when the owner allows image imports", () => {
        const owner = makeGrant("owner");
        expect(isToolVisible(mediaImportUrl, owner)).toBe(false);
        expect(isToolVisible(mediaImportUrl, { ...owner, policy: { ...owner.policy, mediaImport: true } })).toBe(true);
        expect(mediaImportUrl.annotations.openWorldHint).toBe(true);
    });
});
