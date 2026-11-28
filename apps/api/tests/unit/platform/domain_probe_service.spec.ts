import { test } from "@japa/runner";

import {
    DomainProbeService,
    ProbeTimeoutError,
    type ProbeAdapters,
    type ProbeTarget,
    type TlsHandshake,
    withTimeout,
} from "#services/platform/domain_probe_service";

const NOW = new Date("2026-11-28T12:00:00Z");
const OLD = new Date("2026-10-01T00:00:00Z");
const YOUNG = new Date("2026-11-28T00:00:00Z");
const TARGET = "aurora.shops.calibra.app";

function dnsError(code: string) {
    return Object.assign(new Error(code), { code });
}

interface Script {
    cname?: string[] | string;
    a?: Record<string, string[] | string>;
    tls?: Partial<TlsHandshake> | Error;
}

/** Scripted adapters: a string value is an error code the lookup rejects with. */
function adapters(script: Script): ProbeAdapters {
    return {
        dns: {
            resolveCname: async () => {
                if (typeof script.cname === "string") throw dnsError(script.cname);
                return script.cname ?? [];
            },
            resolve4: async (host) => {
                const value = script.a?.[host] ?? "ENODATA";
                if (typeof value === "string") throw dnsError(value);
                return value;
            },
        },
        tls: async () => {
            if (script.tls instanceof Error) throw script.tls;
            return {
                authorized: true,
                authorizationError: null,
                validTo: new Date("2027-02-01T00:00:00Z"),
                issuer: "Let's Encrypt",
                ...script.tls,
            };
        },
    };
}

function target(overrides: Partial<ProbeTarget> = {}): ProbeTarget {
    return {
        domain: "shop.example.com",
        cnameTarget: TARGET,
        createdAt: OLD,
        tlsStatus: "pending",
        verifiedAt: null,
        ...overrides,
    };
}

test.group("DomainProbeService", () => {
    test("a matching CNAME and a valid certificate → ok + active, verified_at stamped", async ({ assert }) => {
        const result = await new DomainProbeService(adapters({ cname: [`${TARGET}.`] })).probe(target(), NOW);
        assert.equal(result.dnsStatus, "ok");
        assert.equal(result.tlsStatus, "active");
        assert.equal(result.certIssuer, "Let's Encrypt");
        assert.equal(result.certExpiresAt?.toISOString(), "2027-02-01T00:00:00.000Z");
        assert.equal(result.verifiedAt?.toISOString(), NOW.toISOString());
        assert.isNull(result.lastCheckError);
    });

    test("an existing verified_at is kept", async ({ assert }) => {
        const verifiedAt = new Date("2026-11-01T00:00:00Z");
        const result = await new DomainProbeService(adapters({ cname: [TARGET] })).probe(target({ verifiedAt }), NOW);
        assert.equal(result.verifiedAt?.toISOString(), verifiedAt.toISOString());
    });

    test("no CNAME but overlapping A records → ok", async ({ assert }) => {
        const io = adapters({ cname: "ENODATA", a: { "shop.example.com": ["1.2.3.4"], [TARGET]: ["1.2.3.4", "5.6.7.8"] } });
        const result = await new DomainProbeService(io).probe(target(), NOW);
        assert.equal(result.dnsStatus, "ok");
        assert.equal(result.tlsStatus, "active");
    });

    test("a foreign CNAME or disjoint A records → mismatch", async ({ assert }) => {
        const cname = await new DomainProbeService(adapters({ cname: ["elsewhere.net"] })).probe(target(), NOW);
        assert.equal(cname.dnsStatus, "mismatch");
        const a = await new DomainProbeService(
            adapters({ cname: "ENODATA", a: { "shop.example.com": ["9.9.9.9"], [TARGET]: ["1.2.3.4"] } }),
        ).probe(target(), NOW);
        assert.equal(a.dnsStatus, "mismatch");
        assert.match(a.lastCheckError ?? "", /don't match/);
    });

    test("ENOTFOUND → nxdomain; other resolver errors → error", async ({ assert }) => {
        const nx = await new DomainProbeService(adapters({ cname: "ENOTFOUND" })).probe(target(), NOW);
        assert.equal(nx.dnsStatus, "nxdomain");
        const err = await new DomainProbeService(adapters({ cname: "ESERVFAIL" })).probe(target(), NOW);
        assert.equal(err.dnsStatus, "error");
    });

    test("DNS failure keeps a never-verified domain pending but fails a previously active one", async ({ assert }) => {
        const io = adapters({ cname: "ENOTFOUND" });
        const fresh = await new DomainProbeService(io).probe(target(), NOW);
        assert.equal(fresh.tlsStatus, "pending");
        const broken = await new DomainProbeService(io).probe(target({ tlsStatus: "active", verifiedAt: OLD }), NOW);
        assert.equal(broken.tlsStatus, "failed");
        assert.isNull(broken.certExpiresAt);
    });

    test("an expired certificate → failed, with the expiry kept for the health score", async ({ assert }) => {
        const io = adapters({ cname: [TARGET], tls: { validTo: new Date("2026-11-01T00:00:00Z"), authorized: false } });
        const result = await new DomainProbeService(io).probe(target(), NOW);
        assert.equal(result.tlsStatus, "failed");
        assert.equal(result.certExpiresAt?.toISOString(), "2026-11-01T00:00:00.000Z");
        assert.match(result.lastCheckError ?? "", /expired/);
    });

    test("an untrusted certificate or a failed handshake → failed", async ({ assert }) => {
        const untrusted = await new DomainProbeService(
            adapters({ cname: [TARGET], tls: { authorized: false, authorizationError: "SELF_SIGNED_CERT_IN_CHAIN" } }),
        ).probe(target(), NOW);
        assert.equal(untrusted.tlsStatus, "failed");
        assert.match(untrusted.lastCheckError ?? "", /SELF_SIGNED/);
        const refused = await new DomainProbeService(adapters({ cname: [TARGET], tls: new Error("ECONNREFUSED") })).probe(
            target(),
            NOW,
        );
        assert.equal(refused.tlsStatus, "failed");
        assert.match(refused.lastCheckError ?? "", /ECONNREFUSED/);
    });

    test("a failing check on a domain attached under 48h ago stays pending", async ({ assert }) => {
        const result = await new DomainProbeService(adapters({ cname: [TARGET], tls: new Error("ECONNRESET") })).probe(
            target({ createdAt: YOUNG }),
            NOW,
        );
        assert.equal(result.dnsStatus, "ok");
        assert.equal(result.tlsStatus, "pending");
    });

    test("withTimeout rejects with ProbeTimeoutError once the budget passes", async ({ assert }) => {
        const never = new Promise<never>(() => {});
        await assert.rejects(() => withTimeout(never, 20), ProbeTimeoutError);
        assert.equal(await withTimeout(Promise.resolve(7), 20), 7);
    });
});
