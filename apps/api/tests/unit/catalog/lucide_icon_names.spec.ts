import app from "@adonisjs/core/services/app";
import { test } from "@japa/runner";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { LUCIDE_ICON_NAMES, LUCIDE_VERSION } from "#services/lucide_icon_names";
import { isLucideIconName } from "#validators/catalog/lucide_icon_rule";

/**
 * The api has no `lucide-react` dependency of its own, so the installed copy is read from the
 * admin workspace (the picker that produces the names). Canonical names only: in
 * `dynamicIconImports.mjs` an alias imports its canonical icon's file.
 */
function installedLucide(): { version: string; names: string[] } {
    const adminPackage = join(app.makePath(".."), "admin", "package.json");
    const lucideDir = dirname(createRequire(adminPackage).resolve("lucide-react/package.json"));
    const version = (JSON.parse(readFileSync(join(lucideDir, "package.json"), "utf8")) as { version: string }).version;
    const source = readFileSync(join(lucideDir, "dist/esm/dynamicIconImports.mjs"), "utf8");
    const names: string[] = [];
    for (const match of source.matchAll(/"([a-z0-9-]+)": \(\) => import\('\.\/icons\/([a-z0-9-]+)\.mjs'\)/g)) {
        if (match[1] === match[2]) names.push(match[1]!);
    }
    return { version, names: names.sort() };
}

test.group("lucide icon names", () => {
    test("the generated list matches the installed lucide-react (run `pnpm icons:sync` if this fails)", ({ assert }) => {
        const installed = installedLucide();
        assert.isAbove(installed.names.length, 1000);
        assert.equal(LUCIDE_VERSION, installed.version);
        assert.deepEqual([...LUCIDE_ICON_NAMES], installed.names);
    });

    test("every demo shop preset icon is a known lucide name", async ({ assert }) => {
        const { DEMO_SHOPS, demoShopCategoryIcons } = await import("#services/dev_demo_shop/shops");
        for (const preset of Object.values(DEMO_SHOPS)) {
            const icons = [...demoShopCategoryIcons(preset).values()];
            assert.isAbove(icons.length, 0, preset.slug);
            for (const icon of icons) assert.isTrue(isLucideIconName(icon), `${preset.slug}: ${icon}`);
        }
        assert.equal(demoShopCategoryIcons(DEMO_SHOPS.electro!).get("game-console"), "gamepad-2");
    });

    test("the validator accepts canonical names only", ({ assert }) => {
        for (const name of ["smartphone", "laptop", "gamepad-2", "headphones", "cable", "monitor"]) {
            assert.isTrue(isLucideIconName(name), name);
        }
        for (const name of ["", "Smartphone", "alarm-check", "not-an-icon", "smartphone "]) {
            assert.isFalse(isLucideIconName(name), name);
        }
    });
});
