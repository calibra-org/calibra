import { test } from "@japa/runner";

import { BULK_CATEGORY_TREE } from "#database/seed_modules/dev/bulk_catalog_taxonomy";
import { DEMO_CATEGORY_TERMS } from "#services/dev_demo_catalog/category_terms";
import { looksLikeRaster, parseProductResponse, parseSearchResponse, productImageUrl } from "#services/dev_demo_catalog/digikala";
import { assertCacheOutsideRepo, assertDemoCatalogAllowed, DemoCatalogRefusedError } from "#services/dev_demo_catalog/guard";
import {
    latinModel,
    normalizeText,
    pickBestCandidate,
    productHint,
    realisticNames,
    realisticPrices,
    searchQueries,
    shortenTitle,
} from "#services/dev_demo_catalog/matcher";
import { cdnImage, normalizedImage, productResponse, searchResponse, tinyJpeg } from "#tests/helpers/digikala_fixtures";

/**
 * Pure pieces of `dev:demo-catalog-images` against hand-written fixtures: the production guard,
 * Digikala payload parsing, the demo-product hint, candidate selection and the realistic overrides.
 */
const BOSE_HINT = {
    nameEn: "Bose WH-1000XM5 Headphones",
    nameFa: "هدفون Bose مدل WH-1000XM5",
    categorySlugs: ["bk-strollers", "bk-headphones"],
};

test.group("dev demo catalog / guard", () => {
    test("refuses in production by app flag or NODE_ENV", ({ assert }) => {
        assert.throws(() => assertDemoCatalogAllowed({ inProduction: true, nodeEnv: "development" }), DemoCatalogRefusedError);
        assert.throws(() => assertDemoCatalogAllowed({ inProduction: false, nodeEnv: "production" }), DemoCatalogRefusedError);
        assert.doesNotThrow(() => assertDemoCatalogAllowed({ inProduction: false, nodeEnv: "development" }));
        assert.doesNotThrow(() => assertDemoCatalogAllowed({ inProduction: false, nodeEnv: "test" }));
    });

    test("staging runs it only with the explicit opt-in; production never does", ({ assert }) => {
        const prod = { inProduction: true, nodeEnv: "production" };
        assert.doesNotThrow(() => assertDemoCatalogAllowed({ ...prod, raaytiEnv: "staging", stagingOptIn: "true" }));
        assert.throws(() => assertDemoCatalogAllowed({ ...prod, raaytiEnv: "staging" }), DemoCatalogRefusedError);
        assert.throws(
            () => assertDemoCatalogAllowed({ ...prod, raaytiEnv: "staging", stagingOptIn: "1" }),
            DemoCatalogRefusedError,
        );
        assert.throws(
            () => assertDemoCatalogAllowed({ ...prod, raaytiEnv: "production", stagingOptIn: "true" }),
            DemoCatalogRefusedError,
        );
        assert.throws(() => assertDemoCatalogAllowed({ ...prod, stagingOptIn: "true" }), DemoCatalogRefusedError);
    });

    test("refuses a cache dir inside the repository", ({ assert }) => {
        assert.throws(() => assertCacheOutsideRepo("/work/repo/tmp/cache", "/work/repo"), DemoCatalogRefusedError);
        assert.throws(() => assertCacheOutsideRepo("/work/repo", "/work/repo"), DemoCatalogRefusedError);
        assert.equal(assertCacheOutsideRepo("/work/research/cache", "/work/repo"), "/work/research/cache");
        assert.equal(assertCacheOutsideRepo("/work/repository-cache", "/work/repo"), "/work/repository-cache");
        assert.equal(assertCacheOutsideRepo("/tmp/demo-cache", null), "/tmp/demo-cache", "a built image has no checkout");
    });
});

test.group("dev demo catalog / Digikala payloads", () => {
    test("normalises CDN image URLs to one size and rejects everything else", ({ assert }) => {
        assert.equal(productImageUrl(cdnImage("abc_1", 600)), normalizedImage("abc_1"));
        assert.equal(productImageUrl(`${cdnImage("abc_1", 600)}/format,webp`), normalizedImage("abc_1"));
        assert.isNull(productImageUrl("https://dkstatics-public.digikala.com/digikala-brands/logo.jpg"));
        assert.isNull(productImageUrl("https://evil.example.com/digikala-products/abc.jpg"));
        assert.isNull(productImageUrl("not a url"));
        assert.isNull(productImageUrl(undefined));
    });

    test("sniffs raster bytes served as octet-stream", async ({ assert }) => {
        assert.isTrue(looksLikeRaster(await tinyJpeg()));
        assert.isFalse(looksLikeRaster(Buffer.from("<html><body>not an image</body></html>")));
    });

    test("parses search hits in order, skipping non-product widgets and unavailable prices", ({ assert }) => {
        const hits = parseSearchResponse(
            searchResponse([
                { id: 11, title: "هدفون بلوتوثی بوز مدل QuietComfort", brand: "بوز", selling: 120_000_000, rrp: 150_000_000 },
                { id: 12, title: "اسپیکر بلوتوثی بوز مدل SoundLink" },
            ]),
        );
        assert.deepEqual(
            hits.map((h) => [h.id, h.rank, h.brandFa, h.sellingPrice, h.rrpPrice]),
            [
                [11, 0, "بوز", 120_000_000, 150_000_000],
                [12, 1, "متفرقه", null, null],
            ],
        );
        assert.equal(hits[0].imageUrl, normalizedImage("img11"));
        assert.deepEqual(parseSearchResponse({ status: 404 }), []);
    });

    test("parses a product page: main image first, deduped gallery, structured brand", ({ assert }) => {
        const detail = parseProductResponse(
            productResponse({
                id: 21,
                title: "هدفون بوز مدل X",
                image: "main",
                gallery: ["main", "g1", "g2"],
                brand: "بوز",
                brandCode: "bose",
                brandEn: "bose",
            }),
        );
        assert.deepEqual(detail?.images, [normalizedImage("main"), normalizedImage("g1"), normalizedImage("g2")]);
        assert.deepEqual(detail?.brand, { code: "bose", titleFa: "بوز", titleEn: "bose", miscellaneous: false });
        assert.isNull(parseProductResponse({ status: 200, data: {} }));
    });
});

test.group("dev demo catalog / matching", () => {
    test("normalises Persian text (ZWNJ, Arabic letters, digits, nbsp)", ({ assert }) => {
        assert.equal(normalizeText("مرطوب‌کننده  ي ك ۱۲&nbsp;Pro"), "مرطوب کننده ی ک 12 pro");
    });

    test("recovers leaf, brand and model even when the product is linked to random extra categories", ({ assert }) => {
        assert.deepEqual(productHint(BOSE_HINT, BULK_CATEGORY_TREE), {
            leafSlug: "bk-headphones",
            nounEn: "Headphones",
            brand: "Bose",
            model: "WH-1000XM5",
        });
        assert.isNull(productHint({ ...BOSE_HINT, categorySlugs: ["bk-home"] }, BULK_CATEGORY_TREE));
    });

    test("queries the Persian brand spelling first, then the bare leaf query", ({ assert }) => {
        const hint = productHint(BOSE_HINT, BULK_CATEGORY_TREE)!;
        assert.deepEqual(searchQueries(hint, DEMO_CATEGORY_TERMS["bk-headphones"]), ["هدفون بوز", "هدفون"]);
        const stationery = { leafSlug: "bk-stationery", nounEn: "Stationery", brand: "Stabilo", model: "مداد رنگی ۱۲ رنگ" };
        assert.deepEqual(searchQueries(stationery, DEMO_CATEGORY_TERMS["bk-stationery"]), [
            "مداد رنگی ۱۲ رنگ استابیلو",
            "مداد رنگی ۱۲ رنگ",
        ]);
    });

    test("model aliases reword {model} leaves for both the query and the title gate", ({ assert }) => {
        const terms = DEMO_CATEGORY_TERMS["bk-car-accessories"];
        const hint = { leafSlug: "bk-car-accessories", nounEn: "Car Accessories", brand: "Hella", model: "ضبط خودرو" };
        assert.deepEqual(searchQueries(hint, terms), ["پخش کننده خودرو Hella", "پخش کننده خودرو"]);
        const hits = parseSearchResponse(
            searchResponse([
                { id: 1, title: "ضبط صوت خانگی" },
                { id: 2, title: "پخش کننده خودرو مدل X200" },
            ]),
        );
        assert.equal(pickBestCandidate(hits, hint, terms)?.candidate.id, 2);
    });

    test("picks the same-brand, same-model headphone over accessories and other brands", ({ assert }) => {
        const hint = productHint(BOSE_HINT, BULK_CATEGORY_TREE)!;
        const hits = parseSearchResponse(
            searchResponse([
                { id: 1, title: "پد گوشی هدفون بوز مدل QC", brand: "بوز", selling: 9_000_000 },
                { id: 2, title: "هدفون بلوتوثی سونی مدل WH-1000XM5", brand: "سونی", selling: 200_000_000 },
                { id: 3, title: "هدفون بلوتوثی بوز مدل QuietComfort Ultra", brand: "بوز", selling: 300_000_000 },
                { id: 4, title: "هدفون‌ بوز مدل WH-1000XM5 نسخه آزمایشی", brand: "بوز", selling: 250_000_000 },
                { id: 5, title: "هدفون بوز مدل NoImage", brand: "بوز", image: null },
            ]),
        );
        const terms = DEMO_CATEGORY_TERMS["bk-headphones"];
        assert.equal(pickBestCandidate(hits, hint, terms)?.candidate.id, 4);
        /** Once id 4 is taken, the next same-brand headphone wins instead of a duplicate photo. */
        assert.equal(pickBestCandidate(hits, hint, terms, new Set([4]))?.candidate.id, 3);
        /** Nothing passes the type gate → no match rather than a wrong photo. */
        assert.isNull(pickBestCandidate(hits.slice(0, 1), hint, terms));
    });

    test("honours mustContain / exclude gates", ({ assert }) => {
        const shampoo = { leafSlug: "bk-shampoo", nounEn: "Shampoo", brand: null, model: null };
        const hits = parseSearchResponse(
            searchResponse([
                { id: 1, title: "شامپو بدنه خودرو نانو" },
                { id: 2, title: "شامپو مو کراتینه حجم 400 میلی لیتر" },
            ]),
        );
        assert.equal(pickBestCandidate(hits, shampoo, DEMO_CATEGORY_TERMS["bk-shampoo"])?.candidate.id, 2);
        const womens = { leafSlug: "bk-womens-shoes", nounEn: "Women's Shoes", brand: null, model: null };
        const shoes = parseSearchResponse(searchResponse([{ id: 7, title: "کفش پیاده روی مردانه" }]));
        assert.isNull(pickBestCandidate(shoes, womens, DEMO_CATEGORY_TERMS["bk-womens-shoes"]));
    });
});

test.group("dev demo catalog / realistic overrides", () => {
    test("prices stay in Rial; sale only for a real discount", ({ assert }) => {
        assert.deepEqual(realisticPrices({ sellingPrice: 258_400_000, rrpPrice: 380_000_000 }), {
            regular: 380_000_000,
            sale: 258_400_000,
        });
        assert.deepEqual(realisticPrices({ sellingPrice: 1_150_000_000, rrpPrice: 1_160_500_000 }), {
            regular: 1_150_000_000,
            sale: null,
        });
        assert.deepEqual(realisticPrices({ sellingPrice: 50_000_000, rrpPrice: null }), { regular: 50_000_000, sale: null });
        assert.isNull(realisticPrices({ sellingPrice: null, rrpPrice: 10 }));
    });

    test("names: Digikala fa title, en from title_en or brand + Latin model + noun", ({ assert }) => {
        const hint = { leafSlug: "bk-strollers", nounEn: "Stroller", brand: null, model: null };
        const detail = parseProductResponse(
            productResponse({
                id: 9,
                title: "کالسکه کوئینی مدل Zapp Xtra 2 رنگ قرمز",
                brand: "کوئینی",
                brandCode: "quinny",
                brandEn: "quinny",
            }),
        )!;
        assert.deepEqual(realisticNames(detail, hint), {
            fa: "کالسکه کوئینی مدل Zapp Xtra 2 رنگ قرمز",
            en: "Quinny Zapp Xtra 2 Stroller",
        });

        const withEn = parseProductResponse(
            productResponse({ id: 10, title: "گوشی موبایل اپل مدل iPhone 16", titleEn: "Apple iPhone 16" }),
        )!;
        assert.equal(realisticNames(withEn, hint).en, "Apple iPhone 16");

        const anonymous = parseProductResponse(
            productResponse({ id: 11, title: "کالسکه طرح کلاسیک", brandCode: "miscellaneous", miscellaneous: true }),
        )!;
        assert.equal(realisticNames(anonymous, hint).en, "Stroller");
        const codeOnly = parseProductResponse(
            productResponse({ id: 12, title: "کالسکه کم مدل 202_art832", brandCode: "miscellaneous", miscellaneous: true }),
        )!;
        assert.equal(realisticNames(codeOnly, hint).en, "Stroller");
        const diacritic = parseProductResponse(
            productResponse({ id: 13, title: "اسپیکر بوز مدل ُSoundLink Flex", brandCode: "bose", brandEn: "bose" }),
        )!;
        assert.equal(
            realisticNames(diacritic, { ...hint, nounEn: "Bluetooth Speaker" }).en,
            "Bose SoundLink Flex Bluetooth Speaker",
        );
    });

    test("helpers: Latin model after مدل, word-boundary shortening", ({ assert }) => {
        assert.equal(latinModel("گوشی موبایل سامسونگ مدل Galaxy A57 دو سیم‌کارت"), "Galaxy A57");
        assert.isNull(latinModel("کتاب شازده کوچولو"));
        const long =
            "هدفون بلوتوثی انکر مدل SoundCore R50i بدون قابلیت نویز کنسلینگ، درگاه شارژ USB Type-C، دارای فناوری AI-Enhanced Calls برای کاهش نویز";
        const short = shortenTitle(long, 60);
        assert.isAtMost(short.length, 60);
        assert.isTrue(long.startsWith(short));
        assert.isFalse(short.endsWith("،"));
    });
});
