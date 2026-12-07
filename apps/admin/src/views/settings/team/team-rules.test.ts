import { describe, expect, it } from "vitest";

import { testCapabilities } from "#/test/shop-fixture";

import {
    filterMembers,
    grantableRoles,
    leaveGate,
    memberIdentity,
    ownerCount,
    removeGate,
    roleCounts,
    roleGate,
    sortMembers,
    transferCandidates,
} from "./team-rules";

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

describe("member list helpers", () => {
    const row = (id: number, role: "owner" | "admin" | "staff", over: Partial<Record<string, string | null>> = {}) => ({
        id,
        account_id: id,
        role,
        is_you: false,
        display_name: null,
        email: `m${id}@raayti.dev`,
        phone: null,
        ...over,
    });

    it("never shows one address twice", () => {
        expect(memberIdentity(row(1, "staff"))).toMatchObject({ name: "m1@raayti.dev", detail: null });
        expect(memberIdentity(row(2, "staff", { display_name: "Sara", phone: "09120000000" }))).toMatchObject({
            name: "Sara",
            detail: "m2@raayti.dev",
        });
        expect(memberIdentity(row(3, "staff", { email: null, phone: "09120000000" }))).toMatchObject({
            name: "09120000000",
            detail: null,
        });
        expect(memberIdentity(row(4, "staff", { email: null }))).toMatchObject({ name: "#4" });
    });

    it("sorts owners, admins, staff, then by name", () => {
        const sorted = sortMembers([
            row(1, "staff", { email: "b@x.y" }),
            row(2, "owner"),
            row(3, "staff", { email: "a@x.y" }),
            row(4, "admin"),
        ]);
        expect(sorted.map((member) => member.id)).toEqual([2, 4, 3, 1]);
    });

    it("counts roles and filters by role and folded text", () => {
        const members = [
            row(1, "owner", { phone: "09121111111" }),
            row(2, "staff", { display_name: "Team Lead" }),
            row(3, "staff"),
        ];
        expect(roleCounts(members)).toEqual({ all: 3, owner: 1, admin: 0, staff: 2 });
        expect(filterMembers(members, "staff", "").map((member) => member.id)).toEqual([2, 3]);
        expect(filterMembers(members, "all", "۰۹۱۲۱").map((member) => member.id)).toEqual([1]);
        expect(filterMembers(members, "all", "team").map((member) => member.id)).toEqual([2]);
        expect(filterMembers(members, "owner", "team")).toEqual([]);
    });
});
