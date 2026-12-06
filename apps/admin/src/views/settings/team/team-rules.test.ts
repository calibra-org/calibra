import { describe, expect, it } from "vitest";

import { testCapabilities } from "#/test/shop-fixture";

import { grantableRoles, leaveGate, ownerCount, removeGate, roleGate, transferCandidates } from "./team-rules";

/** The team page's disable-with-reason gates (`docs/multi-workspace.md` §4.2). */
const owner = testCapabilities();
const admin = testCapabilities(["owners.manage", "ownership.transfer", "shop.close", "billing.manage"]);
const member = (role: "owner" | "admin" | "staff", is_you = false, id = 1) => ({ id, role, is_you });

describe("grantableRoles", () => {
    it("offers owner only to callers who manage owners", () => {
        expect(grantableRoles(owner)).toEqual(["owner", "admin", "staff"]);
        expect(grantableRoles(admin)).toEqual(["admin", "staff"]);
    });
});

describe.each([
    ["roleGate", roleGate, "self"],
    ["removeGate", removeGate, "useLeave"],
] as const)("%s", (_name, gate, selfReason) => {
    it("refuses your own row", () => {
        expect(gate(member("admin", true), owner, 2)).toEqual({ allowed: false, reason: selfReason });
    });

    it("refuses an owner row to a caller who does not manage owners", () => {
        expect(gate(member("owner"), admin, 2)).toEqual({ allowed: false, reason: "ownersOnly" });
    });

    it("refuses the last owner", () => {
        expect(gate(member("owner"), owner, 1)).toEqual({ allowed: false, reason: "lastOwner" });
    });

    it.each([
        ["an owner among two", member("owner"), owner, 2],
        ["an admin, for an admin", member("admin"), admin, 1],
        ["a staff member, for an admin", member("staff"), admin, 1],
    ] as const)("allows %s", (_label, row, capabilities, owners) => {
        expect(gate(row, capabilities, owners)).toEqual({ allowed: true, reason: null });
    });
});

describe("leaveGate", () => {
    it("keeps the last owner in (transfer or close instead)", () => {
        expect(leaveGate("owner", 1)).toEqual({ allowed: false, reason: "lastOwner" });
    });

    it.each([
        ["owner", 2],
        ["admin", 1],
        ["staff", 1],
    ] as const)("lets a %s leave with %i owner(s)", (role, owners) => {
        expect(leaveGate(role, owners).allowed).toBe(true);
    });
});

describe("transferCandidates and ownerCount", () => {
    const team = [member("owner", true, 1), member("owner", false, 2), member("admin", false, 3), member("staff", false, 4)];

    it("offers everyone but the caller", () => {
        expect(transferCandidates(team).map((row) => row.id)).toEqual([2, 3, 4]);
    });

    it("counts the owners", () => {
        expect(ownerCount(team)).toBe(2);
        expect(ownerCount([member("staff")])).toBe(0);
    });
});
