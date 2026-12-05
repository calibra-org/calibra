import { expect, test } from "@playwright/test";

/**
 * P6 ACCEPTANCE on the built server (PLAN §4 P6): the home page's head and structured data, the
 * crawl files and the icons, and the dev-only OG preview answering 404. HTTP only, no browser, so
 * it runs once (in the 1440 project) rather than per width.
 */

test.describe("seo", () => {
    test("the home page's head carries the Persian title, description, canonical and fa_IR card", async ({ request }, info) => {
        test.skip(info.project.name !== "1440", "HTTP only: one project is enough");
        const html = await (await request.get("/")).text();
        const head = html.slice(0, html.indexOf("</head>"));
        const meta = (key: string) => head.match(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`))?.[1];

        expect(head).toMatch(/<html lang="fa" dir="rtl"/);
        const title = head.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
        expect(title.length).toBeGreaterThan(0);
        expect(title.length).toBeLessThanOrEqual(60);
        const description = meta("description") ?? "";
        expect(description.length).toBeGreaterThanOrEqual(120);
        expect(description.length).toBeLessThanOrEqual(160);
        expect(head).toMatch(/<link rel="canonical" href="[^"]+"\/>/);
        expect(meta("og:locale")).toBe("fa_IR");
        expect(meta("og:image")).toMatch(/\/og\/home\.png\?v=[0-9a-f]{12}$/);
        expect(meta("og:image:width")).toBe("1200");
        expect(meta("og:image:height")).toBe("630");
        expect(meta("twitter:card")).toBe("summary_large_image");
        expect(head).not.toMatch(/hreflang/);
    });

    test("the home page's JSON-LD names the organisation, site and application, with no offer", async ({ request }, info) => {
        test.skip(info.project.name !== "1440", "HTTP only: one project is enough");
        const html = await (await request.get("/")).text();
        const blocks = [...html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map(
            (match) => JSON.parse(match[1]!) as { "@type"?: string; "@graph"?: { "@type": string }[] },
        );
        const types = blocks.flatMap((block) => (block["@graph"] ?? [block]).map((node) => node["@type"]));
        expect(types).toEqual(expect.arrayContaining(["Organization", "WebSite", "SoftwareApplication", "FAQPage"]));
        expect(JSON.stringify(blocks)).not.toMatch(/"offers"|"Offer"/);
    });

    test("robots.txt, the sitemap and the manifest are served", async ({ request }, info) => {
        test.skip(info.project.name !== "1440", "HTTP only: one project is enough");
        const robots = await request.get("/robots.txt");
        expect(robots.ok()).toBe(true);
        expect(await robots.text()).toMatch(/User-Agent: \*/i);

        const sitemap = await request.get("/sitemap.xml");
        expect(sitemap.ok()).toBe(true);
        expect(await sitemap.text()).toMatch(/<loc>[^<]+\/<\/loc>/);

        const manifest = await (await request.get("/manifest.webmanifest")).json();
        expect(manifest).toMatchObject({ dir: "rtl", lang: "fa", name: "رایتی" });
    });

    test("the icons and the share card are served, and the OG preview is not", async ({ request }, info) => {
        test.skip(info.project.name !== "1440", "HTTP only: one project is enough");
        for (const path of ["/icon.svg", "/apple-icon.png", "/brand/icon-512-maskable.png", "/og/home.png"]) {
            expect((await request.get(path)).status(), path).toBe(200);
        }
        expect((await request.get("/og-preview")).status()).toBe(404);
    });
});
