/**
 * Token contrast helpers for the operator panels' `globals.css` (spec `apps/admin/docs/design-system.md`
 * §7.5). The panels' contrast tests read each theme's custom properties straight from the stylesheet,
 * resolve semantic tokens through `var()` to HSL triples, round them to 8-bit sRGB the way the spec
 * does, composite translucent tokens over the surface they sit on, and compare with the WCAG 2
 * formula. Pure functions: no DOM, no browser.
 */

export type Rgb = readonly [number, number, number];

interface Hsla {
    h: number;
    s: number;
    l: number;
    a: number;
}

/** One theme's custom properties, name (`--card`) → raw value (`var(--neutral-3)`, `0 0% 100%`). */
export type TokenMap = ReadonlyMap<string, string>;

export interface ThemeTokens {
    light: TokenMap;
    dark: TokenMap;
}

/**
 * Read the light and dark custom properties of a panel stylesheet. Light is every declaration made
 * directly in a top-level `:root` block; dark overlays the declarations of the dark blocks on top of
 * it — `:root { @variant theme-dark { … } }` (admin) or a top-level `.dark { … }` (platform).
 * Everything else (`@theme`, `html[lang="fa"]`, rules) is ignored.
 */
export function parseThemeTokens(css: string): ThemeTokens {
    const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const light = new Map<string, string>();
    const darkOnly = new Map<string, string>();
    const stack: string[] = [];
    let buffer = "";
    for (const char of source) {
        if (char === "{") {
            stack.push(buffer.trim());
            buffer = "";
        } else if (char === "}") {
            record(buffer);
            stack.pop();
            buffer = "";
        } else if (char === ";") {
            record(buffer);
            buffer = "";
        } else {
            buffer += char;
        }
    }

    function record(text: string) {
        const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(text);
        if (match === null) return;
        const [, name, value] = match as unknown as [string, string, string];
        const path = stack.join(" > ");
        if (path === ":root") light.set(name, value);
        else if (path === ":root > @variant theme-dark" || path === ".dark") darkOnly.set(name, value);
    }

    return { light, dark: new Map([...light, ...darkOnly]) };
}

function parseHsla(value: string): Hsla | null {
    const match = /^(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+))?$/.exec(value.trim());
    if (match === null) return null;
    return { h: Number(match[1]), s: Number(match[2]), l: Number(match[3]), a: match[4] === undefined ? 1 : Number(match[4]) };
}

/** Follow `var(--x)` chains until a raw HSL triple (with optional `/ alpha`). */
export function resolveToken(tokens: TokenMap, name: string, depth = 0): Hsla {
    if (depth > 20) throw new Error(`token cycle at ${name}`);
    const raw = tokens.get(name);
    if (raw === undefined) throw new Error(`unknown token ${name}`);
    const reference = /^var\((--[\w-]+)\)$/.exec(raw.trim());
    if (reference !== null) return resolveToken(tokens, reference[1]!, depth + 1);
    const hsla = parseHsla(raw);
    if (hsla === null) throw new Error(`${name} is not an HSL triple: ${raw}`);
    return hsla;
}

function hslToRgb({ h, s, l }: Hsla): Rgb {
    const sat = s / 100;
    const light = l / 100;
    const k = (n: number) => (n + h / 30) % 12;
    const amount = sat * Math.min(light, 1 - light);
    const channel = (n: number) => Math.round(255 * (light - amount * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
    return [channel(0), channel(8), channel(4)];
}

/** A token as the 8-bit colour it paints, composited over `under` when it is translucent. */
export function tokenRgb(tokens: TokenMap, name: string, under: Rgb = [255, 255, 255]): Rgb {
    const hsla = resolveToken(tokens, name);
    const rgb = hslToRgb(hsla);
    if (hsla.a >= 1) return rgb;
    return [0, 1, 2].map((index) => Math.round(rgb[index]! * hsla.a + under[index]! * (1 - hsla.a))) as unknown as Rgb;
}

function luminance(rgb: Rgb): number {
    const linear = rgb.map((value) => {
        const channel = value / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

/** WCAG 2 contrast ratio. */
export function contrastRatio(a: Rgb, b: Rgb): number {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (high + 0.05) / (low + 0.05);
}

interface Surface {
    /** A label for failure messages (`hover on card`). */
    label: string;
    rgb: Rgb;
}

const TONES = ["success", "warning", "danger", "info"] as const;

/**
 * Every §2.7 floor for one theme: text at 4.5:1, graphics (control borders, the focus ring, fills
 * that mark state, icons, dots, chart marks) at 3:1, on every surface the pairing can appear on —
 * hover, pressed and selection included. Returns one line per failure; an empty list passes.
 */
export function contrastFailures(tokens: TokenMap, theme: "light" | "dark"): string[] {
    const failures: string[] = [];
    const rgb = (name: string, under?: Rgb) => tokenRgb(tokens, name, under);
    const surface = (name: string): Surface => ({ label: name, rgb: rgb(`--${name}`) });
    const over = (layer: string, base: string): Surface => ({
        label: `${layer} on ${base}`,
        rgb: rgb(`--${layer}`, rgb(`--${base}`)),
    });
    const check = (fg: string, fgRgb: Rgb, surfaces: Surface[], floor: number) => {
        for (const bg of surfaces) {
            const ratio = contrastRatio(fgRgb, bg.rgb);
            if (ratio < floor) failures.push(`${theme}: ${fg} on ${bg.label} is ${ratio.toFixed(2)} (needs ${floor})`);
        }
    };

    const resting = [
        "card",
        "popover",
        "dialog",
        "field",
        "background",
        "sidebar",
        "inset",
        "muted",
        "secondary",
        "selected",
        "sidebar-accent",
    ].map(surface);
    const states = [
        over("accent", "card"),
        over("accent", "background"),
        over("accent", "sidebar"),
        over("accent", "popover"),
        over("pressed", "card"),
        surface("secondary-hover"),
        surface("selected-hover"),
    ];
    for (const text of ["--foreground", "--muted-foreground", "--faint", "--link"])
        check(text, rgb(text), [...resting, ...states], 4.5);

    check("--primary-foreground", rgb("--primary-foreground"), [surface("primary"), surface("primary-hover")], 4.5);
    check("--sidebar-foreground", rgb("--sidebar-foreground"), [surface("sidebar"), over("accent", "sidebar")], 4.5);
    check(
        "--sidebar-accent-foreground",
        rgb("--sidebar-accent-foreground"),
        [surface("sidebar-accent"), surface("sidebar-chip")],
        4.5,
    );
    check("--background (inverse)", rgb("--background"), [surface("foreground")], 4.5);

    for (const tone of TONES) {
        check(
            `--${tone}`,
            rgb(`--${tone}`),
            [surface("card"), surface("background"), surface("popover"), surface(`${tone}-subtle`)],
            4.5,
        );
        check(`--${tone}-emphasis`, rgb(`--${tone}-emphasis`), [surface(`${tone}-subtle`)], 4.5);
        check(
            `--${tone}-foreground`,
            rgb(`--${tone}-foreground`),
            [surface(`${tone}-solid`), surface(`${tone}-solid-hover`)],
            4.5,
        );
    }

    check("--input", rgb("--input"), [surface("card"), surface("background"), surface("popover")], 3);
    check(
        "--ring",
        rgb("--ring"),
        [surface("card"), surface("background"), surface("sidebar"), surface("popover"), surface("inset")],
        3,
    );
    check("--primary", rgb("--primary"), [surface("card"), surface("popover"), surface("sidebar"), surface("background")], 3);
    check("--link (active nav icon)", rgb("--link"), [surface("sidebar-accent"), surface("sidebar")], 3);
    check("--faint (nav icon)", rgb("--faint"), [surface("sidebar"), over("accent", "sidebar")], 3);
    for (const tone of TONES) check(`--${tone} (dot)`, rgb(`--${tone}`), [surface("card"), surface("background")], 3);

    const chartTokens = [...tokens.keys()].filter((name) =>
        /^--chart-(\d|comparison|other|status-|device-|audience-|visitor-|vital-)/.test(name),
    );
    for (const name of chartTokens) check(name, rgb(name), [surface("card")], 3);

    if (theme === "light") {
        const plane = (label: string, a: Rgb, b: Rgb, floor: number) => {
            const ratio = contrastRatio(a, b);
            if (ratio < floor) failures.push(`light: ${label} is ${ratio.toFixed(2)} (needs ${floor})`);
        };
        plane("canvas against card", rgb("--background"), rgb("--card"), 1.12);
        plane("default border against card", rgb("--border"), rgb("--card"), 1.33);
        plane("shell line against sidebar", rgb("--sidebar-border"), rgb("--sidebar"), 1.3);
    }
    return failures;
}
