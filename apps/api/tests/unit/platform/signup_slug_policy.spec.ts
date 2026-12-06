import { test } from "@japa/runner";

import { ledgerFields, SIGNUP_LEDGER_PHONE_MAX, SIGNUP_LEDGER_SLUG_MAX } from "#models/signup";
import { parseTestPhones, signupConfig } from "#services/platform/signup_config";
import {
    BLOCKED_SIGNUP_SLUGS,
    checkSignupSlug,
    evaluateSignupSlug,
    normalizeSignupSlug,
    SIGNUP_SLUG_MAX,
    suggestionCandidates,
    type TakenLookup,
} from "#services/platform/signup_slug_policy";
import env from "#start/env";

/**
 * The self-serve slug rules (PLAN P8.3, 05 §3.2 E2) and the closed-by-default signup settings. The
 * database lookup is injected, so every case here is pure.
 */
const none: TakenLookup = async () => new Set();
const takenSet =
    (...slugs: string[]): TakenLookup =>
    async (asked) =>
        new Set(asked.filter((slug) => slugs.includes(slug)));

test.group("Signup slug policy: normalisation", () => {
    test("normalises {raw} to {slug}")
        .with([
            { raw: "  Gol-Shop ", slug: "gol-shop" },
            { raw: "gol shop", slug: "gol-shop" },
            { raw: "gol_shop", slug: "gol-shop" },
            { raw: "gol.shop", slug: "gol-shop" },
            { raw: "gol -- _ shop", slug: "gol-shop" },
            { raw: "-gol-", slug: "gol" },
            { raw: "gol۱۲", slug: "gol12" },
            { raw: "gol٣", slug: "gol3" },
        ])
        .run(({ assert }, { raw, slug }) => {
            assert.equal(normalizeSignupSlug(raw), slug);
        });
});

test.group("Signup slug policy: rules", () => {
    test("{raw} → {reason}")
        .with([
            { raw: "bahar", reason: null },
            { raw: "gol-e-sorkh", reason: null },
            { raw: "abc", reason: null },
            { raw: "a".repeat(SIGNUP_SLUG_MAX), reason: null },
            { raw: "ab", reason: "too_short" },
            { raw: "a".repeat(SIGNUP_SLUG_MAX + 1), reason: "too_long" },
            { raw: "گل‌فروشی", reason: "invalid" },
            { raw: "gol!", reason: "invalid" },
            { raw: "", reason: "invalid" },
            { raw: "admin", reason: "reserved" },
            { raw: "signup", reason: "reserved" },
            { raw: "digikala", reason: "blocked" },
            { raw: "digikala-shop", reason: "blocked" },
            { raw: "digikalashop", reason: "blocked" },
            { raw: "my-zarinpal", reason: "blocked" },
            { raw: "mellat-bank", reason: "blocked" },
            { raw: "banktejarat", reason: "blocked" },
            { raw: "gov", reason: "blocked" },
            { raw: "raayti", reason: "reserved" },
            { raw: "raayti-shop", reason: "blocked" },
            { raw: "xn--mgbh0fb", reason: "blocked" },
            { raw: "XN--abc", reason: "blocked" },
            { raw: "gol1234", reason: "blocked" },
            { raw: "09121234567", reason: "invalid" },
            { raw: "shop-09121234567", reason: "blocked" },
            { raw: "shop-۱۴۰۳", reason: "blocked" },
            { raw: "gol123", reason: null },
            { raw: "sepahan", reason: null },
            { raw: "tejarat-gol", reason: null },
            { raw: "samane", reason: null },
        ])
        .run(({ assert }, { raw, reason }) => {
            assert.equal(evaluateSignupSlug(raw, []).reason, reason);
        });

    test("SIGNUP_BLOCKED_SLUGS extras block as a whole label or a dash-separated part", ({ assert }) => {
        assert.equal(evaluateSignupSlug("acme", ["acme"]).reason, "blocked");
        assert.equal(evaluateSignupSlug("acme-store", ["acme"]).reason, "blocked");
        assert.isNull(evaluateSignupSlug("acme", []).reason);
    });

    test("the blocked list is lowercase DNS labels with no duplicates", ({ assert }) => {
        for (const entry of BLOCKED_SIGNUP_SLUGS) assert.match(entry, /^[a-z0-9]+$/, entry);
        assert.equal(new Set(BLOCKED_SIGNUP_SLUGS).size, BLOCKED_SIGNUP_SLUGS.length);
    });
});

test.group("Signup slug policy: availability and suggestions", () => {
    test("an available slug answers available with no suggestions", async ({ assert }) => {
        const result = await checkSignupSlug(" Bahar ", { extraBlocked: [], takenAmong: none });
        assert.deepEqual(result, { slug: "bahar", available: true, reason: null, suggestions: [] });
    });

    test("a taken slug answers taken with three free suggestions, skipping taken ones", async ({ assert }) => {
        const result = await checkSignupSlug("bahar", { extraBlocked: [], takenAmong: takenSet("bahar", "bahar-shop") });
        assert.isFalse(result.available);
        assert.equal(result.reason, "taken");
        assert.deepEqual(result.suggestions, ["bahar-store", "bahar-online", "bahar-1"]);
    });

    test("a rule violation wins over taken and still suggests", async ({ assert }) => {
        const result = await checkSignupSlug("shop", { extraBlocked: [], takenAmong: takenSet("shop") });
        assert.equal(result.reason, "reserved");
        assert.lengthOf(result.suggestions, 3);
    });

    test("a too-short slug gets suggestions that are long enough", async ({ assert }) => {
        const result = await checkSignupSlug("ab", { extraBlocked: [], takenAmong: none });
        assert.equal(result.reason, "too_short");
        assert.deepEqual(result.suggestions, ["ab-shop", "ab-store", "ab-online"]);
    });

    test("a too-long slug gets suggestions cut to fit, without a dangling dash", async ({ assert }) => {
        const long = `${"a".repeat(24)}-bbbbbbbbbb`;
        const result = await checkSignupSlug(long, { extraBlocked: [], takenAmong: none });
        assert.equal(result.reason, "too_long");
        assert.isNotEmpty(result.suggestions);
        for (const suggestion of result.suggestions) {
            assert.isAtMost(suggestion.length, SIGNUP_SLUG_MAX);
            assert.notMatch(suggestion, /--/);
        }
    });

    test("every suggestion passes every rule", async ({ assert }) => {
        for (const raw of ["bahar", "ab", "shop", "a".repeat(40), "gol-e-sorkh-baharestan-tehran"]) {
            const result = await checkSignupSlug(raw, { extraBlocked: [], takenAmong: none });
            for (const suggestion of result.suggestions) {
                assert.isNull(evaluateSignupSlug(suggestion, []).reason, `${raw} → ${suggestion}`);
            }
        }
    });

    test("a blocked brand gets no suggestions (every variant is blocked too)", async ({ assert }) => {
        const result = await checkSignupSlug("digikala", { extraBlocked: [], takenAmong: none });
        assert.equal(result.reason, "blocked");
        assert.deepEqual(result.suggestions, []);
    });

    test("a slug with Persian letters gets no suggestions", async ({ assert }) => {
        assert.deepEqual(suggestionCandidates("گل"), []);
        const result = await checkSignupSlug("گل", { extraBlocked: [], takenAmong: none });
        assert.equal(result.reason, "invalid");
        assert.deepEqual(result.suggestions, []);
    });

    test("the slug and all candidates go to the database in one lookup", async ({ assert }) => {
        const calls: string[][] = [];
        await checkSignupSlug("bahar", {
            extraBlocked: [],
            takenAmong: async (slugs) => {
                calls.push(slugs);
                return new Set();
            },
        });
        assert.lengthOf(calls, 1);
        assert.equal(calls[0][0], "bahar");
        assert.includeMembers(calls[0], ["bahar-shop", "bahar-store"]);
    });
});

test.group("Signup settings", (group) => {
    const keys = [
        "SIGNUP_MODE",
        "SIGNUP_TRIAL_DAYS",
        "ACCOUNT_MAX_SHOPS",
        "ACCOUNT_SHOP_COOLDOWN_DAYS",
        "SIGNUP_SMS_HOURLY_CAP",
        "SIGNUP_BLOCKED_SLUGS",
        "SIGNUP_TEST_PHONES",
        "RAAYTI_ENV",
    ] as const;
    /** `env.set` mirrors into `process.env`, where `undefined` would become the string "undefined". */
    const set = (key: (typeof keys)[number], value: unknown) => {
        env.set(key, value as never);
        if (value === undefined) delete process.env[key];
    };

    group.each.setup(() => {
        const saved = keys.map((key) => [key, env.get(key)] as const);
        for (const key of keys) set(key, undefined);
        return () => {
            for (const [key, value] of saved) set(key, value);
        };
    });

    test("unset env means closed signup with the owner-fallback numbers", ({ assert }) => {
        const config = signupConfig();
        assert.equal(config.mode, "closed");
        assert.equal(config.trialDays, 14);
        assert.equal(config.accountMaxShops, 5);
        assert.equal(config.accountShopCooldownDays, 30);
        assert.equal(config.smsHourlyCap, 300);
        assert.deepEqual(config.extraBlockedSlugs, []);
        assert.equal(config.testPhones.size, 0);
    });

    test("SIGNUP_MODE and the numbers are read from env", ({ assert }) => {
        set("SIGNUP_MODE", "review");
        set("SIGNUP_TRIAL_DAYS", 7);
        set("ACCOUNT_MAX_SHOPS", 1);
        set("ACCOUNT_SHOP_COOLDOWN_DAYS", 0);
        set("SIGNUP_BLOCKED_SLUGS", " Acme , ,globex");
        const config = signupConfig();
        assert.equal(config.mode, "review");
        assert.equal(config.trialDays, 7);
        assert.equal(config.accountMaxShops, 1);
        assert.equal(config.accountShopCooldownDays, 0);
        assert.deepEqual(config.extraBlockedSlugs, ["acme", "globex"]);
    });

    test("SIGNUP_TEST_PHONES is ignored unless RAAYTI_ENV is staging", ({ assert }) => {
        set("SIGNUP_TEST_PHONES", "09120000001:11111");
        assert.equal(signupConfig().testPhones.size, 0);
        set("RAAYTI_ENV", "production");
        assert.equal(signupConfig().testPhones.size, 0);
        set("RAAYTI_ENV", "staging");
        assert.equal(signupConfig().testPhones.get("09120000001"), "11111");
    });

    test("test phones parse normalised and drop malformed entries", ({ assert }) => {
        const phones = parseTestPhones("+98 912 000 0002:22222, 02188888888:33333, 09120000003:123, 09120000004");
        assert.deepEqual([...phones], [["09120000002", "22222"]]);
    });
});

test.group("Signup ledger fields", () => {
    test("a too-long slug or a malformed phone is clamped to the ledger columns", ({ assert }) => {
        const slug = "a".repeat(60);
        assert.equal(evaluateSignupSlug(slug).reason, "too_long");
        const fields = ledgerFields({ slug, phone: "+98 912 345 6789 ext 12" });
        assert.lengthOf(fields.slug, SIGNUP_LEDGER_SLUG_MAX);
        assert.isAtMost(fields.phone.length, SIGNUP_LEDGER_PHONE_MAX);
    });

    test("values within the columns pass through unchanged", ({ assert }) => {
        assert.deepEqual(ledgerFields({ slug: "gol-shop", phone: "+989123456789" }), {
            slug: "gol-shop",
            phone: "+989123456789",
        });
    });
});
