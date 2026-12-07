import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ADMIN_RESERVED_SEGMENTS, isShopSlug } from "./constants";
import { classifyAdminHost, hostname, hostPort, legacyAdminRoots } from "./resolve-host";

/** Tests pass `root` explicitly so they don't depend on `NEXT_PUBLIC_ADMIN_ROOT`. */
const ROOT = "admin.raayti.com";

describe("classifyAdminHost", () => {
    it("classifies an old per-shop host as legacy", () => {
        expect(classifyAdminHost("aurora.admin.raayti.com", ROOT)).toEqual({
            kind: "legacy",
            slug: "aurora",
            canonicalHost: ROOT,
        });
        expect(classifyAdminHost("MEHR.admin.raayti.com:443", ROOT)).toEqual({
            kind: "legacy",
            slug: "mehr",
            canonicalHost: ROOT,
        });
    });

    it("serves the admin host, bare loopback and unknown hosts", () => {
        for (const host of ["admin.raayti.com", "localhost:13654", "127.0.0.1", "[::1]:3001", "", null, "example.com"]) {
            expect(classifyAdminHost(host, ROOT)).toEqual({ kind: "canonical" });
        }
    });

    it("drops the old admin.<custom-domain> branch: it is just a host the app serves", () => {
        expect(classifyAdminHost("admin.acme.com", ROOT)).toEqual({ kind: "canonical" });
    });

    it("classifies the spin's per-shop host against that spin's admin host", () => {
        expect(classifyAdminHost("aurora.admin.mt-shop.raayti.localhost:13662", "admin.localhost")).toEqual({
            kind: "legacy",
            slug: "aurora",
            canonicalHost: "admin.mt-shop.raayti.localhost",
        });
        expect(classifyAdminHost("admin.mt-shop.raayti.localhost:13662", "admin.localhost")).toEqual({ kind: "canonical" });
        expect(classifyAdminHost("grafana.mt-shop.raayti.localhost", "admin.localhost")).toEqual({ kind: "canonical" });
    });

    it("keeps redirecting <slug>.admin.<domain> once the root is dashboard.<domain>", () => {
        const root = "dashboard.raayti.com";
        expect(classifyAdminHost("aurora.admin.raayti.com", root)).toEqual({
            kind: "legacy",
            slug: "aurora",
            canonicalHost: root,
        });
        expect(classifyAdminHost("aurora.dashboard.raayti.com", root)).toEqual({
            kind: "legacy",
            slug: "aurora",
            canonicalHost: root,
        });
        expect(classifyAdminHost("dashboard.raayti.com", root)).toEqual({ kind: "canonical" });
        expect(classifyAdminHost("42.admin.raayti.com", root)).toEqual({ kind: "invalid" });
        expect(legacyAdminRoots(root)).toEqual(["admin.raayti.com", root]);
        expect(legacyAdminRoots("admin.localhost")).toEqual(["admin.localhost"]);
    });

    it("marks a legacy-shaped host without a valid slug invalid", () => {
        expect(classifyAdminHost("a.b.admin.raayti.com", ROOT)).toEqual({ kind: "invalid" });
        expect(classifyAdminHost("42.admin.raayti.com", ROOT)).toEqual({ kind: "invalid" });
    });

    it("reads host names and ports", () => {
        expect(hostname("Admin.Raayti.com:443")).toBe("admin.raayti.com");
        expect(hostname("[::1]:3001")).toBe("[::1]");
        expect(hostPort("admin.localhost:3001")).toBe(":3001");
        expect(hostPort("[::1]:3001")).toBe(":3001");
        expect(hostPort("admin.raayti.com")).toBe("");
    });
});

describe("reserved first segments", () => {
    it("names every account-level directory under src/app/[locale]", () => {
        const app = join(process.cwd(), "src", "app", "[locale]");
        const dirs = (dir: string): string[] =>
            readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
                if (!entry.isDirectory()) return [];
                if (entry.name.startsWith("(") && entry.name.endsWith(")")) return dirs(join(dir, entry.name));
                return entry.name.startsWith("[") ? [] : [entry.name];
            });
        const pages = new Set(dirs(app));
        const declared = [...ADMIN_RESERVED_SEGMENTS].filter((segment) => !["en", "fa", "api", "logout"].includes(segment));
        expect(declared.sort()).toEqual([...pages].sort());
    });

    it("refuses reserved, all-digit and malformed shop slugs", () => {
        expect(isShopSlug("aurora")).toBe(true);
        expect(isShopSlug("gol-bahar2")).toBe(true);
        for (const bad of ["en", "fa", "login", "shops", "account", "invite", "api", "dev", "42", "-x", "a--b", "A", "", null]) {
            expect(isShopSlug(bad)).toBe(false);
        }
    });
});
