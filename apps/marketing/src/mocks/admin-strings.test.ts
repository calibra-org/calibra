import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ADMIN_STRINGS, adminString, type AdminStringKey } from "./admin-strings";

/** The admin's Persian catalogue, the source every mock label is copied from. */
const adminCatalogue = JSON.parse(
    readFileSync(path.join(import.meta.dirname, "../../../admin/messages/fa.json"), "utf8"),
) as Record<string, unknown>;

/** The value at a dotted key path, or `undefined` when any segment is missing. */
function lookup(keyPath: string): unknown {
    return keyPath.split(".").reduce<unknown>((node, segment) => {
        if (node === null || typeof node !== "object") return undefined;
        return (node as Record<string, unknown>)[segment];
    }, adminCatalogue);
}

describe("admin strings copied into the mocks", () => {
    it.each(Object.keys(ADMIN_STRINGS) as AdminStringKey[])("%s still exists in the admin with the same value", (key) => {
        expect(lookup(key)).toBe(ADMIN_STRINGS[key]);
    });

    it("fills ICU arguments and leaves unknown ones in place", () => {
        expect(adminString("Dashboard.rangeOption", { days: "۱۴" })).toBe("۱۴ روز اخیر");
        expect(adminString("Orders.list.preview.qtyTimes", { qty: "۲" })).toBe("۲ × {price}");
    });
});
