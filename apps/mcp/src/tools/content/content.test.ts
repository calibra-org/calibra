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
