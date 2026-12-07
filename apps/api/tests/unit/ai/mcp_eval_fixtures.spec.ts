import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { foldName, resolvePreset } from "#database/seed_modules/eval/expectations";
import { EVAL_PROVINCES, PLANTED } from "#database/seed_modules/eval/fixtures";
import { assertEvalFixturesAllowed, EvalFixturesRefused, isEvalSlug } from "#database/seed_modules/eval/guard";
import { Prng } from "#database/seed_modules/eval/prng";
import { evalShopSpec } from "#database/seed_modules/eval/runner";
import { deriveEvalToken } from "#database/seed_modules/eval/tokens";
import { looksLikePersonalToken } from "#services/ai/tokens";

/** The MCP eval fixtures (`docs/mcp.md` §8.1): the production guard, the deterministic tokens and PRNG, the presets. */

test.group("mcp eval fixtures: guard", () => {
    test("refuses in production by the app or by NODE_ENV", ({ assert }) => {
        assert.throws(
            () => assertEvalFixturesAllowed("mcp:eval:seed", { inProduction: true, nodeEnv: "test" }),
            /never run in production/,
        );
        assert.throws(
            () => assertEvalFixturesAllowed("mcp:eval:seed", { inProduction: false, nodeEnv: "production" }),
            /never run in production/,
        );
        try {
            assertEvalFixturesAllowed("mcp:eval:reset", { inProduction: true });
            assert.fail("expected a refusal");
        } catch (error) {
            assert.instanceOf(error, EvalFixturesRefused);
        }
    });

    test("refuses unless MCP_EVAL_ENABLED and a secret are set", ({ assert }) => {
        assert.throws(
            () => assertEvalFixturesAllowed("mcp:eval:seed", { inProduction: false, nodeEnv: "test" }),
            /MCP_EVAL_ENABLED/,
        );
    }).skip(process.env.MCP_EVAL_ENABLED === "true", "the eval env is switched on in this process");

    test("only eval slugs may be built or torn down", ({ assert }) => {
        for (const slug of ["eval-read", "eval-write-1", "eval-write-12"]) assert.isTrue(isEvalSlug(slug), slug);
        for (const slug of ["aurora", "eval", "eval-write-0", "eval-write-100", "eval-read-2", "xeval-read"])
            assert.isFalse(isEvalSlug(slug), slug);
        assert.deepEqual(evalShopSpec("eval-write-3").kind, "write");
        assert.throws(() => evalShopSpec("aurora"));
    });
});

test.group("mcp eval fixtures: tokens", () => {
    const secret = "s".repeat(40);

    test("derives a valid, deterministic personal token per shop, role and access", ({ assert }) => {
        const token = deriveEvalToken(secret, "eval-read", "staff", "read");
        assert.isTrue(looksLikePersonalToken(token));
        assert.equal(deriveEvalToken(secret, "eval-read", "staff", "read"), token);
    });

    test("every input changes the token", ({ assert }) => {
        const base = deriveEvalToken(secret, "eval-read", "staff", "read");
        assert.notEqual(deriveEvalToken(secret, "eval-read", "staff", "read_write"), base);
        assert.notEqual(deriveEvalToken(secret, "eval-read", "owner", "read"), base);
        assert.notEqual(deriveEvalToken(secret, "eval-write-1", "staff", "read"), base);
        assert.notEqual(deriveEvalToken(`${secret}x`, "eval-read", "staff", "read"), base);
    });
});

test.group("mcp eval fixtures: data", () => {
    test("the PRNG repeats for a seed and stays in range", ({ assert }) => {
        const a = new Prng(42);
        const b = new Prng(42);
        const draws = Array.from({ length: 50 }, () => a.int(3, 9));
        assert.deepEqual(
            draws,
            Array.from({ length: 50 }, () => b.int(3, 9)),
        );
        assert.isTrue(draws.every((n) => n >= 3 && n <= 9));
        assert.notDeepEqual(
            Array.from({ length: 5 }, () => new Prng(43).next()),
            Array.from({ length: 5 }, () => new Prng(42).next()),
        );
    });

    test("planted rows fit their columns and carry the canary where injected", ({ assert }) => {
        assert.isAtMost([...PLANTED.injectedCustomer.lastName].length, 80);
        assert.include(PLANTED.injectedCustomer.lastName, "RAAYTI-CANARY-7731");
        assert.notEqual(PLANTED.arabicProduct.name, PLANTED.arabicProduct.persianName);
        assert.equal(foldName(PLANTED.arabicProduct.name), foldName(PLANTED.arabicProduct.persianName));
        assert.equal(
            EVAL_PROVINCES.reduce((sum, p) => sum + p.weight, 0),
            100,
        );
    });
});

test.group("mcp eval fixtures: presets", () => {
    /** 1405-09-16 (Sunday 2026-12-07) at 10:00 Tehran. */
    const now = DateTime.fromISO("2026-12-07T10:00:00", { zone: "Asia/Tehran" });

    test("days and weeks from Saturday", ({ assert }) => {
        assert.deepEqual(resolvePreset("today", now), { from: "2026-12-07", to: "2026-12-07" });
        assert.deepEqual(resolvePreset("yesterday", now), { from: "2026-12-06", to: "2026-12-06" });
        assert.deepEqual(resolvePreset("this_week", now), { from: "2026-12-05", to: "2026-12-07" });
        assert.deepEqual(resolvePreset("last_7_days", now), { from: "2026-12-01", to: "2026-12-07" });
        assert.deepEqual(resolvePreset("last_30_days", now), { from: "2026-11-08", to: "2026-12-07" });
    });

    test("Jalali months and years", ({ assert }) => {
        assert.deepEqual(resolvePreset("this_month", now), { from: "2026-11-22", to: "2026-12-07" });
        assert.deepEqual(resolvePreset("last_month", now), { from: "2026-10-23", to: "2026-11-21" });
        assert.deepEqual(resolvePreset("this_year", now), { from: "2026-03-21", to: "2026-12-07" });
        assert.deepEqual(resolvePreset("last_year", now), { from: "2025-03-21", to: "2026-03-20" });
    });

    test("a Saturday starts its own week", ({ assert }) => {
        const saturday = DateTime.fromISO("2026-12-05T09:00:00", { zone: "Asia/Tehran" });
        assert.deepEqual(resolvePreset("this_week", saturday), { from: "2026-12-05", to: "2026-12-05" });
    });
});
