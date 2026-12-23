import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { previewKinds } from "#/content/shop-kinds";

const APPS = path.join(import.meta.dirname, "../../../..");
interface Oklch {
    l: number;
    c: number;
    h: number;
}

/**
 * The storefront's own colour maths, loaded by path: this app's image is built without `apps/web`, so an
 * `import` the type check follows would fail there.
 */
// oxlint-disable-next-line raayti/no-render-clock -- a unit test, never part of a render
const { accentFamily, parseBrandColor } = (await import(path.join(APPS, "web/src/lib/tenant/branding.ts"))) as {
    accentFamily: (accent: Oklch) => { accent: Oklch };
    parseBrandColor: (value: string) => Oklch | null;
};

describe("the colours the sign-up preview wears", () => {
    const source = readFileSync(path.join(APPS, "api/app/services/samples/sample_kinds.ts"), "utf8");

    it.each(previewKinds().map((kind) => [kind.key, kind.colors.accent]))(
        "%s: a new shop of that kind opens in it, as the storefront renders it",
        (key, worn) => {
            const stored = new RegExp(`${key}: "(oklch\\([^"]+\\))"`).exec(source)![1]!;
            const opens = accentFamily(parseBrandColor(stored)!).accent;
            const shown = parseBrandColor(worn)!;
            /** The browser prints three decimals. */
            expect(shown.l).toBeCloseTo(opens.l, 2);
            expect(shown.c).toBeCloseTo(opens.c, 2);
            expect(shown.h).toBeCloseTo(opens.h, 0);
        },
    );
});
