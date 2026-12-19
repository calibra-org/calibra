import { describe, expect, it } from "vitest";

import { isPublicAuthorName, publicByline } from "./byline";

describe("publicByline", () => {
    it("a real name is the author's byline, trimmed", () => {
        expect(publicByline("  سارا احمدی ", "آرورا")).toEqual({ name: "سارا احمدی", kind: "person" });
        expect(publicByline("Sara Ahmadi", "Aurora")).toEqual({ name: "Sara Ahmadi", kind: "person" });
    });

    it.each([null, undefined, "", "   "])("no name (%j) falls back to the shop", (name) => {
        expect(publicByline(name, "آرورا")).toEqual({ name: "آرورا", kind: "shop" });
    });

    it.each(["admin", "sara.k", "team@raayti.dev", "user_42", "j-doe", "Sara"])(
        "the login handle %s is never printed",
        (name) => {
            expect(publicByline(name, "آرورا")).toEqual({ name: "آرورا", kind: "shop" });
        },
    );

    it.each(["ADMIN", "Administrator", "Support", "owner", "Staff"])("the role word %s is the shop in any case", (name) => {
        expect(isPublicAuthorName(name)).toBe(false);
    });

    it("a Persian single word is a name, not a handle", () => {
        expect(isPublicAuthorName("سارا")).toBe(true);
        expect(publicByline("سارا", "آرورا").kind).toBe("person");
    });
});
