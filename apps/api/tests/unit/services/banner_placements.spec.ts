import { test } from "@japa/runner";

import { isWithinWindow } from "#services/merchandising/banner_service";
import { bannerStatus, normalizeBannerLink } from "#services/merchandising/placements";

test.group("normalizeBannerLink", () => {
    test("{$self}")
        .with([
            { input: "/category/phones", expected: "/category/phones" },
            { input: "  /deals?sort=newest ", expected: "/deals?sort=newest" },
            { input: "https://brand.test/x", expected: "https://brand.test/x" },
            { input: "http://brand.test", expected: "http://brand.test/" },
            { input: "//evil.test", expected: null },
            { input: "/\\evil.test", expected: null },
            { input: "javascript:alert(1)", expected: null },
            { input: "mailto:a@b.c", expected: null },
            { input: "deals", expected: null },
            { input: "/a b", expected: null },
            { input: "", expected: null },
        ])
        .run(({ assert }, row) => {
            assert.equal(normalizeBannerLink(row.input), row.expected, row.input);
        });
});

test.group("bannerStatus", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const base = { isActive: true, hasDesktopImage: true, startsAt: null, endsAt: null };

    test("{$self}")
        .with([
            { name: "live without a window", banner: base, expected: "live" },
            {
                name: "missing image wins",
                banner: { ...base, hasDesktopImage: false, isActive: false },
                expected: "missing_image",
            },
            { name: "inactive", banner: { ...base, isActive: false }, expected: "inactive" },
            { name: "scheduled", banner: { ...base, startsAt: new Date("2026-06-01T12:00:01Z") }, expected: "scheduled" },
            { name: "starts exactly now", banner: { ...base, startsAt: now }, expected: "live" },
            { name: "ends exactly now (exclusive)", banner: { ...base, endsAt: now }, expected: "expired" },
            {
                name: "inside the window",
                banner: { ...base, startsAt: new Date(0), endsAt: new Date("2027-01-01") },
                expected: "live",
            },
        ])
        .run(({ assert }, row) => {
            assert.equal(bannerStatus(row.banner, now), row.expected);
        });
});

test.group("isWithinWindow", () => {
    test("applies an exclusive end and an inclusive start", ({ assert }) => {
        const now = new Date("2026-06-01T12:00:00Z");
        assert.isTrue(isWithinWindow({ starts_at: null, ends_at: null }, now));
        assert.isTrue(isWithinWindow({ starts_at: now.toISOString(), ends_at: null }, now));
        assert.isFalse(isWithinWindow({ starts_at: null, ends_at: now.toISOString() }, now));
        assert.isFalse(isWithinWindow({ starts_at: "2026-06-02T00:00:00Z", ends_at: null }, now));
    });
});
