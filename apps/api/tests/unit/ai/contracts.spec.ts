import { test } from "@japa/runner";

import { assertionPayload, signAssertion, verifyAssertion } from "#services/ai/assertion";
import { parseInternalCidr } from "#services/ai/mcp_config";
import { canonicalJson, operationRequestHash } from "#services/ai/plan_hash";
import { AI_BUDGET_DEFAULTS, AI_BUDGET_METRICS, budgetLimitsFor } from "#services/ai/policy_defaults";
import {
    looksLikeHandle,
    looksLikeMcpSecret,
    looksLikePersonalToken,
    mintHandle,
    mintMcpSecret,
    mintPersonalToken,
    PERSONAL_TOKEN_PATTERN,
    personalTokenLastFour,
} from "#services/ai/tokens";
import { ipBucket } from "#services/net/ip_bucket";

const KEY = "k".repeat(48);
const CLAIMS = { gid: 7, tid: 100000, aid: 9, uid: 3, cid: null, tk: "access" as const, tok: 11, rid: "req-1" };

/** The wave-1 contracts of `docs/mcp.md` that later packages build on: token shapes, the grant assertion, plan hashing, limiter keys, budgets. */
test.group("ai / contracts", () => {
    test("personal tokens match the scanner pattern and carry a checksum that catches a typo", ({ assert }) => {
        const token = mintPersonalToken();
        assert.match(token, PERSONAL_TOKEN_PATTERN);
        assert.isTrue(looksLikePersonalToken(token));
        assert.equal(personalTokenLastFour(token), token.slice(-4));
        const body = token.slice("raayti_mpt_".length, -6);
        const flipped = body[0] === "A" ? `B${body.slice(1)}` : `A${body.slice(1)}`;
        assert.isFalse(looksLikePersonalToken(`raayti_mpt_${flipped}${token.slice(-6)}`));
        assert.isFalse(looksLikePersonalToken(token.slice(0, -1)));
        assert.isFalse(looksLikePersonalToken(42));
        assert.notEqual(mintPersonalToken(), token);
    });

    test("secrets and handles keep their prefix and exact shape", ({ assert }) => {
        for (const prefix of ["mac_", "mat_", "mrt_"] as const) {
            const secret = mintMcpSecret(prefix);
            assert.isTrue(looksLikeMcpSecret(secret, prefix));
            assert.isFalse(looksLikeMcpSecret(secret, prefix === "mac_" ? "mat_" : "mac_"));
        }
        for (const prefix of ["mar_", "mpl_", "mcl_"] as const) {
            const handle = mintHandle(prefix);
            assert.isTrue(looksLikeHandle(handle, prefix));
            assert.isFalse(looksLikeHandle(`${handle}x`, prefix));
            assert.isFalse(looksLikeHandle(handle.replace(prefix, "mxx_"), prefix));
        }
        assert.lengthOf(mintHandle("mpl_"), 4 + 22);
        assert.lengthOf(mintHandle("mar_"), 4 + 32);
    });

    test("a grant assertion verifies only with its key, inside its 60-second life", ({ assert }) => {
        const now = 1_800_000_000;
        const raw = signAssertion(KEY, assertionPayload(CLAIMS, now));
        assert.isTrue(raw.startsWith("mga_"));
        const ok = verifyAssertion(KEY, raw, now + 10);
        assert.isTrue(ok.ok);
        if (ok.ok) assert.deepInclude(ok.payload, CLAIMS);
        assert.deepEqual(verifyAssertion("x".repeat(48), raw, now), { ok: false, reason: "bad_mac" });
        assert.deepEqual(verifyAssertion(KEY, raw, now + 60), { ok: false, reason: "expired" });
        assert.deepEqual(verifyAssertion(KEY, raw, now - 6), { ok: false, reason: "not_yet_valid" });
        assert.deepEqual(verifyAssertion(KEY, `${raw}.x`, now), { ok: false, reason: "malformed" });
        assert.deepEqual(verifyAssertion(KEY, "mat_abc", now), { ok: false, reason: "malformed" });
        const long = signAssertion(KEY, { ...assertionPayload(CLAIMS, now), exp: now + 600 });
        assert.deepEqual(verifyAssertion(KEY, long, now), { ok: false, reason: "lifetime" });
    });

    test("an operation's request hash ignores key and query order and nothing else", ({ assert }) => {
        assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: null }] }), canonicalJson({ a: [2, { c: null, d: 3 }], b: 1 }));
        const one = operationRequestHash("PATCH", "/api/v1/admin/products/1", { price: 10, name: "x" });
        assert.equal(one, operationRequestHash("PATCH", "/api/v1/admin/products/1", { name: "x", price: 10 }));
        assert.notEqual(one, operationRequestHash("PATCH", "/api/v1/admin/products/2", { name: "x", price: 10 }));
        assert.notEqual(one, operationRequestHash("PUT", "/api/v1/admin/products/1", { name: "x", price: 10 }));
        assert.notEqual(one, operationRequestHash("PATCH", "/api/v1/admin/products/1", { name: "x", price: 11 }));
        assert.notEqual(one, operationRequestHash("PATCH", "/api/v1/admin/products/1?force=true", { name: "x", price: 10 }));
        assert.equal(one, operationRequestHash("PATCH", "/api/v1/admin/products/1?", { name: "x", price: 10 }));
        assert.equal(
            operationRequestHash("DELETE", "/p?b=2&a=1&ids[]=3&ids[]=4", null),
            operationRequestHash("DELETE", "/p?a=1&ids%5B%5D=3&b=2&ids%5B%5D=4", null),
        );
        assert.notEqual(
            operationRequestHash("DELETE", "/p?ids[]=3&ids[]=4", null),
            operationRequestHash("DELETE", "/p?ids[]=4&ids[]=3", null),
        );
    });

    test("limiter keys group an IPv6 subscriber by its /64 and keep IPv4 as is", ({ assert }) => {
        assert.equal(ipBucket("203.0.113.9"), "203.0.113.9");
        assert.equal(ipBucket("::ffff:203.0.113.9"), "203.0.113.9");
        assert.equal(ipBucket("2001:db8:1:2:aaaa::1"), ipBucket("2001:db8:1:2:ffff:1:2:3"));
        assert.notEqual(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:1:3::1"));
        assert.equal(ipBucket("2001:db8::1"), ipBucket("2001:0db8:0000:0000:9::"));
        assert.equal(ipBucket(undefined), "unknown");
    });

    test("MCP_INTERNAL_CIDR fails closed on a malformed entry and never throws", ({ assert }) => {
        for (const raw of [
            "10.203.2.0/",
            "10.203.2.0/0",
            "10.203.2.0/33",
            "10.203.2.0/-1",
            "10.203.2.0/8x",
            "fd00::/129",
            "nope/24",
        ]) {
            const list = parseInternalCidr(raw);
            assert.isFalse(list.check("198.51.100.7", "ipv4"), raw);
            assert.isFalse(list.check("10.203.2.5", "ipv4"), raw);
        }
        const list = parseInternalCidr("10.203.2.0/, 10.203.2.0/24, fd00::/64");
        assert.isTrue(list.check("10.203.2.5", "ipv4"));
        assert.isFalse(list.check("10.203.3.5", "ipv4"));
        assert.isTrue(list.check("fd00::9", "ipv6"));
        assert.isTrue(parseInternalCidr("10.203.2.9").check("10.203.2.9", "ipv4"));
    });

    test("budgets: staff never above admin, overrides apply per role, ceilings always hold", ({ assert }) => {
        for (const metric of AI_BUDGET_METRICS) {
            assert.isAtMost(AI_BUDGET_DEFAULTS.staff[metric], AI_BUDGET_DEFAULTS.admin[metric], metric);
        }
        assert.deepEqual(budgetLimitsFor("admin", null), AI_BUDGET_DEFAULTS.admin);
        const limits = budgetLimitsFor("staff", {
            staff: { bulk_items_max: 99_999, trash_per_day: 3 },
            admin: { trash_per_day: 1 },
        });
        assert.equal(limits.bulk_items_max, 5000);
        assert.equal(limits.trash_per_day, 3);
        assert.equal(
            budgetLimitsFor("admin", { staff: { trash_per_day: 3 } }).trash_per_day,
            AI_BUDGET_DEFAULTS.admin.trash_per_day,
        );
        assert.equal(
            budgetLimitsFor("owner", { owner: { writes_per_day: -1 } }).writes_per_day,
            AI_BUDGET_DEFAULTS.owner.writes_per_day,
        );
    });
});
