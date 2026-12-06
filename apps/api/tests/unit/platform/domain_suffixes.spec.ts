import { test } from "@japa/runner";

import { adminOrigin, adminUrlFor } from "#services/platform/admin_url";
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
        assert.equal(adminDomainSuffix(), "admin.raayti.com");
        assert.equal(platformDomain(), "raayti.com");
        assert.isTrue(sharesPlatformApex());
        assert.equal(shopHostFor("aurora"), "aurora.raayti.com");
        assert.equal(adminUrlFor("aurora"), "https://aurora.admin.raayti.com");
    });

    test("reads the configured suffixes and normalises case and stray dots", ({ assert }) => {
        env.set("SHOP_DOMAIN_SUFFIX", ".Shops.Example.IR.");
        env.set("ADMIN_DOMAIN_SUFFIX", "admin.example.ir");
        assert.equal(shopHostFor("mehr"), "mehr.shops.example.ir");
        assert.equal(adminUrlFor("mehr"), "https://mehr.admin.example.ir");
    });

    test("an explicit ADMIN_URL_TEMPLATE wins over the admin suffix", ({ assert }) => {
        env.set("ADMIN_DOMAIN_SUFFIX", "admin.example.ir");
        env.set("ADMIN_URL_TEMPLATE", "http://{slug}.admin.localhost:13001/");
        assert.equal(adminUrlFor("mehr"), "http://mehr.admin.localhost:13001");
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
        assert.equal(adminOrigin(), "https://admin.raayti.com");
    });
});
