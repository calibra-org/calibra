import { describe, expect, it } from "vitest";

import { apiErrorCode, apiErrorMessage } from "#/lib/api-errors";
import { ProxyError } from "#/lib/queries/api-client";
import type { AdminPostReference } from "#/lib/queries/posts";

import {
    isLiveAffecting,
    postFieldErrors,
    postPath,
    postTitle,
    isLivePost,
    referencePlaces,
    referencesFromError,
    restoresLive,
    statusTone,
    storefrontPostUrl,
} from "./post-helpers";

const apiError = (errors: unknown[], status = 422) => new ProxyError("failed", status, { errors });

describe("postTitle", () => {
    it("shows the main language, falls back, and names an empty title", () => {
        expect(postTitle({ fa: "راهنمای خرید", en: "Buying guide" }, "fa")).toBe("راهنمای خرید");
        expect(postTitle({ fa: "راهنمای خرید" }, "en")).toBe("راهنمای خرید");
        expect(postTitle({ fa: "  " }, "fa", "نوشتهٔ بی‌عنوان")).toBe("نوشتهٔ بی‌عنوان");
    });
});

describe("addresses", () => {
    it("shows the decoded /blog path", () => {
        expect(postPath("راهنمای-خرید")).toBe("/blog/راهنمای-خرید");
    });

    it("builds the shopper URL once-encoded, with no prefix for a language the shop does not serve, never against a bad origin", () => {
        expect(storefrontPostUrl("https://volta.example.com/x", "راهنما", "fa")).toBe(
            `https://volta.example.com/blog/${encodeURIComponent("راهنما")}`,
        );
        expect(storefrontPostUrl("https://volta.example.com", "guide", "en")).toBe("https://volta.example.com/blog/guide");
        expect(storefrontPostUrl("", "guide", "fa")).toBeNull();
        expect(storefrontPostUrl("javascript:alert(1)", "guide", "fa")).toBeNull();
        expect(storefrontPostUrl("not a url", "guide", "fa")).toBeNull();
    });
});

describe("status", () => {
    it.each([
        ["published", "success", true],
        ["scheduled", "info", true],
        ["hidden", "warning", false],
        ["draft", "neutral", false],
        ["trashed", "danger", false],
    ] as const)("%s → %s, live-affecting %s", (status, tone, live) => {
        expect(statusTone(status)).toBe(tone);
        expect(isLiveAffecting(status)).toBe(live);
    });
});

describe("error envelopes", () => {
    it("reads the code, the message and the field errors", () => {
        const error = apiError([
            { code: "E_POST_SLUG_TAKEN", field: "slug", message: "این نشانی گرفته شده است" },
            { field: "slug", message: "second" },
            { field: "seo.fa.title", message: "too long" },
        ]);
        expect(apiErrorCode(error)).toBe("E_POST_SLUG_TAKEN");
        expect(apiErrorMessage(error)).toBe("این نشانی گرفته شده است");
        expect(postFieldErrors(error)).toEqual({ slug: "این نشانی گرفته شده است", "seo.fa.title": "too long" });
    });

    it("reads a VineJS rule code and ignores non-API errors", () => {
        expect(apiErrorCode(apiError([{ rule: "E_POST_STALE" }], 409))).toBe("E_POST_STALE");
        expect(apiErrorCode(new Error("boom"))).toBeUndefined();
        expect(postFieldErrors(new Error("boom"))).toEqual({});
    });

    it("returns the references of a refused delete and names each place once", () => {
        const refs: AdminPostReference[] = [
            { surface: "post_draft", post_id: 4, page_id: null, page_key: null, section_id: null, label: { fa: "نوشتهٔ دیگر" } },
            {
                surface: "post_published",
                post_id: 4,
                page_id: null,
                page_key: null,
                section_id: null,
                label: { fa: "نوشتهٔ دیگر" },
            },
            {
                surface: "design_published",
                post_id: null,
                page_id: null,
                page_key: "footer",
                section_id: "s",
                label: { fa: "طراحی فروشگاه" },
            },
        ];
        const error = apiError([{ code: "E_POST_REFERENCED", references: refs }], 409);
        expect(referencesFromError(error)).toEqual(refs);
        expect(referencesFromError(apiError([{ code: "E_POST_NOT_TRASHED" }], 409))).toBeNull();
        expect(referencePlaces(refs, "fa")).toEqual(["نوشتهٔ دیگر", "طراحی فروشگاه"]);
    });
});

describe("restoresLive", () => {
    const at = "2026-11-01T00:00:00.000Z";
    it.each([
        ["a trashed post that was live", { deleted_at: at, visible: true, published_at: at }, true],
        ["a trashed post that was hidden", { deleted_at: at, visible: false, published_at: at }, false],
        ["a trashed post never published", { deleted_at: at, visible: true, published_at: null }, false],
        ["a post not in the trash", { deleted_at: null, visible: true, published_at: at }, false],
    ] as const)("%s → %s", (_label, row, expected) => {
        expect(restoresLive(row)).toBe(expected);
    });
});

describe("isLivePost", () => {
    const at = "2026-11-01T00:00:00.000Z";
    it.each([
        ["a live post", { deleted_at: null, visible: true, published_at: at }, true],
        ["a hidden post", { deleted_at: null, visible: false, published_at: at }, false],
        ["a draft never published", { deleted_at: null, visible: true, published_at: null }, false],
        ["a trashed post", { deleted_at: at, visible: true, published_at: at }, false],
    ] as const)("%s → %s", (_label, row, expected) => {
        expect(isLivePost(row)).toBe(expected);
    });
});
