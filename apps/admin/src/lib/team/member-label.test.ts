import { describe, expect, it } from "vitest";

import { memberContact, memberLabel } from "./member-label";

const member = (overrides: Partial<Parameters<typeof memberLabel>[0]> = {}) => ({
    id: 4,
    display_name: null,
    email: null,
    phone: null,
    ...overrides,
});

describe("memberLabel", () => {
    it.each([
        ["the display name", member({ display_name: " سارا ", email: "sara@shop.ir" }), "سارا"],
        ["the email's local part without a name", member({ email: "sara.k@shop.ir" }), "sara.k"],
        ["the local part when the name is an email", member({ display_name: "ali@shop.ir" }), "ali"],
        ["the phone without a name or email", member({ phone: "09121234567" }), "09121234567"],
        ["#id with nothing else", member(), "#4"],
        ["the email when the name is blank", member({ display_name: "  ", email: "x@y.z" }), "x"],
    ])("uses %s", (_case, input, expected) => {
        expect(memberLabel(input)).toBe(expected);
    });

    it("never returns a full email address", () => {
        expect(memberLabel(member({ email: "owner@raayti.dev" }))).not.toContain("@");
    });
});

describe("memberContact", () => {
    it("prefers the email, then the phone", () => {
        expect(memberContact(member({ email: "a@b.c", phone: "0912" }))).toBe("a@b.c");
        expect(memberContact(member({ phone: "0912" }))).toBe("0912");
        expect(memberContact(member())).toBeUndefined();
    });
});
