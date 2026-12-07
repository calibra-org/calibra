import { test } from "@japa/runner";

import { adminOrigin, adminShopUrl } from "#services/platform/admin_url";
import {
    adminDomainSuffix,
    platformDomain,
    sharesPlatformApex,
    shopDomainSuffix,
    shopHostFor,
} from "#services/platform/domain_suffixes";
import env from "#start/env";

const KEYS = ["SHOP_DOMAIN_SUFFIX", "ADMIN_DOMAIN_SUFFIX", "ADMIN_URL_TEMPLATE", "ADMIN_ORIGIN", "NODE_ENV"] as const;

test.group("Tenant domain suffixes", (group) => {
    const saved: Record<string, string | undefined> = {};

    group.each.setup(() => {
        for (const key of KEYS) {
            saved[key] = env.get(key);
            env.set(key, "");
        }
    });

    group.each.teardown(() => {
        for (const key of KEYS) env.set(key, saved[key] ?? "");
    });

    test("falls back to the single-domain raayti.com layout when unset", ({ assert }) => {
        assert.equal(shopDomainSuffix(), "raayti.com");
        assert.equal(adminDomainSuffix(), "dashboard.raayti.com");
        assert.equal(platformDomain(), "raayti.com");
        assert.isTrue(sharesPlatformApex());
        assert.equal(shopHostFor("aurora"), "aurora.raayti.com");
        env.set("NODE_ENV", "production");
        assert.equal(adminShopUrl("aurora"), "https://dashboard.raayti.com/aurora");
    });

    test("reads the configured suffixes and normalises case and stray dots", ({ assert }) => {
        env.set("SHOP_DOMAIN_SUFFIX", ".Shops.Example.IR.");
        env.set("ADMIN_DOMAIN_SUFFIX", "admin.example.ir");
        assert.equal(shopHostFor("mehr"), "mehr.shops.example.ir");
        assert.equal(adminShopUrl("mehr"), "https://admin.example.ir/mehr");
    });

    test("a shop's admin pages live under the single admin origin", ({ assert }) => {
        env.set("ADMIN_ORIGIN", "https://admin.demo.raayti.localhost:13299/");
        assert.equal(adminShopUrl("aurora"), "https://admin.demo.raayti.localhost:13299/aurora");
        assert.equal(adminShopUrl("aurora", "/orders/12"), "https://admin.demo.raayti.localhost:13299/aurora/orders/12");
        assert.equal(adminShopUrl("aurora", "orders"), "https://admin.demo.raayti.localhost:13299/aurora/orders");
        assert.equal(adminShopUrl("aurora", "?welcome=1"), "https://admin.demo.raayti.localhost:13299/aurora?welcome=1");
    });

    test("an explicit ADMIN_URL_TEMPLATE overrides the shop link, path appended", ({ assert }) => {
        env.set("ADMIN_ORIGIN", "https://admin.example.ir");
        env.set("ADMIN_URL_TEMPLATE", "https://panel.example.ir/shop/{slug}/");
        assert.equal(adminShopUrl("mehr"), "https://panel.example.ir/shop/mehr");
        assert.equal(adminShopUrl("mehr", "/orders/3"), "https://panel.example.ir/shop/mehr/orders/3");
        assert.equal(adminOrigin(), "https://admin.example.ir");
    });

    test("a shop link outside production needs the admin origin like every other link", ({ assert }) => {
        env.set("NODE_ENV", "development");
        assert.throws(() => adminShopUrl("aurora"), /ADMIN_ORIGIN/);
    });

    test("the single admin origin never falls back to the production host outside production", ({ assert }) => {
        for (const mode of ["development", "test"] as const) {
            env.set("NODE_ENV", mode);
            assert.throws(() => adminOrigin(), /ADMIN_ORIGIN/);
        }
        env.set("ADMIN_ORIGIN", "https://admin.demo.raayti.localhost:13299/");
        assert.equal(adminOrigin(), "https://admin.demo.raayti.localhost:13299");
        env.set("ADMIN_ORIGIN", "");
        env.set("ADMIN_DOMAIN_SUFFIX", "admin.example.ir");
        assert.equal(adminOrigin(), "https://admin.example.ir");
        env.set("ADMIN_DOMAIN_SUFFIX", "");
        env.set("NODE_ENV", "production");
        assert.equal(adminOrigin(), "https://dashboard.raayti.com");
    });
});
