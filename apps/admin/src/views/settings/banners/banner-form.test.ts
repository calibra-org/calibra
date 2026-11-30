import { describe, expect, it } from "vitest";

import type { AdminBanner } from "#/lib/queries/banners";

import {
    aspectRatioOf,
    bannerStatusTone,
    draftFromBanner,
    draftToCreate,
    draftToUpdate,
    emptyDraft,
    isInvertedWindow,
    isoToSchedule,
    isPlausibleLink,
    scheduleToIso,
} from "./banner-form";

const banner: AdminBanner = {
    id: 7,
    placement: "home_hero",
    position: 0,
    is_active: true,
    status: "live",
    link_url: "/deals",
    starts_at: "2026-03-01T08:30:00.000Z",
    ends_at: null,
    desktop_media: { id: 3, url: "https://m/a.webp", preview_url: "https://m/a-1024.webp", width: 1800, height: 500 },
    mobile_media: null,
    translations: [{ locale: "fa", alt: "حراج", title: "حراج", subtitle: null, cta_label: "خرید" }],
    created_at: null,
    updated_at: null,
};

describe("isPlausibleLink", () => {
    it.each([
        ["", true],
        ["/category/phones?sort=newest", true],
        ["https://brand.test/x", true],
        ["//evil.test", false],
        ["javascript:alert(1)", false],
        ["deals", false],
        ["/a b", false],
    ])("%s → %s", (input, expected) => {
        expect(isPlausibleLink(input)).toBe(expected);
    });
});

describe("schedule fields", () => {
    it("round-trips an instant through the local date + time", () => {
        const iso = "2026-03-01T08:30:00.000Z";
        expect(scheduleToIso(isoToSchedule(iso))).toBe(iso);
    });

    it("treats an empty date as no bound and defaults a missing time to midnight", () => {
        expect(scheduleToIso({ date: "", time: "10:00" })).toBeNull();
        expect(scheduleToIso({ date: "2026-03-01", time: "" })).toBe(new Date("2026-03-01T00:00:00").toISOString());
        expect(isoToSchedule(null)).toEqual({ date: "", time: "" });
    });

    it("flags an end that is not after the start", () => {
        expect(isInvertedWindow({ date: "2026-03-02", time: "" }, { date: "2026-03-01", time: "" })).toBe(true);
        expect(isInvertedWindow({ date: "2026-03-01", time: "10:00" }, { date: "2026-03-01", time: "10:00" })).toBe(true);
        expect(isInvertedWindow({ date: "2026-03-01", time: "" }, { date: "", time: "" })).toBe(false);
    });
});

describe("draft mapping", () => {
    it("seeds a draft from a banner with the preview rendition and empty copy for missing locales", () => {
        const draft = draftFromBanner(banner);
        expect(draft.desktop).toEqual({ id: 3, url: "https://m/a-1024.webp" });
        expect(draft.copy.fa.cta).toBe("خرید");
        expect(draft.copy.en).toEqual({ alt: "", title: "", subtitle: "", cta: "" });
        expect(draft.link).toBe("/deals");
    });

    it("writes every locale and clears an empty link", () => {
        const body = draftToUpdate({ ...draftFromBanner(banner), link: "  " });
        expect(body.link_url).toBeNull();
        expect(body.desktop_media_id).toBe(3);
        expect(body.translations?.map((row) => row.locale)).toEqual(["fa", "en"]);
        expect(body.starts_at).toBe("2026-03-01T08:30:00.000Z");
    });

    it("cannot create without desktop artwork", () => {
        expect(draftToCreate(emptyDraft("home_promo"))).toBeNull();
        expect(draftToCreate(draftFromBanner(banner))?.placement).toBe("home_hero");
    });
});

describe("presentation", () => {
    it("maps statuses to tones", () => {
        expect(bannerStatusTone("live")).toBe("success");
        expect(bannerStatusTone("scheduled")).toBe("info");
        expect(bannerStatusTone("missing_image")).toBe("danger");
    });

    it("builds a CSS aspect ratio with a safe fallback", () => {
        expect(aspectRatioOf({ width: 1800, height: 500 })).toBe("1800 / 500");
        expect(aspectRatioOf(null)).toBe("2 / 1");
    });
});
