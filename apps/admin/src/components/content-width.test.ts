import {
    CONTENT_MAX,
    CONTENT_SHELL_ATTRIBUTE,
    CONTENT_WIDTH_ATTRIBUTE,
    type ContentWidth,
    contentShellProps,
    contentWidthProps,
} from "@raayti/panel-kit/content-width";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { PAGE_TABS_RULE } from "#/components/page-tabs";

/**
 * The content column (panel-kit `content-width`, apps/admin/AGENTS.md → "Pages sit in a content
 * column"): the width token, the shells that apply it, and the one opt-out mechanism.
 */

const REPO = join(__dirname, "../../../..");
const read = (rel: string) => readFileSync(join(REPO, rel), "utf8");
const CORE = read("packages/panel-kit/src/content-width/content-width.css");
const OPTIONS = read("packages/panel-kit/src/content-width/content-width-options.css");
const CORE_IMPORT = '@import "../../../../packages/panel-kit/src/content-width/content-width.css";';
const OPTIONS_IMPORT = '@import "../../../../packages/panel-kit/src/content-width/content-width-options.css";';
const WIDTHS: ContentWidth[] = ["document", "list", "full"];

/** Every non-test `.ts` / `.tsx` file under `dir`. */
function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(path);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
}

/** The declarations of the first rule in `css` whose selector is exactly `selector`. */
function declarations(css: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
    if (match === null) throw new Error(`no rule for ${selector}`);
    return match[1] ?? "";
}

/** Everything inside the first `@media (min-width: 48rem)` block of `css`. */
function mdBlock(css: string): string {
    const start = css.indexOf("@media (min-width: 48rem) {");
    if (start < 0) throw new Error("no md block");
    let depth = 0;
    for (let i = css.indexOf("{", start); i < css.length; i++) {
        if (css[i] === "{") depth++;
        if (css[i] === "}" && --depth === 0) return css.slice(start, i);
    }
    throw new Error("unterminated md block");
}

describe("content width tokens", () => {
    it("caps documents at 96rem (the --content-max token) and list pages at 112rem", () => {
        expect(CONTENT_MAX).toEqual({ document: 96, list: 112 });
        expect(declarations(CORE, ":root")).toContain(`--content-max: ${CONTENT_MAX.document}rem;`);
        expect(declarations(CORE, "[data-content-shell]:has([data-fill-page])")).toContain(
            `--content-cap: ${CONTENT_MAX.list}rem;`,
        );
    });

    it("centres the page from md up by growing the shell's padding, never below the 24px gutter", () => {
        const md = mdBlock(CORE);
        expect(declarations(md, "[data-content-shell]")).toContain(
            "padding-inline: max(1.5rem, 50% - var(--content-cap, var(--content-max)) / 2);",
        );
        expect(declarations(md, "[data-content-shell]:has([data-fill-page])")).toBeTruthy();
    });

    it("stays unlayered, so it beats the shell's px utility from md up", () => {
        expect(CORE).not.toMatch(/@layer/);
        expect(OPTIONS).not.toMatch(/@layer/);
    });

    it("lets an explicit data-content-width override the fill page (imported after it)", () => {
        const md = mdBlock(OPTIONS);
        const expected: Record<ContentWidth, string> = {
            document: "var(--content-max)",
            list: `${CONTENT_MAX.list}rem`,
            full: "100%",
        };
        for (const width of WIDTHS) {
            expect(declarations(md, `[data-content-shell]:has([data-content-width="${width}"])`)).toContain(
                `--content-cap: ${expected[width]};`,
            );
        }
        const admin = read("apps/admin/src/styles/globals.css");
        expect(admin.indexOf(OPTIONS_IMPORT)).toBeGreaterThan(admin.indexOf(CORE_IMPORT));
    });

    it("spreads as data attributes", () => {
        expect(contentShellProps).toEqual({ [CONTENT_SHELL_ATTRIBUTE]: "" });
        for (const width of WIDTHS) expect(contentWidthProps(width)).toEqual({ [CONTENT_WIDTH_ATTRIBUTE]: width });
    });
});

describe("content column wiring", () => {
    it.each([
        ["admin", "apps/admin/src/app/[locale]/[shop]/(authenticated)/layout.tsx"],
        ["platform", "apps/platform/src/app/[locale]/(authenticated)/layout.tsx"],
    ])("%s imports the column and marks its <main> as the shell", (app, shell) => {
        expect(read(`apps/${app}/src/styles/globals.css`)).toContain(CORE_IMPORT);
        const layout = read(shell);
        const main = /<main\s([\s\S]*?)>/.exec(layout)?.[1] ?? "";
        expect(main).toContain("{...contentShellProps}");
        /** Phones keep their 16px gutter from `px-4`; from md the column owns the inline padding. */
        expect(main).toMatch(/[\s`]px-4\s/);
    });

    it.each([
        ["analytics, whose stock report is a fill page", "apps/admin/src/views/analytics/components/analytics-chrome.tsx"],
        [
            "store configuration, whose sent-messages log is one",
            "apps/admin/src/app/[locale]/[shop]/(authenticated)/(store-config)/layout.tsx",
        ],
    ])("%s pins the document width so a tab switch never moves the column", (_section, file) => {
        expect(read(file)).toContain('{...contentWidthProps("document")}');
    });

    it.each(["admin", "platform"])(
        "%s sets a content width only through contentWidthProps, never a hand-written attribute or max-width",
        (app) => {
            const root = join(REPO, `apps/${app}/src`);
            const offenders = sourceFiles(root).filter((file) =>
                /data-content-width=|max-w-\(--content-max|var\(--content-max/.test(readFileSync(file, "utf8")),
            );
            expect(offenders.map((file) => relative(root, file))).toEqual([]);
        },
    );

    it("keeps the console's opt-out usage and its CSS in step", () => {
        const root = join(REPO, "apps/platform/src");
        const uses = sourceFiles(root).some((file) => /contentWidthProps\(|bleed-(rule|band)/.test(readFileSync(file, "utf8")));
        expect(read("apps/platform/src/styles/globals.css").includes(OPTIONS_IMPORT)).toBe(uses);
    });
});

describe("edge-to-edge chrome", () => {
    it("paints the page-tabs rule across the shell instead of bleeding through negative margins", () => {
        expect(PAGE_TABS_RULE).toBe("bleed-rule");
        expect(OPTIONS).toMatch(/@utility bleed-rule \{[^}]*border-image:[^;]*\/ 0 100vw;/);
    });

    it("paints the analytics toolbar band and the import wizard bar across the shell", () => {
        expect(OPTIONS).toMatch(/@utility bleed-band \{[^}]*fill 0 \/ 0 \/ 0 100vw;/);
        expect(read("apps/admin/src/views/analytics/components/analytics-chrome.tsx")).toMatch(/className="bleed-band sticky/);
        expect(read("apps/admin/src/views/products/import/wizard-footer.tsx")).toMatch(/className="bleed-band sticky/);
    });
});
