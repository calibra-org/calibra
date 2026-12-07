import { describe, expect, it } from "vitest";

import type { AiPolicy } from "#/lib/queries/ai";

import { LIFETIME_CHOICES, lifetimeDays, TOKEN_NAME_MAX, tokenAccessOptions, tokenFormProblem } from "./token-model";

function policy(overrides: Partial<AiPolicy> = {}): AiPolicy {
    return {
        enabled: true,
        staff_mode: "read",
        self_approve: false,
        unverified_clients: "owners_admins",
        media_import_hosts: [],
        updated_at: null,
        ...overrides,
    };
}

describe("personal token lifetimes", () => {
    it("maps every choice to the API's days or null", () => {
        expect(LIFETIME_CHOICES.map(lifetimeDays)).toEqual([7, 30, 90, 365, null]);
    });
});

describe("tokenAccessOptions", () => {
    it("gives owners and admins both levels", () => {
        expect(tokenAccessOptions("owner", policy())).toEqual(["read", "read_write"]);
        expect(tokenAccessOptions("admin", policy({ staff_mode: "off" }))).toEqual(["read", "read_write"]);
    });

    it("follows the owner's staff mode for staff", () => {
        expect(tokenAccessOptions("staff", policy({ staff_mode: "off" }))).toEqual([]);
        expect(tokenAccessOptions("staff", policy({ staff_mode: "read" }))).toEqual(["read"]);
        expect(tokenAccessOptions("staff", policy({ staff_mode: "read_write" }))).toEqual(["read", "read_write"]);
    });

    it("offers nothing while AI is off", () => {
        expect(tokenAccessOptions("owner", policy({ enabled: false }))).toEqual([]);
    });

    it("lets the API decide while the policy is unknown", () => {
        expect(tokenAccessOptions("staff", undefined)).toEqual(["read", "read_write"]);
    });
});

describe("tokenFormProblem", () => {
    const ok = { name: "Cursor on my laptop", access: "read" as const, proofEmpty: false };

    it("accepts a complete form", () => {
        expect(tokenFormProblem(ok)).toBeNull();
    });

    it.each([
        [{ ...ok, name: "   " }, "nameRequired"],
        [{ ...ok, name: "x".repeat(TOKEN_NAME_MAX + 1) }, "nameTooLong"],
        [{ ...ok, access: null }, "accessRequired"],
        [{ ...ok, proofEmpty: true }, "proofRequired"],
    ] as const)("reports %j as %s", (input, problem) => {
        expect(tokenFormProblem(input)).toBe(problem);
    });

    it("measures the trimmed name", () => {
        expect(tokenFormProblem({ ...ok, name: ` ${"x".repeat(TOKEN_NAME_MAX)} ` })).toBeNull();
    });
});
