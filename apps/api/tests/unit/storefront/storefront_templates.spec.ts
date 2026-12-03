import app from "@adonisjs/core/services/app";
import { test } from "@japa/runner";
import { TEMPLATE_MANIFESTS } from "@raayti/composer/registry";
import { existsSync, readFileSync, statSync } from "node:fs";

import {
    availableTemplateKeys,
    DEFAULT_STOREFRONT_TEMPLATE,
    STOREFRONT_TEMPLATE_KEYS,
    storefrontTemplates,
    templateIsComposable,
} from "#services/storefront_templates";

/**
 * The API's template registry must describe exactly what the storefront serves. The web's
 * `TEMPLATES` (`apps/web/src/lib/templates/registry.ts`) is read as source text (it is a pure module
 * in another app, so it is not imported), every Composer manifest must belong to a registered
 * template, and every card's screenshot must ship in the admin's `public/` folder.
 */

const WEB_REGISTRY = app.makePath("..", "web", "src", "lib", "templates", "registry.ts");
const ADMIN_PUBLIC = app.makePath("..", "admin", "public");

/** The keys of the web's `TEMPLATES = { … } as const` object. */
function webTemplateKeys(): string[] {
    const source = readFileSync(WEB_REGISTRY, "utf8");
    const block = /export const TEMPLATES = \{([\s\S]*?)\} as const;/.exec(source);
    if (!block) throw new Error("TEMPLATES not found in the web template registry");
    return [...block[1]!.matchAll(/^\s+([a-z][a-z0-9_]*): \{ key: "([a-z0-9_]+)"/gm)].map((match) => {
        if (match[1] !== match[2]) throw new Error(`web template ${match[1]} declares key ${match[2]}`);
        return match[1]!;
    });
}

test.group("Storefront template registry", () => {
    test("lists exactly the templates the storefront implements", ({ assert }) => {
        const web = webTemplateKeys();
        assert.isAbove(web.length, 1);
        assert.sameMembers([...STOREFRONT_TEMPLATE_KEYS], web);
    });

    test("every composable template is registered, and composable means it has a manifest", ({ assert }) => {
        for (const key of Object.keys(TEMPLATE_MANIFESTS)) {
            assert.include(STOREFRONT_TEMPLATE_KEYS as readonly string[], key);
        }
        assert.isTrue(templateIsComposable("bazaar"));
        assert.isFalse(templateIsComposable("default"));
    });

    test("new shops get bazaar, and every card has a small WebP screenshot in the admin", ({ assert }) => {
        assert.equal(DEFAULT_STOREFRONT_TEMPLATE, "bazaar");
        for (const entry of storefrontTemplates()) {
            assert.match(entry.previewImage, /^\/template-previews\/[a-z0-9_-]+\.webp$/);
            const file = `${ADMIN_PUBLIC}${entry.previewImage}`;
            assert.isTrue(existsSync(file), `${entry.key} screenshot ${file}`);
            assert.isBelow(statSync(file).size, 120 * 1024, `${entry.key} screenshot stays small`);
            assert.isAbove(entry.features.length, 0);
        }
    });

    test("TEMPLATE_KEYS narrows the list with the web's rules", ({ assert }) => {
        assert.deepEqual(availableTemplateKeys(""), ["bazaar", "default"]);
        assert.deepEqual(availableTemplateKeys(null), ["bazaar", "default"]);
        assert.deepEqual(availableTemplateKeys(" default "), ["default"]);
        assert.deepEqual(availableTemplateKeys("bazaar,unknown"), ["bazaar"]);
        /** A list naming no registered template fails closed to the starter, like the web. */
        assert.deepEqual(availableTemplateKeys("typo"), ["default"]);
    });
});
