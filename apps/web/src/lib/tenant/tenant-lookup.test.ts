import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { StorefrontTenant } from "./current-tenant";
import {
    cachedTenant,
    clearTenantLookup,
    forgetTenantSlug,
    MAX_ENTRIES,
    MISS_TTL_MS,
    OK_TTL_MS,
    pausedShopFrom503,
    rememberTenant,
} from "./tenant-lookup";

const shop = (slug: string) => ({ status: "ok", tenant: { slug } as StorefrontTenant }) as const;

describe("tenant lookup cache", () => {
    beforeEach(() => {
        clearTenantLookup();
        delete (globalThis as { __raaytiCacheLedger?: unknown }).__raaytiCacheLedger;
    });

    test("an active shop is reused for a minute, a miss for ten seconds", () => {
        rememberTenant("electro", shop("electro"), 0);
        rememberTenant("nope", { status: "not-found" }, 0);
        assert.deepEqual(cachedTenant("electro", OK_TTL_MS), shop("electro"));
        assert.equal(cachedTenant("nope", MISS_TTL_MS + 1), undefined);
        assert.equal(cachedTenant("electro", OK_TTL_MS + 1), undefined);
    });

    test("forgetting a slug drops its subdomain and custom-domain refs, not other shops", () => {
        rememberTenant("electro", shop("electro"), 0);
        rememberTenant("shop.example.com", shop("electro"), 0);
        rememberTenant("aurora", shop("aurora"), 0);
        forgetTenantSlug("electro");
        assert.equal(cachedTenant("electro", 1), undefined);
        assert.equal(cachedTenant("shop.example.com", 1), undefined);
        assert.deepEqual(cachedTenant("aurora", 1), shop("aurora"));
    });

    test("a bust of the shop in the shared ledger (another replica's webhook) is a miss", () => {
        rememberTenant("electro", shop("electro"), 100);
        (globalThis as { __raaytiCacheLedger?: unknown }).__raaytiCacheLedger = {
            expiredAt: (tags: string[]) => (tags.includes("t:electro") ? 150 : 0),
        };
        assert.equal(cachedTenant("electro", 200), undefined);
    });

    test("the cache is bounded", () => {
        for (let i = 0; i <= MAX_ENTRIES; i += 1) rememberTenant(`ref-${i}`, { status: "not-found" }, 0);
        assert.equal(cachedTenant("ref-0", 1), undefined);
        assert.deepEqual(cachedTenant(`ref-${MAX_ENTRIES}`, 1), { status: "not-found" });
    });
});

describe("pausedShopFrom503", () => {
    const body = (extra: Record<string, unknown>) => ({ errors: [{ code: "E_TENANT_UNAVAILABLE", ...extra }] });

    test("a maintenance 503 carries the shop's name, logo and message", () => {
        assert.deepEqual(
            pausedShopFrom503(
                body({
                    reason: "maintenance",
                    name: "گل‌فروشی",
                    logo_url: "https://cdn.example/logo.svg",
                    maintenance_message: "به‌زودی",
                }),
            ),
            { paused: { name: "گل‌فروشی", logoUrl: "https://cdn.example/logo.svg", message: "به‌زودی" } },
        );
    });

    test("a suspended shop, a nameless body or junk stays anonymous", () => {
        assert.deepEqual(pausedShopFrom503(body({ reason: "suspended", name: "x" })), {});
        assert.deepEqual(pausedShopFrom503(body({ reason: "maintenance" })), {});
        assert.deepEqual(pausedShopFrom503(null), {});
        assert.deepEqual(pausedShopFrom503("nope"), {});
    });

    test("a logo that isn't http(s) is dropped", () => {
        assert.deepEqual(pausedShopFrom503(body({ reason: "maintenance", name: "x", logo_url: "javascript:alert(1)" })), {
            paused: { name: "x", logoUrl: null, message: null },
        });
    });
});
