import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
    checkEditorRequest,
    clientIpOf,
    type EditorRequestFacts,
    forwardedQuery,
    jsonTooDeep,
    matchEditorRoute,
    PAGE_JSON_LIMIT,
    publicOriginOf,
    readLimited,
} from "./bff";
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

    test("maps the content page routes with both ids and their own limits", () => {
        assert.equal(matchEditorRoute("GET", "pages")?.upstream, "/api/v1/composer/pages");
        assert.equal(matchEditorRoute("POST", "pages")?.route.limit, 2048);
        assert.equal(matchEditorRoute("PUT", "pages/7/design")?.upstream, "/api/v1/composer/pages/7/design");
        assert.equal(matchEditorRoute("PUT", "pages/7/design")?.route.limit, PAGE_JSON_LIMIT);
        assert.equal(PAGE_JSON_LIMIT, 220 * 1024);
        assert.equal(matchEditorRoute("POST", "pages/7/design/discard")?.route.limit, 4096);
        assert.equal(matchEditorRoute("POST", "pages/7/publish")?.route.limit, 4096);
        assert.equal(matchEditorRoute("DELETE", "pages/7/schedule")?.upstream, "/api/v1/composer/pages/7/schedule");
        assert.equal(matchEditorRoute("GET", "pages/7/versions/12")?.upstream, "/api/v1/composer/pages/7/versions/12");
        assert.equal(
            matchEditorRoute("POST", "pages/7/versions/12/restore")?.upstream,
            "/api/v1/composer/pages/7/versions/12/restore",
        );
        assert.deepEqual(matchEditorRoute("GET", "pages/7/versions")?.route.query, ["page", "limit", "sort[]", "filter[]"]);
        assert.equal(matchEditorRoute("PUT", "pages/0/design"), null);
        assert.equal(matchEditorRoute("PUT", "pages/07/design"), null);
        assert.equal(matchEditorRoute("DELETE", "pages/7"), null);
        assert.equal(matchEditorRoute("GET", "pages/7/../../design"), null);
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

    test("derives the public origin from the Host only, never from X-Forwarded-Host", () => {
        const headers = new Map([
            ["host", "volta.web.local.raayti.localhost:13143"],
            ["x-forwarded-host", "evil.com"],
        ]);
        const get = (n: string) => headers.get(n) ?? null;
        assert.equal(publicOriginOf({ get }, true), "https://volta.web.local.raayti.localhost:13143");
        assert.equal(publicOriginOf({ get }, false), "http://volta.web.local.raayti.localhost:13143");
        assert.equal(publicOriginOf({ get: () => null }, true), null);
        assert.equal(publicOriginOf({ get: (n) => (n === "host" ? "evil.com/x" : null) }, true), null);
        const route = matchEditorRoute("POST", "lock")!.route;
        assert.equal(
            checkEditorRequest(route, write({ origin: "https://evil.com", publicOrigin: publicOriginOf({ get }, true) })).ok,
            false,
        );
        assert.equal(checkEditorRequest(route, write({ publicOrigin: null })).ok, false);
    });

    test("refuses JSON nested deeper than a design ever is, ignoring brackets inside strings", () => {
        const encode = (text: string) => new TextEncoder().encode(text);
        assert.equal(jsonTooDeep(encode(JSON.stringify({ a: { b: [{ c: "[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[" }] } }))), false);
        assert.equal(jsonTooDeep(encode("[".repeat(33) + "]".repeat(33))), true);
        assert.equal(jsonTooDeep(encode('{"a":"\\"}')), false);
        assert.equal(jsonTooDeep(encode("[".repeat(20000))), true);
    });

    test("hands the API the edge's X-Real-IP only, never a client X-Forwarded-For", () => {
        const headers = new Map([
            ["x-forwarded-for", "1.2.3.4"],
            ["x-real-ip", "5.6.7.8"],
        ]);
        assert.equal(clientIpOf({ get: (n) => headers.get(n) ?? null }), "5.6.7.8");
        assert.equal(clientIpOf({ get: (n) => (n === "x-forwarded-for" ? "1.2.3.4" : null) }), null);
        assert.equal(clientIpOf({ get: () => "not an ip; drop table" }), null);
    });

    test("reads a streamed body only up to its limit (chunked bodies are never buffered whole)", async () => {
        let pulled = 0;
        const stream = (chunks: number) =>
            new ReadableStream<Uint8Array>({
                pull(controller) {
                    if (pulled >= chunks) return controller.close();
                    pulled += 1;
                    controller.enqueue(new Uint8Array(1024));
                },
            });
        assert.equal((await readLimited(stream(4), 8 * 1024))?.byteLength, 4096);
        pulled = 0;
        assert.equal(await readLimited(stream(100_000), 8 * 1024), null);
        assert.ok(pulled < 20, `read ${pulled} chunks past the limit`);
        assert.equal((await readLimited(null, 10))?.byteLength, 0);
    });
});

describe("editor cookie", () => {
    test("is __Host- prefixed, Strict, httpOnly and Secure over HTTPS; plain in HTTP dev", () => {
        assert.deepEqual(editorCookie(true), {
            name: "__Host-raayti_editor",
            httpOnly: true,
            secure: true,
            sameSite: "strict",
            path: "/",
            maxAge: 3600,
        });
        assert.equal(editorCookie(false).name, "raayti_editor");
        assert.equal(editorCookie(false).secure, false);
        assert.equal(isSecureRequest("https", false, false), true);
        assert.equal(isSecureRequest(null, false, false), false);
        assert.equal(isSecureRequest("http", false, false), false);
    });

    test("a production build is always Secure + __Host-, whatever x-forwarded-proto says", () => {
        assert.equal(isSecureRequest(null, true, false), true);
        assert.equal(isSecureRequest("http", true, false), true);
        assert.equal(editorCookie(isSecureRequest("http", true, false)).name, "__Host-raayti_editor");
        assert.equal(isSecureRequest("http", true, true), false);
        assert.equal(isSecureRequest("https", true, true), true);
    });

    test("reads only a session-shaped token", () => {
        assert.equal(
            editorTokenFrom((n) => (n === "__Host-raayti_editor" ? "ces_abc" : undefined)),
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

    test("a production build ignores a plain-named editor cookie a sibling host could toss", () => {
        const plainOnly = (n: string) => (n === "raayti_editor" ? "ces_tossed" : undefined);
        assert.equal(editorTokenFrom(plainOnly, true, false), null);
        assert.equal(editorTokenFrom(plainOnly, true, true), "ces_tossed");
        assert.equal(editorTokenFrom(plainOnly, false, false), "ces_tossed");
        const both = (n: string) => (n === "__Host-raayti_editor" ? "ces_real" : "ces_tossed");
        assert.equal(editorTokenFrom(both, true, false), "ces_real");
    });
});
