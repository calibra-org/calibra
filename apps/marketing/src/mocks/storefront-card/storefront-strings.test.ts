import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { STOREFRONT_STRINGS, storefrontString, type StorefrontStringKey } from "./storefront-strings";

const MESSAGES = path.join(import.meta.dirname, "../../../../web/messages");

/** The storefront catalogue a key lives in, and its dotted path there. */
function locate(key: string): { file: string; keyPath: string } {
    const match = /^bazaar\/(\w+):(.+)$/.exec(key);
    if (match === null) return { file: path.join(MESSAGES, "fa.json"), keyPath: key };
    return { file: path.join(MESSAGES, "bazaar/fa", `${match[1]}.json`), keyPath: match[2]! };
}

/** The value at a dotted key path, or `undefined` when any segment is missing. */
function lookup(key: string): unknown {
    const { file, keyPath } = locate(key);
    const catalogue = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    return keyPath.split(".").reduce<unknown>((node, segment) => {
        if (node === null || typeof node !== "object") return undefined;
        return (node as Record<string, unknown>)[segment];
    }, catalogue);
}

describe("storefront strings copied into the DM card", () => {
    it.each(Object.keys(STOREFRONT_STRINGS) as StorefrontStringKey[])(
        "%s still exists in the storefront with the same value",
        (key) => {
            expect(lookup(key)).toBe(STOREFRONT_STRINGS[key]);
        },
    );

    it("fills ICU arguments", () => {
        expect(storefrontString("delivery.pdpFree", { place: "تهران" })).toBe("ارسال رایگان به تهران");
    });
});
