import { describe, expect, it } from "vitest";

import { launchTarget, upstreamRefusal } from "./launch";

describe("composer launch", () => {
    it.each([
        ["home", "home"],
        ["product", "product"],
        ["listing", "listing"],
        ["page:12", "page:12"],
    ])("opens %s", (raw, page) => {
        expect(launchTarget(raw)).toBe(page);
    });

    it.each([null, undefined, "", "page:0", "page:01", "page:abc", "content", "../admin", 12])(
        "falls back to home for %j",
        (raw) => {
            expect(launchTarget(raw)).toBe("home");
        },
    );

    it("keeps a forbidden, missing or trashed page's status and maps the rest to a bad gateway", () => {
        expect(upstreamRefusal(403)).toBe(403);
        expect(upstreamRefusal(404)).toBe(404);
        expect(upstreamRefusal(409)).toBe(409);
        expect(upstreamRefusal(500)).toBe(502);
        expect(upstreamRefusal(422)).toBe(502);
        expect(upstreamRefusal(undefined)).toBe(502);
    });
});
