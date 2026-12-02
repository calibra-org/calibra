import { contrastFailures, parseThemeTokens } from "@raayti/panel-kit/contrast";
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Contrast floors (spec `apps/admin/docs/design-system.md` §7.5): every text pairing at 4.5:1 and
 * every control border, focus ring, state fill, icon, dot and chart mark at 3:1, in both themes, on
 * every surface the pairing can appear on — read straight from this panel's `globals.css`. A token
 * edit that drops a pairing under AA fails here instead of shipping.
 */
const tokens = parseThemeTokens(readFileSync(new URL("./globals.css", import.meta.url), "utf8"));

describe("colour v2 contrast floors", () => {
    it.each(["light", "dark"] as const)("%s theme meets every §2.7 floor", (theme) => {
        expect(contrastFailures(tokens[theme], theme)).toEqual([]);
    });

    it("parses both themes from the stylesheet", () => {
        expect(tokens.light.get("--card")).toBe("0 0% 100%");
        expect(tokens.dark.get("--card")).toBe("var(--neutral-3)");
    });
});
