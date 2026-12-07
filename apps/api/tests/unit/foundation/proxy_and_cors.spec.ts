import { test } from "@japa/runner";

import { assertProductionOrigins, compileOriginMatcher, parseAllowedOrigins } from "#lib/cors_origins";
import { parseTrustProxy } from "#lib/trust_proxy";

test.group("parseTrustProxy", () => {
    test("{raw} → {expected}")
        .with([
            { raw: undefined, expected: undefined },
            { raw: "  ", expected: undefined },
            { raw: "true", expected: true },
            { raw: "FALSE", expected: false },
            { raw: "loopback", expected: "loopback" },
            { raw: " loopback , 172.16.0.0/12 ,, ", expected: "loopback,172.16.0.0/12" },
        ])
        .run(({ assert }, { raw, expected }) => {
            assert.strictEqual(parseTrustProxy(raw), expected);
        });
});

test.group("ALLOWED_ORIGINS", () => {
    test("parses a comma list, dropping blanks and trailing slashes", ({ assert }) => {
        assert.deepEqual(parseAllowedOrigins(" https://a.ir/ ,, https://b.ir"), ["https://a.ir", "https://b.ir"]);
        assert.deepEqual(parseAllowedOrigins(undefined), []);
    });

    test("matches exact origins and single-label wildcards only", ({ assert }) => {
        const allowed = compileOriginMatcher(["https://console.example.ir", "https://*.admin.example.ir"]);
        assert.isTrue(allowed("https://console.example.ir"));
        assert.isTrue(allowed("https://Aurora.admin.example.ir"));
        assert.isFalse(allowed("https://admin.example.ir"));
        assert.isFalse(allowed("https://a.b.admin.example.ir"));
        assert.isFalse(allowed("http://aurora.admin.example.ir"));
        assert.isFalse(allowed("https://aurora.admin.example.ir.evil.com"));
        assert.isFalse(allowed("https://consoleXexample.ir"));
    });

    test("the deployed list (deploy/compose.yaml) admits the one admin host and drops the old per-shop admin hosts", ({
        assert,
    }) => {
        const split = compileOriginMatcher(
            parseAllowedOrigins("https://console.raayti.com,https://admin.raayti.com,https://*.raayti-shops.com"),
        );
        assert.isTrue(split("https://admin.raayti.com"));
        assert.isTrue(split("https://aurora.raayti-shops.com"));
        assert.isFalse(split("https://aurora.admin.raayti.com"));
        assert.isFalse(split("https://admin.raayti-shops.com.evil.com"));
        const oneApex = compileOriginMatcher(
            parseAllowedOrigins("https://console.raayti.com,https://admin.raayti.com,https://*.raayti.com"),
        );
        assert.isTrue(oneApex("https://admin.raayti.com"));
        assert.isFalse(oneApex("https://aurora.admin.raayti.com"));
    });

    test("production refuses an empty or bare-wildcard allowlist", ({ assert }) => {
        assert.throws(() => assertProductionOrigins([], true), /ALLOWED_ORIGINS must be set in production/);
        assert.throws(() => assertProductionOrigins(["*"], true), /bare/);
        assert.doesNotThrow(() => assertProductionOrigins([], false));
        assert.doesNotThrow(() => assertProductionOrigins(["https://console.example.ir"], true));
    });
});
