import { describe, expect, it } from "vitest";

import { arrivalFor, INVITATION_TOKEN_RE, type InvitationLookup, lookupFailure } from "./arrival";

/** The accept-invite page's states (`docs/multi-workspace.md` §5.2.6). */
const invitation = (overrides: Partial<InvitationLookup> = {}): InvitationLookup => ({
    status: "pending",
    shop: { name: "Aurora", logo: null },
    inviter: "Sara",
    email: "new@raayti.dev",
    role: "staff",
    expires_at: "2026-12-14T00:00:00Z",
    account_exists: false,
    ...overrides,
});
const live = (overrides: Partial<InvitationLookup> = {}) => ({ kind: "live" as const, invitation: invitation(overrides) });

describe("arrivalFor", () => {
    it.each(["notFound", "expired", "accepted"] as const)("shows %s as is, whoever is signed in", (kind) => {
        expect(arrivalFor({ kind }, null)).toEqual({ kind });
        expect(arrivalFor({ kind }, { email: "new@raayti.dev" })).toEqual({ kind });
    });

    it("asks a signed-out visitor to sign in when an account uses the email, else to register", () => {
        expect(arrivalFor(live({ account_exists: true }), null)).toMatchObject({ kind: "signedOut", accountExists: true });
        expect(arrivalFor(live({ account_exists: false }), null)).toMatchObject({ kind: "signedOut", accountExists: false });
    });

    it("joins in one tap when signed in as the invited email, whatever its case or spacing", () => {
        expect(arrivalFor(live(), { email: " New@Raayti.dev " })).toMatchObject({ kind: "ready" });
    });

    it("says plainly when signed in as someone else, and names the account", () => {
        expect(arrivalFor(live(), { email: "team@raayti.dev" })).toMatchObject({
            kind: "mismatch",
            signedInAs: "team@raayti.dev",
        });
    });

    it.each([null, "", "  "])("attaches the invited email to a phone-only account (email %j)", (email) => {
        expect(arrivalFor(live(), { email })).toMatchObject({ kind: "attachEmail" });
    });
});

describe("lookupFailure", () => {
    it.each<[number, string | null, string | null]>([
        [410, "E_INVITATION_EXPIRED", "expired"],
        [409, "E_INVITATION_ACCEPTED", "accepted"],
        [404, "E_INVITATION_NOT_FOUND", "notFound"],
        [422, "E_VALIDATION_ERROR", "notFound"],
        [400, "E_INVITATION_EXPIRED", "expired"],
        [500, null, null],
        [429, "E_TOO_MANY_REQUESTS", null],
    ])("%i %s → %s", (status, code, kind) => {
        expect(lookupFailure(status, code)?.kind ?? null).toBe(kind);
    });
});

describe("INVITATION_TOKEN_RE", () => {
    it("takes the API's 43-character base64url token only", () => {
        expect(INVITATION_TOKEN_RE.test("a".repeat(43))).toBe(true);
        expect(INVITATION_TOKEN_RE.test(`${"A-_9".repeat(10)}abc`)).toBe(true);
        expect(INVITATION_TOKEN_RE.test("a".repeat(42))).toBe(false);
        expect(INVITATION_TOKEN_RE.test("a".repeat(44))).toBe(false);
        expect(INVITATION_TOKEN_RE.test(`${"a".repeat(42)}/`)).toBe(false);
    });
});
