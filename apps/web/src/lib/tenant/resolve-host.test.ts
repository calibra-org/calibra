import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

const ROOT = "shops.calibra.app";

describe("resolveHost", () => {
    it("resolves a shop subdomain under the root, ignoring port and case", () => {
        assert.deepEqual(resolveHost("Aurora.Shops.Calibra.App:443", ROOT), { kind: "subdomain", slug: "aurora" });
    });

    it("resolves the spin's per-shop Caddy host", () => {
        assert.deepEqual(resolveHost("aurora.web.local.calibra.localhost:13143", ROOT), { kind: "subdomain", slug: "aurora" });
    });

    it("treats the spin's bare web apex and infra hosts as platform", () => {
        assert.deepEqual(resolveHost("web.local.calibra.localhost:13143", ROOT), { kind: "platform" });
        assert.deepEqual(resolveHost("api.local.calibra.localhost", ROOT), { kind: "platform" });
    });

    it("treats loopback and the root apex as platform", () => {
        for (const host of ["localhost:3000", "127.0.0.1", "shops.calibra.app", null, ""]) {
            assert.deepEqual(resolveHost(host, ROOT), { kind: "platform" });
        }
    });

    it("rejects a multi-label or malformed slug", () => {
        assert.deepEqual(resolveHost("a.b.shops.calibra.app", ROOT), { kind: "platform" });
        assert.deepEqual(resolveHost("-bad.shops.calibra.app", ROOT), { kind: "platform" });
    });

    it("hands any other host to the API as a custom domain", () => {
        assert.deepEqual(resolveHost("www.acme.ir", ROOT), { kind: "custom", domain: "www.acme.ir" });
    });

    it("maps a dev root under localhost", () => {
        assert.deepEqual(resolveHost("mehr.shops.localhost:3000", "shops.localhost"), { kind: "subdomain", slug: "mehr" });
    });
});

describe("tenantRefFor", () => {
    it("returns the slug, the domain, or null", () => {
        assert.equal(tenantRefFor({ kind: "subdomain", slug: "aurora" }), "aurora");
        assert.equal(tenantRefFor({ kind: "custom", domain: "acme.ir" }), "acme.ir");
        assert.equal(tenantRefFor({ kind: "platform" }), null);
    });
});
