import { test } from "@japa/runner";
import { readdirSync, readFileSync } from "node:fs";

import { isPlatformHost, isPlatformManagedDomain } from "#services/platform/domain_suffixes";
import { isAllDigitSlug, isReservedSlug, RESERVED_SLUGS } from "#services/platform/reserved_slugs";
import { evaluateSignupSlug } from "#services/platform/signup_slug_policy";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";
import env from "#start/env";
import { createTenantValidator } from "#validators/platform/tenant_validator";

const DEPLOY = new URL("../../../../../deploy/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, DEPLOY), "utf8");

/** The format `TenantProvisioningService` and the console validator enforce. */
const SLUG_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Every leading label of a host under the platform apex, as the deploy files spell it:
 * `api.{$RAAYTI_DOMAIN}` (Caddyfile), `errors.${RAAYTI_DOMAIN}` (compose), `*.admin.{…}` → `admin`.
 */
function platformLabels(text: string): string[] {
    const labels = new Set<string>();
    for (const match of text.matchAll(/(?:^|[\s,/"'=]|:-)((?:\*\.)?(?:[a-z0-9-]+\.)+)[{$]+\{?RAAYTI_(?:SHOP_)?DOMAIN/gm)) {
        const parts = match[1]!.split(".").filter((part) => part !== "" && part !== "*");
        if (parts.length > 0) labels.add(parts[0]!);
    }
    return [...labels];
}

test.group("Reserved slugs", () => {
    test("the Caddyfile's shop-wildcard guard lists exactly RESERVED_SLUGS", ({ assert }) => {
        const guard = read("caddy/Caddyfile").match(/@platform_label header_regexp platform_label Host \(\?i\)\^\(\?:([^)]+)\)/);
        assert.isNotNull(guard, "the @platform_label guard is missing from deploy/caddy/Caddyfile");
        assert.sameMembers(guard![1]!.split("|"), [...RESERVED_SLUGS]);
    });

    test("every platform host label in the deploy files is reserved", ({ assert }) => {
        const sites = readdirSync(new URL("caddy/sites/", DEPLOY)).map((name) => read(`caddy/sites/${name}`));
        const sources = [read("caddy/Caddyfile"), read("compose.yaml"), ...sites];
        const labels = sources.flatMap(platformLabels);
        for (const expected of ["api", "console", "admin", "www", "media", "errors", "status", "mail"]) {
            assert.include(labels, expected, `the scan found no ${expected}.<domain> host — did the deploy files change shape?`);
        }
        const unreserved = labels.filter((label) => !RESERVED_SLUGS.has(label));
        assert.deepEqual(unreserved, [], `platform labels missing from RESERVED_SLUGS: ${unreserved.join(", ")}`);
    });

    test("the owner's keywords are reserved", ({ assert }) => {
        const required =
            "mail smtp imap pop pop3 mx webmail email autodiscover autoconfig postmaster abuse hostmaster noreply no-reply ns ns1 ns2 ns3 dns " +
            "staging stage dev develop test testing qa beta alpha preview sandbox demo local prod production " +
            "status uptime monitor metrics grafana prometheus glitchtip errors logs search storage s3 minio media cdn static assets files img images registry git vpn proxy gateway edge webhook webhooks callback ws " +
            "raayti root account accounts my id sso oauth signin signup register checkout pay payment payments invoice help support docs blog news about legal terms privacy careers jobs partners affiliate marketing ads security trust";
        const missing = required.split(" ").filter((label) => !isReservedSlug(label));
        assert.deepEqual(missing, []);
    });

    test("every reserved label is itself a well-formed slug (or it would never be checked)", ({ assert }) => {
        assert.deepEqual(
            [...RESERVED_SLUGS].filter((label) => !SLUG_FORMAT.test(label)),
            [],
        );
    });

    test("DNS underscore and punycode names are refused by the slug format alone", ({ assert }) => {
        for (const name of ["_dmarc", "_domainkey", "_acme-challenge", "xn--mgbaa", "a..b", "-mail", "mail-"]) {
            assert.isFalse(SLUG_FORMAT.test(name), name);
        }
    });

    test("isReservedSlug ignores case and whitespace", ({ assert }) => {
        assert.isTrue(isReservedSlug(" Mail "));
        assert.isTrue(isReservedSlug("STAGING"));
        assert.isFalse(isReservedSlug("aurora"));
        assert.isFalse(isReservedSlug("demo-shop"));
    });

    test("the admin host's first path segments are reserved, every shared locale code included", ({ assert }) => {
        const registry = readFileSync(new URL("../../../../../packages/shared/src/i18n.ts", import.meta.url), "utf8");
        const declared = registry.match(/export const locales = \[([^\]]+)\]/);
        assert.isNotNull(declared, "packages/shared/src/i18n.ts no longer declares `locales` as a literal list");
        const locales = [...declared![1]!.matchAll(/"([a-z-]+)"/g)].map((match) => match[1]!);
        assert.isAbove(locales.length, 0);
        const segments = [
            ...locales,
            "login",
            "logout",
            "forgot-password",
            "reset-password",
            "invite",
            "shops",
            "account",
            "api",
            "dev",
        ];
        assert.deepEqual(
            segments.filter((segment) => !isReservedSlug(segment)),
            [],
        );
    });

    test("all-digit slugs are refused by provisioning, the console validator and signup", async ({ assert }) => {
        assert.isTrue(isAllDigitSlug("42"));
        assert.isFalse(isAllDigitSlug("shop42"));
        assert.equal(evaluateSignupSlug("123").reason, "invalid");
        assert.equal(evaluateSignupSlug("۱۲۳").reason, "invalid");
        assert.isNull(evaluateSignupSlug("gol-123").reason);
        await assert.rejects(
            () => createTenantValidator.validate({ slug: "42", name: "x", plan_key: "starter", currency_code: "IRR" }),
            /regex|format|validation/i,
        );
        await assert.rejects(
            () =>
                new TenantProvisioningService().provision({
                    slug: "4242",
                    name: "x",
                    planKey: "starter",
                    currencyCode: "IRR",
                    ownerEmail: "a@b.c",
                }),
            /invalid|slug/i,
        );
    });

    test("provisioning refuses a reserved slug before touching the database", async ({ assert }) => {
        await assert.rejects(
            () =>
                new TenantProvisioningService().provision({
                    slug: "Mail",
                    name: "x",
                    planKey: "starter",
                    currencyCode: "IRR",
                    ownerEmail: "a@b.c",
                }),
            /reserved/,
        );
    });
});

const KEYS = ["SHOP_DOMAIN_SUFFIX", "ADMIN_DOMAIN_SUFFIX"] as const;

test.group("Platform hosts", (group) => {
    const saved: Record<string, string | undefined> = {};
    group.each.setup(() => {
        for (const key of KEYS) saved[key] = env.get(key);
    });
    group.each.teardown(() => {
        for (const key of KEYS) env.set(key, saved[key] ?? "");
    });

    test("single domain: {host} → platform {expected}")
        .with([
            { host: "api.raayti.com", expected: true },
            { host: "console.raayti.com", expected: true },
            { host: "admin.raayti.com", expected: true },
            { host: "www.raayti.com", expected: true },
            { host: "mail.raayti.com:443", expected: true },
            { host: "raayti.com", expected: true },
            { host: "aurora.admin.raayti.com", expected: true },
            { host: "demo-shop.staging.raayti.com", expected: true },
            { host: "aurora.raayti.com", expected: false },
            { host: "Aurora.Raayti.com.", expected: false },
            { host: "shop.example.ir", expected: false },
        ])
        .run(({ assert }, { host, expected }) => {
            env.set("SHOP_DOMAIN_SUFFIX", "raayti.com");
            env.set("ADMIN_DOMAIN_SUFFIX", "admin.raayti.com");
            assert.strictEqual(isPlatformHost(host), expected);
        });

    test("staging single domain: {host} → platform {expected}")
        .with([
            { host: "api.staging.raayti.com", expected: true },
            { host: "admin.staging.raayti.com", expected: true },
            { host: "aurora.admin.staging.raayti.com", expected: true },
            { host: "staging.raayti.com", expected: true },
            { host: "aurora.staging.raayti.com", expected: false },
        ])
        .run(({ assert }, { host, expected }) => {
            env.set("SHOP_DOMAIN_SUFFIX", "staging.raayti.com");
            env.set("ADMIN_DOMAIN_SUFFIX", "admin.staging.raayti.com");
            assert.strictEqual(isPlatformHost(host), expected);
        });

    test("two domains: {host} → platform {expected}")
        .with([
            { host: "api.raayti.ir", expected: true },
            { host: "raayti.ir", expected: true },
            { host: "anything.raayti.ir", expected: true },
            { host: "raayti-shops.com", expected: true },
            { host: "mail.raayti-shops.com", expected: true },
            { host: "aurora.raayti-shops.com", expected: false },
        ])
        .run(({ assert }, { host, expected }) => {
            env.set("SHOP_DOMAIN_SUFFIX", "raayti-shops.com");
            env.set("ADMIN_DOMAIN_SUFFIX", "admin.raayti.ir");
            assert.strictEqual(isPlatformHost(host), expected);
        });

    test("custom domains may not sit on either apex", ({ assert }) => {
        env.set("SHOP_DOMAIN_SUFFIX", "raayti.com");
        env.set("ADMIN_DOMAIN_SUFFIX", "admin.raayti.com");
        assert.isTrue(isPlatformManagedDomain("aurora.raayti.com"));
        assert.isTrue(isPlatformManagedDomain("raayti.com"));
        assert.isFalse(isPlatformManagedDomain("notraayti.com"));
        assert.isFalse(isPlatformManagedDomain("shop.example.ir"));
    });
});
