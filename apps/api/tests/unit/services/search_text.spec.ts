import { test } from "@japa/runner";

import { aliasSpellings, queryAlternates } from "#services/search/aliases";
import { productDocument, taxonomyDocument } from "#services/search/indexer";
import { BREAKER_OPEN_MS, breakerAllows, recordEngineFailure, recordEngineSuccess, resetBreaker } from "#services/search/state";
import { foldSearchText, likeNeedles, MAX_QUERY_LENGTH, searchQuery } from "#services/search/text";

test.group("Search text folding", () => {
    test("folds Arabic letters, diacritics, tatweel, half-spaces and digits", ({ assert }) => {
        assert.equal(foldSearchText("كيف"), "کیف");
        assert.equal(foldSearchText("مُحَمَّد"), "محمد");
        assert.equal(foldSearchText("گوشــی"), "گوشی");
        assert.equal(foldSearchText("می‌خواهم"), "می خواهم");
        assert.equal(foldSearchText("آیفون ۱۵ پرو"), "آیفون 15 پرو");
        assert.equal(foldSearchText("٣٢ گیگ"), "32 گیگ");
        assert.equal(foldSearchText("  Galaxy   S24 "), "galaxy s24");
        assert.equal(foldSearchText(null), "");
    });

    test("caps and cleans a shopper's query", ({ assert }) => {
        assert.equal(searchQuery("  هدفون  "), "هدفون");
        assert.equal(searchQuery(15), "15");
        assert.equal(searchQuery(["a"]), "");
        assert.equal(searchQuery(undefined), "");
        assert.lengthOf(searchQuery("x".repeat(500)), 120);
    });
});

test.group("Search documents", () => {
    test("a product row becomes a folded document with ranking signals", ({ assert }) => {
        const doc = productDocument(
            {
                id: "12",
                sku: "SKU-12",
                gtin: null,
                featured: true,
                review_count: 7,
                listed: true,
                in_stock: false,
                translations: [
                    { l: "fa", n: "گوشي سامسونگ", s: "گوشی-سامسونگ" },
                    { l: "en", n: "Samsung Phone", s: "samsung-phone" },
                ],
                brands: ["سامسونگ", "Samsung", "Samsung"],
                categories: ["موبايل", null as unknown as string],
                tags: null,
            },
            42,
        );
        assert.deepEqual(doc, {
            id: 12,
            name_fa: "گوشی سامسونگ",
            name_en: "samsung phone",
            slug_fa: "گوشی سامسونگ",
            slug_en: "samsung phone",
            sku: "sku-12",
            gtin: "",
            brands: ["سامسونگ", "samsung"],
            categories: ["موبایل"],
            tags: [],
            name_aliases: [],
            term_aliases: [],
            in_stock: 0,
            review_count: 7,
            featured: 1,
            generation: 42,
        });
    });

    test("a document carries the other-script spellings its own text lacks", ({ assert }) => {
        const doc = productDocument(
            {
                id: 5,
                sku: null,
                gtin: null,
                featured: false,
                review_count: 0,
                listed: true,
                in_stock: true,
                translations: [{ l: "fa", n: "گوشی اپل مدل iPhone 16 Pro", s: "apple-iphone-16" }],
                brands: ["سامسونگ"],
                categories: null,
                tags: null,
            },
            1,
        );
        assert.sameMembers(doc.name_aliases, ["آیفون", "ایفون", "پرو"]);
        assert.sameMembers(doc.term_aliases, ["samsung"]);
        assert.deepEqual(aliasSpellings(["iphone آیفون ایفون"]), [], "nothing the text already holds");
        assert.includeMembers(aliasSpellings(["مک بوک ایر"]), ["macbook"], "a half-space split word is joined back");
        const row = { id: 3, translations: [{ l: "fa", n: "هدفون", s: "headphones" }], product_count: 1 };
        assert.deepEqual(taxonomyDocument("category", row, 1).aliases, ["headphone"]);
    });

    test("query words expand to their spellings only when one has another script", ({ assert }) => {
        assert.deepEqual(queryAlternates("آیفون 16"), [["آیفون", "iphone", "ایفون"], ["16"]]);
        assert.isNull(queryAlternates("کابل شارژ"));
        assert.isNull(queryAlternates(["iphone"]));
    });

    test("categories and brands get distinct ids in one taxonomy index", ({ assert }) => {
        const row = { id: 3, translations: [{ l: "fa", n: "لپ تاپ", s: "laptop" }], product_count: "9" };
        assert.equal(taxonomyDocument("category", row, 1).id, "c3");
        assert.equal(taxonomyDocument("brand", row, 1).id, "b3");
        assert.equal(taxonomyDocument("brand", row, 1).product_count, 9);
    });
});

test.group("Search circuit breaker", (group) => {
    group.each.teardown(() => resetBreaker());

    test("opens after three consecutive failures and allows a trial after the pause", ({ assert }) => {
        const now = 1_000_000;
        recordEngineFailure(now);
        recordEngineFailure(now);
        assert.isTrue(breakerAllows(now));
        recordEngineFailure(now);
        assert.isFalse(breakerAllows(now + 1));
        assert.isTrue(breakerAllows(now + BREAKER_OPEN_MS));
        recordEngineSuccess();
        assert.isTrue(breakerAllows(now + 1));
    });
});

test.group("Search text — Postgres fallback needles (security review finding 11)", () => {
    test("escape LIKE wildcards so the text matches literally", ({ assert }) => {
        assert.deepEqual(likeNeedles("100%"), ["%100\\%%"]);
        assert.deepEqual(likeNeedles("a_b"), ["%a\\_b%"]);
        assert.deepEqual(likeNeedles("x\\y"), ["%x\\\\y%"]);
        assert.deepEqual(likeNeedles("%"), ["%\\%%"]);
    });

    test("cap every needle and keep the typed and folded forms", ({ assert }) => {
        const needles = likeNeedles("ك".repeat(5000));
        assert.lengthOf(needles, 2);
        for (const needle of needles) assert.isAtMost(needle.length, MAX_QUERY_LENGTH + 2);
        assert.deepEqual(likeNeedles("   "), []);
        assert.deepEqual(likeNeedles(null), []);
    });
});
