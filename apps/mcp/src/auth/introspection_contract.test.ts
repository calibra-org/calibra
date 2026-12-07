import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { silentLogger } from "../telemetry/log";
import { Metrics } from "../telemetry/metrics";
import { ACCESS_TOKEN } from "../testing/fixtures";

import { authExtra, grantInfo } from "./grant";
import { MCP_HEADERS } from "./introspection_types";
import type { IntrospectionActive } from "./introspection_types";
import { createVerifier } from "./verifier";

/**
 * The introspection contract (`docs/mcp.md` §4.8) is written twice: the API answers with
 * `apps/api/app/services/ai/introspection_types.ts`, this service reads `./introspection_types.ts`.
 * The API file resolves its unions through `#`-subpath imports this package cannot follow, so the
 * two are compared as source text here, and an answer shaped like the API's is run through the
 * verifier end to end.
 */

const apiFile = (path: string) => readFileSync(fileURLToPath(new URL(`../../../api/${path}`, import.meta.url)), "utf8");
const ownFile = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

/** The body of `export interface <name> { … }`, without comments or whitespace. */
function interfaceBody(source: string, name: string): string {
    const start = source.indexOf(`export interface ${name} {`);
    expect(start, `interface ${name}`).toBeGreaterThanOrEqual(0);
    const body = source.slice(source.indexOf("{", start) + 1, source.indexOf("\n}", start));
    return body.replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\s+/g, "");
}

/** The string literals of `export const <name> = [ … ] as const`. */
function constTuple(source: string, name: string): string[] {
    const match = new RegExp(`export const ${name} = \\[([^\\]]*)\\]`).exec(source);
    expect(match, `tuple ${name}`).not.toBeNull();
    return [...match![1]!.matchAll(/"([^"]+)"/g)].map((literal) => literal[1]!);
}

/** The string literals of `export type <name> = "a" | "b"`. */
function unionLiterals(source: string, name: string): string[] {
    const match = new RegExp(`export type ${name} = ([^;]+);`).exec(source);
    expect(match, `union ${name}`).not.toBeNull();
    return [...match![1]!.matchAll(/"([^"]+)"/g)].map((literal) => literal[1]!);
}

const apiTypes = apiFile("app/services/ai/introspection_types.ts");
const ownTypes = ownFile("./introspection_types.ts");

describe("introspection contract", () => {
    it.each(["IntrospectionRequest", "IntrospectionGrant", "IntrospectionActive", "IntrospectionInactive"])(
        "%s has the API's fields",
        (name) => {
            expect(interfaceBody(ownTypes, name)).toBe(interfaceBody(apiTypes, name));
        },
    );

    it("the unions carry the API's values", () => {
        const grantTypes = apiFile("app/services/ai/grant_types.ts");
        expect(unionLiterals(ownTypes, "GrantAccess")).toEqual(constTuple(grantTypes, "GRANT_ACCESS"));
        expect(unionLiterals(ownTypes, "GrantKind")).toEqual(constTuple(grantTypes, "GRANT_KINDS"));
        expect(unionLiterals(ownTypes, "StaffMode")).toEqual(constTuple(grantTypes, "STAFF_MODES"));
        expect(unionLiterals(ownTypes, "MemberRole")).toEqual(constTuple(apiFile("app/authz/roles.ts"), "MEMBER_ROLES"));
    });

    it("every grant-request header the API reads is sent under the same name", () => {
        const assertion = apiFile("app/services/ai/assertion.ts");
        const start = assertion.indexOf("export const MCP_HEADERS");
        const body = assertion.slice(start, assertion.indexOf("} as const", start));
        const apiHeaders = Object.fromEntries([...body.matchAll(/^\s+(\w+): "([^"]+)",/gm)].map((m) => [m[1]!, m[2]!]));
        expect(Object.keys(apiHeaders).length).toBeGreaterThan(0);
        for (const [key, value] of Object.entries(apiHeaders)) {
            expect(MCP_HEADERS[key as keyof typeof MCP_HEADERS], key).toBe(value);
        }
    });

    it("an answer in the API's shape authenticates a request end to end", async () => {
        const answer: IntrospectionActive = {
            active: true,
            token_kind: "access",
            expires_at: "2026-12-07T07:30:00.000Z",
            scopes: ["shop:read", "shop:write"],
            resource: "https://mcp.raayti.test/mcp",
            grant: {
                id: 41,
                kind: "oauth",
                access: "read_write",
                tenant_id: 100000,
                shop_slug: "aurora",
                shop_name: "Aurora",
                account_id: 7,
                user_id: 9,
                role: "admin",
                client: { id: 3, name: "Claude", redirect_host: "claude.ai", verified: true },
            },
            policy: { enabled: true, staff_mode: "read", media_import: false },
            assertion: `mga_${"x".repeat(40)}`,
            assertion_expires_at: "2026-12-07T06:31:00.000Z",
        };
        const verifier = createVerifier({
            introspect: async () => answer,
            requestId: "req-contract",
            clientIp: "1.2.3.4",
            logger: silentLogger,
            metrics: new Metrics(),
            now: () => Date.parse("2026-12-07T06:30:00.000Z"),
        });
        const auth = await verifier.verifyAccessToken(ACCESS_TOKEN);
        expect(auth.scopes).toEqual(["shop:read", "shop:write"]);
        const extra = authExtra(auth);
        expect(extra?.assertion).toBe(answer.assertion);
        expect(extra?.requestId).toBe("req-contract");
        expect(grantInfo(extra!)).toMatchObject({
            id: 41,
            tenantId: 100000,
            shop: { slug: "aurora", name: "Aurora" },
            role: "admin",
            access: "read_write",
            policy: { enabled: true, staffMode: "read", mediaImport: false },
        });
    });
});
