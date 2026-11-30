import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { checkEditorRequest, type EditorRequestFacts, forwardedQuery, matchEditorRoute, publicOriginOf } from "./bff";
import { editorCookie, editorTokenFrom, isSecureRequest } from "./editor-cookie";

const write = (overrides: Partial<EditorRequestFacts> = {}): EditorRequestFacts => ({
    method: "PUT",
    secFetchSite: "same-origin",
    origin: "https://volta.shops.example",
    publicOrigin: "https://volta.shops.example",
    marker: "1",
    contentType: "application/json",
    contentLength: 100,
    ...overrides,
});

describe("editor BFF allowlist", () => {
    test("maps known routes and refuses everything else", () => {
        assert.equal(matchEditorRoute("PUT", "design")?.upstream, "/api/v1/composer/design");
        assert.equal(matchEditorRoute("POST", "versions/42/restore")?.upstream, "/api/v1/composer/versions/42/restore");
        assert.equal(matchEditorRoute("DELETE", "design"), null);
        assert.equal(matchEditorRoute("POST", "sessions"), null);
        assert.equal(matchEditorRoute("GET", "../admin/staff"), null);
        assert.equal(matchEditorRoute("GET", "versions/1/../2"), null);
    });

    test("writes must be same-origin fetches with the marker, the right type and size", () => {
        const route = matchEditorRoute("PUT", "design")!.route;
        assert.deepEqual(checkEditorRequest(route, write()), { ok: true });
        assert.equal(checkEditorRequest(route, write({ marker: null })).ok, false);
        assert.equal(checkEditorRequest(route, write({ secFetchSite: "cross-site" })).ok, false);
        assert.equal(checkEditorRequest(route, write({ secFetchSite: null })).ok, false);
        assert.equal(checkEditorRequest(route, write({ origin: "https://evil.example" })).ok, false);
        assert.equal(checkEditorRequest(route, write({ origin: null })).ok, false);
        assert.deepEqual(checkEditorRequest(route, write({ contentType: "text/plain" })), {
            ok: false,
            status: 415,
            reason: "content-type",
        });
        assert.deepEqual(checkEditorRequest(route, write({ contentLength: 400 * 1024 })), {
            ok: false,
            status: 413,
            reason: "size",
        });
    });

    test("reads need only the marker", () => {
        const route = matchEditorRoute("GET", "design")!.route;
        assert.deepEqual(checkEditorRequest(route, write({ method: "GET", secFetchSite: null, origin: null })), { ok: true });
        assert.equal(checkEditorRequest(route, write({ method: "GET", marker: "0" })).ok, false);
    });

    test("passes only allowlisted query parameters", () => {
        const route = matchEditorRoute("GET", "pickers/collections")!.route;
        assert.equal(forwardedQuery(route, new URLSearchParams("q=shoes&token=x")), "?q=shoes");
        assert.equal(forwardedQuery(matchEditorRoute("GET", "design")!.route, new URLSearchParams("q=1")), "");
    });

    test("derives the public origin from the edge's forwarded headers", () => {
        const headers = new Map([
            ["x-forwarded-host", "volta.web.local.calibra.localhost:13143"],
            ["x-forwarded-proto", "https"],
        ]);
        assert.equal(
            publicOriginOf({ get: (n) => headers.get(n) ?? null }, "http://localhost:3000"),
            "https://volta.web.local.calibra.localhost:13143",
        );
    });
});

describe("editor cookie", () => {
    test("is __Host- prefixed, Strict, httpOnly and Secure over HTTPS; plain in HTTP dev", () => {
        assert.deepEqual(editorCookie(true), {
            name: "__Host-calibra_editor",
            httpOnly: true,
            secure: true,
            sameSite: "strict",
            path: "/",
            maxAge: 3600,
        });
        assert.equal(editorCookie(false).name, "calibra_editor");
        assert.equal(editorCookie(false).secure, false);
        assert.equal(isSecureRequest("https", false), true);
        assert.equal(isSecureRequest(null, true), true);
        assert.equal(isSecureRequest("http", true), false);
    });

    test("reads only a session-shaped token", () => {
        assert.equal(
            editorTokenFrom((n) => (n === "__Host-calibra_editor" ? "ces_abc" : undefined)),
            "ces_abc",
        );
        assert.equal(
            editorTokenFrom(() => "oat_shopper"),
            null,
        );
        assert.equal(
            editorTokenFrom(() => undefined),
            null,
        );
    });
});
