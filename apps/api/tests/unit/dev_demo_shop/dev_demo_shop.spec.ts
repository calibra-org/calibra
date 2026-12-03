import { test } from "@japa/runner";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CrawlFetcher, HALT_AFTER_BLOCKS, mapConcurrent, parseRetryAfter } from "#services/dev_demo_catalog/fetcher";
import { cleanUserText, fakePersianName, fakeReviewerEmail, stripPii } from "#services/dev_demo_shop/anonymize";
import { listingPagesFor, rankCandidates, redistribute } from "#services/dev_demo_shop/crawler";
import { collapseVariants, pickFacets, pickReviews, variationThemes } from "#services/dev_demo_shop/importer";
import {
    buildDescriptionHtml,
    decodeHtmlEntities,
    demoPrices,
    demoStock,
    neutralizeSource,
    planDemoVotes,
    titleCaseFromCode,
} from "#services/dev_demo_shop/importer_helpers";
import { jalaliToGregorian, parseJalaliDate } from "#services/dev_demo_shop/jalali";
import { DEMO_SHOPS, rootQuotas } from "#services/dev_demo_shop/shops";
import {
    htmlToPlain,
    parseDimensionsMm,
    parseListing,
    parseQuestions,
    parseReviews,
    parseShopProduct,
    parseWeightGrams,
} from "#services/dev_demo_shop/source_digikala";
import { parseDigistyleProduct } from "#services/dev_demo_shop/source_digistyle";
import type { SourceVariant } from "#services/dev_demo_shop/types";
import {
    listingResponse,
    phoneResponse,
    phoneReviewsResponse,
    questionsResponse,
    REAL_REVIEWER,
} from "#tests/helpers/digikala_shop_fixtures";

/**
 * Pure pieces of `dev:demo-shop`: date conversion, anonymization, parsing of the archived source
 * payloads (hand-written fixtures), variation collapsing, facet / review selection, quota maths,
 * and the adaptive fetcher's back-off + halt behaviour (fake fetch, no network, no real sleeps).
 */

function variant(id: number, color: string, selling: number, status = "marketable"): SourceVariant {
    return {
        id,
        status,
        themes: [{ axis: "رنگ", nature: "color", value: color, hex: "#000000" }],
        sellingPrice: selling,
        rrpPrice: selling,
        discountPercent: 0,
        marketableStock: 1,
        isIncredible: false,
        isPromotion: false,
        offerEndsAt: null,
        warranty: null,
        imageUrl: null,
    };
}

test.group("dev:demo-shop · jalali dates", () => {
    test("{0} → {1}")
        .with([
            [[1403, 1, 1], "2024-03-20"],
            [[1405, 9, 2], "2026-11-23"],
            [[1399, 12, 30], "2021-03-20"],
            [[1404, 7, 1], "2025-09-23"],
        ] as const)
        .run(({ assert }, [[y, m, d], iso]) => {
            const g = jalaliToGregorian(y, m, d);
            assert.equal(`${g.year}-${String(g.month).padStart(2, "0")}-${String(g.day).padStart(2, "0")}`, iso);
        });

    test("parses Digikala's printed dates in either digit script, rejects other shapes", ({ assert }) => {
        assert.equal(parseJalaliDate("2 آذر 1405")?.toISOString(), "2026-11-23T12:00:00.000Z");
        assert.equal(parseJalaliDate("۲ آذر ۱۴۰۵")?.toISOString(), "2026-11-23T12:00:00.000Z");
        assert.isNull(parseJalaliDate("6 روز پیش"));
        assert.isNull(parseJalaliDate("2 Foo 1405"));
        assert.isNull(parseJalaliDate(undefined));
    });
});

test.group("dev:demo-shop · anonymization", () => {
    test("fake reviewer names are deterministic per id and never the real author", ({ assert }) => {
        assert.equal(fakePersianName("digikala:1"), fakePersianName("digikala:1"));
        const names = new Set(Array.from({ length: 40 }, (_, i) => fakePersianName(`digikala:${i}`)));
        assert.isAbove(names.size, 20);
        assert.notInclude([...names], REAL_REVIEWER);
        assert.match(fakeReviewerEmail("digikala:1"), /^reviewer-[0-9a-f]{12}@demo\.raayti\.invalid$/);
    });

    test("strips phones (both digit scripts), emails, URLs and long digit runs", ({ assert }) => {
        assert.deepEqual(stripPii("زنگ بزنید ۰۹۱۲۳۴۵۶۷۸۹ لطفا"), { text: "زنگ بزنید لطفا", removed: 1 });
        assert.equal(stripPii("call +98 912 345 6789 now").text, "call now");
        assert.equal(stripPii("mail me a.b@example.com").text, "mail me");
        assert.equal(stripPii("see https://example.com/x?y=1 ok").text, "see ok");
        assert.equal(stripPii("card 6037 9911 2233 4455").text, "card");
        assert.equal(stripPii("دوربین 50 مگاپیکسل و 5000 میلی‌آمپر").text, "دوربین 50 مگاپیکسل و 5000 میلی‌آمپر");
    });

    test("drops a text that was mostly personal data", ({ assert }) => {
        assert.isNull(cleanUserText("09123456789"));
        assert.isNull(cleanUserText("   "));
        assert.equal(cleanUserText("عالی بود"), "عالی بود");
    });
});

test.group("dev:demo-shop · parsing archived payloads", () => {
    test("listing: products in order, facets, pager", ({ assert }) => {
        const page = parseListing(listingResponse())!;
        assert.deepEqual(
            page.items.map((i) => [i.id, i.status]),
            [
                [9001, "marketable"],
                [9002, "marketable"],
                [9003, "out_of_stock"],
            ],
        );
        assert.equal(page.titleFa, "گوشی تست");
        assert.deepEqual(
            page.facets.map((f) => f.key),
            ["brands", "attribute_77"],
        );
        assert.isNull(parseListing({ status: 200, data: { widgets: [] } }));
    });

    test("product: gallery, brand, breadcrumb, specs, key features, expert review, variants, seo", ({ assert }) => {
        const p = parseShopProduct(phoneResponse())!;
        assert.lengthOf(p.images, 3);
        assert.isTrue(p.images.every((url) => url.includes("h_1000,w_1000")));
        assert.equal(p.brand?.code, "acme");
        assert.isFalse(
            p.brand?.miscellaneous,
            "Digikala flags real brands is_miscellaneous; only the 'miscellaneous' code is one",
        );
        assert.deepEqual(
            p.breadcrumb.map((c) => c.code),
            ["fixture-phones", "android-phones"],
        );
        assert.deepEqual(
            p.specs.map((g) => [g.title, g.rows.length]),
            [
                ["مشخصات کلی", 2],
                ["حافظه", 1],
            ],
        );
        assert.deepEqual(p.keyFeatures, ["اندازه صفحه: 6.1 اینچ"]);
        assert.equal(p.weightGrams, 170);
        assert.deepEqual(p.dimensionsMm, { length: 150, width: 70, height: 8 });
        assert.equal(p.expertSections[0]!.title, "طراحی");
        assert.equal(p.expertSections[0]!.blocks[0]!.kind, "text");
        assert.notInclude(JSON.stringify(p.expertSections), "<script");
        assert.lengthOf(p.variants, 3);
        assert.equal(p.variants[0]!.themes[0]!.hex, "#0000FF");
        assert.equal(p.seo.title, "خرید گوشی اکمی X1");
        assert.equal(p.minPriceLastMonth, 88_000_000);
        assert.deepEqual(p.rating?.distribution, { "5": 80, "4": 20 });
    });

    test("reviews: media_comments carry pros/cons/title; ids de-duplicated; dates converted", ({ assert }) => {
        const { reviews } = parseReviews(phoneReviewsResponse())!;
        assert.deepEqual(
            reviews.map((r) => r.id),
            [503, 501, 502],
        );
        const detailed = reviews[0]!;
        assert.deepEqual(detailed.pros, ["باتری قوی", "صفحه روشن"]);
        assert.equal(detailed.title, "خرید خوبی بود");
        assert.equal(detailed.likes, 12);
        assert.isTrue(reviews[1]!.isBuyer);
        assert.equal(reviews[1]!.createdAt?.toISOString().slice(0, 10), "2026-11-23");
        assert.notProperty(detailed, "user_name");
    });

    test("questions: text and answers, no sender names", ({ assert }) => {
        const { questions } = parseQuestions(questionsResponse())!;
        assert.equal(questions[0]!.text, "شارژر دارد؟");
        assert.isTrue(questions[0]!.answers[0]!.byShop);
        assert.notInclude(JSON.stringify(questions), REAL_REVIEWER);
    });

    test("digistyle product: per-colour galleries, size + colour variants, size guide flag, related ids", ({ assert }) => {
        const shot = (hash: string) => `https://dkstatics-public.digikala.com/digikala-products/${hash}.jpg?x=1`;
        const p = parseDigistyleProduct(
            {
                status: 200,
                data: {
                    product: {
                        id: 77,
                        title_fa: "تی شرت",
                        status: "marketable",
                        images: { main: { url: shot("main") }, list: [{ url: shot("back") }] },
                        colors: [
                            {
                                title: "سفید",
                                hex_code: "#FFFFFF",
                                images: [{ image_url: shot("white-1") }, { image_url: shot("white-2") }],
                            },
                        ],
                        brand: {
                            code: "lalex",
                            title_fa: "لالکس",
                            title_en: "LALEX",
                            logo: { url: "https://dkstatics-public.digikala.com/digikala-brands/l.png?x=1" },
                        },
                        breadcrumb: [{ title: "مردانه", url: { params: { category_code: "mens-apparel" } } }],
                        review: { attributes: [{ title: "جنس", values: ["نخی"] }] },
                        specifications: [{ title: "مشخصات", attributes: [{ title: "جنس", values: ["الیاف نخی "] }] }],
                        variants: [
                            {
                                id: 1,
                                status: "marketable",
                                themes: [
                                    {
                                        value: { title: "سفید", hex_code: "#FFFFFF", nature: "color" },
                                        label: "رنگ",
                                        type: "colored",
                                    },
                                    { value: { title: "XL", nature: "alpha" }, label: "سایز", type: "sized" },
                                ],
                                price: { selling_price: 100, rrp_price: 120 },
                            },
                        ],
                        has_size_guide: true,
                    },
                },
            },
            [5, 6],
        )!;
        assert.lengthOf(p.images, 4);
        assert.equal(p.variants[0]!.imageUrl, p.images[2]);
        assert.deepEqual(
            p.variants[0]!.themes.map((t) => [t.axis, t.nature, t.value]),
            [
                ["رنگ", "color", "سفید"],
                ["سایز", "alpha", "XL"],
            ],
        );
        assert.isTrue(p.hasSizeGuide);
        assert.deepEqual(p.relatedIds, [5, 6]);
        assert.isNotNull(p.brand?.logoUrl);
        assert.deepEqual(p.keyFeatures, ["جنس: نخی"]);
    });

    test("weights and dimensions in different units", ({ assert }) => {
        assert.equal(parseWeightGrams(["1.2 کیلوگرم"]), 1200);
        assert.equal(parseWeightGrams(["۱۷۰ گرم"]), 170);
        assert.isNull(parseWeightGrams(["سبک"]));
        assert.deepEqual(parseDimensionsMm(["14.7 × 7.1 × 0.8 سانتی‌متر"]), { length: 147, width: 71, height: 8 });
        assert.isNull(parseDimensionsMm(["بزرگ"]));
    });
});

test.group("dev:demo-shop · import decisions", () => {
    test("one variation per varying combination; the in-stock, cheaper offer wins", ({ assert }) => {
        const combos = collapseVariants([
            variant(1, "آبی", 200),
            variant(2, "آبی", 150),
            variant(3, "مشکی", 100, "out_of_stock"),
            variant(4, "مشکی", 300),
        ]);
        assert.deepEqual(
            combos.map((c) => [c.key, c.variant.id]),
            [
                ["رنگ=آبی", 2],
                ["رنگ=مشکی", 4],
            ],
        );
        assert.lengthOf(variationThemes([variant(1, "آبی", 1), variant(2, "آبی", 2)]), 0, "a single value does not vary");
    });

    test("prices: Rial as-is; a sub-3% discount is noise", ({ assert }) => {
        assert.deepEqual(demoPrices(90, 100), { regular: 100, sale: 90 });
        assert.deepEqual(demoPrices(99, 100), { regular: 100, sale: null });
        assert.deepEqual(demoPrices(50, null), { regular: 50, sale: null });
        assert.isNull(demoPrices(null, null));
    });

    test("demo stock is deterministic and sometimes zero", ({ assert }) => {
        assert.equal(demoStock(42), demoStock(42));
        const values = Array.from({ length: 300 }, (_, i) => demoStock(i + 1));
        assert.isTrue(values.some((v) => v === 0));
        assert.isTrue(values.every((v) => v >= 0 && v <= 60));
    });

    test("description is rebuilt from text: escaped, external images dropped, hosted ones kept", ({ assert }) => {
        const html = buildDescriptionHtml(
            "<b>معرفی</b>\nدوم",
            [
                {
                    title: "طراحی",
                    blocks: [
                        { kind: "image", url: "https://cdn/a.jpg" },
                        { kind: "image", url: "https://cdn/b.jpg" },
                    ],
                },
                { title: "خالی", blocks: [] },
            ],
            new Map([["https://cdn/a.jpg", "http://media.test/x.webp"]]),
            'alt "q"',
        );
        assert.equal(
            html,
            '<p>&lt;b&gt;معرفی&lt;/b&gt;</p>\n<p>دوم</p>\n<h3>طراحی</h3>\n<figure><img src="http://media.test/x.webp" alt="alt &quot;q&quot;" loading="lazy"></figure>',
        );
    });

    test("reviews: detailed ones first, then the newest, capped", ({ assert }) => {
        const r = (id: number, opts: { pros?: string[]; likes?: number; day?: number } = {}) => ({
            id,
            pros: opts.pros ?? [],
            cons: [],
            title: null,
            likes: opts.likes ?? 0,
            createdAt: new Date(Date.UTC(2026, 0, opts.day ?? 1)),
        });
        const picked = pickReviews(
            [r(1, { day: 1 }), r(2, { day: 9 }), r(3, { pros: ["x"], likes: 1 }), r(4, { pros: ["y"], likes: 9 })],
            3,
        );
        assert.deepEqual(
            picked.map((x) => x.id),
            [4, 3, 2],
        );
    });

    test("facets become filters only when the products' specs carry their values", ({ assert }) => {
        const product = (value: string) =>
            ({ product: { specs: [{ title: "حافظه", rows: [{ title: "حافظه داخلی", values: [value] }] }] } }) as never;
        const crawl = {
            facets: new Map([["root", parseListing(listingResponse())!.facets]]),
            products: [product("128 گیگابایت"), product("256 گیگابایت"), product("نامعلوم")],
        };
        const facets = pickFacets(crawl);
        assert.lengthOf(facets, 1);
        assert.equal(facets[0]!.code, "dk-f77");
        assert.deepEqual(
            facets[0]!.used.map((o) => o.titleFa),
            ["128 گیگابایت", "256 گیگابایت"],
        );
        assert.lengthOf(pickFacets({ ...crawl, products: [product("128 گیگابایت")] }), 0);
    });

    test("title-cased English names from source codes", ({ assert }) => {
        assert.equal(titleCaseFromCode("bluetooth-headphone"), "Bluetooth Headphone");
    });

    test("copy never names the source marketplace", ({ assert }) => {
        assert.equal(neutralizeSource("سرویس ویژه دیجی کالا: 7 روز"), "سرویس ویژه فروشگاه: 7 روز");
        assert.equal(neutralizeSource("عرضه‌شده در دیجی‌کالا و دیجی‌استایل"), "عرضه‌شده در فروشگاه و فروشگاه");
        assert.equal(neutralizeSource("Sold on Digikala.com"), "Sold on the store");
        assert.isNull(neutralizeSource(null));
    });
});

test.group("dev:demo-shop · quotas and selection", () => {
    test("largest-remainder split sums to the count", ({ assert }) => {
        const quotas = rootQuotas(DEMO_SHOPS.electro!.roots, 500);
        assert.equal(
            [...quotas.values()].reduce((a, b) => a + b, 0),
            500,
        );
        assert.equal(quotas.get("mobile-phone"), 110);
        const odd = rootQuotas(
            [
                { code: "a", titleEn: "A", weight: 1 },
                { code: "b", titleEn: "B", weight: 1 },
                { code: "c", titleEn: "C", weight: 1 },
            ],
            10,
        );
        assert.deepEqual([...odd.values()].sort(), [3, 3, 4]);
    });

    test("listing pages cover twice the quota, capped", ({ assert }) => {
        assert.equal(listingPagesFor(10), 1);
        assert.equal(listingPagesFor(110), 8);
        assert.equal(listingPagesFor(0), 1);
    });

    test("candidates: in-stock only, most-reviewed first, no repeats across roots", ({ assert }) => {
        const items = parseListing(listingResponse())!.items;
        assert.deepEqual(
            rankCandidates(items, new Set()).map((i) => i.id),
            [9001, 9002],
        );
        assert.deepEqual(
            rankCandidates(items, new Set([9001])).map((i) => i.id),
            [9002],
        );
    });

    test("an exhausted root hands its share to roots that still have candidates", ({ assert }) => {
        const quotas = new Map([
            ["small", 20],
            ["big", 10],
        ]);
        const picked = new Map([
            ["small", 3],
            ["big", 10],
        ]);
        redistribute(
            quotas,
            picked,
            new Map([
                ["small", []],
                ["big", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]],
            ]),
            17,
        );
        assert.equal(quotas.get("big"), 27);
        assert.equal(quotas.get("small"), 20);
    });
});

test.group("dev:demo-shop · adaptive fetcher", (group) => {
    let cacheDir: string;
    group.each.setup(async () => {
        cacheDir = await fs.mkdtemp(join(tmpdir(), "raayti-fetcher-"));
        return () => fs.rm(cacheDir, { recursive: true, force: true });
    });

    function fetcherWith(responses: Array<() => Response>, sleeps: number[], events: string[] = []) {
        let call = 0;
        const fetchImpl = (async () => responses[Math.min(call++, responses.length - 1)]!()) as unknown as typeof fetch;
        return new CrawlFetcher({
            cacheDir,
            api: { concurrency: 4, rps: Number.POSITIVE_INFINITY },
            cdn: { concurrency: 8, rps: Number.POSITIVE_INFINITY },
            fetchImpl,
            sleep: async (ms) => {
                sleeps.push(ms);
            },
            onEvent: (message) => events.push(message),
        });
    }
    const json = (body: unknown) => () =>
        new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

    test("backs off on 429 honouring Retry-After, halves the pool, then succeeds and caches", async ({ assert }) => {
        const sleeps: number[] = [];
        const events: string[] = [];
        const fetcher = fetcherWith(
            [() => new Response("slow down", { status: 429, headers: { "retry-after": "7" } }), json({ ok: 1 })],
            sleeps,
            events,
        );
        const before = Date.now();
        assert.deepEqual(await fetcher.json("https://api.example/x", "api/x.json"), { ok: 1 });
        assert.equal(fetcher.stats.backoffs, 1);
        /**
         * The pool pauses until an absolute deadline (`now + Retry-After`) and then sleeps whatever is
         * left of it, so real milliseconds that pass between the 429 and the sleep shorten the sleep,
         * not the pause. Assert the deadline the sleep reaches, not the raw sleep length.
         */
        assert.isAtLeast(Date.now() - before + sleeps[0]!, 7000);
        assert.isTrue(events.some((e) => e.includes("concurrency 2")));
        assert.deepEqual(await fetcher.json("https://api.example/x", "api/x.json"), { ok: 1 });
        assert.equal(fetcher.stats.network, 2);
        assert.equal(fetcher.stats.cached, 1);
    });

    test("an HTML challenge page counts as a block, a 404 is a plain skip", async ({ assert }) => {
        const sleeps: number[] = [];
        const html = fetcherWith(
            [
                () => new Response("<html>captcha</html>", { status: 200, headers: { "content-type": "text/html" } }),
                json({ ok: 2 }),
            ],
            sleeps,
        );
        assert.deepEqual(await html.json("https://api.example/y", "api/y.json"), { ok: 2 });
        assert.equal(html.stats.blocked, 1);

        const missing = fetcherWith([() => new Response("{}", { status: 404 })], []);
        assert.isNull(await missing.json("https://api.example/z", "api/z.json"));
        assert.equal(missing.stats.backoffs, 0);
        assert.isFalse(missing.halted);
    });

    test("halts cleanly when the source keeps blocking, and never tries again", async ({ assert }) => {
        const fetcher = fetcherWith([() => new Response("forbidden", { status: 403 })], []);
        for (let i = 0; i < 5 && !fetcher.halted; i += 1) await fetcher.json(`https://api.example/${i}`, `api/${i}.json`);
        assert.isTrue(fetcher.halted);
        assert.equal(fetcher.stats.blocked, HALT_AFTER_BLOCKS);
        const before = fetcher.stats.network;
        assert.isNull(await fetcher.json("https://api.example/after", "api/after.json"));
        assert.equal(fetcher.stats.network, before);
    });

    test("Retry-After parsing and bounded concurrency", async ({ assert }) => {
        assert.equal(parseRetryAfter("3"), 3000);
        assert.equal(parseRetryAfter("9999"), 300_000);
        assert.isNull(parseRetryAfter(null));
        let active = 0;
        let peak = 0;
        const out = await mapConcurrent([1, 2, 3, 4, 5, 6], 2, async (n) => {
            active += 1;
            peak = Math.max(peak, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            active -= 1;
            return n * 2;
        });
        assert.deepEqual(out, [2, 4, 6, 8, 10, 12]);
        assert.equal(peak, 2);
    });
});

test.group("dev:demo-shop · review votes", () => {
    const roster = Array.from({ length: 10 }, (_, i) => i + 1);

    test("tallies become votes by distinct customers", ({ assert }) => {
        const plan = planDemoVotes(42, { likes: 4, dislikes: 2 }, roster);
        assert.lengthOf(plan, 6);
        assert.equal(plan.filter((v) => v.value === 1).length, 4);
        assert.equal(plan.filter((v) => v.value === -1).length, 2);
        assert.equal(new Set(plan.map((v) => v.customerId)).size, 6);
    });

    test("capped at the roster, likes first, and the author never votes", ({ assert }) => {
        const plan = planDemoVotes(7, { likes: 500, dislikes: 30 }, roster, 3);
        assert.lengthOf(plan, 9);
        assert.isTrue(plan.every((v) => v.value === 1));
        assert.notInclude(
            plan.map((v) => v.customerId),
            3,
        );
        assert.lengthOf(planDemoVotes(7, { likes: 0, dislikes: 0 }, roster), 0);
        assert.lengthOf(planDemoVotes(7, { likes: 3, dislikes: 1 }, []), 0);
    });

    test("deterministic per review, different voters across reviews", ({ assert }) => {
        assert.deepEqual(
            planDemoVotes(5, { likes: 3, dislikes: 1 }, roster),
            planDemoVotes(5, { likes: 3, dislikes: 1 }, roster),
        );
        assert.notDeepEqual(
            planDemoVotes(5, { likes: 3, dislikes: 0 }, roster).map((v) => v.customerId),
            planDemoVotes(6, { likes: 3, dislikes: 0 }, roster).map((v) => v.customerId),
        );
    });
});

test.group("dev:demo-shop · entities in source text", () => {
    test("htmlToPlain decodes every entity the source carries, exactly once", ({ assert }) => {
        assert.equal(htmlToPlain("<p>مدل &laquo;A60&raquo; &times; 2&hellip;</p>"), "مدل «A60» × 2…");
        assert.equal(htmlToPlain("&lrm;x&rlm; &bull; &#1777; &#x6F2;"), "‎x‏ • ۱ ۲");
        assert.equal(htmlToPlain("&amp;laquo;"), "&laquo;", "one pass: an escaped entity stays text");
        assert.equal(htmlToPlain("&unknown; &#0;"), "&unknown; &#0;");
    });

    test("a description built from decoded text is escaped exactly once", ({ assert }) => {
        const html = buildDescriptionHtml(htmlToPlain("این لامپ مدل &laquo;A60&raquo; است. a &amp; b"), [], new Map(), "");
        assert.equal(html, "<p>این لامپ مدل «A60» است. a &amp; b</p>");
        assert.notInclude(html, "&amp;laquo;");
    });

    test("decodeHtmlEntities leaves plain text alone", ({ assert }) => {
        assert.equal(decodeHtmlEntities("بدون موجودیت & فقط متن"), "بدون موجودیت & فقط متن");
    });
});
