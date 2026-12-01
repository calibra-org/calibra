import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    DRAFT_RENDERS_PER_MINUTE,
    DraftRenderLimiter,
    EDITOR_SCOPE_TTL_SECONDS,
    scopeKey,
    signEditorScope,
    verifyEditorScope,
} from "./editor-scope";

const NOW = 1_796_000_000;
const SECRET = "s".repeat(48);
const TOKEN = `ces_${"a".repeat(40)}`;
const HOST = "electro.shops.calibra.app";

describe("editor scope (security review finding 4: Draft Mode bound to one shop and one editor session)", async () => {
    const key = await scopeKey(SECRET);
    const scope = await signEditorScope({ host: HOST, token: TOKEN, nowSeconds: NOW, key });

    it("verifies for the host and session it was signed for, until it expires", async () => {
        assert.equal(await verifyEditorScope(scope, { host: HOST, token: TOKEN, nowSeconds: NOW + 60, key }), true);
        assert.equal(
            await verifyEditorScope(scope, { host: "ELECTRO.shops.calibra.app", token: TOKEN, nowSeconds: NOW, key }),
            true,
        );
        assert.equal(
            await verifyEditorScope(scope, { host: HOST, token: TOKEN, nowSeconds: NOW + EDITOR_SCOPE_TTL_SECONDS, key }),
            false,
        );
    });

    it("is refused on another shop's host (a merchant's own scope cannot switch another shop's cache off)", async () => {
        assert.equal(
            await verifyEditorScope(scope, { host: "aurora.shops.calibra.app", token: TOKEN, nowSeconds: NOW, key }),
            false,
        );
    });

    it("is refused with any other editor cookie (`ces_x`) or none", async () => {
        assert.equal(await verifyEditorScope(scope, { host: HOST, token: "ces_x", nowSeconds: NOW, key }), false);
        assert.equal(await verifyEditorScope(scope, { host: HOST, token: null, nowSeconds: NOW, key }), false);
    });

    it("is refused under another key, tampered, re-dated or missing", async () => {
        const other = await scopeKey("o".repeat(48));
        assert.equal(await verifyEditorScope(scope, { host: HOST, token: TOKEN, nowSeconds: NOW, key: other }), false);
        const [version, expires, sig] = scope.split(".");
        assert.equal(
            await verifyEditorScope(`${version}.${Number(expires) + 10}.${sig}`, {
                host: HOST,
                token: TOKEN,
                nowSeconds: NOW,
                key,
            }),
            false,
        );
        const flipped = `${version}.${expires}.${sig!.startsWith("A") ? "B" : "A"}${sig!.slice(1)}`;
        assert.equal(await verifyEditorScope(flipped, { host: HOST, token: TOKEN, nowSeconds: NOW, key }), false);
        assert.equal(await verifyEditorScope(null, { host: HOST, token: TOKEN, nowSeconds: NOW, key }), false);
        assert.equal(await verifyEditorScope("garbage", { host: HOST, token: TOKEN, nowSeconds: NOW, key }), false);
    });

    it("refuses an expiry further out than one scope lifetime", async () => {
        const early = await signEditorScope({ host: HOST, token: TOKEN, nowSeconds: NOW + 3600, key });
        assert.equal(await verifyEditorScope(early, { host: HOST, token: TOKEN, nowSeconds: NOW, key }), false);
    });

    it("without a secret, uses one random key per process", async () => {
        const a = await scopeKey(undefined);
        const signed = await signEditorScope({ host: HOST, token: TOKEN, nowSeconds: NOW, key: a });
        assert.equal(
            await verifyEditorScope(signed, { host: HOST, token: TOKEN, nowSeconds: NOW, key: await scopeKey("") }),
            true,
        );
        assert.equal(await verifyEditorScope(signed, { host: HOST, token: TOKEN, nowSeconds: NOW, key }), false);
    });
});

describe("DraftRenderLimiter", () => {
    it("allows the per-minute budget per session, then refuses until the minute turns", () => {
        const limiter = new DraftRenderLimiter();
        for (let i = 0; i < DRAFT_RENDERS_PER_MINUTE; i += 1) assert.equal(limiter.allow("a", 0), true);
        assert.equal(limiter.allow("a", 59_999), false);
        assert.equal(limiter.allow("b", 59_999), true);
        assert.equal(limiter.allow("a", 60_000), true);
    });

    it("stays bounded", () => {
        const limiter = new DraftRenderLimiter(1, 2);
        limiter.allow("a", 0);
        limiter.allow("b", 0);
        limiter.allow("c", 0);
        assert.equal(limiter.allow("a", 1), true);
    });
});
