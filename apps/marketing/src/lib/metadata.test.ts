import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import fa from "../../messages/fa.json";
import { ogImage } from "../content/og-image";

import { canonical, DESCRIPTION_RANGE, ogImageUrl, siteMetadata, TITLE_MAX } from "./metadata";

const COPY = { title: fa.meta.title, description: fa.meta.description, ogAlt: fa.meta.ogAlt, siteName: fa.brand.name };
const BASE = new URL("https://raayti.com");
const OG_FILE = path.join(import.meta.dirname, "../../public", ogImage.path);

describe("site metadata (PLAN P6.1)", () => {
    const meta = siteMetadata(COPY, { base: BASE, indexable: true });

    it("keeps the title whole in a results page, with the brand last", () => {
        expect(COPY.title.length).toBeLessThanOrEqual(TITLE_MAX);
        expect(COPY.title.endsWith(`| ${fa.brand.name}`)).toBe(true);
        expect(meta.title).toBe(COPY.title);
    });

    it("has a description of 120 to 160 characters", () => {
        expect(COPY.description.length).toBeGreaterThanOrEqual(DESCRIPTION_RANGE.min);
        expect(COPY.description.length).toBeLessThanOrEqual(DESCRIPTION_RANGE.max);
        expect(meta.description).toBe(COPY.description);
    });

    it("describes a Persian, fa_IR card with the versioned 1200×630 image and its Persian alt", () => {
        expect(meta.openGraph).toMatchObject({ type: "website", locale: "fa_IR", siteName: "رایتی" });
        expect(meta.openGraph?.images).toEqual([
            expect.objectContaining({ url: ogImageUrl, width: 1200, height: 630, alt: COPY.ogAlt }),
        ]);
        expect(ogImageUrl).toBe(`/og/home.png?v=${ogImage.version}`);
        expect(meta.twitter).toEqual({ card: "summary_large_image" });
    });

    it("sets no hreflang and no inherited canonical", () => {
        expect(meta.alternates).toBeUndefined();
        expect(JSON.stringify(meta)).not.toMatch(/hreflang|languages/);
        expect(canonical("/terms")).toEqual({ alternates: { canonical: "/terms" } });
    });

    it("is indexable on the production build only", () => {
        expect(meta.robots).toEqual({ index: true, follow: true });
        expect(siteMetadata(COPY, { base: BASE, indexable: false }).robots).toEqual({ index: false, follow: false });
    });
});

describe("the share card file (PLAN P6.4)", () => {
    const png = readFileSync(OG_FILE);

    it("is a 1200×630 PNG of at most 200 KB", () => {
        expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
        expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual({
            width: ogImage.width,
            height: ogImage.height,
        });
        expect(statSync(OG_FILE).size).toBeLessThanOrEqual(200 * 1024);
    });

    it("is the file its URL's version names (rerun scripts/render-og.mjs after changing it)", () => {
        expect(createHash("sha256").update(png).digest("hex").slice(0, 12)).toBe(ogImage.version);
    });
});
