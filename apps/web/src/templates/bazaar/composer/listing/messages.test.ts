import type { FieldDefinition } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * Every `composer.*` key the product and listing pages' manifest entries name resolves in both
 * locales (labels, descriptions, field labels / help / placeholders, option labels), plus the hint
 * and placeholder keys their rules and renderers use.
 */
type Catalog = Record<string, unknown>;

function load(locale: string, area: string): Catalog {
    return JSON.parse(readFileSync(new URL(`../../../../../messages/composer/${locale}/${area}.json`, import.meta.url), "utf8"));
}

function catalog(locale: string): Catalog {
    const sections = Object.assign(
        {},
        ...["sections-home", "sections-product", "sections-listing", "sections-footer", "banners"].map((a) => load(locale, a)),
    );
    return { composer: { ...load(locale, "common"), sections } };
}

function has(root: Catalog, key: string): boolean {
    let node: unknown = root;
    for (const part of key.split(".")) {
        if (typeof node !== "object" || node === null || !(part in node)) return false;
        node = (node as Catalog)[part];
    }
    return typeof node === "string";
}

function fieldKeys(fields: readonly FieldDefinition[]): string[] {
    return fields.flatMap((field) => [
        field.label,
        ...(field.help ? [field.help] : []),
        ...("placeholder" in field && field.placeholder ? [field.placeholder] : []),
        ...("options" in field ? field.options.map((option) => option.label) : []),
    ]);
}

const PAGES = ["product", "listing"] as const;

const HINTS = [
    "pdp_description.hints.first",
    "pdp_badges.hints.empty",
    "pdp_badges.hints.few",
    "pdp_note.hints.empty",
    "pdp_collection.hints.empty",
    "cat_see_all.hints.last",
    "cat_banners.hints.empty",
    "cat_banners.hints.carousel_min",
    "cat_collection.hints.empty",
    "cat_text.hints.empty",
    "cat_text.hints.cta",
    "pdp_common.no_data",
    "cat_common.no_data",
    "cat_common.above_grid_preview",
].map((key) => `composer.sections.${key}`);

test("every product + listing Composer key exists in fa and en", () => {
    const keys = new Set<string>(HINTS);
    for (const page of PAGES) {
        const definition = BAZAAR_MANIFEST.pages[page]!;
        keys.add(definition.label);
        for (const zone of definition.zones) keys.add(zone.label);
        for (const key of fieldKeys(definition.settings)) keys.add(key);
        for (const type of definition.zones.flatMap((zone) => zone.accepts)) {
            const section = BAZAAR_MANIFEST.sections[type]!;
            if (!section.pages.includes(page)) continue;
            keys.add(section.label);
            keys.add(section.description);
            for (const key of fieldKeys(section.settings)) keys.add(key);
        }
    }
    for (const locale of ["fa", "en"]) {
        const messages = catalog(locale);
        const missing = [...keys].filter((key) => !has(messages, key));
        assert.deepEqual(missing, [], `${locale}: missing ${missing.join(", ")}`);
    }
});
