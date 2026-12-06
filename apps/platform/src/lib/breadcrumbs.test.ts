/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { buildCrumbs, crumbEntity } from "./breadcrumbs";

const labels = {
    overview: "Overview",
    tenants: "Shops",
    newShop: "New shop",
    leads: "Leads",
    accounts: "Accounts",
    plans: "Plans",
    billing: "Billing",
    settings: "Settings",
    infrastructure: "Infrastructure",
};

describe("crumbEntity", () => {
    it.each([
        ["/tenants/3", { kind: "tenant", id: "3" }],
        ["/tenants/3/", { kind: "tenant", id: "3" }],
        ["/billing/invoices/42", { kind: "invoice", id: "42" }],
        ["/tenants/new", null],
        ["/tenants", null],
        ["/billing", null],
        ["/", null],
    ])("maps %s to %j", (pathname, expected) => {
        expect(crumbEntity(pathname)).toEqual(expected);
    });
});

describe("buildCrumbs", () => {
    it("names the shop instead of showing its id", () => {
        expect(buildCrumbs("/tenants/3", labels, { name: "Aurora", pending: false })).toEqual([
            { label: "Overview", href: "/" },
            { label: "Shops", href: "/tenants" },
            { label: "Aurora" },
        ]);
    });

    it("marks the entity crumb pending while its name loads", () => {
        expect(buildCrumbs("/tenants/3", labels, { pending: true }).at(-1)).toEqual({ label: "#3", pending: true });
    });

    it("falls back to the id when the name never arrives", () => {
        expect(buildCrumbs("/tenants/3", labels, { name: null, pending: false }).at(-1)).toEqual({
            label: "#3",
            pending: false,
        });
        expect(buildCrumbs("/tenants/3", labels, { name: "   ", pending: false }).at(-1)?.label).toBe("#3");
    });

    it("names an invoice by its number", () => {
        expect(buildCrumbs("/billing/invoices/42", labels, { name: "CAL-001001" }).map((c) => c.label)).toEqual([
            "Overview",
            "Billing",
            "CAL-001001",
        ]);
    });

    it("keeps the static trails", () => {
        expect(buildCrumbs("/tenants/new", labels).map((c) => c.label)).toEqual(["Overview", "Shops", "New shop"]);
        expect(buildCrumbs("/plans", labels).map((c) => c.label)).toEqual(["Overview", "Plans"]);
        expect(buildCrumbs("/settings", labels).map((c) => c.label)).toEqual(["Overview", "Settings"]);
        expect(buildCrumbs("/", labels)).toEqual([{ label: "Overview", href: "/" }]);
    });
});
