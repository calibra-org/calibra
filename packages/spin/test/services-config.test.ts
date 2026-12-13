import { describe, expect, it } from "vitest";

import { CONTAINER_SERVICES, DEMO_TENANTS, HOST_SERVICES, SERVICES, serviceById } from "../src/core/catalog";
import { OVERFLOW_ROLES, ROLES } from "../src/core/ports";

const ROLE_SET = new Set<string>([...ROLES, ...OVERFLOW_ROLES]);

describe("services catalog", () => {
    it("has unique service ids", () => {
        const ids = SERVICES.map((service) => service.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("every declared port role is a real role: the frozen table or an overflow-only role", () => {
        for (const service of SERVICES) {
            if (service.portRole) expect(ROLE_SET.has(service.portRole)).toBe(true);
        }
    });

    it("container services name a compose service; host services do not", () => {
        for (const service of CONTAINER_SERVICES) expect(service.composeService).toBeTruthy();
        for (const service of HOST_SERVICES) expect(service.composeService).toBeUndefined();
    });

    it("host-upstream Caddy routes have a port role to resolve the host port", () => {
        for (const service of SERVICES) {
            if (service.caddy?.upstream === "host") expect(service.portRole).toBeTruthy();
        }
    });

    it("only the storefront carries the per-tenant wildcard (the admin is one host)", () => {
        const wildcarded = SERVICES.filter((service) => service.caddy?.tenantWildcard).map((service) => service.id);
        expect(wildcarded).toEqual(["web"]);
    });

    it("exposes the five required host apps", () => {
        for (const id of ["api", "queue", "admin", "web", "agent"]) {
            expect(serviceById(id)?.kind).toBe("host");
        }
    });

    it("routes only the MCP host's OAuth paths to the api", () => {
        const routed = SERVICES.filter((service) => service.caddy?.oauthToApi).map((service) => service.id);
        expect(routed).toEqual(["mcp"]);
        expect(serviceById("mcp")).toMatchObject({ kind: "host", portRole: "mcp", caddy: { subdomain: "mcp" } });
    });

    it("seeds the three demo tenants matching the api seeder", () => {
        expect(DEMO_TENANTS.map((tenant) => tenant.slug)).toEqual(["aurora", "mehr", "kasra"]);
    });
});
