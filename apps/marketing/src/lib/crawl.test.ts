import { describe, expect, it } from "vitest";

import { robotsFile, sitemapEntries } from "./crawl";

const BASE = new URL("https://raayti.com");

describe("robots.txt (PLAN P6.2)", () => {
    it("allows the production build and names its sitemap", () => {
        expect(robotsFile(BASE, true)).toEqual({
            rules: { userAgent: "*", allow: "/" },
            sitemap: "https://raayti.com/sitemap.xml",
            host: "raayti.com",
        });
    });

    it("disallows everything on any other build", () => {
        expect(robotsFile(new URL("https://staging.raayti.com"), false)).toEqual({ rules: { userAgent: "*", disallow: "/" } });
    });
});

describe("the sitemap (PLAN P6.2)", () => {
    it("lists only the home and brand pages while every legal page is a draft", () => {
        expect(sitemapEntries(BASE, { terms: "draft", privacy: "draft", contact: "draft" })).toEqual([
            { url: "https://raayti.com/" },
            { url: "https://raayti.com/brand" },
        ]);
    });

    it("adds a legal page once its text is final", () => {
        expect(sitemapEntries(BASE, { terms: "final", privacy: "draft", contact: "final" }).map((entry) => entry.url)).toEqual([
            "https://raayti.com/",
            "https://raayti.com/brand",
            "https://raayti.com/terms",
            "https://raayti.com/contact",
        ]);
    });
});
