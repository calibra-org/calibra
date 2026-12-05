import localFont from "next/font/local";

/**
 * The landing's two self-hosted families (README decisions C2, C4; owner decision O7). Never
 * `next/font/google`: an in-Iran build cannot reach Google, and no request may leave raayti.com.
 *
 * **Vazirmatn** draws everything but display lines, including every product mock, so the hero reads
 * exactly like the admin. These are the storefront's own subset files (`apps/web/src/fonts/vazirmatn/`,
 * built by `apps/web/scripts/build-vazirmatn-subset.mjs`), copied: three files of ONE family told
 * apart by `unicode-range` (`src/fonts/vazirmatn/ranges.json`; `fonts.test.ts` keeps the literals
 * below in step with it), weight axis 400–900. `fa` and `latin` are preloaded; `rest` (Arabic-only
 * letters, Latin Extended) is downloaded only by a page that draws one of its characters.
 *
 * **Estedad 800** (extra bold) draws the display lines (`font-display`: H1, H2, the final CTA). One static
 * instance subset by `scripts/build-estedad-subset.mjs` (`src/fonts/estedad/ranges.json`). Preloaded:
 * it carries the LCP element, the hero H1. `adjustFontFallback: false` on purpose: with a metric
 * fallback `next/font` puts an `"Estedad Fallback"` face (a local Arial, no `unicode-range`) straight
 * after Estedad, so every character outside the subset (©, U+2212, Latin Extended…) and, while the
 * file loads, the whole line would draw in Arial (Arial's own Arabic on Windows). Without it the next
 * family in `--font-display` is Vazirmatn, also preloaded, which draws Persian correctly. The cost is
 * a possible reflow of the H1 on the Estedad swap; both files are preloaded, so the window is short.
 * `messages/fa.test.ts` keeps display copy inside the subset, so after the swap nothing falls back.
 *
 * Each call is named after the family on purpose: `next/font` names a call's CSS variable value and
 * its fallback face after the binding (`"Vazirmatn", "Vazirmatn Fallback"`), whatever `font-family`
 * the faces declare.
 */
const Vazirmatn = localFont({
    src: "../fonts/vazirmatn/vazirmatn-fa.woff2",
    weight: "400 900",
    style: "normal",
    display: "swap",
    variable: "--font-vazirmatn",
    declarations: [
        { prop: "font-family", value: "Vazirmatn" },
        {
            prop: "unicode-range",
            value: "U+60C,U+61B,U+61F,U+621-63A,U+640-655,U+660-66D,U+670,U+67E,U+686,U+698,U+6A9,U+6AF,U+6C0,U+6CC,U+6F0-6F9,U+200C-200F",
        },
    ],
});

const vazirmatnLatin = localFont({
    src: "../fonts/vazirmatn/vazirmatn-latin.woff2",
    weight: "400 900",
    style: "normal",
    display: "swap",
    variable: "--font-vazirmatn-latin",
    adjustFontFallback: false,
    declarations: [
        { prop: "font-family", value: "Vazirmatn" },
        {
            prop: "unicode-range",
            value: "U+0,U+D,U+20-7E,U+A0-FF,U+131,U+152-153,U+2BC,U+2C6,U+2DA,U+2DC,U+2000-200B,U+2010-2015,U+2017-201E,U+2020-2022,U+2025-2027,U+202A-2030,U+2032-2033,U+2039-203A,U+203C,U+2044,U+20AC,U+2122,U+2212,U+2215,U+FEFF,U+FFFD",
        },
    ],
});

const vazirmatnRest = localFont({
    src: "../fonts/vazirmatn/vazirmatn-rest.woff2",
    weight: "400 900",
    style: "normal",
    display: "swap",
    variable: "--font-vazirmatn-rest",
    preload: false,
    adjustFontFallback: false,
    declarations: [
        { prop: "font-family", value: "Vazirmatn" },
        {
            prop: "unicode-range",
            value: "U+100-130,U+132-151,U+154-17F,U+18F,U+192,U+1A0-1A1,U+1AF-1B0,U+1F0,U+1FA-1FF,U+218-21B,U+237,U+259,U+2C7,U+2C9,U+2D8-2D9,U+2DB,U+2DD,U+2F3,U+300-301,U+303,U+309,U+30F,U+323,U+60D,U+610-612,U+615,U+63D,U+656-658,U+65A-65B,U+66E-66F,U+671,U+674,U+679,U+67C,U+681,U+685,U+688-689,U+691,U+693,U+695-696,U+69A,U+6A0-6A1,U+6A4,U+6AA-6AD,U+6B5,U+6BA,U+6BC-6BE,U+6C1-6C3,U+6C6-6CB,U+6CD-6D0,U+6D2-6D5,U+6DC-6DE,U+6E9,U+762-763,U+2074,U+207F,U+20A3-20A4,U+20A6-20AB,U+20B1,U+20B9-20BA,U+20BC-20BD,U+2105,U+2113,U+2116,U+2126,U+212E,U+215B-215E,U+2202,U+2206,U+220E-220F,U+2211,U+221A,U+221E,U+222B,U+2248,U+2260,U+2264-2265,U+25CA,U+25CC,U+FB01-FB04,U+FB50-FB51,U+FB56-FB59,U+FB66-FB6D,U+FB7A-FB7D,U+FB88-FB95,U+FB9E-FB9F,U+FBA5,U+FBA7-FBB1,U+FBBF-FBC0,U+FBD3-FBDC,U+FBDE-FBDF,U+FBE2-FBE3,U+FBE8-FBE9,U+FBFC-FBFF,U+FD3E-FD3F,U+FDF2,U+FDFC,U+FE70-FE74,U+FE76-FEFC,U+FFFC",
        },
    ],
});

const Estedad = localFont({
    src: "../fonts/estedad/estedad-800.woff2",
    weight: "800",
    style: "normal",
    display: "swap",
    preload: true,
    adjustFontFallback: false,
    variable: "--font-estedad",
    declarations: [
        { prop: "font-family", value: "Estedad" },
        {
            prop: "unicode-range",
            value: "U+20-7E,U+A0,U+AB,U+BB,U+60C,U+61B,U+61F,U+621-63A,U+640-655,U+660-66D,U+670,U+67E,U+686,U+698,U+6A9,U+6AF,U+6C0,U+6CC,U+6F0-6F9,U+200C-2015,U+2018-2022,U+2026,U+2039-203A",
        },
    ],
});

/**
 * The font CSS-variable classes, applied to `<html>` by the root layout. `--font-vazirmatn` and
 * `--font-estedad` are read by `styles/tokens.css`; the other two classes are listed so their
 * `@font-face` rules ship with them.
 */
export const fontVariables = `${Vazirmatn.variable} ${vazirmatnLatin.variable} ${vazirmatnRest.variable} ${Estedad.variable}`;
