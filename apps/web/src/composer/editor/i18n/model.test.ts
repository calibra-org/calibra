import { TEXT_LOCALES } from "@calibra/composer";
import assert from "node:assert/strict";
import { test } from "node:test";

import { dirOf, judgeDraft, type LocalizedRule, localizedStatus, sameLocalized } from "./model";

const RULE: LocalizedRule = { maxLength: 20 };
const REQUIRED: LocalizedRule = { maxLength: 20, required: true };
const LABEL: LocalizedRule = { maxLength: 20, shape: "label" };

test("binding: a draft writes only the language being edited", () => {
    const result = judgeDraft({ fa: "راهنما" }, "en", "Help", RULE);
    assert.deepEqual(result, { ok: true, value: { fa: "راهنما", en: "Help" }, changed: true });
    const fa = judgeDraft({ fa: "راهنما", en: "Help" }, "fa", "کمک", RULE);
    assert.ok(fa.ok);
    assert.deepEqual(fa.value, { fa: "کمک", en: "Help" });
});

test("binding: the same text (spaces aside) is not a change", () => {
    const result = judgeDraft({ fa: "راهنما" }, "fa", "  راهنما ", RULE);
    assert.ok(result.ok);
    assert.equal(result.changed, false);
});

test("binding: an empty secondary language is dropped, an emptied value is null", () => {
    const en = judgeDraft({ fa: "راهنما", en: "Help" }, "en", "", RULE);
    assert.ok(en.ok);
    assert.deepEqual(en.value, { fa: "راهنما" });
    const all = judgeDraft({ fa: "راهنما" }, "fa", "", RULE);
    assert.ok(all.ok);
    assert.equal(all.value, null);
});

test("validation: plain-text rule, extra rule and required, with their issue codes", () => {
    assert.deepEqual(judgeDraft(null, "fa", "<b>x</b>", RULE), {
        ok: false,
        problem: { code: "text_html", params: { max: 20 } },
    });
    const long = judgeDraft(null, "en", "x".repeat(21), RULE);
    assert.equal(long.ok ? null : long.problem.code, "text_too_long");
    const extra = judgeDraft(null, "en", "a>b", { ...RULE, check: (text) => (text.includes(">") ? "text_html" : null) });
    assert.equal(extra.ok ? null : extra.problem.code, "text_html");
    const required = judgeDraft({ fa: "راهنما" }, "fa", "", REQUIRED);
    assert.equal(required.ok ? null : required.problem.code, "text_required");
});

test("required: another language's text is enough (the validator's rule)", () => {
    const result = judgeDraft({ fa: "", en: "Help" }, "fa", "", REQUIRED);
    assert.ok(result.ok);
    assert.deepEqual(result.value, { fa: "", en: "Help" });
});

test("missing state: empty here while another language has text", () => {
    const en = localizedStatus({ fa: "راهنما" }, "en", TEXT_LOCALES);
    assert.equal(en.missing, true);
    assert.equal(en.own, "");
    const fa = localizedStatus({ fa: "راهنما" }, "fa", TEXT_LOCALES);
    assert.equal(fa.missing, false);
    assert.deepEqual(fa.untranslated, ["en"]);
    assert.equal(localizedStatus(null, "en", TEXT_LOCALES).missing, false);
    assert.deepEqual(localizedStatus({ fa: "راهنما" }, "fa", ["fa"]).untranslated, []);
});

test("fallback: what the shopper sees follows the storefront's rule", () => {
    assert.equal(localizedStatus({ fa: "راهنما" }, "en", TEXT_LOCALES).shown, "راهنما");
    assert.equal(localizedStatus({ fa: "", en: "Help" }, "fa", TEXT_LOCALES).shown, null);
    assert.equal(localizedStatus({ en: "Cart" }, "fa", TEXT_LOCALES, LABEL).shown, "Cart");
});

test("labels keep only the languages that have text", () => {
    const result = judgeDraft({ fa: "سبد", en: "Cart" }, "fa", "", LABEL);
    assert.ok(result.ok);
    assert.deepEqual(result.value, { en: "Cart" });
});

test("direction and equality helpers", () => {
    assert.equal(dirOf("fa"), "rtl");
    assert.equal(dirOf("en"), "ltr");
    assert.equal(sameLocalized({ en: "A", fa: "ب" }, { fa: "ب", en: "A" }), true);
    assert.equal(sameLocalized({ fa: "ب" }, { fa: "ب", en: "A" }), false);
});
