import { BAZAAR_MANIFEST, HOME_SECTIONS, SERVICE_BADGE_ICONS, SERVICE_BADGE_PRESETS } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { badgeItems } from "#/templates/bazaar/lib/home";

/**
 * The home catalogue's web side: every message key the home manifest names resolves in both
 * locales (the editor shows labels, help, options and presets from them), and the storefront can
 * draw every curated badge icon. Renderers are TSX server components Node cannot load, so the icon
 * map is read from its source.
 */

type Catalog = Record<string, unknown>;

function read(locale: string, area: string): Catalog {
    return JSON.parse(readFileSync(new URL(`../../../../../messages/composer/${locale}/${area}.json`, import.meta.url), "utf8"));
}

/** `composer.*` the way `lib/i18n/composer-messages.ts` assembles it (section areas merged). */
function composer(locale: string): Catalog {
    const sections = ["sections-home", "sections-product", "sections-listing", "sections-footer", "banners"].map((area) =>
        read(locale, area),
    );
    return { ...read(locale, "common"), sections: Object.assign({}, ...sections) };
}

function resolve(catalog: Catalog, key: string): unknown {
    return key
        .replace(/^composer\./, "")
        .split(".")
        .reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Catalog)[part] : undefined), catalog);
}

/** Every message key a section definition names (label, description, presets, fields, options). */
function keysOf(definition: (typeof HOME_SECTIONS)[number]): string[] {
    const keys = [definition.label, definition.description, ...definition.presets.map((preset) => preset.label)];
    for (const field of definition.settings) {
        if (field.hidden) continue;
        keys.push(field.label);
        if (field.help) keys.push(field.help);
        if ("options" in field) keys.push(...field.options.map((option) => option.label));
        if (field.kind === "tone") keys.push(...field.allowed.map((tone) => `composer.sections.kit.options.tone.${tone}`));
    }
    return keys;
}

describe("home catalogue copy", () => {
    for (const locale of ["fa", "en"]) {
        it(`every home section key resolves in ${locale}`, () => {
            const catalog = composer(locale);
            const missing = HOME_SECTIONS.flatMap(keysOf).filter((key) => typeof resolve(catalog, key) !== "string");
            assert.deepEqual(missing, []);
        });
    }

    it("fa and en carry the same keys", () => {
        const flat = (node: unknown, prefix = ""): string[] =>
            node && typeof node === "object"
                ? Object.entries(node).flatMap(([key, value]) => flat(value, `${prefix}${key}.`))
                : [prefix.slice(0, -1)];
        assert.deepEqual(flat(read("fa", "sections-home")).sort(), flat(read("en", "sections-home")).sort());
    });

    it("every home type is in the manifest's home zone", () => {
        const accepts = BAZAAR_MANIFEST.pages.home!.zones.find((zone) => zone.key === "main")!.accepts;
        for (const definition of HOME_SECTIONS) assert.ok(accepts.includes(definition.type), definition.type);
    });
});

describe("service badge icons", () => {
    const source = readFileSync(new URL("../../home/service-badges.tsx", import.meta.url), "utf8");
    const map = source.slice(source.indexOf("BADGE_ICONS: Record"), source.indexOf("};", source.indexOf("BADGE_ICONS: Record")));
    const drawn = [...map.matchAll(/^ {4}([A-Z][A-Za-z0-9]+),$/gm)].map((match) => match[1]!);

    it("the storefront draws exactly the curated icons", () => {
        assert.deepEqual([...drawn].sort(), [...SERVICE_BADGE_ICONS].sort());
    });

    it("every preset renders all its promises in both locales", () => {
        const known = new Set(drawn);
        for (const items of Object.values(SERVICE_BADGE_PRESETS)) {
            for (const locale of ["fa", "en"]) assert.equal(badgeItems(items, locale, known).length, items.length);
        }
    });
});
