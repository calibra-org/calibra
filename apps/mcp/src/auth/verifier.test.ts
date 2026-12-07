import { OAuthError } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";

import { silentLogger } from "../telemetry/log";
import { METRIC, Metrics } from "../telemetry/metrics";
import { ACCESS_TOKEN, makeIntrospection, PERSONAL_TOKEN } from "../testing/fixtures";

import { authExtra, capabilitiesFor, grantInfo } from "./grant";
import { IntrospectionUnavailable } from "./introspect";
import type { IntrospectionResponse } from "./introspection_types";
import { acceptsTokenShape, createVerifier } from "./verifier";

const NOW_MS = Date.parse("2026-12-07T06:30:00.000Z");

function verifierFor(answer: IntrospectionResponse | Error) {
    const introspect = vi.fn(async () => {
        if (answer instanceof Error) throw answer;
        return answer;
    });
    const metrics = new Metrics();
    const verifier = createVerifier({
        introspect,
        requestId: "req-1",
        clientIp: "1.2.3.4",
        logger: silentLogger,
        metrics,
        now: () => NOW_MS,
    });
    return { verifier, introspect, metrics };
}

async function oauthCode(run: () => Promise<unknown>): Promise<string | null> {
    try {
        await run();
    } catch (error) {
        return error instanceof OAuthError ? error.code : "other";
    }
    return null;
}

describe("token shapes", () => {
    it.each([
        [ACCESS_TOKEN, true],
        [PERSONAL_TOKEN, true],
        [`mat_${"a".repeat(42)}`, false],
        [`mrt_${"a".repeat(43)}`, false],
        [`raayti_mpt_${"b".repeat(45)}_`, false],
        ["eyJhbGciOi.x.y", false],
    ])("%s accepted: %s", (token, accepted) => {
        expect(acceptsTokenShape(token)).toBe(accepted);
    });
});

describe("verifier", () => {
    it("refuses a foreign token shape without calling introspection", async () => {
        const { verifier, introspect } = verifierFor(makeIntrospection());
        expect(await oauthCode(() => verifier.verifyAccessToken("refresh-token"))).toBe("invalid_token");
        expect(introspect).not.toHaveBeenCalled();
    });

    it("refuses an inactive token as invalid_token", async () => {
        const { verifier, metrics } = verifierFor({ active: false });
        expect(await oauthCode(() => verifier.verifyAccessToken(ACCESS_TOKEN))).toBe("invalid_token");
        expect(metrics.value(METRIC.introspection, { result: "inactive" })).toBe(1);
    });

    it("answers an introspection outage as server_error, not invalid_token", async () => {
        const { verifier } = verifierFor(new IntrospectionUnavailable("down", 503));
        expect(await oauthCode(() => verifier.verifyAccessToken(ACCESS_TOKEN))).toBe("server_error");
    });

    it("introspects with the request id and builds AuthInfo for an access token", async () => {
        const { verifier, introspect } = verifierFor(makeIntrospection());
        const info = await verifier.verifyAccessToken(ACCESS_TOKEN);
        expect(introspect).toHaveBeenCalledWith(ACCESS_TOKEN, "req-1");
        expect(info.clientId).toBe("2");
        expect(info.scopes).toEqual(["shop:read", "shop:write"]);
        expect(info.expiresAt).toBe(Date.parse("2030-01-01T00:00:00.000Z") / 1000);
        expect(String(info.resource)).toBe("https://mcp.raayti.test/mcp");
        const extra = authExtra(info)!;
        expect(extra).toMatchObject({ assertion: "mga_test", requestId: "req-1", clientIp: "1.2.3.4" });
        const grant = grantInfo(extra);
        expect(grant).toMatchObject({
            id: 7,
            tenantId: 3,
            shop: { slug: "volta", name: "ولتا" },
            role: "owner",
            access: "read_write",
        });
    });

    it("drops shop:write on a read grant (staff mode or a read connection)", async () => {
        const { verifier } = verifierFor(makeIntrospection({}, { access: "read" }));
        expect((await verifier.verifyAccessToken(ACCESS_TOKEN)).scopes).toEqual(["shop:read"]);
    });

    it("caps a personal token's expiry at five minutes so clients re-introspect", async () => {
        const { verifier } = verifierFor(
            makeIntrospection({ token_kind: "personal", expires_at: null }, { kind: "personal", client: null }),
        );
        const info = await verifier.verifyAccessToken(PERSONAL_TOKEN);
        expect(info.expiresAt).toBe(NOW_MS / 1000 + 300);
        expect(info.clientId).toBe("personal:7");
    });
});

describe("role matrix", () => {
    it("gives staff no design or settings writes, admins and owners everything", () => {
        expect(capabilitiesFor("staff").has("settings.manage")).toBe(false);
        expect(capabilitiesFor("staff").has("design.manage")).toBe(false);
        expect(capabilitiesFor("staff").has("orders.manage")).toBe(true);
        expect(capabilitiesFor("admin").has("settings.manage")).toBe(true);
        expect(capabilitiesFor("owner").size).toBe(capabilitiesFor("admin").size);
    });

    it("answers null for AuthInfo the verifier did not build", () => {
        expect(authExtra(undefined)).toBeNull();
        expect(authExtra({ token: "x", clientId: "c", scopes: [], extra: { other: 1 } })).toBeNull();
    });
});
