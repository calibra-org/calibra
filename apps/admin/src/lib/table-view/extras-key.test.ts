import { parseAsBoolean, parseAsString } from "nuqs";
import { describe, expect, it } from "vitest";

import { extrasIdentityKey } from "./extras-key";

describe("extrasIdentityKey", () => {
    it("is equal for two fresh parser maps with the same keys and defaults", () => {
        const build = () => ({ q: parseAsString.withDefault(""), trashed: parseAsBoolean.withDefault(false) });
        expect(build()).not.toBe(build());
        expect(extrasIdentityKey(build())).toBe(extrasIdentityKey(build()));
    });

    it("changes when a default changes", () => {
        expect(extrasIdentityKey({ q: parseAsString.withDefault("") })).not.toBe(
            extrasIdentityKey({ q: parseAsString.withDefault("x") }),
        );
    });

    it("changes when a key is added or renamed", () => {
        const base = extrasIdentityKey({ q: parseAsString.withDefault("") });
        expect(extrasIdentityKey({ q: parseAsString.withDefault(""), tab: parseAsString.withDefault("") })).not.toBe(base);
        expect(extrasIdentityKey({ search: parseAsString.withDefault("") })).not.toBe(base);
    });

    it("is empty without extras", () => {
        expect(extrasIdentityKey(undefined)).toBe("");
    });
});
