import { contrastRatio, parseThemeTokens, type Rgb, type TokenMap, tokenRgb } from "@raayti/panel-kit/contrast";
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Calm Neutral contrast (spec `apps/admin/docs/design-system.md` §2.7, §7.5), read straight from this
 * panel's `globals.css` in both themes. Floors: text at 4.5:1 on every surface it sits on; the focus
 * outline, checkbox / radio / switch edges, the field edge on hover and focus, checked fills and
 * chart series at 3:1. Ceilings: the decorative hairlines and planes stay under the caps that keep
 * the admin calm, so a token edit can neither drop a pairing under AA nor bring back loud borders.
 * Translucent tokens are composited over the surface they sit on before measuring.
 */
const tokens = parseThemeTokens(readFileSync(new URL("./globals.css", import.meta.url), "utf8"));

type Theme = "light" | "dark";
interface Pair {
    label: string;
    fg: string;
    bg: string;
    /** The surface under `bg` when `bg` is translucent (and under `fg` when `fg` is). */
    under?: string;
    min?: number;
    max?: number;
    /** Only measured in this theme (a pair whose surface differs per theme). */
    theme?: Theme;
}

function rgbOf(map: TokenMap, name: string, under?: Rgb): Rgb {
    return tokenRgb(map, name, under);
}

function measure(map: TokenMap, pair: Pair): number {
    const base = pair.under === undefined ? undefined : rgbOf(map, pair.under);
    const bg = rgbOf(map, pair.bg, base);
    const fg = rgbOf(map, pair.fg, bg);
    return contrastRatio(fg, bg);
}

const TEXT_SURFACES = [
    "--card",
    "--background",
    "--sidebar",
    "--inset",
    "--muted",
    "--popover",
    "--dialog",
    "--field",
    "--selected",
];

const pairs: Pair[] = [
    ...["--foreground", "--muted-foreground", "--faint", "--link"].flatMap((fg) =>
        TEXT_SURFACES.map((bg) => ({ label: `${fg} on ${bg}`, fg, bg, min: 4.5 })),
    ),
    { label: "low text on hover", fg: "--faint", bg: "--accent", under: "--card", min: 4.5 },
    { label: "nav label on sidebar", fg: "--sidebar-foreground", bg: "--sidebar", min: 4.5 },
    { label: "active nav label", fg: "--sidebar-accent-foreground", bg: "--sidebar-accent", under: "--sidebar", min: 4.5 },
    { label: "count chip", fg: "--muted-foreground", bg: "--sidebar-chip", min: 4.5 },
    { label: "neutral pill", fg: "--muted-foreground", bg: "--secondary", min: 4.5 },
    { label: "accent pill", fg: "--accent-subtle-foreground", bg: "--accent-subtle", min: 4.5 },
    { label: "white on primary", fg: "--primary-foreground", bg: "--primary", min: 4.5 },
    { label: "white on primary hover", fg: "--primary-foreground", bg: "--primary-hover", min: 4.5 },
    ...(["success", "warning", "danger", "info"] as const).flatMap((tone) => [
        { label: `${tone} pill`, fg: `--${tone}`, bg: `--${tone}-subtle`, min: 4.5 },
        { label: `${tone} text on card`, fg: `--${tone}`, bg: "--card", min: 4.5 },
        { label: `${tone} fill`, fg: `--${tone}-foreground`, bg: `--${tone}-solid`, min: 4.5 },
        { label: `${tone} fill hover`, fg: `--${tone}-foreground`, bg: `--${tone}-solid-hover`, min: 4.5 },
    ]),
    { label: "field edge on hover (card)", fg: "--input-hover", bg: "--card", min: 3 },
    { label: "field edge on hover (fill)", fg: "--input-hover", bg: "--field", min: 3 },
    { label: "checkbox / radio edge", fg: "--control", bg: "--card", min: 3 },
    { label: "checkbox / radio edge on its fill", fg: "--control", bg: "--control-fill", min: 3 },
    { label: "focus outline on card", fg: "--ring", bg: "--card", min: 3 },
    { label: "focus outline on canvas", fg: "--ring", bg: "--background", min: 3 },
    { label: "focus outline on popover", fg: "--ring", bg: "--popover", min: 3 },
    { label: "checked fill on card", fg: "--primary", bg: "--card", min: 3 },
    { label: "active nav icon", fg: "--sidebar-accent-icon", bg: "--sidebar-accent", under: "--sidebar", min: 3 },
    { label: "danger edge (invalid field)", fg: "--danger", bg: "--card", min: 3 },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((slot) => ({ label: `chart ${slot}`, fg: `--chart-${slot}`, bg: "--card", min: 3 })),
    { label: "chart other slice", fg: "--chart-other", bg: "--card", min: 3 },
    { label: "row rule", fg: "--border-subtle", bg: "--card", max: 1.2 },
    { label: "table header rule", fg: "--table-rule", bg: "--table-header", max: 1.3 },
    { label: "table column separator", fg: "--table-separator", bg: "--table-header", max: 1.4 },
    { label: "table header band against card", fg: "--table-header", bg: "--card", max: 1.1 },
    { label: "table header hover against band", fg: "--table-header-hover", bg: "--table-header", max: 1.15 },
    { label: "table header label", fg: "--table-header-foreground", bg: "--table-header", min: 4.5 },
    { label: "table header label on hover", fg: "--table-header-foreground", bg: "--table-header-hover", min: 4.5 },
    { label: "sorted header label on hover", fg: "--foreground", bg: "--table-header-hover", min: 4.5 },
    { label: "card edge", fg: "--border", bg: "--card", max: 1.3 },
    { label: "card edge on canvas", fg: "--border", bg: "--background", max: 1.3 },
    { label: "strong edge", fg: "--border-strong", bg: "--card", max: 1.4 },
    { label: "field edge at rest", fg: "--input", bg: "--card", max: 1.45 },
    { label: "card against canvas", fg: "--card", bg: "--background", max: 1.12 },
    { label: "sidebar against canvas", fg: "--sidebar", bg: "--background", max: 1.12 },
    { label: "row hover against card", fg: "--accent", bg: "--card", max: 1.1 },
    { label: "selected row against card", fg: "--selected", bg: "--card", max: 1.12 },
    { label: "chart grid", fg: "--chart-grid", bg: "--card", max: 1.2 },
    /** Meaning tokens (§2.10): text at 4.5:1, marks and edges at 3:1, tints as calm as the selection. */
    { label: "star on card", fg: "--star", bg: "--card", min: 2.2 },
    ...["--positive", "--negative"].flatMap((fg) => [
        { label: `${fg} on card`, fg, bg: "--card", min: 4.5 },
        { label: `${fg} on popover`, fg, bg: "--popover", min: 4.5 },
    ]),
    { label: "required marker on card", fg: "--required", bg: "--card", min: 4.5 },
    { label: "required marker on dialog", fg: "--required", bg: "--dialog", min: 4.5 },
    { label: "changed dot on card", fg: "--changed", bg: "--card", min: 2.2 },
    { label: "unread row against popover", fg: "--unread", bg: "--popover", max: 1.12 },
    { label: "text on an unread row", fg: "--foreground", bg: "--unread", min: 4.5 },
    { label: "low text on an unread row", fg: "--faint", bg: "--unread", min: 4.5 },
    { label: "unread dot", fg: "--unread-dot", bg: "--unread", min: 3 },
    { label: "notification dot on the top bar", fg: "--notification-dot", bg: "--background", min: 3 },
    { label: "sale badge", fg: "--sale", bg: "--sale-subtle", min: 4.5 },
    { label: "drop target against card", fg: "--drop-target", bg: "--card", max: 1.12 },
    { label: "text on a drop target", fg: "--muted-foreground", bg: "--drop-target", min: 4.5 },
    { label: "drag indicator on card", fg: "--drag-indicator", bg: "--card", min: 3 },
    { label: "drag indicator on a drop target", fg: "--drag-indicator", bg: "--drop-target", min: 3 },
    { label: "drag chip label", fg: "--drag-indicator-foreground", bg: "--drag-indicator", min: 4.5 },
    { label: "selected edge on card", fg: "--selected-edge", bg: "--card", min: 3 },
    { label: "selected edge on canvas", fg: "--selected-edge", bg: "--background", min: 3 },
    { label: "selected mark on a selected row", fg: "--selected-foreground", bg: "--selected", min: 4.5 },
    { label: "selected mark on card", fg: "--selected-foreground", bg: "--card", min: 4.5 },
    { label: "accent text on card", fg: "--accent-subtle-foreground", bg: "--card", min: 4.5 },
    { label: "accent pill edge", fg: "--accent-subtle-border", bg: "--accent-subtle", max: 1.3 },
    { label: "destructive text on the ink bulk bar", fg: "--inverse-danger", bg: "--foreground", min: 4.5, theme: "light" },
    { label: "destructive text on the dark bulk bar", fg: "--inverse-danger", bg: "--popover", min: 4.5, theme: "dark" },
    { label: "switch thumb on the checked track", fg: "--control-thumb", bg: "--primary", min: 3 },
    { label: "caption on the strong scrim", fg: "--on-scrim", bg: "--scrim-strong", under: "--card", min: 4.5 },
    { label: "scroll shadow against card", fg: "--scroll-shadow", bg: "--card", under: "--card", max: 1.4 },
];

function failures(theme: Theme): string[] {
    const map = tokens[theme];
    const out: string[] = [];
    for (const pair of pairs) {
        if (pair.theme !== undefined && pair.theme !== theme) continue;
        const ratio = measure(map, pair);
        if (pair.min !== undefined && ratio < pair.min)
            out.push(`${theme}: ${pair.label} is ${ratio.toFixed(2)} (needs ≥ ${pair.min})`);
        if (pair.max !== undefined && ratio > pair.max)
            out.push(`${theme}: ${pair.label} is ${ratio.toFixed(2)} (cap ${pair.max})`);
    }
    return out;
}

describe("Calm Neutral contrast", () => {
    it.each(["light", "dark"] as const)("%s theme meets every floor and stays under every ceiling", (theme) => {
        expect(failures(theme)).toEqual([]);
    });

    it("pins the measured anchors of the approved palette", () => {
        const light = tokens.light;
        const dark = tokens.dark;
        const at = (map: TokenMap, fg: string, bg: string) => Number(measure(map, { label: "", fg, bg }).toFixed(2));
        expect(at(light, "--foreground", "--card")).toBe(15.04);
        expect(at(light, "--faint", "--card")).toBe(5.16);
        expect(at(light, "--primary-foreground", "--primary")).toBe(5.08);
        expect(at(light, "--border", "--card")).toBe(1.25);
        expect(at(light, "--border-subtle", "--card")).toBe(1.14);
        expect(at(light, "--control", "--card")).toBe(3.3);
        expect(at(dark, "--foreground", "--card")).toBe(15.04);
        expect(at(dark, "--faint", "--card")).toBe(6.34);
        expect(at(dark, "--ring", "--card")).toBe(4.71);
    });

    it("parses both themes from the stylesheet", () => {
        expect(tokens.light.get("--card")).toBe("0 0% 100%");
        expect(tokens.dark.get("--card")).toBe("var(--gray-2)");
    });
});
